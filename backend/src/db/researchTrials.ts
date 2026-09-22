import { db as singleton, type DB } from './index.js'

// Query layer for the master's-thesis nanotechnology experiment. This is a
// frozen dataset (110 ClinicalTrials.gov trials, fetched 2026-09-21) kept
// entirely separate from the live CTIS-synced `trials` table, so the normal
// app sync never changes the experimental ground truth. See
// backend/src/research/ for the dictionary, classifier and seed script.

export interface ResearchTrial {
  nct_id: string
  title: string
  brief_summary: string
  conditions: string
  interventions: string
  ground_truth: 'TRUE' | 'FALSE'
  ground_truth_justification: string
}

export interface KeywordRunResult {
  nct_id: string
  keyword_result: 'TRUE' | 'FALSE'
  matched_terms: string[]
  run_at: string
}

export function listResearchTrials(db: DB = singleton): ResearchTrial[] {
  return db
    .prepare(
      'SELECT nct_id, title, brief_summary, conditions, interventions, ' +
        'ground_truth, ground_truth_justification FROM research_trials ' +
        'ORDER BY rowid'
    )
    .all() as ResearchTrial[]
}

export function upsertResearchTrial(
  trial: ResearchTrial,
  db: DB = singleton
): void {
  db.prepare(
    `INSERT INTO research_trials
       (nct_id, title, brief_summary, conditions, interventions,
        ground_truth, ground_truth_justification)
     VALUES (@nct_id, @title, @brief_summary, @conditions, @interventions,
        @ground_truth, @ground_truth_justification)
     ON CONFLICT(nct_id) DO UPDATE SET
       title=excluded.title, brief_summary=excluded.brief_summary,
       conditions=excluded.conditions, interventions=excluded.interventions,
       ground_truth=excluded.ground_truth,
       ground_truth_justification=excluded.ground_truth_justification`
  ).run(trial)
}

export function saveKeywordResults(
  results: KeywordRunResult[],
  db: DB = singleton
): void {
  const stmt = db.prepare(
    `INSERT INTO research_keyword_results (nct_id, keyword_result, matched_terms, run_at)
     VALUES (@nct_id, @keyword_result, @matched_terms, @run_at)
     ON CONFLICT(nct_id) DO UPDATE SET
       keyword_result=excluded.keyword_result,
       matched_terms=excluded.matched_terms,
       run_at=excluded.run_at`
  )
  const tx = db.transaction((rows: KeywordRunResult[]) => {
    for (const r of rows) {
      stmt.run({ ...r, matched_terms: JSON.stringify(r.matched_terms) })
    }
  })
  tx(results)
}

export function listKeywordResults(
  db: DB = singleton
): (KeywordRunResult & { matched_terms: string[] })[] {
  const rows = db
    .prepare(
      'SELECT nct_id, keyword_result, matched_terms, run_at FROM research_keyword_results'
    )
    .all() as { nct_id: string; keyword_result: string; matched_terms: string; run_at: string }[]
  return rows.map((r) => ({
    nct_id: r.nct_id,
    keyword_result: r.keyword_result as 'TRUE' | 'FALSE',
    matched_terms: JSON.parse(r.matched_terms) as string[],
    run_at: r.run_at,
  }))
}

export interface ConfusionMetrics {
  tp: number
  tn: number
  fp: number
  fn: number
  precision: number
  recall: number
  f1: number
  accuracy: number
}

/** Standard TP/TN/FP/FN + precision/recall/F1/accuracy against ground truth. */
export function computeMetrics(
  rows: { ground_truth: 'TRUE' | 'FALSE'; predicted: 'TRUE' | 'FALSE' }[]
): ConfusionMetrics {
  let tp = 0,
    tn = 0,
    fp = 0,
    fn = 0
  for (const r of rows) {
    if (r.ground_truth === 'TRUE' && r.predicted === 'TRUE') tp++
    else if (r.ground_truth === 'FALSE' && r.predicted === 'FALSE') tn++
    else if (r.ground_truth === 'FALSE' && r.predicted === 'TRUE') fp++
    else fn++
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0
  const f1 =
    precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : 0
  const total = tp + tn + fp + fn
  const accuracy = total > 0 ? (tp + tn) / total : 0
  return { tp, tn, fp, fn, precision, recall, f1, accuracy }
}
