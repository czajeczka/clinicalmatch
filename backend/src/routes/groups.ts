import { Router, type Request, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { db } from '../db/index.js'
import { rowToGroup, rowToGroupMessage } from '../db/serialise.js'
import { requireAdmin, requireUser } from '../middleware/identity.js'
import { diseaseSchema, validateBody } from '../lib/validation.js'
import type {
  GroupInvitation,
  GroupMember,
  GroupMessage,
  SupportGroup,
} from '../types.js'

// member_count is LIVE: the seeded base (a realistic starting number) plus the
// count of actual group_memberships. The stored column is the base and is never
// mutated; joining/leaving changes the count via this expression.
const LIVE_MEMBER_COUNT =
  'g.member_count + (SELECT COUNT(*) FROM group_memberships m WHERE m.group_id = g.id)'

const GROUP_COLUMNS = `g.id, g.name, g.disease, g.description, g.color, g.rules, ${LIVE_MEMBER_COUNT} AS member_count`

export function allGroups(): SupportGroup[] {
  return db
    .prepare(`SELECT ${GROUP_COLUMNS} FROM support_groups g ORDER BY g.rowid`)
    .all()
    .map((r) => rowToGroup(r as never))
}

export function getGroup(id: string): SupportGroup | undefined {
  const row = db
    .prepare(`SELECT ${GROUP_COLUMNS} FROM support_groups g WHERE g.id = ?`)
    .get(id)
  return row ? rowToGroup(row as never) : undefined
}

/** Groups the given user has joined (with live member_count), newest first. */
export function groupsForUser(userId: string): SupportGroup[] {
  return db
    .prepare(
      `SELECT ${GROUP_COLUMNS} FROM support_groups g
       JOIN group_memberships m ON m.group_id = g.id
       WHERE m.user_id = ?
       ORDER BY m.created_at DESC, m.rowid DESC`
    )
    .all(userId)
    .map((r) => rowToGroup(r as never))
}

export function groupExists(id: string): boolean {
  return !!db.prepare('SELECT 1 FROM support_groups WHERE id = ?').get(id)
}

/** Is the user a member of the group? Backs chat gating and invitations. */
export function isMember(userId: string, groupId: string): boolean {
  return !!db
    .prepare(
      'SELECT 1 FROM group_memberships WHERE user_id = ? AND group_id = ?'
    )
    .get(userId, groupId)
}

/** Current display name for a user, snapshot onto authored chat content. */
function displayName(userId: string): string {
  const row = db
    .prepare('SELECT display_name FROM users WHERE id = ?')
    .get(userId) as { display_name: string } | undefined
  return row?.display_name ?? 'Member'
}

export const groupsRouter = Router()

// GET /groups  (public)
groupsRouter.get('/', (_req: Request, res: Response) => {
  res.json(allGroups())
})

// GET /groups/:id  (public)
groupsRouter.get('/:id', (req: Request<{ id: string }>, res: Response) => {
  const group = getGroup(req.params.id)
  if (!group) {
    res.status(404).json({ error: 'Group not found' })
    return
  }
  res.json(group)
})

// ---- Admin write endpoints ----

const groupBodySchema = z.object({
  name: z.string().trim().min(1),
  disease: diseaseSchema,
  description: z.string().trim().min(1),
  color: z.string().trim().min(1),
  rules: z.array(z.string().trim().min(1)).max(20).optional(),
})
const groupPatchSchema = groupBodySchema.partial()

// Community sub-resource bodies.
const messageSchema = z.object({ content: z.string().trim().min(1).max(4000) })
const inviteSchema = z.object({ invitee_id: z.string().min(1) })

// POST /groups  (admin) — create a support group.
groupsRouter.post(
  '/',
  requireAdmin,
  validateBody(groupBodySchema),
  (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof groupBodySchema>
    const id = `g-${randomUUID()}`
    db.prepare(
      `INSERT INTO support_groups (id, name, disease, description, color, rules, member_count)
       VALUES (@id, @name, @disease, @description, @color, @rules, 0)`
    ).run({
      id,
      name: body.name,
      disease: body.disease,
      description: body.description,
      color: body.color,
      rules: JSON.stringify(body.rules ?? []),
    })
    res.status(201).json(getGroup(id))
  }
)

// PATCH /groups/:id  (admin) — edit a support group.
groupsRouter.patch(
  '/:id',
  requireAdmin,
  validateBody(groupPatchSchema),
  (req: Request<{ id: string }>, res: Response) => {
    const existing = getGroup(req.params.id)
    if (!existing) {
      res.status(404).json({ error: 'Group not found' })
      return
    }
    const patch = req.body as z.infer<typeof groupPatchSchema>
    const merged = { ...existing, ...patch }
    db.prepare(
      `UPDATE support_groups
       SET name = @name, disease = @disease, description = @description,
           color = @color, rules = @rules
       WHERE id = @id`
    ).run({
      id: req.params.id,
      name: merged.name,
      disease: merged.disease,
      description: merged.description,
      color: merged.color,
      rules: JSON.stringify(merged.rules ?? []),
    })
    res.json(getGroup(req.params.id))
  }
)

// DELETE /groups/:id  (admin) — delete a group and everything hanging off it
// (memberships, its discussions, and those discussions' replies).
groupsRouter.delete(
  '/:id',
  requireAdmin,
  (req: Request<{ id: string }>, res: Response) => {
    if (!groupExists(req.params.id)) {
      res.status(404).json({ error: 'Group not found' })
      return
    }
    const tx = db.transaction((id: string) => {
      db.prepare(
        `DELETE FROM replies WHERE discussion_id IN
           (SELECT id FROM discussions WHERE group_id = ?)`
      ).run(id)
      db.prepare('DELETE FROM discussions WHERE group_id = ?').run(id)
      db.prepare('DELETE FROM group_messages WHERE group_id = ?').run(id)
      db.prepare('DELETE FROM group_invitations WHERE group_id = ?').run(id)
      db.prepare('DELETE FROM group_memberships WHERE group_id = ?').run(id)
      db.prepare('DELETE FROM support_groups WHERE id = ?').run(id)
    })
    tx(req.params.id)
    res.status(204).end()
  }
)

// ---- Community sub-resources: members, chat, invitations ----

// GET /groups/:groupId/members  (public) — the group's members with role +
// joined date. Moderators/admins first, then by join order.
groupsRouter.get(
  '/:groupId/members',
  (req: Request<{ groupId: string }>, res: Response) => {
    if (!groupExists(req.params.groupId)) {
      res.status(404).json({ error: 'Group not found' })
      return
    }
    const rows = db
      .prepare(
        `SELECT m.user_id AS user_id, m.role AS role, m.created_at AS joined_at,
                COALESCE(u.display_name, 'Member') AS display_name
         FROM group_memberships m
         LEFT JOIN users u ON u.id = m.user_id
         WHERE m.group_id = ?
         ORDER BY CASE m.role WHEN 'admin' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END,
                  m.created_at ASC, m.rowid ASC`
      )
      .all(req.params.groupId) as GroupMember[]
    res.json(rows)
  }
)

// GET /groups/:groupId/messages  (members only) — community chat, chronological
// (oldest first). Non-members get 403 — the chat is a safe, member space.
groupsRouter.get(
  '/:groupId/messages',
  requireUser,
  (req: Request<{ groupId: string }>, res: Response) => {
    const { groupId } = req.params
    if (!groupExists(groupId)) {
      res.status(404).json({ error: 'Group not found' })
      return
    }
    if (!isMember(req.userId as string, groupId)) {
      res.status(403).json({ error: 'Join the group to view its chat' })
      return
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200)
    const rows = db
      .prepare(
        `SELECT * FROM group_messages WHERE group_id = ?
         ORDER BY created_at ASC, rowid ASC LIMIT ?`
      )
      .all(groupId, limit)
    res.json(rows.map((r) => rowToGroupMessage(r as never)))
  }
)

// POST /groups/:groupId/messages  (members only) — post a chat message.
groupsRouter.post(
  '/:groupId/messages',
  requireUser,
  validateBody(messageSchema),
  (req: Request<{ groupId: string }>, res: Response) => {
    const { groupId } = req.params
    const userId = req.userId as string
    if (!groupExists(groupId)) {
      res.status(404).json({ error: 'Group not found' })
      return
    }
    if (!isMember(userId, groupId)) {
      res.status(403).json({ error: 'Join the group to post in its chat' })
      return
    }
    const { content } = req.body as z.infer<typeof messageSchema>
    const message: GroupMessage = {
      id: randomUUID(),
      group_id: groupId,
      author_id: userId,
      author_name: displayName(userId),
      content,
      created_at: new Date().toISOString(),
    }
    db.prepare(
      `INSERT INTO group_messages (id, group_id, author_id, author_name, content, created_at)
       VALUES (@id, @group_id, @author_id, @author_name, @content, @created_at)`
    ).run(message)
    res.status(201).json(message)
  }
)

// POST /groups/:groupId/invitations  (members only) — invite another user by id.
// Idempotent: already a member → 200 { status: 'already_member' }; an existing
// pending invite → 200 with it; otherwise 201 with the new invitation.
groupsRouter.post(
  '/:groupId/invitations',
  requireUser,
  validateBody(inviteSchema),
  (req: Request<{ groupId: string }>, res: Response) => {
    const { groupId } = req.params
    const inviterId = req.userId as string
    const { invitee_id } = req.body as z.infer<typeof inviteSchema>

    if (!groupExists(groupId)) {
      res.status(404).json({ error: 'Group not found' })
      return
    }
    if (!isMember(inviterId, groupId)) {
      res.status(403).json({ error: 'Only members can invite others' })
      return
    }
    if (invitee_id === inviterId) {
      res.status(400).json({ error: 'You cannot invite yourself' })
      return
    }
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(invitee_id)) {
      res.status(404).json({ error: 'User not found' })
      return
    }
    if (isMember(invitee_id, groupId)) {
      res.status(200).json({ status: 'already_member' })
      return
    }
    const existing = db
      .prepare(
        "SELECT * FROM group_invitations WHERE group_id = ? AND invitee_id = ? AND status = 'pending'"
      )
      .get(groupId, invitee_id) as GroupInvitation | undefined
    if (existing) {
      res.status(200).json(existing)
      return
    }
    const invitation: GroupInvitation = {
      id: randomUUID(),
      group_id: groupId,
      inviter_id: inviterId,
      invitee_id,
      status: 'pending',
      created_at: new Date().toISOString(),
    }
    db.prepare(
      `INSERT INTO group_invitations (id, group_id, inviter_id, invitee_id, status, created_at)
       VALUES (@id, @group_id, @inviter_id, @invitee_id, @status, @created_at)`
    ).run(invitation)
    res.status(201).json(invitation)
  }
)
