import type { Trial } from '../types.js'

// Pure chunking for the RAG "Ask about this trial" index. A trial is split into
// small, self-contained pieces of its OWN text — the description plus each
// inclusion/exclusion criterion as its own chunk. Per-criterion granularity is
// deliberate: it lets retrieval surface the exact criterion a question is about
// (and, just as importantly, return NOTHING relevant when a topic — e.g.
// "asthma" — simply isn't in the trial's text, so the model can say so instead
// of guessing).

export interface TrialChunk {
  section: string
  text: string
}

// Long descriptions are windowed so one chunk stays embeddable and focused.
const MAX_CHARS = 800

/** Split a long block into ~MAX_CHARS windows on sentence/space boundaries. */
function windowText(text: string): string[] {
  const clean = text.trim()
  if (clean.length <= MAX_CHARS) return [clean]
  const out: string[] = []
  let rest = clean
  while (rest.length > MAX_CHARS) {
    // Prefer to break at the last sentence end or space before the limit.
    const slice = rest.slice(0, MAX_CHARS)
    const cut = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf(' '))
    const at = cut > MAX_CHARS * 0.5 ? cut + 1 : MAX_CHARS
    out.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) out.push(rest)
  return out
}

/**
 * Chunk one trial's text into embeddable pieces. Only the trial's own
 * description and criteria are used — never any external knowledge.
 */
export function chunkTrial(trial: Trial): TrialChunk[] {
  const chunks: TrialChunk[] = []

  const description = (
    trial.full_description ||
    trial.short_description ||
    ''
  ).trim()
  if (description) {
    for (const w of windowText(description)) {
      chunks.push({ section: 'Description', text: w })
    }
  }

  for (const c of trial.inclusion_criteria) {
    const text = c.trim()
    if (text) chunks.push({ section: 'Inclusion criteria', text })
  }
  for (const c of trial.exclusion_criteria) {
    const text = c.trim()
    if (text) chunks.push({ section: 'Exclusion criteria', text })
  }

  return chunks
}
