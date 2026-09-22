import { app } from './app.js'
import { config } from './config.js'
import { startScheduler } from './sync/scheduler.js'
import { startCtgovScheduler } from './sync/ctgovScheduler.js'

app.listen(config.PORT, () => {
  console.log(`ClinicalMatch API listening on http://localhost:${config.PORT}`)
})

// Background incremental-sync schedulers (no-op until a run sets
// next_run_at) — CTIS and ClinicalTrials.gov run on fully independent
// schedules/state, so one being paused or slow never affects the other.
if (config.NODE_ENV !== 'test') {
  startScheduler()
  startCtgovScheduler()
}
