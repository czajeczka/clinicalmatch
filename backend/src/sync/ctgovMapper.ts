import type { Center, Trial } from '../types.js'
import type { CtgovStudy } from './ctgovClient.js'
import { mapStatus } from './ctisMapper.js'

// Pure mapping from ClinicalTrials.gov payloads into the existing `Trial`
// model. No network, no DB — unit-tested in isolation, mirroring
// ctisMapper.ts. `mapStatus` is reused as-is from there: its keyword matching
// is source-agnostic (it happens to also handle ClinicalTrials.gov's
// ACTIVE_NOT_RECRUITING correctly, since "not recruiting" is a literal
// substring of that enum value).

function str(v: unknown): string {
  return v == null ? '' : String(v).trim()
}
function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1).trimEnd() + '…'
}

/** Normalise ClinicalTrials.gov's "PHASE2" / "PHASE1_PHASE2" enum values. */
export function mapPhase(phases?: string[]): string {
  const list = (phases ?? []).filter(Boolean)
  if (list.length === 0) return 'Not specified'
  if (list.some((p) => /NA/i.test(p))) return 'Not applicable'
  const nums = list
    .map((p) => p.match(/PHASE(\d)/i)?.[1])
    .filter((n): n is string => !!n)
  if (nums.length === 0) return 'Not specified'
  return nums.length > 1
    ? `Phase ${nums.join('/')}`
    : `Phase ${nums[0]}`
}

/**
 * Split ClinicalTrials.gov's single free-text `eligibilityCriteria` block
 * into inclusion/exclusion bullet lists. The field is investigator-authored
 * free text (not a structured API field), conventionally headed by
 * "Inclusion Criteria:" and "Exclusion Criteria:" — best-effort parsing, with
 * an empty split simply landing everything in `inclusion`.
 */
export function splitEligibility(criteria?: string): {
  inclusion: string[]
  exclusion: string[]
} {
  const text = str(criteria)
  if (!text) return { inclusion: [], exclusion: [] }

  const exclusionSplit = text.split(/exclusion criteria\s*:?/i)
  const inclusionPart = exclusionSplit[0].replace(/inclusion criteria\s*:?/i, '')
  const exclusionPart = exclusionSplit.slice(1).join(' ')

  const toLines = (block: string): string[] =>
    block
      .split(/\r?\n/)
      .map((l) => l.replace(/^[\s*\-•]+/, '').trim())
      .filter((l) => l.length > 0 && !/^inclusion criteria/i.test(l))

  return {
    inclusion: toLines(inclusionPart),
    exclusion: toLines(exclusionPart),
  }
}

/** Parse ClinicalTrials.gov's separate "18 Years" / "65 Years" / "N/A"
 *  minimumAge/maximumAge strings into a numeric [min, max] range. */
export function parseCtgovAgeRange(
  minimumAge?: string,
  maximumAge?: string
): { min: number | null; max: number | null } {
  const parseOne = (s?: string): number | null => {
    const m = str(s).match(/(\d+)\s*year/i)
    return m ? Number(m[1]) : null
  }
  return { min: parseOne(minimumAge), max: parseOne(maximumAge) }
}

function ageRangeLabel(minimumAge?: string, maximumAge?: string): string {
  const min = str(minimumAge)
  const max = str(maximumAge)
  if (!min && !max) return ''
  if (min && max) return `${min} - ${max}`
  return min || max
}

function composeDescription(
  summary: string,
  sponsor: string,
  conditions: string[]
): string {
  const parts: string[] = []
  parts.push(
    summary ||
      `A clinical trial registered on ClinicalTrials.gov studying ${
        conditions.join(', ') || 'the listed condition(s)'
      }.`
  )
  if (sponsor) parts.push(`Sponsor: ${sponsor}.`)
  return parts.join(' ')
}

/**
 * Map a ClinicalTrials.gov study record to a `Trial`. `disease` is the
 * canonical disease-area label the search was scoped to (same convention as
 * the CTIS mapper). Returns null if the record has no usable NCT id.
 */
export function mapCtgovTrial(params: {
  study: CtgovStudy
  disease: string
}): Trial | null {
  const { study, disease } = params
  const p = study.protocolSection ?? {}
  const id = str(p.identificationModule?.nctId)
  if (!id) return null

  const title =
    str(p.identificationModule?.briefTitle) ||
    str(p.identificationModule?.officialTitle) ||
    'Untitled clinical trial'

  const locations = p.contactsLocationsModule?.locations ?? []
  const centers: Center[] = locations
    .filter((l) => str(l.city))
    .map((l) => ({
      name: str(l.facility) || 'Trial site',
      city: str(l.city),
      country: str(l.country),
    }))
  const countries = [...new Set(centers.map((c) => c.country).filter(Boolean))]

  const conditions = (p.conditionsModule?.conditions ?? []).map(str)
  const interventions = p.armsInterventionsModule?.interventions ?? []
  const summary = str(p.descriptionModule?.briefSummary)
  const sponsor = str(p.sponsorCollaboratorsModule?.leadSponsor?.name)
  const { inclusion, exclusion } = splitEligibility(
    p.eligibilityModule?.eligibilityCriteria
  )
  const centralContact = p.contactsLocationsModule?.centralContacts?.[0]

  return {
    id,
    title,
    disease,
    phase: mapPhase(p.designModule?.phases),
    city: centers[0]?.city || 'Multiple locations',
    country: centers[0]?.country || 'Not specified',
    // mapStatus's keyword matching expects space-separated words (e.g. "not
    // recruiting"); CT.gov's enum uses underscores ("ACTIVE_NOT_RECRUITING"),
    // so normalise those to spaces first.
    status: mapStatus(str(p.statusModule?.overallStatus).replace(/_/g, ' ')),
    short_description: truncate(summary || title, 160),
    full_description: composeDescription(summary, sponsor, conditions),
    inclusion_criteria: inclusion,
    exclusion_criteria: exclusion,
    centers,
    contact_name: str(centralContact?.name),
    contact_email: str(centralContact?.email),
    contact_phone: str(centralContact?.phone),
    sponsor,
    therapeutic_area: disease,
    medical_condition: conditions.join(', '),
    intervention: interventions.map((i) => str(i.name)).filter(Boolean).join(', '),
    age_range: ageRangeLabel(
      p.eligibilityModule?.minimumAge,
      p.eligibilityModule?.maximumAge
    ),
    gender: str(p.eligibilityModule?.sex),
    countries,
    source_id: id,
    source_url: `https://clinicaltrials.gov/study/${encodeURIComponent(id)}`,
  }
}

export interface CtgovSourceMeta {
  source_id: string
  source_url: string
  sponsor: string
  recruitment_status: string
  countries: string[]
}

export function buildCtgovSourceMeta(study: CtgovStudy): CtgovSourceMeta {
  const p = study.protocolSection ?? {}
  const id = str(p.identificationModule?.nctId)
  const locations = p.contactsLocationsModule?.locations ?? []
  return {
    source_id: id,
    source_url: id
      ? `https://clinicaltrials.gov/study/${encodeURIComponent(id)}`
      : '',
    sponsor: str(p.sponsorCollaboratorsModule?.leadSponsor?.name),
    recruitment_status: str(p.statusModule?.overallStatus),
    countries: [...new Set(locations.map((l) => str(l.country)).filter(Boolean))],
  }
}
