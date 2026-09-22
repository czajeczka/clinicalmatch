import { db as singleton, type DB } from './index.js'

// Storage for Method 2 of the thesis experiment: cached embedding vectors
// (so re-running the classifier never re-pays for embeddings already
// computed) and the persisted nearest-centroid CV results.

export interface StoredEmbedding {
  nct_id: string
  model: string
  embedding: number[]
}

export function getStoredEmbeddings(
  db: DB = singleton
): Map<string, StoredEmbedding> {
  const rows = db
    .prepare('SELECT nct_id, model, embedding FROM research_trial_embeddings')
    .all() as { nct_id: string; model: string; embedding: string }[]
  const map = new Map<string, StoredEmbedding>()
  for (const r of rows) {
    map.set(r.nct_id, {
      nct_id: r.nct_id,
      model: r.model,
      embedding: JSON.parse(r.embedding) as number[],
    })
  }
  return map
}

export function saveEmbeddings(
  rows: StoredEmbedding[],
  db: DB = singleton
): void {
  const stmt = db.prepare(
    `INSERT INTO research_trial_embeddings (nct_id, model, embedding, created_at)
     VALUES (@nct_id, @model, @embedding, @created_at)
     ON CONFLICT(nct_id) DO UPDATE SET
       model = excluded.model, embedding = excluded.embedding,
       created_at = excluded.created_at`
  )
  const now = new Date().toISOString()
  const tx = db.transaction((items: StoredEmbedding[]) => {
    for (const r of items) {
      stmt.run({
        nct_id: r.nct_id,
        model: r.model,
        embedding: JSON.stringify(r.embedding),
        created_at: now,
      })
    }
  })
  tx(rows)
}

export interface EmbeddingRunResult {
  nct_id: string
  embedding_result: 'TRUE' | 'FALSE'
  fold: number
  similarity_true: number
  similarity_false: number
  run_at: string
}

export function saveEmbeddingResults(
  results: EmbeddingRunResult[],
  db: DB = singleton
): void {
  const stmt = db.prepare(
    `INSERT INTO research_embedding_results
       (nct_id, embedding_result, fold, similarity_true, similarity_false, run_at)
     VALUES (@nct_id, @embedding_result, @fold, @similarity_true, @similarity_false, @run_at)
     ON CONFLICT(nct_id) DO UPDATE SET
       embedding_result = excluded.embedding_result, fold = excluded.fold,
       similarity_true = excluded.similarity_true,
       similarity_false = excluded.similarity_false, run_at = excluded.run_at`
  )
  const tx = db.transaction((rows: EmbeddingRunResult[]) => {
    for (const r of rows) stmt.run(r)
  })
  tx(results)
}

export function listEmbeddingResults(
  db: DB = singleton
): EmbeddingRunResult[] {
  return db
    .prepare(
      'SELECT nct_id, embedding_result, fold, similarity_true, similarity_false, run_at FROM research_embedding_results'
    )
    .all() as EmbeddingRunResult[]
}
