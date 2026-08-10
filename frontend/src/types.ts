// Domain types for ClinicalMatch. These mirror the shapes the real API will
// return (see assignment/frontend.md § Backend touchpoints) so the mock layer
// can be swapped for real endpoints without UI changes.

export const DISEASES = [
  'Breast Cancer',
  'Type 2 Diabetes',
  'Rheumatoid Arthritis',
  "Crohn's Disease",
  'Multiple Sclerosis',
] as const

export type Disease = (typeof DISEASES)[number]

export type TrialStatus =
  'recruiting' | 'not yet recruiting' | 'closed' | 'completed'

export interface Center {
  name: string
  city: string
  country: string
}

export interface Trial {
  id: string
  title: string
  // Free-form disease-area label (platform now spans all CTIS areas).
  disease: string
  phase: string
  city: string
  country: string
  status: TrialStatus
  short_description: string
  full_description: string
  inclusion_criteria: string[]
  exclusion_criteria: string[]
  centers: Center[]
  contact_name: string
  contact_email: string
  contact_phone: string
  sponsor?: string
  therapeutic_area?: string
  medical_condition?: string
  intervention?: string
  age_range?: string
  gender?: string
  countries?: string[]
  source_id?: string
  source_url?: string
}

// Filtered/paginated list envelope from GET /trials.
export interface TrialPage {
  items: Trial[]
  total: number
  limit: number
  offset: number
}

export interface TrialFacets {
  diseases: string[]
  countries: string[]
  cities: string[]
  sponsors: string[]
  phases: string[]
  statuses: string[]
}

export interface SupportGroup {
  id: string
  name: string
  disease: Disease
  description: string
  color: string
  member_count: number
}

export interface Discussion {
  id: string
  group_id: string
  author_id: string
  author_name: string
  title?: string
  content: string
  tags: string[]
  summary?: string
  created_at: string // ISO
  reply_count: number
}

export interface Reply {
  id: string
  discussion_id: string
  author_id: string
  author_name: string
  content: string
  created_at: string // ISO
}

// A member's standing within a group. `admin` is reserved for future use.
export type MembershipRole = 'member' | 'moderator' | 'admin'

// A row in a group's Members list (membership joined to the user profile).
export interface GroupMember {
  user_id: string
  display_name: string
  role: MembershipRole
  joined_at: string // ISO
}

export type InvitationStatus = 'pending' | 'accepted' | 'declined'

// An invitation for a user to join a group. The enriched `group_*`/`inviter_*`
// fields are populated on the invitee-facing GET /invitations view.
export interface GroupInvitation {
  id: string
  group_id: string
  inviter_id: string
  invitee_id: string
  status: InvitationStatus
  created_at: string // ISO
  responded_at?: string
  group_name?: string
  group_disease?: string
  inviter_name?: string
}

// A message in a group's community chat (flat + chronological, member-gated).
export interface GroupMessage {
  id: string
  group_id: string
  author_id: string
  author_name: string
  content: string
  created_at: string // ISO
}

export type Role = 'user' | 'admin'

export interface User {
  id: string
  display_name: string
  age?: number
  city?: string
  interests: string[]
  created_at: string // ISO
  email?: string
  role?: Role // present on records fetched from the backend; 'user' by default
}

export interface AppNotification {
  id: string
  title: string
  body: string
  trial_id?: string
  created_at: string // ISO
  read: boolean
}

// CTIS synchronisation observability (admin panel only; not user-facing data).
export interface SyncLog {
  id: number
  mode: string
  status: 'success' | 'partial' | 'error'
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

export interface SyncStatus {
  last: SyncLog | null
  lastError: SyncLog | null
  recent: SyncLog[]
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
}

// ---- AI feature outputs (validated JSON in the real backend) ----

export type Verdict = 'likely' | 'possibly' | 'unlikely'

export interface EligibilityResult {
  verdict: Verdict
  headline: string
  // Confidence 0–100, always consistent with `verdict` (likely 80–100,
  // possibly 40–79, unlikely 0–39) — the backend clamps it.
  probability: number
  matches: string[]
  gaps: string[]
  // A short, plain-language paragraph explaining the estimate.
  explanation: string
  // The informational-only disclaimer, shown on every AI surface.
  note: string
}

// ---- AI trial-matching recommendation engine ----

export interface TrialMatch {
  trialId: string
  title: string
  // Confidence 0–100, consistent with `verdict` (backend clamps to the band).
  probability: number
  verdict: Verdict
  headline: string
  matches: string[]
  gaps: string[]
  explanation: string
}

export interface MatchingTrialsResult {
  matches: TrialMatch[]
  // Plain-language feedback shown to the patient — including WHY there are no
  // strong matches when `matches` is empty.
  summary: string
}

export interface FindMatchingTrialsInput {
  age: number
  gender: Gender
  diagnosedCondition: string
  currentTreatment?: string
}

export interface TrialSummary {
  purpose: string
  targetPatients: string
  benefits: string
  requirements: string
}

export interface PlainCriteria {
  canJoin: string[]
  cannotJoin: string[]
}

export interface TrialAnswer {
  answer: string
  citedSection: string
  note: string
}

export interface PostEnhancement {
  title: string
  improvedContent: string
  tags: string[]
  summary: string
}

// ---- Self-check input ----

export type Gender = 'female' | 'male' | 'other' | 'prefer not to say'

export interface SelfCheckInput {
  trial_id: string
  age: number
  gender: Gender
  condition: string
  treatment?: string
}
