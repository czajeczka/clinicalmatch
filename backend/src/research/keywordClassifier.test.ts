import { describe, it, expect } from 'vitest'
import { classifyByKeywords, buildClassifierInput } from './keywordClassifier.js'

describe('classifyByKeywords', () => {
  it('matches a direct hit on "nanoparticles"', () => {
    const r = classifyByKeywords(
      'A study of gold nanoparticles for tumor imaging.'
    )
    expect(r.result).toBe('TRUE')
    expect(r.matchedTerms).toContain('gold nanoparticles')
  })

  it('matches the "LNP" abbreviation as a whole word', () => {
    const r = classifyByKeywords('mRNA encapsulated in an LNP for delivery.')
    expect(r.result).toBe('TRUE')
    expect(r.matchedTerms).toContain('lnp')
  })

  it('does not match "LNP" inside a longer token (word-boundary check)', () => {
    const r = classifyByKeywords('The gene is called ALNPX in this model.')
    expect(r.result).toBe('FALSE')
  })

  it('returns FALSE with no matches for unrelated text', () => {
    const r = classifyByKeywords(
      'A study of warfarin dosing in Hispanic and Latino patients.'
    )
    expect(r.result).toBe('FALSE')
    expect(r.matchedTerms).toEqual([])
  })

  it('deliberately does NOT match extracellular vesicles / exosomes', () => {
    // Per the frozen dictionary's documented scope: endogenous EVs are
    // excluded even when the source text calls them "nanoparticles" without
    // using one of the frozen terms verbatim in a matchable form elsewhere.
    const r = classifyByKeywords(
      'Extracellular vesicles (EVs) as biomarkers of disease progression.'
    )
    expect(r.result).toBe('FALSE')
  })

  it('buildClassifierInput concatenates the four shared fields', () => {
    const text = buildClassifierInput({
      title: 'Title with nanoparticle',
      brief_summary: 'summary',
      conditions: 'cond',
      interventions: 'interv',
    })
    expect(text).toContain('nanoparticle')
    expect(text).toContain('summary')
    expect(text).toContain('cond')
    expect(text).toContain('interv')
  })
})
