import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import request from 'supertest'

// Mock the shared LLM layer (no provider is called) and the RAG index (no
// embeddings / no vector search). `LlmError` is a real class so the route's
// `instanceof` check (→ calm 502) still works.
vi.mock('../ai/llm.js', () => {
  class LlmError extends Error {}
  return {
    LlmError,
    llm: { completeJSON: vi.fn(), complete: vi.fn(), embed: vi.fn() },
  }
})
vi.mock('../rag/index.js', () => ({ retrieve: vi.fn() }))

import { app } from '../app.js'
import { db } from '../db/index.js'
import { seed } from '../db/seed.js'
import { llm, LlmError } from '../ai/llm.js'
import { retrieve } from '../rag/index.js'

const completeJSON = vi.mocked(llm.completeJSON)
const mockRetrieve = vi.mocked(retrieve)

const EXCERPTS = [
  { section: 'Inclusion criteria', text: 'Adults aged 18–75.', score: 0.9 },
  { section: 'Exclusion criteria', text: 'Current pregnancy.', score: 0.5 },
]

describe('POST /ai/ask', () => {
  beforeAll(() => seed(db))
  beforeEach(() => {
    completeJSON.mockReset()
    mockRetrieve.mockReset()
  })

  it('returns a grounded answer scoped to the selected trial', async () => {
    mockRetrieve.mockResolvedValueOnce(EXCERPTS)
    completeJSON.mockResolvedValueOnce({
      answer: 'This trial does not list asthma as a criterion.',
      section: "Not found in this trial's text",
      note: '(model note — replaced by the canonical disclaimer)',
    })

    const res = await request(app)
      .post('/ai/ask')
      .send({ trial_id: 't-001', question: 'can I join with asthma' })

    expect(res.status).toBe(200)
    expect(res.body.answer).toContain('asthma')
    expect(res.body.citedSection).toBe("Not found in this trial's text")
    // The disclaimer is always our canonical text, never the model's.
    expect(res.body.note).toMatch(/informational only/i)
    expect(res.body.note).toMatch(/investigators/i)
    // Retrieval was scoped to the requested trial only.
    expect(mockRetrieve).toHaveBeenCalledWith(
      't-001',
      'can I join with asthma',
      4
    )
  })

  it('rejects an empty question with 400 (never calls the model)', async () => {
    const res = await request(app)
      .post('/ai/ask')
      .send({ trial_id: 't-001', question: '   ' })

    expect(res.status).toBe(400)
    expect(mockRetrieve).not.toHaveBeenCalled()
    expect(completeJSON).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown trial', async () => {
    const res = await request(app)
      .post('/ai/ask')
      .send({ trial_id: 'nope', question: 'anything' })

    expect(res.status).toBe(404)
    expect(mockRetrieve).not.toHaveBeenCalled()
  })

  it('answers safely (no model call) when the trial has no indexed text', async () => {
    mockRetrieve.mockResolvedValueOnce([])

    const res = await request(app)
      .post('/ai/ask')
      .send({ trial_id: 't-001', question: 'can I join with asthma' })

    expect(res.status).toBe(200)
    expect(res.body.citedSection).toBe("Not found in this trial's text")
    expect(res.body.note).toMatch(/informational only/i)
    expect(completeJSON).not.toHaveBeenCalled()
  })

  it('degrades to a calm 502 when the AI call ultimately fails', async () => {
    mockRetrieve.mockResolvedValueOnce(EXCERPTS)
    completeJSON.mockRejectedValueOnce(new LlmError('boom'))

    const res = await request(app)
      .post('/ai/ask')
      .send({ trial_id: 't-001', question: 'can I join with asthma' })

    expect(res.status).toBe(502)
    expect(res.body.error).toBeTruthy()
  })
})
