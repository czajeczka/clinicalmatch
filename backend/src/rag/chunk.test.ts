import { describe, it, expect } from 'vitest'
import { chunkTrial } from './chunk.js'
import type { Trial } from '../types.js'

function trial(overrides: Partial<Trial>): Trial {
  return {
    id: 't-1',
    title: 'Test trial',
    disease: 'Type 2 Diabetes',
    phase: 'Phase 2',
    city: 'Berlin',
    country: 'Germany',
    status: 'recruiting',
    short_description: 'Short.',
    full_description: 'A study of a new therapy.',
    inclusion_criteria: ['Adults aged 18–65', 'Confirmed diagnosis'],
    exclusion_criteria: ['Pregnancy'],
    centers: [],
    contact_name: '',
    contact_email: '',
    contact_phone: '',
    ...overrides,
  } as Trial
}

describe('chunkTrial', () => {
  it('makes one chunk per criterion plus a description chunk', () => {
    const chunks = chunkTrial(trial({}))
    expect(chunks).toEqual([
      { section: 'Description', text: 'A study of a new therapy.' },
      { section: 'Inclusion criteria', text: 'Adults aged 18–65' },
      { section: 'Inclusion criteria', text: 'Confirmed diagnosis' },
      { section: 'Exclusion criteria', text: 'Pregnancy' },
    ])
  })

  it('falls back to short_description when full_description is empty', () => {
    const chunks = chunkTrial(trial({ full_description: '' }))
    expect(chunks[0]).toEqual({ section: 'Description', text: 'Short.' })
  })

  it('skips blank criteria and empty text', () => {
    const chunks = chunkTrial(
      trial({
        full_description: '',
        short_description: '',
        inclusion_criteria: ['  ', 'Real one'],
        exclusion_criteria: [],
      })
    )
    expect(chunks).toEqual([
      { section: 'Inclusion criteria', text: 'Real one' },
    ])
  })

  it('windows a very long description into multiple chunks', () => {
    const long = 'word '.repeat(400).trim() // ~2000 chars
    const chunks = chunkTrial(
      trial({
        full_description: long,
        inclusion_criteria: [],
        exclusion_criteria: [],
      })
    )
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((c) => c.section === 'Description')).toBe(true)
    expect(chunks.every((c) => c.text.length <= 800)).toBe(true)
  })
})
