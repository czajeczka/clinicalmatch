import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import { app } from '../app.js'
import { db } from '../db/index.js'
import { seed } from '../db/seed.js'
import type { GroupMessage } from '../types.js'

const MEMBER = 'chat-member-1'
const OUTSIDER = 'chat-outsider-1'

describe('group chat (messages) endpoints', () => {
  beforeAll(async () => {
    seed(db)
    // Join a group that has seeded chat history.
    await request(app)
      .post('/memberships')
      .set('x-user-id', MEMBER)
      .send({ group_id: 'g-t2d' })
  })

  it('a member reads the seeded chat, chronological (oldest first)', async () => {
    const res = await request(app)
      .get('/groups/g-t2d/messages')
      .set('x-user-id', MEMBER)
    expect(res.status).toBe(200)
    expect(res.body.length).toBeGreaterThanOrEqual(3)
    const times = res.body.map((m: GroupMessage) => m.created_at)
    expect([...times].sort()).toEqual(times)
    expect(res.body[0]).toHaveProperty('author_name')
  })

  it('gates the chat: 401 without identity, 403 for non-members', async () => {
    expect((await request(app).get('/groups/g-t2d/messages')).status).toBe(401)

    const readForbidden = await request(app)
      .get('/groups/g-t2d/messages')
      .set('x-user-id', OUTSIDER)
    expect(readForbidden.status).toBe(403)

    const postForbidden = await request(app)
      .post('/groups/g-t2d/messages')
      .set('x-user-id', OUTSIDER)
      .send({ content: 'hi' })
    expect(postForbidden.status).toBe(403)
  })

  it('a member posts a message; it appears last (newest)', async () => {
    const post = await request(app)
      .post('/groups/g-t2d/messages')
      .set('x-user-id', MEMBER)
      .send({ content: 'Hello from the test' })
    expect(post.status).toBe(201)
    expect(post.body.content).toBe('Hello from the test')
    expect(post.body.author_id).toBe(MEMBER)

    const list = await request(app)
      .get('/groups/g-t2d/messages')
      .set('x-user-id', MEMBER)
    expect(list.body[list.body.length - 1].content).toBe('Hello from the test')
  })

  it('a group with no messages returns [] for a member (empty state)', async () => {
    await request(app)
      .post('/memberships')
      .set('x-user-id', MEMBER)
      .send({ group_id: 'g-ra' })
    const res = await request(app)
      .get('/groups/g-ra/messages')
      .set('x-user-id', MEMBER)
    expect(res.status).toBe(200)
    expect(res.body).toEqual([])
  })

  it('unknown group → 404, empty content → 400', async () => {
    expect(
      (await request(app).get('/groups/nope/messages').set('x-user-id', MEMBER))
        .status
    ).toBe(404)
    expect(
      (
        await request(app)
          .post('/groups/g-t2d/messages')
          .set('x-user-id', MEMBER)
          .send({ content: '   ' })
      ).status
    ).toBe(400)
  })
})
