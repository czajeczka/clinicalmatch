import { db } from '../db/index.js'
import { runCtgovImport } from './ctgovImporter.js'

// Minimal in-process scheduler for the ClinicalTrials.gov importer — a
// second, independent instance of the same pattern as scheduler.ts (CTIS).
// Every CHECK_MS it runs an incremental sync if one is due, not paused, and
// not already running, reading ctgov_sync_state instead of sync_state so the
// two sources' schedules never interfere with each other.
const CHECK_MS = 15 * 60 * 1000

export function startCtgovScheduler(): NodeJS.Timeout {
  const timer = setInterval(() => {
    try {
      const s = db
        .prepare('SELECT * FROM ctgov_sync_state WHERE id = 1')
        .get() as
        | { paused: number; running: number; next_run_at: string | null }
        | undefined
      if (!s || s.paused || s.running || !s.next_run_at) return
      if (Date.now() < new Date(s.next_run_at).getTime()) return
      console.log('[ctgov-sync] scheduler: incremental sync is due')
      void runCtgovImport({ mode: 'incremental' }).catch((e) =>
        console.error('[ctgov-sync] scheduled run failed', e)
      )
    } catch (e) {
      console.error('[ctgov-sync] scheduler tick failed', e)
    }
  }, CHECK_MS)
  timer.unref?.()
  return timer
}
