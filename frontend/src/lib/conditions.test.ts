import { describe, it, expect } from 'vitest'
import { CONDITIONS, searchConditions, isKnownCondition } from './conditions'

describe('condition vocabulary', () => {
  it('is a large, de-duplicated set (far beyond the five featured diseases)', () => {
    expect(CONDITIONS.length).toBeGreaterThan(200)
    expect(new Set(CONDITIONS).size).toBe(CONDITIONS.length)
  })

  it('finds common conditions by name', () => {
    for (const q of [
      'lung cancer',
      "parkinson's disease",
      "alzheimer's disease",
      'asthma',
      'psoriasis',
    ]) {
      const top = searchConditions(q)[0]
      expect(top?.value.toLowerCase()).toContain(q.split(' ')[0])
    }
  })

  it('ignores queries shorter than two characters', () => {
    expect(searchConditions('a')).toEqual([])
    expect(searchConditions(' ')).toEqual([])
  })

  it('ranks exact and prefix matches ahead of mid-word matches', () => {
    const results = searchConditions('lupus').map((m) => m.value)
    expect(results[0]).toBe('Lupus')
  })

  it('reports the matched range for highlighting', () => {
    const [m] = searchConditions('cancer')
    expect(m.matchStart).toBeGreaterThanOrEqual(0)
    expect(
      m.value.slice(m.matchStart, m.matchStart + m.matchLength).toLowerCase()
    ).toBe('cancer')
  })

  it('recognises known conditions case-insensitively', () => {
    expect(isKnownCondition('asthma')).toBe(true)
    expect(isKnownCondition('Breast Cancer')).toBe(true)
    expect(isKnownCondition('a totally made up condition')).toBe(false)
  })
})
