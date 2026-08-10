import { app } from './app.js'
import { config } from './config.js'
import { startScheduler } from './sync/scheduler.js'
import { buildRagIndex } from './rag/index.js'

app.listen(config.PORT, () => {
  console.log(`ClinicalMatch API listening on http://localhost:${config.PORT}`)
})

// Background incremental-sync scheduler (no-op until a run sets next_run_at).
if (config.NODE_ENV !== 'test') {
  startScheduler()
  // Build the RAG "Ask about this trial" index in the background so it never
  // blocks readiness. buildRagIndex never throws (logs and degrades).
  void buildRagIndex()
}
