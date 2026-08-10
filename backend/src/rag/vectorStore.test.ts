import { describe, it, expect } from 'vitest'
import { VectorStore, cosineSimilarity } from './vectorStore.js'
import type { ProtocolChunk } from '../types.js'

function chunk(
  id: string,
  trial_id: string,
  section: string,
  embedding: number[]
): ProtocolChunk {
  return {
    id,
    trial_id,
    section,
    text: `${section} for ${trial_id}`,
    embedding,
  }
}

describe('cosineSimilarity', () => {
  it('is 1 for identical direction and 0 for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [2, 0])).toBeCloseTo(1)
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0)
  })

  it('returns 0 when either vector has zero norm (never divides by zero)', () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0)
  })
})

describe('VectorStore.search', () => {
  const store = new VectorStore()
  store.load([
    chunk('a#0', 't-a', 'Inclusion criteria', [1, 0, 0]),
    chunk('a#1', 't-a', 'Exclusion criteria', [0, 1, 0]),
    chunk('a#2', 't-a', 'Description', [0.5, 0.5, 0]),
    // A DIFFERENT trial whose vector is a perfect match for the query — it must
    // never be returned when we search trial t-a.
    chunk('b#0', 't-b', 'Inclusion criteria', [1, 0, 0]),
  ])

  it('only returns chunks from the requested trial (never mixes trials)', () => {
    const hits = store.search('t-a', [1, 0, 0], 10)
    expect(hits.length).toBe(3)
    expect(hits.every((h) => h.text.includes('t-a'))).toBe(true)
  })

  it('ranks by cosine similarity, best first, capped at k', () => {
    const hits = store.search('t-a', [1, 0, 0], 2)
    expect(hits.length).toBe(2)
    expect(hits[0].section).toBe('Inclusion criteria') // exact match, score 1
    expect(hits[0].score).toBeGreaterThan(hits[1].score)
  })

  it('returns nothing for an unknown trial', () => {
    expect(store.search('t-missing', [1, 0, 0], 4)).toEqual([])
  })
})
