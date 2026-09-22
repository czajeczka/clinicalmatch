import { db as singleton, type DB } from '../db/index.js'
import { config } from '../config.js'
import type { TrialStatus } from '../types.js'
import {
  createCtgovClient,
  type CtgovClient,
  type CtgovStudy,
} from './ctgovClient.js'
import { mapCtgovTrial, parseCtgovAgeRange } from './ctgovMapper.js'
import {
  DISEASE_AREAS,
  resolveAreas,
  queryFor,
  type DiseaseArea,
} from './diseaseAreas.js'
import { upsertSponsor } from '../db/trials.js'
import { resolveStatuses } from './importer.js'

// Backend-only ClinicalTrials.gov importer — the second live trial-data
// source, alongside sync/importer.ts (CTIS). Mirrors that module's design
// (streams per page, a bad fetch never wipes good data, incremental upserts
// persist as it goes, one sync_logs row per run) but is simpler in two ways:
// ClinicalTrials.gov's search endpoint already returns each study's full
// detail (no separate retrieve-by-id step), and its API filters by
// overallStatus server-side, so there is no client-side status-fetch waste.
// Runs entirely independently of the CTIS importer: own scheduler state
// (ctgov_sync_state), own sync_logs/trial_sync_meta rows tagged
// source = 'ctgov'. Both write into the same shared `trials` table — NCT ids
// (e.g. "NCT01234567") and CTIS ctNumbers never collide in format.

const CTGOV_STATUS_MAP: Record<TrialStatus, string[]> = {
  recruiting: ['RECRUITING', 'ENROLLING_BY_INVITATION'],
  'not yet recruiting': ['NOT_YET_RECRUITING', 'ACTIVE_NOT_RECRUITING'],
  completed: ['COMPLETED'],
  closed: ['SUSPENDED', 'TERMINATED', 'WITHDRAWN'],
}

export type SyncMode = 'full' | 'incremental'

export interface CtgovImportResult {
  mode: SyncMode
  status: 'success' | 'partial' | 'error'
  seen: number
  imported: number
  updated: number
  skipped: number
  failed: number
  removed: number
  durationMs: number
  message: string
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
function log(...args: unknown[]): void {
  console.log('[ctgov-sync]', ...args)
}

function resolveCountries(raw: string | string[] | undefined): string[] {
  return (Array.isArray(raw) ? raw : (raw ?? '').split(','))
    .map((s) => s.trim())
    .filter(Boolean)
}

const upsertTrial = (db: DB) =>
  db.prepare(`
  INSERT INTO trials (id, title, disease, phase, city, country, status,
    short_description, full_description, inclusion_criteria, exclusion_criteria,
    centers, contact_name, contact_email, contact_phone, sponsor_id,
    therapeutic_area, medical_condition, intervention, age_range, age_min,
    age_max, gender, source_id, source_url)
  VALUES (@id, @title, @disease, @phase, @city, @country, @status,
    @short_description, @full_description, @inclusion_criteria,
    @exclusion_criteria, @centers, @contact_name, @contact_email, @contact_phone,
    @sponsor_id, @therapeutic_area, @medical_condition, @intervention,
    @age_range, @age_min, @age_max, @gender, @source_id, @source_url)
  ON CONFLICT(id) DO UPDATE SET
    title=excluded.title, disease=excluded.disease, phase=excluded.phase,
    city=excluded.city, country=excluded.country, status=excluded.status,
    short_description=excluded.short_description,
    full_description=excluded.full_description,
    inclusion_criteria=excluded.inclusion_criteria,
    exclusion_criteria=excluded.exclusion_criteria, centers=excluded.centers,
    contact_name=excluded.contact_name, contact_email=excluded.contact_email,
    contact_phone=excluded.contact_phone, sponsor_id=excluded.sponsor_id,
    therapeutic_area=excluded.therapeutic_area,
    medical_condition=excluded.medical_condition,
    intervention=excluded.intervention, age_range=excluded.age_range,
    age_min=excluded.age_min, age_max=excluded.age_max, gender=excluded.gender,
    source_id=excluded.source_id, source_url=excluded.source_url
`)

interface Prepared {
  upsert: ReturnType<DB['prepare']>
  exists: ReturnType<DB['prepare']>
  metaGet: ReturnType<DB['prepare']>
  metaUpsert: ReturnType<DB['prepare']>
  delCountries: ReturnType<DB['prepare']>
  insCountry: ReturnType<DB['prepare']>
}
function prepare(db: DB): Prepared {
  return {
    upsert: upsertTrial(db),
    exists: db.prepare('SELECT 1 FROM trials WHERE id = ?'),
    // Reuses trial_sync_meta.ctis_last_updated as a generic "source last
    // updated" timestamp for incremental diffing — the column name predates
    // this second source, but its purpose (diff against the registry's own
    // last-modified stamp) is identical for both.
    metaGet: db.prepare(
      'SELECT ctis_last_updated AS lu FROM trial_sync_meta WHERE trial_id = ?'
    ),
    metaUpsert: db.prepare(
      `INSERT INTO trial_sync_meta (trial_id, source, ctis_last_updated, imported_at)
       VALUES (@trial_id, 'ctgov', @lu, @now)
       ON CONFLICT(trial_id) DO UPDATE SET
         source = 'ctgov',
         ctis_last_updated = excluded.ctis_last_updated,
         imported_at = excluded.imported_at`
    ),
    delCountries: db.prepare('DELETE FROM trial_countries WHERE trial_id = ?'),
    insCountry: db.prepare(
      'INSERT OR IGNORE INTO trial_countries (trial_id, country) VALUES (@trial_id, @country)'
    ),
  }
}

function lastUpdatedOf(study: CtgovStudy): string {
  return study.protocolSection?.statusModule?.lastUpdatePostDateStruct
    ?.date ?? ''
}

export async function runCtgovImport(opts?: {
  db?: DB
  client?: CtgovClient
  mode?: SyncMode
  limit?: number
  batchSize?: number
  diseases?: string[]
  statuses?: TrialStatus[]
  countries?: string[]
}): Promise<CtgovImportResult> {
  const db = opts?.db ?? singleton
  const client = opts?.client ?? createCtgovClient()
  const mode: SyncMode = opts?.mode ?? 'full'
  const limit = opts?.limit ?? config.IMPORT_LIMIT
  const batchSize = opts?.batchSize ?? config.IMPORT_BATCH_SIZE
  const areas: DiseaseArea[] = opts?.diseases
    ? resolveAreas(opts.diseases)
    : resolveAreas(config.IMPORT_DISEASES || undefined)
  const statuses = opts?.statuses ?? resolveStatuses(config.IMPORT_STATUS)
  const apiStatuses = [...new Set(statuses.flatMap((s) => CTGOV_STATUS_MAP[s]))]
  const countryFilter = new Set(
    (opts?.countries ?? resolveCountries(config.IMPORT_COUNTRIES)).map((c) =>
      c.toLowerCase()
    )
  )
  const started_at = new Date().toISOString()
  const startedMs = Date.now()
  const runStamp = started_at
  const p = prepare(db)

  let seen = 0
  let imported = 0
  let updated = 0
  let skipped = 0
  let failed = 0
  let areasFailed = 0
  const errors: string[] = []
  const seenIds = new Set<string>()

  db.prepare('UPDATE ctgov_sync_state SET running = 1 WHERE id = 1').run()

  try {
    for (const area of areas) {
      try {
        const condition = queryFor(area)
        let pageToken: string | undefined
        let gathered = 0
        do {
          const response = await client.search({
            condition,
            statuses: apiStatuses,
            pageSize: batchSize,
            pageToken,
          })
          const studies = response.studies ?? []
          if (studies.length === 0) break

          const applyPage = db.transaction((records: CtgovStudy[]) => {
            for (const study of records) {
              if (gathered >= limit) break
              const id = study.protocolSection?.identificationModule?.nctId ?? ''
              if (!id || seenIds.has(id)) continue
              seenIds.add(id)
              seen++
              gathered++

              const trial = mapCtgovTrial({ study, disease: area.label })
              if (!trial) {
                failed++
                continue
              }
              if (
                countryFilter.size > 0 &&
                !(trial.countries ?? []).some((c) =>
                  countryFilter.has(c.toLowerCase())
                )
              ) {
                skipped++
                continue
              }
              const lu = lastUpdatedOf(study)
              if (mode === 'incremental') {
                const existing = p.metaGet.get(id) as { lu: string } | undefined
                if (existing && existing.lu === lu) {
                  skipped++
                  continue
                }
              }
              const existed = p.exists.get(id)
              const { min, max } = parseCtgovAgeRange(
                study.protocolSection?.eligibilityModule?.minimumAge,
                study.protocolSection?.eligibilityModule?.maximumAge
              )
              p.upsert.run({
                id: trial.id,
                title: trial.title,
                disease: trial.disease,
                phase: trial.phase,
                city: trial.city,
                country: trial.country,
                status: trial.status,
                short_description: trial.short_description,
                full_description: trial.full_description,
                inclusion_criteria: JSON.stringify(trial.inclusion_criteria),
                exclusion_criteria: JSON.stringify(trial.exclusion_criteria),
                centers: JSON.stringify(trial.centers),
                contact_name: trial.contact_name,
                contact_email: trial.contact_email,
                contact_phone: trial.contact_phone,
                sponsor_id: trial.sponsor
                  ? upsertSponsor(trial.sponsor, db)
                  : null,
                therapeutic_area: trial.therapeutic_area ?? null,
                medical_condition: trial.medical_condition ?? null,
                intervention: trial.intervention ?? null,
                age_range: trial.age_range ?? null,
                age_min: min,
                age_max: max,
                gender: trial.gender ?? null,
                source_id: trial.source_id ?? null,
                source_url: trial.source_url ?? null,
              })
              p.delCountries.run(id)
              for (const c of trial.countries ?? [])
                p.insCountry.run({ trial_id: id, country: c })
              p.metaUpsert.run({ trial_id: id, lu, now: runStamp })
              if (existed) updated++
              else imported++
            }
          })
          applyPage(studies)

          pageToken = response.nextPageToken
        } while (pageToken && gathered < limit)
        log(`${area.label}: gathered ${gathered}`)
      } catch (e) {
        // A per-area failure is isolated: log it and continue with the other
        // areas. Already-imported data persists.
        areasFailed++
        errors.push(`area ${area.label}: ${errMsg(e)}`)
      }
    }

    let removed = 0
    if (mode === 'full') {
      if (seen === 0) {
        throw new Error(
          'ClinicalTrials.gov returned no records; existing catalogue left unchanged'
        )
      }
    }
    if (mode === 'full' && areasFailed === 0) {
      const labels = areas.map((a) => a.label)
      const placeholders = labels.map(() => '?').join(', ')
      const stale = db
        .prepare(
          `SELECT tsm.trial_id FROM trial_sync_meta tsm
           JOIN trials t ON t.id = tsm.trial_id
           WHERE tsm.source = 'ctgov' AND tsm.imported_at <> ?
             AND t.disease IN (${placeholders})`
        )
        .all(runStamp, ...labels)
        .map((r) => (r as { trial_id: string }).trial_id)
      const sweep = db.transaction((ids: string[]) => {
        for (const id of ids) {
          db.prepare('DELETE FROM saved_trials WHERE trial_id = ?').run(id)
          db.prepare('DELETE FROM trial_countries WHERE trial_id = ?').run(id)
          db.prepare('DELETE FROM trial_sync_meta WHERE trial_id = ?').run(id)
          db.prepare('DELETE FROM trials WHERE id = ?').run(id)
        }
      })
      sweep(stale)
      removed = stale.length
    }

    const durationMs = Date.now() - startedMs
    const status: CtgovImportResult['status'] =
      areasFailed > 0 || failed > 0 ? 'partial' : 'success'
    const message =
      `${mode}: ${imported} imported, ${updated} updated, ${skipped} skipped, ` +
      `${removed} removed, ${failed} failed across ${areas.length} disease ` +
      `areas in ${durationMs}ms.` +
      (errors.length ? ` First errors: ${errors.slice(0, 3).join(' | ')}` : '')
    log(status, message)
    insertLog(db, {
      mode,
      status,
      seen,
      imported,
      updated,
      skipped,
      failed,
      durationMs,
      message,
      started_at,
    })
    finishState(db)
    return {
      mode,
      status,
      seen,
      imported,
      updated,
      skipped,
      failed,
      removed,
      durationMs,
      message,
    }
  } catch (e) {
    const durationMs = Date.now() - startedMs
    const message = errMsg(e)
    log('error', message)
    insertLog(db, {
      mode,
      status: 'error',
      seen,
      imported,
      updated,
      skipped,
      failed,
      durationMs,
      message,
      started_at,
    })
    finishState(db)
    return {
      mode,
      status: 'error',
      seen,
      imported,
      updated,
      skipped,
      failed,
      removed: 0,
      durationMs,
      message,
    }
  }
}

function finishState(db: DB): void {
  const row = db
    .prepare('SELECT interval_hours AS h FROM ctgov_sync_state WHERE id = 1')
    .get() as { h: number } | undefined
  const hours = row?.h ?? 24
  const now = Date.now()
  db.prepare(
    'UPDATE ctgov_sync_state SET running = 0, last_run_at = ?, next_run_at = ? WHERE id = 1'
  ).run(
    new Date(now).toISOString(),
    new Date(now + hours * 3600_000).toISOString()
  )
}

function insertLog(
  db: DB,
  row: {
    mode: SyncMode
    status: CtgovImportResult['status']
    seen: number
    imported: number
    updated: number
    skipped: number
    failed: number
    durationMs: number
    message: string
    started_at: string
  }
): void {
  db.prepare(
    `INSERT INTO sync_logs
       (source, mode, status, trials_seen, trials_imported, trials_updated,
        trials_skipped, trials_failed, duration_ms, message, started_at, finished_at)
     VALUES ('ctgov', @mode, @status, @seen, @imported, @updated, @skipped,
        @failed, @duration_ms, @message, @started_at, @finished_at)`
  ).run({
    mode: row.mode,
    status: row.status,
    seen: row.seen,
    imported: row.imported,
    updated: row.updated,
    skipped: row.skipped,
    failed: row.failed,
    duration_ms: row.durationMs,
    message: row.message.slice(0, 2000),
    started_at: row.started_at,
    finished_at: new Date().toISOString(),
  })
}

export interface CtgovSyncLogRow {
  id: number
  mode: string
  status: string
  trials_seen: number
  trials_imported: number
  trials_updated: number
  trials_skipped: number
  trials_failed: number
  duration_ms: number
  message: string | null
  started_at: string
  finished_at: string
}

/** Sync observability for the admin panel — same shape as CTIS's
 *  getSyncStatus, scoped to source = 'ctgov' and ctgov_sync_state. */
export function getCtgovSyncStatus(db: DB = singleton): {
  last: CtgovSyncLogRow | null
  lastError: CtgovSyncLogRow | null
  recent: CtgovSyncLogRow[]
  state: {
    paused: boolean
    running: boolean
    interval_hours: number
    last_run_at: string | null
    next_run_at: string | null
  }
  catalogue: {
    totalTrials: number
    diseases: number
    countries: number
    supportedDiseaseAreas: number
  }
} {
  const recent = db
    .prepare(
      "SELECT * FROM sync_logs WHERE source = 'ctgov' ORDER BY id DESC LIMIT 10"
    )
    .all() as CtgovSyncLogRow[]
  const lastError =
    (db
      .prepare(
        "SELECT * FROM sync_logs WHERE source = 'ctgov' AND status = 'error' ORDER BY id DESC LIMIT 1"
      )
      .get() as CtgovSyncLogRow | undefined) ?? null
  const s = db.prepare('SELECT * FROM ctgov_sync_state WHERE id = 1').get() as
    | {
        paused: number
        running: number
        interval_hours: number
        last_run_at: string | null
        next_run_at: string | null
      }
    | undefined
  const num = (sql: string) => (db.prepare(sql).get() as { c: number }).c
  return {
    last: recent[0] ?? null,
    lastError,
    recent,
    state: {
      paused: !!s?.paused,
      running: !!s?.running,
      interval_hours: s?.interval_hours ?? 24,
      last_run_at: s?.last_run_at ?? null,
      next_run_at: s?.next_run_at ?? null,
    },
    catalogue: {
      totalTrials: num(
        "SELECT COUNT(DISTINCT t.id) AS c FROM trials t JOIN trial_sync_meta tsm ON tsm.trial_id = t.id WHERE tsm.source = 'ctgov'"
      ),
      diseases: num(
        "SELECT COUNT(DISTINCT t.disease) AS c FROM trials t JOIN trial_sync_meta tsm ON tsm.trial_id = t.id WHERE tsm.source = 'ctgov'"
      ),
      countries: num(
        "SELECT COUNT(DISTINCT tc.country) AS c FROM trial_countries tc JOIN trial_sync_meta tsm ON tsm.trial_id = tc.trial_id WHERE tsm.source = 'ctgov'"
      ),
      supportedDiseaseAreas: DISEASE_AREAS.length,
    },
  }
}
