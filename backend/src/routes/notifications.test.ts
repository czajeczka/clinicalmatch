import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import { app } from '../app.js'
import { db } from '../db/index.js'
import { seed } from '../db/seed.js'
import type { AppNotification } from '../types.js'

const ADMIN = 'u-admin'

describe('notifications endpoints', () => {
  beforeAll(() => seed(db))

  it('GET /notifications returns the seeded records newest-first', async () => {
    const res = await request(app).get('/notifications')
    expect(res.status).toBe(200)
    expect(res.body.length).toBeGreaterThanOrEqual(2)
    // n-001 (2026-07-13) is newer than n-002 (2026-07-12)
    const ids = res.body.map((n: AppNotification) => n.id)
    expect(ids.indexOf('n-001')).toBeLessThan(ids.indexOf('n-002'))
    expect(typeof res.body[0].read).toBe('boolean')
  })

  it('admin POST /notifications creates a record that then appears in the list', async () => {
    const create = await request(app)
      .post('/notifications')
      .set('x-user-id', ADMIN)
      .send({
        title: 'New trial',
        body: 'A trial you may like',
        trial_id: 't-002',
      })
    expect(create.status).toBe(201)
    expect(create.body.id).toBeTruthy()
    expect(create.body.read).toBe(false)
    expect(create.body.trial_id).toBe('t-002')

    const list = await request(app).get('/notifications')
    const ids = list.body.map((n: AppNotification) => n.id)
    expect(ids).toContain(create.body.id)
    // newly created is newest → first
    expect(ids[0]).toBe(create.body.id)
  })

  it('rejects a non-admin POST with 403 and a missing identity with 401', async () => {
    const noAuth = await request(app)
      .post('/notifications')
      .send({ title: 'x', body: 'y' })
    expect(noAuth.status).toBe(401)

    const forbidden = await request(app)
      .post('/notifications')
      .set('x-user-id', 'user-nobody')
      .send({ title: 'x', body: 'y' })
    expect(forbidden.status).toBe(403)
  })

  it('rejects an invalid body with 400 (admin)', async () => {
    const res = await request(app)
      .post('/notifications')
      .set('x-user-id', ADMIN)
      .send({ title: '' })
    expect(res.status).toBe(400)
  })

  it('user-scoped notifications: recorded per user, kept out of the global feed, idempotent per trial', async () => {
    // The recommendation workflow records "trial t-003 emailed to u-reco".
    const first = await request(app)
      .post('/notifications')
      .set('x-user-id', ADMIN)
      .send({
        title: 'A trial matched for you',
        body: 'Personalized recommendation',
        trial_id: 't-003',
        user_id: 'u-reco',
      })
    expect(first.status).toBe(201)
    expect(first.body.user_id).toBe('u-reco')
    expect(first.body.trial_id).toBe('t-003')

    // Re-sending the same trial to the same user is idempotent (skip-already-sent
    // safety net): returns 200 with the SAME record, never a duplicate.
    const again = await request(app)
      .post('/notifications')
      .set('x-user-id', ADMIN)
      .send({
        title: 'A trial matched for you',
        body: 'Personalized recommendation',
        trial_id: 't-003',
        user_id: 'u-reco',
      })
    expect(again.status).toBe(200)
    expect(again.body.id).toBe(first.body.id)

    // The workflow reads a user's history to skip already-sent trials.
    const history = await request(app).get('/notifications?user_id=u-reco')
    expect(history.status).toBe(200)
    const historyIds = history.body.map((n: AppNotification) => n.id)
    expect(historyIds).toEqual([first.body.id]) // exactly one, no duplicate
    expect(history.body.map((n: AppNotification) => n.trial_id)).toContain(
      't-003'
    )

    // Per-user records must NOT leak into the global announcement feed.
    const global = await request(app).get('/notifications')
    const globalIds = global.body.map((n: AppNotification) => n.id)
    expect(globalIds).not.toContain(first.body.id)
    expect(
      global.body.every((n: AppNotification) => n.user_id === undefined)
    ).toBe(true)
  })

  it('PATCH /notifications/:id marks read; 404 for unknown', async () => {
    const patched = await request(app)
      .patch('/notifications/n-001')
      .send({ read: true })
    expect(patched.status).toBe(200)
    expect(patched.body.read).toBe(true)

    const missing = await request(app)
      .patch('/notifications/nope')
      .send({ read: true })
    expect(missing.status).toBe(404)
  })
})
