import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { db } from '../db/index.js'
import { upsertResearchTrial, type ResearchTrial } from '../db/researchTrials.js'

// Loads the frozen thesis dataset (nanotechnology_dataset.json — 110 trials
// fetched from ClinicalTrials.gov on 2026-09-21, with manually-assigned,
// externally-verified ground truth) into the research_trials table.
//
// Run once (or whenever nanotechnology_dataset.json is intentionally
// updated — never mid-experiment): `npm run research:seed`

const datasetPath = join(
  dirname(fileURLToPath(import.meta.url)),
  'nanotechnology_dataset.json'
)

function main() {
  const raw = readFileSync(datasetPath, 'utf8')
  const trials = JSON.parse(raw) as ResearchTrial[]
  const tx = db.transaction((rows: ResearchTrial[]) => {
    for (const t of rows) upsertResearchTrial(t)
  })
  tx(trials)
  console.log(`Seeded ${trials.length} research trials (frozen ground truth).`)
}

main()
