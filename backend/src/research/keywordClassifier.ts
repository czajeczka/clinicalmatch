import { NANOTECH_KEYWORDS_BY_LENGTH } from './keywords.js'

// Method 1 of the thesis experiment: classical keyword search.
//
// A trial is classified TRUE if any term from the frozen NANOTECH_KEYWORDS
// dictionary appears in its input text (title + brief summary + conditions +
// interventions — the same field set given to every method, per the
// methodology). Matching is whole-word/whole-phrase (not a bare substring
// search), case-insensitive.

export interface KeywordClassification {
  result: 'TRUE' | 'FALSE'
  matchedTerms: string[]
}

/** Escape a string for safe use inside a RegExp. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Build the single input text used by every method in the experiment, from
 * the same fields for every trial: title, brief summary, conditions,
 * interventions.
 */
export function buildClassifierInput(trial: {
  title: string
  brief_summary: string
  conditions: string
  interventions: string
}): string {
  return [trial.title, trial.brief_summary, trial.conditions, trial.interventions]
    .filter(Boolean)
    .join(' ')
}

/**
 * Classify a piece of text by presence of any frozen nanotechnology keyword.
 * Returns TRUE with the list of matched terms, or FALSE with an empty list.
 */
export function classifyByKeywords(text: string): KeywordClassification {
  const lower = text.toLowerCase()
  const matched: string[] = []
  for (const kw of NANOTECH_KEYWORDS_BY_LENGTH) {
    const pattern = new RegExp(
      `(?<![a-z0-9])${escapeRegExp(kw)}(?![a-z0-9])`,
      'i'
    )
    if (pattern.test(lower)) matched.push(kw)
  }
  return {
    result: matched.length > 0 ? 'TRUE' : 'FALSE',
    matchedTerms: matched,
  }
}
