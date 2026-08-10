import { describe, it, expect, beforeAll, vi } from 'vitest'
import request from 'supertest'

// Mock the shared LLM layer so no provider is called. The matcher runs on
// `llm` (OpenAI); `LlmError` stays a real class so the route's instanceof check
// (→ calm 502) works.
vi.mock('../ai/llm.js', () => {
  class LlmError extends Error {}
  return {
    LlmError,
    llm: { completeJSON: vi.fn(), complete: vi.fn() },
  }
})

import { app } from '../app.js'
import { db } from '../db/index.js'
import { seed } from '../db/seed.js'
import { llm, LlmError } from '../ai/llm.js'

const completeJSON = vi.mocked(llm.completeJSON)

type Verdict = 'likely' | 'possibly' | 'unlikely'
function evalFor(trialId: string, verdict: Verdict, probability: number) {
  return {
    trialId,
    verdict,
    probability,
    headline: verdict === 'likely' ? 'Strong match' : 'Some details to confirm',
    matches: ['Diagnosed condition matches the study area.'],
    gaps: ['Confirm current treatment with the study team.'],
    explanation: 'The profile lines up with the main inclusion criteria.',
  }
}

const VALID_BODY = {
  age: 42,
  gender: 'female',
  diagnosedCondition: 'Breast cancer',
  currentTreatment: 'Chemotherapy',
}

describe('POST /ai/find-matching-trials', () => {
  beforeAll(() => seed(db)) // seeds t-001 … t-010 (one batch)

  it('ranks, clamps, filters (>=30) and returns the top matches with DB titles', async () => {
    completeJSON.mockResolvedValueOnce({
      evaluations: [
        evalFor('t-001', 'likely', 94), // stays 94
        evalFor('t-002', 'possibly', 60), // stays 60
        evalFor('t-003', 'unlikely', 10), // < 30 → filtered out
        evalFor('t-004', 'likely', 20), // out-of-band → clamped up to 80
        evalFor('t-005', 'possibly', 45), // stays 45
        evalFor('t-006', 'possibly', 40), // stays 40
        evalFor('ghost-id', 'likely', 99), // hallucinated id → dropped
      ],
    })

    const res = await request(app)
      .post('/ai/find-matching-trials')
      .send(VALID_BODY)

    expect(res.status).toBe(200)
    // Only 10 seeded trials → exactly one batch → one OpenAI request.
    expect(completeJSON).toHaveBeenCalledTimes(1)

    const matches = res.body.matches as Array<{
      trialId: string
      title: string
      probability: number
    }>
    // Sorted desc by probability, top 5, band-clamped, hallucination + <30 gone.
    expect(matches.map((m) => m.trialId)).toEqual([
      't-001',
      't-004',
      't-002',
      't-005',
      't-006',
    ])
    expect(matches.map((m) => m.probability)).toEqual([94, 80, 60, 45, 40])
    // Summary gives useful feedback about the best match.
    expect(res.body.summary).toMatch(/candidate for 5 trials/i)
    expect(res.body.summary).toContain('94%')
    expect(
      matches.every((m) => typeof m.title === 'string' && m.title.length > 0)
    ).toBe(true)
    expect(matches.some((m) => m.trialId === 'ghost-id')).toBe(false)
    expect(matches.some((m) => m.trialId === 't-003')).toBe(false)
    // Shape check on the first match.
    expect(res.body.matches[0]).toMatchObject({
      verdict: 'likely',
      headline: expect.any(String),
      explanation: expect.any(String),
      matches: expect.any(Array),
      gaps: expect.any(Array),
    })
  })

  it('returns an empty list when nothing clears the 30% threshold', async () => {
    completeJSON.mockResolvedValueOnce({
      evaluations: [
        evalFor('t-001', 'unlikely', 15),
        evalFor('t-002', 'unlikely', 5),
      ],
    })
    const res = await request(app)
      .post('/ai/find-matching-trials')
      .send(VALID_BODY)
    expect(res.status).toBe(200)
    expect(res.body.matches).toEqual([])
    // Does NOT just say "no" — explains why, with the closest near-miss.
    expect(res.body.summary).toMatch(/no strong matches/i)
    expect(res.body.summary).toMatch(/threshold/i)
  })

  it('rejects a body missing required fields with 400', async () => {
    const res = await request(app)
      .post('/ai/find-matching-trials')
      .send({ age: 42 }) // no gender / diagnosedCondition
    expect(res.status).toBe(400)
    expect(res.body.error).toBeTruthy()
  })

  it('rejects an out-of-range age with 400', async () => {
    const res = await request(app)
      .post('/ai/find-matching-trials')
      .send({ ...VALID_BODY, age: 200 })
    expect(res.status).toBe(400)
  })

  it('returns a calm 502 when the LLM ultimately fails', async () => {
    completeJSON.mockRejectedValueOnce(new LlmError('assistant down'))
    const res = await request(app)
      .post('/ai/find-matching-trials')
      .send(VALID_BODY)
    expect(res.status).toBe(502)
    expect(res.body.error).toMatch(/try again/i)
  })
})
