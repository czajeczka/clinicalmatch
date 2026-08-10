import { describe, it, expect, vi } from 'vitest'

// askTrial now delegates to the real backend (POST /ai/ask); stub the client.
vi.mock('@/lib/apiClient', () => ({
  apiClient: {
    post: vi
      .fn()
      .mockResolvedValue({ answer: 'a', citedSection: 's', note: 'n' }),
  },
}))

import { filterTrials, api } from './mockApi'
import { apiClient } from '@/lib/apiClient'
import { MOCK_TRIALS } from './data'

describe('filterTrials', () => {
  it('returns everything with no query and "all"', () => {
    expect(filterTrials(MOCK_TRIALS, '', 'all')).toHaveLength(
      MOCK_TRIALS.length
    )
  })

  it('filters by disease', () => {
    const out = filterTrials(MOCK_TRIALS, '', 'Multiple Sclerosis')
    expect(out.length).toBeGreaterThan(0)
    expect(out.every((t) => t.disease === 'Multiple Sclerosis')).toBe(true)
  })

  it('matches free text against title, description and city', () => {
    expect(filterTrials(MOCK_TRIALS, 'warsaw', 'all')).toHaveLength(1)
    expect(filterTrials(MOCK_TRIALS, 'zzzznope', 'all')).toHaveLength(0)
  })

  it('is case-insensitive and trims', () => {
    expect(filterTrials(MOCK_TRIALS, '  BERLIN ', 'all')).toHaveLength(1)
  })
})

describe('askTrial (grounded Q&A → real backend)', () => {
  // The grounded "Ask about this trial" feature is no longer mocked here: it
  // posts the trial id + question to the backend RAG endpoint, which grounds
  // the answer in that trial's own text.
  it('delegates to POST /ai/ask with the trial id and question', async () => {
    const answer = await api.askTrial('t-001', 'can I join with asthma')
    expect(apiClient.post).toHaveBeenCalledWith('/ai/ask', {
      trial_id: 't-001',
      question: 'can I join with asthma',
    })
    expect(answer).toEqual({ answer: 'a', citedSection: 's', note: 'n' })
  })
})
