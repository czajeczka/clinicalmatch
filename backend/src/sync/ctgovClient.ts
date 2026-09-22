import { config } from '../config.js'

// HTTP client for the ClinicalTrials.gov public API v2. Lives in the backend
// only — the frontend never talks to ClinicalTrials.gov directly. Mirrors
// ctisClient.ts's shape (injectable fetch/retry) so the importer tests run
// against fixtures with no network.
//
// Unlike CTIS's two-step search+retrieve, a single GET /studies call already
// returns each study's full protocolSection (eligibility, locations,
// sponsors, everything the mapper needs) — no separate detail fetch.

/** One study record — only the nested fields the mapper reads. */
export interface CtgovStudy {
  protocolSection?: {
    identificationModule?: {
      nctId?: string
      briefTitle?: string
      officialTitle?: string
    }
    statusModule?: {
      overallStatus?: string
      lastUpdatePostDateStruct?: { date?: string }
    }
    sponsorCollaboratorsModule?: {
      leadSponsor?: { name?: string }
    }
    descriptionModule?: {
      briefSummary?: string
      detailedDescription?: string
    }
    conditionsModule?: {
      conditions?: string[]
    }
    designModule?: {
      phases?: string[]
    }
    armsInterventionsModule?: {
      interventions?: { type?: string; name?: string }[]
    }
    eligibilityModule?: {
      eligibilityCriteria?: string
      minimumAge?: string
      maximumAge?: string
      sex?: string
    }
    contactsLocationsModule?: {
      locations?: {
        facility?: string
        city?: string
        country?: string
        status?: string
      }[]
      centralContacts?: { name?: string; email?: string; phone?: string }[]
    }
  }
}

export interface CtgovSearchResponse {
  studies?: CtgovStudy[]
  nextPageToken?: string
  totalCount?: number
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export interface CtgovClient {
  /** One page of results for a condition-area search, cursor-paginated. */
  search(params: {
    condition: string
    statuses?: string[]
    pageSize: number
    pageToken?: string
  }): Promise<CtgovSearchResponse>
}

const SEARCH_FIELDS = [
  'NCTId',
  'BriefTitle',
  'OfficialTitle',
  'OverallStatus',
  'LastUpdatePostDate',
  'LeadSponsorName',
  'BriefSummary',
  'DetailedDescription',
  'Condition',
  'Phase',
  'InterventionType',
  'InterventionName',
  'EligibilityCriteria',
  'MinimumAge',
  'MaximumAge',
  'Sex',
  'LocationFacility',
  'LocationCity',
  'LocationCountry',
  'LocationStatus',
  'CentralContactName',
  'CentralContactEMail',
  'CentralContactPhone',
].join(',')

export function createCtgovClient(opts?: {
  baseUrl?: string
  fetchImpl?: FetchLike
  timeoutMs?: number
  retryCount?: number
  /** Backoff between retries in ms (overridable so tests don't sleep). */
  retryDelayMs?: number
}): CtgovClient {
  const baseUrl = (opts?.baseUrl ?? config.CTGOV_API_URL).replace(/\/+$/, '')
  const doFetch: FetchLike = opts?.fetchImpl ?? ((u, i) => fetch(u, i))
  const timeoutMs = opts?.timeoutMs ?? config.CTGOV_TIMEOUT_MS
  const retryCount = opts?.retryCount ?? config.IMPORT_RETRY_COUNT
  const retryDelayMs = opts?.retryDelayMs ?? 500

  async function once(url: string): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await doFetch(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Fetch with bounded retries. Retries transient failures only — network
   * errors / timeouts (thrown) and 5xx / 429 responses — with linear backoff.
   * 4xx and a final failure propagate to the caller.
   */
  async function call(url: string): Promise<Response> {
    let lastErr: unknown
    for (let attempt = 0; attempt <= retryCount; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, retryDelayMs * attempt))
      }
      try {
        const res = await once(url)
        if (res.status >= 500 || res.status === 429) {
          lastErr = new Error(`transient HTTP ${res.status}`)
          continue
        }
        return res
      } catch (e) {
        lastErr = e // network error / timeout → retry
      }
    }
    throw lastErr instanceof Error
      ? lastErr
      : new Error(`ClinicalTrials.gov request failed: ${String(lastErr)}`)
  }

  return {
    async search({ condition, statuses, pageSize, pageToken }) {
      const qs = new URLSearchParams({
        'query.cond': condition,
        fields: SEARCH_FIELDS,
        pageSize: String(pageSize),
        sort: 'LastUpdatePostDate:desc',
      })
      if (statuses?.length) {
        qs.set('filter.overallStatus', statuses.join(','))
      }
      if (pageToken) qs.set('pageToken', pageToken)

      const res = await call(`${baseUrl}/studies?${qs.toString()}`)
      if (!res.ok) {
        throw new Error(
          `ClinicalTrials.gov search "${condition}" failed with HTTP ${res.status}`
        )
      }
      return (await res.json()) as CtgovSearchResponse
    },
  }
}
