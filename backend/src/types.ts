// Domain types for the API. Mirror the frontend shapes (frontend/src/types.ts)
// so responses drop in without UI changes. AI-only types are intentionally
// omitted — those features are deferred (seminar 6).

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
  // Free-form disease-area label (no longer limited to the five canonical
  // diseases) so the platform can cover all CTIS therapeutic areas.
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
  // Extended CTIS fields (present on imported trials).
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

export interface SupportGroup {
  id: string
  name: string
  disease: Disease
  description: string
  color: string
  // Community guidelines shown on the group's About tab (peer-support rules).
  rules: string[]
  member_count: number
}

/** A member's standing within a group. `admin` is reserved for future use. */
export type MembershipRole = 'member' | 'moderator' | 'admin'

/** A row in a group's Members list (membership joined to the user profile). */
export interface GroupMember {
  user_id: string
  display_name: string
  role: MembershipRole
  joined_at: string
}

/** A message in a group's community chat (flat + chronological). */
export interface GroupMessage {
  id: string
  group_id: string
  author_id: string
  author_name: string
  content: string
  created_at: string
}

export type InvitationStatus = 'pending' | 'accepted' | 'declined'

/** An invitation for a user to join a group. The enriched `group_*`/`inviter_*`
 *  fields are populated only on the invitee-facing GET /invitations view. */
export interface GroupInvitation {
  id: string
  group_id: string
  inviter_id: string
  invitee_id: string
  status: InvitationStatus
  created_at: string
  responded_at?: string
  group_name?: string
  group_disease?: string
  inviter_name?: string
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
  created_at: string
  reply_count: number
}

export interface Reply {
  id: string
  discussion_id: string
  author_id: string
  author_name: string
  content: string
  created_at: string
}

export type Role = 'user' | 'admin'

export interface User {
  id: string
  display_name: string
  age?: number
  city?: string
  // Home country — used by the recommendation workflow to match trials by
  // recruiting country.
  country?: string
  // Free-form disease-area interests (chosen from the dynamic disease list).
  interests: string[]
  created_at: string
  email?: string
  role: Role
}

export interface AppNotification {
  id: string
  title: string
  body: string
  trial_id?: string
  // NULL/absent = global announcement; set = a per-user recommendation record
  // (the recommendation workflow writes one per emailed trial).
  user_id?: string
  created_at: string
  read: boolean
}

// ---- AI feature outputs (validated JSON produced by the LLM layer) ----
// Mirrors the frontend `EligibilityResult` so the API and UI stay in lockstep.

export type Verdict = 'likely' | 'possibly' | 'unlikely'

export interface EligibilityResult {
  verdict: Verdict
  headline: string
  // Confidence 0–100, kept consistent with `verdict` by the route (likely
  // 80–100, possibly 40–79, unlikely 0–39).
  probability: number
  matches: string[]
  gaps: string[]
  // A short, plain-language paragraph explaining the estimate.
  explanation: string
  // The informational-only disclaimer, shown on every AI surface.
  note: string
}

/** One trial's match evaluation in the AI recommendation engine. Mirrors the
 *  frontend `TrialMatch`. `probability` is clamped to the verdict band by the
 *  route; `matches`/`gaps` are criteria the patient appears to meet / still
 *  needs to confirm. */
export interface TrialMatch {
  trialId: string
  title: string
  probability: number
  verdict: Verdict
  headline: string
  matches: string[]
  gaps: string[]
  explanation: string
}

/** Response of POST /ai/find-matching-trials: the best-matching trials for a
 *  patient profile (highest probability first), plus a plain-language `summary`
 *  that always gives the patient useful feedback — including WHY there are no
 *  strong matches when `matches` is empty. */
export interface MatchingTrialsResult {
  matches: TrialMatch[]
  summary: string
}

/** AI-assisted community post enhancement. Mirrors the frontend
 *  `PostEnhancement` type so the API and UI stay in lockstep. */
export interface PostEnhancement {
  title: string
  improvedContent: string
  tags: string[]
  summary: string
}

/** A grounded answer from the RAG "Ask about this trial" feature. Mirrors the
 *  frontend `TrialAnswer`. `citedSection` names the part of the trial's text the
 *  answer drew on; `note` is the informational-only disclaimer (always set). */
export interface TrialAnswer {
  answer: string
  citedSection: string
  note: string
}

/** One embedded piece of a trial's protocol text (description or a single
 *  inclusion/exclusion criterion). Feeds the in-memory RAG vector store; the
 *  embedding is stored as JSON in SQLite. */
export interface ProtocolChunk {
  id: string
  trial_id: string
  section: string
  text: string
  embedding: number[]
}
