import { db as singleton, type DB } from './index.js'

// Persisted output of Method 3 (LLM zero-shot classification) against
// research_trials. A re-run overwrites the previous run's rows (one row per
// trial) — there is nothing to accumulate across runs.

export interface LlmRunResult {
  nct_id: string
  llm_result: 'TRUE' | 'FALSE'
  justification: string
  model: string
  run_at: string
}

export function saveLlmResults(
  results: LlmRunResult[],
  db: DB = singleton
): void {
  const stmt = db.prepare(
    `INSERT INTO research_llm_results
       (nct_id, llm_result, justification, model, run_at)
     VALUES (@nct_id, @llm_result, @justification, @model, @run_at)
     ON CONFLICT(nct_id) DO UPDATE SET
       llm_result=excluded.llm_result,
       justification=excluded.justification,
       model=excluded.model,
       run_at=excluded.run_at`
  )
  const tx = db.transaction((rows: LlmRunResult[]) => {
    for (const r of rows) stmt.run(r)
  })
  tx(results)
}

export function listLlmResults(db: DB = singleton): LlmRunResult[] {
  return db
    .prepare(
      'SELECT nct_id, llm_result, justification, model, run_at FROM research_llm_results'
    )
    .all() as LlmRunResult[]
}
