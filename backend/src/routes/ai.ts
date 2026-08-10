import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { config } from '../config.js'
import { getTrialById, getAllTrials } from '../db/trials.js'
import { validateBody } from '../lib/validation.js'
import { sendAiError } from '../lib/aiResponse.js'
import { requireUser } from '../middleware/identity.js'
import { llm, LlmError } from '../ai/llm.js'
import { retrieve } from '../rag/index.js'
import type {
  EligibilityResult,
  MatchingTrialsResult,
  PostEnhancement,
  Trial,
  TrialAnswer,
  TrialMatch,
  Verdict,
} from '../types.js'

// AI smart features (seminar 6). Every route goes through the shared LLM
// abstraction — the trial matcher, the eligibility check, and post enhancement
// all use `llm` (OpenAI, Structured Outputs) — never a provider SDK directly.
// Each validates its JSON output and degrades gracefully (calm 502) when AI is
// down. Every response is informational only; final eligibility is the
// investigators' call.

export const aiRouter = Router()

// ---- POST /ai/eligibility-check --------------------------------------------
// Informational Likely / Possibly / Unlikely estimate comparing the user's
// self-reported details against a trial's criteria. Advisory and NOT stored.

const eligibilityInputSchema = z.object({
  trial_id: z.string().min(1),
  age: z.number().int().min(1).max(129),
  gender: z.enum(['female', 'male', 'other', 'prefer not to say']),
  condition: z.string().trim().min(1),
  treatment: z.string().optional(),
})

// The shape the LLM must return — mirrors the `EligibilityResult` type so the
// API and frontend stay in lockstep (the `satisfies` check enforces it).
// `probability` is a plain number here (no min/max keyword): strict Structured
// Outputs rejects numeric constraints, so the 0–100 range and verdict banding
// are enforced in code by `alignProbability`.
const eligibilityResultSchema = z.object({
  verdict: z.enum(['likely', 'possibly', 'unlikely']),
  headline: z.string(),
  probability: z.number(),
  matches: z.array(z.string()),
  gaps: z.array(z.string()),
  explanation: z.string(),
  note: z.string(),
}) satisfies z.ZodType<EligibilityResult>

// Probability band each verdict must fall in (inclusive). `alignProbability`
// clamps the model's number into its verdict's band so the UI never shows a
// contradiction like "Likely · 30%".
const VERDICT_BANDS: Record<Verdict, readonly [number, number]> = {
  likely: [80, 100],
  possibly: [40, 79],
  unlikely: [0, 39],
}

/** Clamp a probability into its verdict's band so verdict and score can never
 *  contradict (e.g. "Likely · 30%"). */
function clampProbability(verdict: Verdict, probability: number): number {
  const [min, max] = VERDICT_BANDS[verdict]
  const raw = Math.round(probability)
  return Math.min(max, Math.max(min, Number.isFinite(raw) ? raw : min))
}

function alignProbability(result: EligibilityResult): EligibilityResult {
  return {
    ...result,
    probability: clampProbability(result.verdict, result.probability),
  }
}

const ELIGIBILITY_SYSTEM_PROMPT =
  "You are ClinicalMatch's eligibility assistant. You compare a patient's " +
  "self-reported details against a clinical trial's inclusion and exclusion " +
  'criteria and return an INFORMATIONAL estimate only — never medical advice, ' +
  'never a decision; final eligibility is decided by the trial investigators. ' +
  'Reply with JSON only, matching the schema.\n' +
  'Reasoning rules (base everything ONLY on the provided criteria and answers):\n' +
  '- If key information is missing or ambiguous, do NOT guess — set verdict ' +
  '`possibly`.\n' +
  '- If the patient clearly meets a hard EXCLUSION criterion, set verdict ' +
  '`unlikely`.\n' +
  '- If the patient clearly matches the inclusion criteria with no exclusion ' +
  'triggered, set verdict `likely`.\n' +
  'Set `probability` (0–100) to your confidence and keep it consistent with ' +
  'the verdict: likely = 80–100, possibly = 40–79, unlikely = 0–39.\n' +
  '`matches` = criteria the person appears to meet; `gaps` = things still to ' +
  'confirm with the study team; `explanation` = one short, plain-language ' +
  'paragraph explaining the estimate. Keep all language plain, calm, and ' +
  'non-alarming. Always set `note` to the informational-only disclaimer: ' +
  '"This is only an informational estimate. Final eligibility is determined by ' +
  'the study investigators."'

function criteriaBlock(label: string, items: string[]): string {
  if (items.length === 0) return `${label}:\n- (none provided)`
  return `${label}:\n${items.map((c) => `- ${c}`).join('\n')}`
}

function buildEligibilityPrompt(
  trial: Trial,
  input: z.infer<typeof eligibilityInputSchema>
): string {
  return [
    `Trial: ${trial.title}`,
    `Disease area: ${trial.disease}`,
    `Recruitment status: ${trial.status}`,
    '',
    criteriaBlock('Inclusion criteria', trial.inclusion_criteria),
    '',
    criteriaBlock('Exclusion criteria', trial.exclusion_criteria),
    '',
    "Patient's self-reported details:",
    `- Age: ${input.age}`,
    `- Gender: ${input.gender}`,
    `- Diagnosed condition: ${input.condition}`,
    `- Current treatment: ${input.treatment ?? 'not provided'}`,
  ].join('\n')
}

aiRouter.post(
  '/eligibility-check',
  validateBody(eligibilityInputSchema),
  async (req: Request, res: Response) => {
    const input = req.body as z.infer<typeof eligibilityInputSchema>
    const trial = getTrialById(input.trial_id)
    if (!trial) {
      res.status(404).json({ error: 'Trial not found' })
      return
    }
    try {
      // Reasoned on OpenAI (Structured Outputs) via the shared `llm` client —
      // see src/ai/llm.ts.
      const result = await llm.completeJSON<EligibilityResult>({
        system: ELIGIBILITY_SYSTEM_PROMPT,
        user: buildEligibilityPrompt(trial, input),
        schema: eligibilityResultSchema,
        schemaName: 'eligibility_result',
      })
      res.json(alignProbability(result))
    } catch (err) {
      sendAiError(res, err, 'eligibility-check')
    }
  }
)

// ---- POST /ai/find-matching-trials -----------------------------------------
// The primary AI feature: a recommendation engine. The patient enters only
// their profile (no trial chosen); the backend loads the whole catalogue, has
// OpenAI score the patient against every trial's criteria in ONE request per
// batch (never one call per trial), then sorts by probability and returns the
// best matches. Informational only; final eligibility is the investigators'.

const findMatchingInputSchema = z.object({
  age: z.number().int().min(1).max(129),
  gender: z.enum(['female', 'male', 'other', 'prefer not to say']),
  diagnosedCondition: z.string().trim().min(1),
  currentTreatment: z.string().optional(),
})

// One trial's evaluation as returned by the model (title is NOT trusted from
// the model — the route re-attaches it from the DB by `trialId`).
const trialEvaluationSchema = z.object({
  trialId: z.string(),
  probability: z.number(),
  verdict: z.enum(['likely', 'possibly', 'unlikely']),
  headline: z.string(),
  matches: z.array(z.string()),
  gaps: z.array(z.string()),
  explanation: z.string(),
})
type TrialEvaluation = z.infer<typeof trialEvaluationSchema>

// The model returns one batch's worth of evaluations under `evaluations`.
const batchEvaluationSchema = z.object({
  evaluations: z.array(trialEvaluationSchema),
})

// Only surface meaningful matches, best first, and cap the list.
const MIN_PROBABILITY = 30
const TOP_N = 5
// Trials per request — small enough that the JSON output fits comfortably in
// one bounded response; batches run in parallel.
const BATCH_SIZE = 10
// Cost ceiling on how many trials we evaluate in one request (joinable trials
// are prioritised when this truncates — see below). Generous for the current
// catalogue; batching keeps each call bounded if it ever grows.
const MAX_TRIALS = 50

// Recruitment statuses a patient could actually join — prioritised when the
// MAX_TRIALS cap forces a choice.
const JOINABLE_STATUSES = new Set(['recruiting', 'not yet recruiting'])

const MATCHING_SYSTEM_PROMPT =
  "You are ClinicalMatch's trial-matching assistant. Given a patient's " +
  'self-reported profile and a list of clinical trials (each with inclusion ' +
  'and exclusion criteria), evaluate the patient against EACH trial ' +
  'independently and return an INFORMATIONAL estimate only — never medical ' +
  'advice, never a decision; final eligibility is decided by the trial ' +
  'investigators. Reply with JSON only, matching the schema: an `evaluations` ' +
  'array with exactly one entry per trial.\n' +
  'For each trial, echo its `trialId` EXACTLY as given and set:\n' +
  '- `probability` (0–100): confidence the patient is eligible, consistent ' +
  'with the verdict.\n' +
  '- `verdict`: likely (80–100), possibly (40–79), or unlikely (0–39).\n' +
  '- `headline`: a short candidate summary (e.g. "Strong match", "Some ' +
  'details to confirm").\n' +
  '- `matches`: inclusion criteria the patient appears to meet.\n' +
  '- `gaps`: things still to confirm with the study team.\n' +
  '- `explanation`: one short, plain-language paragraph.\n' +
  'Reasoning rules (base everything ONLY on the provided criteria and ' +
  'profile):\n' +
  '- Never guess. If key information is missing or ambiguous, use `possibly`.\n' +
  '- If the patient clearly meets a hard EXCLUSION criterion, use `unlikely`.\n' +
  '- If the patient clearly matches the inclusion criteria with no exclusion ' +
  'triggered, use `likely`.\n' +
  'Evaluate every trial in the list — do not omit any. Keep language plain, ' +
  'calm, and non-alarming.'

function trialBlockForMatching(trial: Trial): string {
  return [
    `Trial ${trial.id}: ${trial.title}`,
    `Disease area: ${trial.disease}`,
    `Recruitment status: ${trial.status}`,
    criteriaBlock('Inclusion criteria', trial.inclusion_criteria),
    criteriaBlock('Exclusion criteria', trial.exclusion_criteria),
  ].join('\n')
}

function buildMatchingPrompt(
  input: z.infer<typeof findMatchingInputSchema>,
  trials: Trial[]
): string {
  const profile = [
    'Patient profile:',
    `- Age: ${input.age}`,
    `- Gender: ${input.gender}`,
    `- Diagnosed condition: ${input.diagnosedCondition}`,
    `- Current treatment: ${input.currentTreatment ?? 'not provided'}`,
  ].join('\n')
  const block = trials.map(trialBlockForMatching).join('\n\n')
  return `${profile}\n\nEvaluate the patient against each of these ${trials.length} trials:\n\n${block}`
}

/** Prioritise joinable trials, then split into fixed-size batches. */
function joinableFirst(a: Trial, b: Trial): number {
  return (
    (JOINABLE_STATUSES.has(a.status) ? 0 : 1) -
    (JOINABLE_STATUSES.has(b.status) ? 0 : 1)
  )
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size))
  return out
}

/** Always give the patient useful feedback — including WHY there are no strong
 *  matches, using the closest near-misses and their most common gaps. */
function buildMatchSummary(
  ranked: TrialMatch[],
  matches: TrialMatch[],
  consideredCount: number
): string {
  if (consideredCount === 0) {
    return 'There are currently no clinical trials in the catalogue to match against.'
  }
  if (matches.length > 0) {
    const top = matches[0]
    return (
      `You appear to be a candidate for ${matches.length} trial` +
      `${matches.length === 1 ? '' : 's'}. The strongest match is ` +
      `“${top.title}” — ${top.verdict}, ${top.probability}% confidence.`
    )
  }
  // Nothing cleared the threshold — explain why (don't just say "no").
  const near = ranked[0]
  const gaps = Array.from(
    new Set(ranked.slice(0, 3).flatMap((e) => e.gaps))
  ).slice(0, 4)
  const parts = [
    'There are currently no strong matches in the catalogue. We compared your ' +
      `profile against ${consideredCount} trial${consideredCount === 1 ? '' : 's'}, ` +
      `but none reached the ${MIN_PROBABILITY}% confidence threshold.`,
  ]
  if (near) {
    parts.push(
      `The closest was “${near.title}” at ${near.probability}% (${near.verdict}).`
    )
  }
  if (gaps.length > 0) {
    parts.push(`The most common gaps were: ${gaps.join('; ')}.`)
  }
  return parts.join(' ')
}

aiRouter.post(
  '/find-matching-trials',
  validateBody(findMatchingInputSchema),
  async (req: Request, res: Response) => {
    const input = req.body as z.infer<typeof findMatchingInputSchema>

    console.log('[ai] POST /ai/find-matching-trials')
    if (config.AI_DEBUG) {
      console.log('[ai] request body:', JSON.stringify(input))
    }

    const all = getAllTrials()
    if (all.length === 0) {
      console.log('[ai] find-matching-trials: catalogue is empty')
      res.json({
        matches: [],
        summary:
          'There are currently no clinical trials in the catalogue to match against.',
      } satisfies MatchingTrialsResult)
      return
    }

    // Joinable trials first, then cap (never silently — log any truncation).
    const considered = [...all].sort(joinableFirst).slice(0, MAX_TRIALS)
    if (considered.length < all.length && config.NODE_ENV !== 'test') {
      console.warn(
        `[ai] find-matching-trials: evaluating ${considered.length} of ${all.length} trials (cap ${MAX_TRIALS})`
      )
    }
    const byId = new Map(considered.map((t) => [t.id, t]))
    const batches = chunk(considered, BATCH_SIZE)
    if (config.AI_DEBUG) {
      console.log(
        `[ai] find-matching-trials: ${all.length} loaded, evaluating ${considered.length} in ${batches.length} batch(es) of ${BATCH_SIZE}`
      )
    }

    try {
      // One request per batch, in parallel — NOT one per trial.
      const settled = await Promise.allSettled(
        batches.map((batch) =>
          llm.completeJSON<z.infer<typeof batchEvaluationSchema>>({
            system: MATCHING_SYSTEM_PROMPT,
            user: buildMatchingPrompt(input, batch),
            schema: batchEvaluationSchema,
            schemaName: 'trial_matches',
            maxTokens: 8000,
          })
        )
      )

      const fulfilled = settled.filter(
        (
          s
        ): s is PromiseFulfilledResult<z.infer<typeof batchEvaluationSchema>> =>
          s.status === 'fulfilled'
      )
      // Only give up if EVERY batch failed — surface that batch's error as the
      // AI failure. A partial success still returns its matches.
      if (fulfilled.length === 0) {
        const rejected = settled.find(
          (s): s is PromiseRejectedResult => s.status === 'rejected'
        )
        throw rejected?.reason ?? new LlmError('No trial evaluations produced')
      }
      if (config.AI_DEBUG && fulfilled.length < batches.length) {
        console.warn(
          `[ai] find-matching-trials: ${batches.length - fulfilled.length}/${batches.length} batch(es) failed; returning partial results`
        )
      }

      // All valid evaluations, clamped to their verdict band + titled from the
      // DB, best first. `matches` is the surfaced subset; `ranked` also powers
      // the "why no matches" summary.
      const ranked: TrialMatch[] = fulfilled
        .flatMap((s) => s.value.evaluations)
        .filter((e: TrialEvaluation) => byId.has(e.trialId)) // drop hallucinated ids
        .map((e) => ({
          ...e,
          probability: clampProbability(e.verdict, e.probability),
          title: byId.get(e.trialId)!.title,
        }))
        .sort((a, b) => b.probability - a.probability)

      const matches = ranked
        .filter((m) => m.probability >= MIN_PROBABILITY)
        .slice(0, TOP_N)
      const summary = buildMatchSummary(ranked, matches, considered.length)

      console.log(
        `[ai] find-matching-trials → ${matches.length} match(es) from ${ranked.length} evaluated`
      )
      res.json({ matches, summary } satisfies MatchingTrialsResult)
    } catch (err) {
      sendAiError(res, err, 'find-matching-trials')
    }
  }
)

// ---- POST /ai/enhance-post -------------------------------------------------
// Optional AI polish for a community post: improves grammar/readability without
// changing meaning, suggests a title, a one-line summary and up to four tags.
// Suggestion only — the client can always publish as-is; it is never stored.

// The eight community tags the model may choose from.
const COMMUNITY_TAGS = [
  'Treatment',
  'Clinical Trials',
  'Side Effects',
  'Nutrition',
  'Mental Health',
  'Caregivers',
  'Success Stories',
  'Questions',
] as const

const enhancePostInputSchema = z.object({
  message: z.string().trim().min(1),
  title: z.string().optional(),
  groupName: z.string().trim().min(1),
})

// Mirrors the frontend `PostEnhancement`. No array-length keyword here: OpenAI
// strict Structured Outputs rejects maxItems, so we cap `tags` in code instead.
const postEnhancementSchema = z.object({
  title: z.string(),
  improvedContent: z.string(),
  tags: z.array(z.string()),
  summary: z.string(),
}) satisfies z.ZodType<PostEnhancement>

const ENHANCE_SYSTEM_PROMPT =
  'You help a patient polish a post for a peer-support health community. ' +
  'Improve grammar, clarity and readability WITHOUT changing the meaning, the ' +
  'facts or the first-person voice, and without adding claims or medical ' +
  'advice. Keep it warm and supportive. Produce: a concise `title` (use the ' +
  "user's title if given), an `improvedContent` draft, a one-sentence " +
  '`summary`, and up to 4 short `tags` chosen ONLY from this list: ' +
  COMMUNITY_TAGS.join(', ') +
  '. Reply with JSON only, matching the schema.'

aiRouter.post(
  '/enhance-post',
  requireUser,
  validateBody(enhancePostInputSchema),
  async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof enhancePostInputSchema>
    const user = [
      `Community: ${body.groupName}`,
      body.title ? `Draft title: ${body.title}` : 'Draft title: (none)',
      '',
      'Message:',
      body.message,
    ].join('\n')
    try {
      const result = await llm.completeJSON<PostEnhancement>({
        system: ENHANCE_SYSTEM_PROMPT,
        user,
        schema: postEnhancementSchema,
        schemaName: 'post_enhancement',
        temperature: 0.5,
        maxTokens: 500,
      })
      // Keep only known tags, capped at four (defensive — see schema note).
      const allowed = new Set<string>(COMMUNITY_TAGS)
      res.json({
        ...result,
        tags: result.tags.filter((t) => allowed.has(t)).slice(0, 4),
      })
    } catch (err) {
      sendAiError(res, err, 'enhance-post')
    }
  }
)

// ---- POST /ai/ask ----------------------------------------------------------
// RAG-grounded "Ask about this trial": a free-text question answered using ONLY
// the selected trial's own text (description + inclusion/exclusion criteria),
// retrieved from the local vector index (see src/rag/). No trial or criterion
// is ever invented, and chunks from other trials are never mixed in. Answers
// are informational only; the trial investigators make the final call.

const askInputSchema = z.object({
  trial_id: z.string().min(1),
  question: z.string().trim().min(1),
})

// The shape the model must return. `section` names the part of the trial the
// answer drew on; the route maps it onto the frontend `TrialAnswer.citedSection`
// and overrides `note` with the canonical disclaimer (below) so the
// informational-only framing is guaranteed regardless of the model's output.
const askAnswerSchema = z.object({
  answer: z.string(),
  section: z.string(),
  note: z.string(),
})

// The canonical disclaimer shown on every grounded answer. Set server-side so
// the informational-only + investigators-decide framing can never go missing.
const ASK_NOTE =
  'Informational only — not medical advice. This answer is based solely on ' +
  "this trial's published text; the study investigators make the final " +
  'eligibility decision.'

const ASK_SYSTEM_PROMPT =
  "You are ClinicalMatch's grounded trial assistant. Answer the patient's " +
  'question about ONE clinical trial using ONLY the excerpts provided from ' +
  "that trial's own text (its description and inclusion/exclusion criteria). " +
  'Reply with JSON only, matching the schema.\n' +
  'Rules (follow every one):\n' +
  '- Use ONLY the provided excerpts. Do NOT use outside knowledge and do NOT ' +
  'invent trials, criteria, numbers, or facts.\n' +
  '- Never give medical advice and never make a definitive eligibility ruling. ' +
  'You may explain what the trial text says; you must not tell the patient ' +
  'whether they personally qualify.\n' +
  '- If the question is about something the excerpts do NOT mention (e.g. a ' +
  'condition or medication not listed), say plainly that this trial does not ' +
  'list it as a criterion — do NOT guess, infer, or extrapolate.\n' +
  '- Set `section` to the part of the trial the answer draws on (e.g. ' +
  '"Inclusion criteria", "Exclusion criteria", "Description"), or "Not found ' +
  "in this trial's text\" when the topic isn't covered.\n" +
  '- Keep `answer` short, plain, and calm.\n' +
  '- Always set `note` to a brief informational-only disclaimer reminding the ' +
  'patient this is informational only and that the trial investigators make ' +
  'the final eligibility decision.'

function buildAskPrompt(
  trial: Trial,
  question: string,
  excerpts: { section: string; text: string }[]
): string {
  const block = excerpts
    .map((e, i) => `[${i + 1}] (${e.section}) ${e.text}`)
    .join('\n')
  return [
    `Trial: ${trial.title}`,
    '',
    'Excerpts from this trial (the ONLY source you may use):',
    block,
    '',
    `Patient's question: ${question}`,
  ].join('\n')
}

aiRouter.post(
  '/ask',
  validateBody(askInputSchema),
  async (req: Request, res: Response) => {
    const { trial_id, question } = req.body as z.infer<typeof askInputSchema>
    const trial = getTrialById(trial_id)
    if (!trial) {
      res.status(404).json({ error: 'Trial not found' })
      return
    }

    console.log(
      `[ai] POST /ai/ask (trial ${trial_id}, model ${config.OPENAI_MODEL}, ` +
        `embeddings ${config.OPENAI_EMBEDDING_MODEL})`
    )
    if (config.AI_DEBUG) {
      console.log('[ai][ask] question:', JSON.stringify(question))
    }

    try {
      // Retrieve the top matches for THIS trial only (never mix trials).
      const excerpts = await retrieve(trial_id, question, 4)

      if (config.AI_DEBUG) {
        console.log(
          `[ai][ask] retrieved ${excerpts.length} chunk(s) for trial ${trial_id}:`,
          JSON.stringify(
            excerpts.map((e) => ({
              section: e.section,
              score: Number(e.score.toFixed(4)),
              preview: e.text.slice(0, 80),
            })),
            null,
            2
          )
        )
      }

      // No indexed text for this trial → answer safely without the model
      // rather than let it invent anything.
      if (excerpts.length === 0) {
        res.json({
          answer:
            "This trial doesn't have enough published text indexed yet to " +
            "answer questions from. It's a good question to raise with the study team.",
          citedSection: "Not found in this trial's text",
          note: ASK_NOTE,
        } satisfies TrialAnswer)
        return
      }

      const result = await llm.completeJSON<z.infer<typeof askAnswerSchema>>({
        system: ASK_SYSTEM_PROMPT,
        user: buildAskPrompt(trial, question, excerpts),
        schema: askAnswerSchema,
        schemaName: 'trial_answer',
        maxTokens: 500,
      })

      // Map onto the frontend `TrialAnswer`; the disclaimer is always ours.
      res.json({
        answer: result.answer,
        citedSection: result.section,
        note: ASK_NOTE,
      } satisfies TrialAnswer)
    } catch (err) {
      sendAiError(res, err, 'ask')
    }
  }
)
