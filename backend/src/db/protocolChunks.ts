import { db as singleton, type DB } from './index.js'
import type { ProtocolChunk } from '../types.js'

// Persistence for the RAG "Ask about this trial" index. Embeddings are stored
// as JSON text (a number[]); the in-memory vector store loads them at startup
// (see src/rag/index.ts) so a restart never re-embeds already-indexed trials.

/** A chunk to persist (its embedding already computed). */
export interface ChunkInput {
  section: string
  text: string
  embedding: number[]
}

/** Trial ids that already have at least one chunk (so the indexer can skip
 *  re-embedding them). */
export function getChunkedTrialIds(db: DB = singleton): Set<string> {
  const rows = db
    .prepare('SELECT DISTINCT trial_id FROM protocol_chunks')
    .all() as { trial_id: string }[]
  return new Set(rows.map((r) => r.trial_id))
}

/** Replace all chunks for one trial in a single transaction (delete + insert),
 *  so a partially-embedded trial never lingers. */
export function replaceChunksForTrial(
  trialId: string,
  chunks: ChunkInput[],
  db: DB = singleton
): void {
  const del = db.prepare('DELETE FROM protocol_chunks WHERE trial_id = ?')
  const ins = db.prepare(
    'INSERT INTO protocol_chunks (id, trial_id, section, text, embedding) ' +
      'VALUES (@id, @trial_id, @section, @text, @embedding)'
  )
  const tx = db.transaction((rows: ChunkInput[]) => {
    del.run(trialId)
    rows.forEach((c, i) => {
      ins.run({
        id: `${trialId}#${i}`,
        trial_id: trialId,
        section: c.section,
        text: c.text,
        embedding: JSON.stringify(c.embedding),
      })
    })
  })
  tx(chunks)
}

/** Every stored chunk with its embedding parsed back to a number[]. Loaded into
 *  the in-memory vector store at startup. */
export function getAllChunks(db: DB = singleton): ProtocolChunk[] {
  const rows = db
    .prepare(
      'SELECT id, trial_id, section, text, embedding FROM protocol_chunks'
    )
    .all() as {
    id: string
    trial_id: string
    section: string
    text: string
    embedding: string
  }[]
  return rows.map((r) => ({
    id: r.id,
    trial_id: r.trial_id,
    section: r.section,
    text: r.text,
    embedding: JSON.parse(r.embedding) as number[],
  }))
}

/** Total number of indexed chunks (logged at startup). */
export function countChunks(db: DB = singleton): number {
  return (
    db.prepare('SELECT COUNT(*) AS c FROM protocol_chunks').get() as {
      c: number
    }
  ).c
}
