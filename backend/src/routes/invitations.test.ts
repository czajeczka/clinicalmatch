import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import { app } from '../app.js'
import { db } from '../db/index.js'
import { seed } from '../db/seed.js'
import type { GroupInvitation, SupportGroup } from '../types.js'

const INVITER = 'inv-inviter'
const INVITEE = 'inv-invitee'
const OUTSIDER = 'inv-outsider'

async function memberCount(groupId: string): Promise<number> {
  const res = await request(app).get(`/groups/${groupId}`)
  return res.body.member_count as number
}

describe('group invitations flow', () => {
  beforeAll(async () => {
    seed(db)
    await request(app)
      .post('/users')
      .send({ id: INVITER, display_name: 'Inviter Ivy', interests: [] })
    await request(app)
      .post('/users')
      .send({ id: INVITEE, display_name: 'Invitee Iris', interests: [] })
    await request(app)
      .post('/memberships')
      .set('x-user-id', INVITER)
      .send({ group_id: 'g-bc' })
  })

  it('a member invites an existing user; the invitee sees it pending + enriched', async () => {
    const create = await request(app)
      .post('/groups/g-bc/invitations')
      .set('x-user-id', INVITER)
      .send({ invitee_id: INVITEE })
    expect(create.status).toBe(201)
    expect(create.body.status).toBe('pending')

    const inbox = await request(app)
      .get('/invitations')
      .set('x-user-id', INVITEE)
    expect(inbox.status).toBe(200)
    expect(inbox.body).toHaveLength(1)
    const inv = inbox.body[0] as GroupInvitation
    expect(inv.group_id).toBe('g-bc')
    expect(inv.group_name).toBe('Breast Cancer Together')
    expect(inv.inviter_name).toBe('Inviter Ivy')
  })

  it('re-inviting the same user is idempotent (200, no duplicate)', async () => {
    const again = await request(app)
      .post('/groups/g-bc/invitations')
      .set('x-user-id', INVITER)
      .send({ invitee_id: INVITEE })
    expect(again.status).toBe(200)
    const inbox = await request(app)
      .get('/invitations')
      .set('x-user-id', INVITEE)
    expect(inbox.body).toHaveLength(1)
  })

  it('guards: non-member 403, self-invite 400, unknown user 404, no identity 401', async () => {
    expect(
      (
        await request(app)
          .post('/groups/g-bc/invitations')
          .set('x-user-id', OUTSIDER)
          .send({ invitee_id: INVITEE })
      ).status
    ).toBe(403)
    expect(
      (
        await request(app)
          .post('/groups/g-bc/invitations')
          .set('x-user-id', INVITER)
          .send({ invitee_id: INVITER })
      ).status
    ).toBe(400)
    expect(
      (
        await request(app)
          .post('/groups/g-bc/invitations')
          .set('x-user-id', INVITER)
          .send({ invitee_id: 'ghost' })
      ).status
    ).toBe(404)
    expect((await request(app).get('/invitations')).status).toBe(401)
  })

  it('accepting joins the group and clears the pending invite', async () => {
    const before = await memberCount('g-bc')
    const inbox = await request(app)
      .get('/invitations')
      .set('x-user-id', INVITEE)
    const id = (inbox.body[0] as GroupInvitation).id

    const accept = await request(app)
      .post(`/invitations/${id}/accept`)
      .set('x-user-id', INVITEE)
    expect(accept.status).toBe(200)
    expect(accept.body.group_id).toBe('g-bc')

    const mem = await request(app).get('/memberships').set('x-user-id', INVITEE)
    expect(mem.body.map((g: SupportGroup) => g.id)).toContain('g-bc')
    expect(await memberCount('g-bc')).toBe(before + 1)
    expect(
      (await request(app).get('/invitations').set('x-user-id', INVITEE)).body
    ).toEqual([])
  })

  it("cannot act on someone else's invitation (403); unknown → 404", async () => {
    await request(app)
      .post('/users')
      .send({ id: OUTSIDER, display_name: 'Olga Outsider', interests: [] })
    const create = await request(app)
      .post('/groups/g-bc/invitations')
      .set('x-user-id', INVITER)
      .send({ invitee_id: OUTSIDER })
    const id = (create.body as GroupInvitation).id

    const wrong = await request(app)
      .post(`/invitations/${id}/accept`)
      .set('x-user-id', INVITEE)
    expect(wrong.status).toBe(403)
    const missing = await request(app)
      .post('/invitations/nope/decline')
      .set('x-user-id', INVITEE)
    expect(missing.status).toBe(404)
  })

  it('declining removes it from the pending inbox', async () => {
    const inbox = await request(app)
      .get('/invitations')
      .set('x-user-id', OUTSIDER)
    expect(inbox.body).toHaveLength(1)
    const id = (inbox.body[0] as GroupInvitation).id
    const decline = await request(app)
      .post(`/invitations/${id}/decline`)
      .set('x-user-id', OUTSIDER)
    expect(decline.status).toBe(204)
    expect(
      (await request(app).get('/invitations').set('x-user-id', OUTSIDER)).body
    ).toEqual([])
  })

  it('inviting a user who is already a member → 200 already_member', async () => {
    const res = await request(app)
      .post('/groups/g-bc/invitations')
      .set('x-user-id', INVITER)
      .send({ invitee_id: INVITEE })
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('already_member')
  })
})
