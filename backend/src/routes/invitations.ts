import { Router, type Request, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import { db } from '../db/index.js'
import { requireUser } from '../middleware/identity.js'

// Invitee-facing invitation flow. Creating an invitation lives on the group
// (POST /groups/:groupId/invitations); this router is what the invited user
// sees and acts on. Every route needs an identity.

interface InvitationRow {
  id: string
  group_id: string
  inviter_id: string
  invitee_id: string
  status: string
  created_at: string
  responded_at: string | null
}

function getInvitation(id: string): InvitationRow | undefined {
  return db.prepare('SELECT * FROM group_invitations WHERE id = ?').get(id) as
    InvitationRow | undefined
}

export const invitationsRouter = Router()
invitationsRouter.use(requireUser)

// GET /invitations — the caller's PENDING invitations, enriched with the group
// name/disease and the inviter's name for display.
invitationsRouter.get('/', (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT i.id, i.group_id, i.inviter_id, i.invitee_id, i.status,
              i.created_at, i.responded_at,
              g.name AS group_name, g.disease AS group_disease,
              COALESCE(u.display_name, 'Member') AS inviter_name
       FROM group_invitations i
       LEFT JOIN support_groups g ON g.id = i.group_id
       LEFT JOIN users u ON u.id = i.inviter_id
       WHERE i.invitee_id = ? AND i.status = 'pending'
       ORDER BY i.created_at DESC, i.rowid DESC`
    )
    .all(req.userId)
  res.json(rows)
})

// POST /invitations/:id/accept — accept and join the group (membership is
// idempotent via INSERT OR IGNORE). 403 if the invitation isn't the caller's.
invitationsRouter.post(
  '/:id/accept',
  (req: Request<{ id: string }>, res: Response) => {
    const inv = getInvitation(req.params.id)
    if (!inv) {
      res.status(404).json({ error: 'Invitation not found' })
      return
    }
    if (inv.invitee_id !== req.userId) {
      res.status(403).json({ error: 'This invitation is not yours' })
      return
    }
    const now = new Date().toISOString()
    const accept = db.transaction(() => {
      db.prepare(
        "UPDATE group_invitations SET status = 'accepted', responded_at = ? WHERE id = ?"
      ).run(now, inv.id)
      db.prepare(
        `INSERT OR IGNORE INTO group_memberships (id, user_id, group_id, role, created_at)
         VALUES (?, ?, ?, 'member', ?)`
      ).run(randomUUID(), inv.invitee_id, inv.group_id, now)
    })
    accept()
    res.status(200).json({ status: 'accepted', group_id: inv.group_id })
  }
)

// POST /invitations/:id/decline — decline; 204. 403 if not the caller's.
invitationsRouter.post(
  '/:id/decline',
  (req: Request<{ id: string }>, res: Response) => {
    const inv = getInvitation(req.params.id)
    if (!inv) {
      res.status(404).json({ error: 'Invitation not found' })
      return
    }
    if (inv.invitee_id !== req.userId) {
      res.status(403).json({ error: 'This invitation is not yours' })
      return
    }
    db.prepare(
      "UPDATE group_invitations SET status = 'declined', responded_at = ? WHERE id = ?"
    ).run(new Date().toISOString(), inv.id)
    res.status(204).end()
  }
)
