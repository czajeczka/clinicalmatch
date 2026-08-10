import type { ProtocolChunk } from '../types.js'

// A tiny in-memory cosine-similarity index behind a `VectorStore` interface, so
// it can be swapped for pgvector/LanceDB/Chroma later without touching callers.
// Retrieval is ALWAYS scoped to a single trial_id — chunks from other trials
// are never returned, so an answer can only ever be grounded in the selected
// trial's own text.

/** Cosine similarity of two equal-length vectors; 0 if either has zero norm. */
export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (na === 0 || nb === 0) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

export interface RetrievedChunk {
  section: string
  text: string
  score: number
}

export class VectorStore {
  private chunks: ProtocolChunk[] = []

  /** Replace the whole index (used at startup after loading from the DB). */
  load(chunks: ProtocolChunk[]): void {
    this.chunks = [...chunks]
  }

  /** Add chunks incrementally. */
  add(chunks: ProtocolChunk[]): void {
    this.chunks.push(...chunks)
  }

  get size(): number {
    return this.chunks.length
  }

  /**
   * Top-`k` chunks for ONE trial, ranked by cosine similarity to `query`.
   * Filters by `trialId` first so other trials' text can never leak in.
   */
  search(trialId: string, query: number[], k = 4): RetrievedChunk[] {
    return this.chunks
      .filter((c) => c.trial_id === trialId)
      .map((c) => ({
        section: c.section,
        text: c.text,
        score: cosineSimilarity(query, c.embedding),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
  }
}
