import { Router, type Request, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { db } from '../db/index.js'
import { rowToNotification } from '../db/serialise.js'
import { validateBody } from '../lib/validation.js'
import { requireAdmin } from '../middleware/identity.js'
import type { AppNotification } from '../types.js'

const createSchema = z.object({
  title: z.string().trim().min(1),
  body: z.string().trim().min(1),
  trial_id: z.string().optional(),
  // When set, this notification is scoped to one user — a per-user
  // recommendation/delivery record rather than a global announcement. The
  // recommendation workflow writes one per emailed trial.
  user_id: z.string().trim().min(1).optional(),
})

const patchSchema = z.object({ read: z.boolean() })

export const notificationsRouter = Router()

// GET /notifications — newest first.
//   • no query        → the global announcement feed (user_id IS NULL), matching
//                        the frontend's getNotifications().
//   • ?user_id=<id>    → that user's recommendation history. The recommendation
//                        workflow reads this to skip trials already sent (each
//                        row carries the trial_id that was recommended).
notificationsRouter.get('/', (req: Request, res: Response) => {
  const userId = req.query.user_id
  if (userId !== undefined) {
    if (typeof userId !== 'string' || !userId.trim()) {
      res.status(400).json({ error: 'Invalid user_id' })
      return
    }
    const rows = db
      .prepare(
        'SELECT * FROM notifications WHERE user_id = ? ' +
          'ORDER BY created_at DESC, rowid DESC'
      )
      .all(userId.trim())
    res.json(rows.map((r) => rowToNotification(r as never)))
    return
  }
  const rows = db
    .prepare(
      'SELECT * FROM notifications WHERE user_id IS NULL ' +
        'ORDER BY created_at DESC, rowid DESC'
    )
    .all()
  res.json(rows.map((r) => rowToNotification(r as never)))
})

// POST /notifications — create a record (ADMIN only). Two shapes:
//   • { title, body, trial_id? }            → a global announcement.
//   • { title, body, trial_id, user_id }    → a per-user recommendation/delivery
//                                              record (step 7 of the workflow).
// The recommendation n8n workflow authenticates with the admin identity and
// POSTs one per emailed trial. When both user_id and trial_id are present the
// write is IDEMPOTENT: if that trial was already recorded as sent to that user,
// the existing record is returned with 200 (a backend safety net for "skip
// already sent", enforced by a UNIQUE(user_id, trial_id) index) so a re-run can
// never double-send.
notificationsRouter.post(
  '/',
  requireAdmin,
  validateBody(createSchema),
  (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof createSchema>

    if (body.user_id && body.trial_id) {
      const existing = db
        .prepare(
          'SELECT * FROM notifications WHERE user_id = ? AND trial_id = ?'
        )
        .get(body.user_id, body.trial_id)
      if (existing) {
        res.status(200).json(rowToNotification(existing as never))
        return
      }
    }

    const notification: AppNotification = {
      id: randomUUID(),
      title: body.title,
      body: body.body,
      trial_id: body.trial_id,
      user_id: body.user_id,
      created_at: new Date().toISOString(),
      read: false,
    }
    db.prepare(
      `INSERT INTO notifications (id, title, body, trial_id, user_id, created_at, read)
       VALUES (@id, @title, @body, @trial_id, @user_id, @created_at, @read)`
    ).run({
      ...notification,
      trial_id: notification.trial_id ?? null,
      user_id: notification.user_id ?? null,
      read: 0,
    })
    res.status(201).json(notification)
  }
)

// PATCH /notifications/:id — mark read/unread.
notificationsRouter.patch(
  '/:id',
  validateBody(patchSchema),
  (req: Request<{ id: string }>, res: Response) => {
    const row = db
      .prepare('SELECT * FROM notifications WHERE id = ?')
      .get(req.params.id)
    if (!row) {
      res.status(404).json({ error: 'Notification not found' })
      return
    }
    const { read } = req.body as z.infer<typeof patchSchema>
    db.prepare('UPDATE notifications SET read = ? WHERE id = ?').run(
      read ? 1 : 0,
      req.params.id
    )
    res.json({ ...rowToNotification(row as never), read })
  }
)

// DELETE /notifications/:id — remove an announcement (ADMIN only).
notificationsRouter.delete(
  '/:id',
  requireAdmin,
  (req: Request<{ id: string }>, res: Response) => {
    const row = db
      .prepare('SELECT 1 FROM notifications WHERE id = ?')
      .get(req.params.id)
    if (!row) {
      res.status(404).json({ error: 'Notification not found' })
      return
    }
    db.prepare('DELETE FROM notifications WHERE id = ?').run(req.params.id)
    res.status(204).end()
  }
)
