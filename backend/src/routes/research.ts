import { Router, type Request, type Response } from 'express'
import {
  listResearchTrials,
  saveKeywordResults,
  listKeywordResults,
  computeMetrics,
} from '../db/researchTrials.js'
import {
  getStoredEmbeddings,
  saveEmbeddings,
  saveEmbeddingResults,
  listEmbeddingResults,
} from '../db/researchEmbeddings.js'
import {
  buildClassifierInput,
  classifyByKeywords,
} from '../research/keywordClassifier.js'
import { NANOTECH_KEYWORDS } from '../research/keywords.js'
import { classifyNearestCentroidCV } from '../research/embeddingClassifier.js'
import {
  LLM_CLASSIFIER_SYSTEM_PROMPT,
  buildLlmClassifierPrompt,
  llmClassificationSchema,
  type LlmClassification,
} from '../research/llmClassifier.js'
import { saveLlmResults, listLlmResults } from '../db/researchLlmResults.js'
import { requireAdmin } from '../middleware/identity.js'
import { sendAiError } from '../lib/aiResponse.js'
import { llm } from '../ai/llm.js'
import { config } from '../config.js'

// Master's-thesis experiment endpoints: frozen 110-trial nanotechnology
// dataset + the classification methods being compared against its ground
// truth. Entirely separate from the live CTIS-backed /trials API.
//
//   GET  /research/trials            — frozen dataset + ground truth
//   GET  /research/keywords          — the frozen keyword dictionary
//   POST /research/keywords/run      — (admin) run Method 1 over the dataset,
//                                       persist results, return them + metrics
//   GET  /research/keywords/results  — last persisted Method 1 run + metrics
//   POST /research/embeddings/run    — (admin) run Method 2 (nearest-centroid,
//                                       5-fold CV over embeddings), persist,
//                                       return results + metrics
//   GET  /research/embeddings/results — last persisted Method 2 run + metrics
//   POST /research/llm/run           — (admin) run Method 3 (zero-shot
//                                       gpt-4o-mini classification, one call
//                                       per trial, no CV), persist, return
//                                       results + metrics
//   GET  /research/llm/results       — last persisted Method 3 run + metrics

export const researchRouter = Router()

researchRouter.get('/trials', (_req: Request, res: Response) => {
  res.json({ items: listResearchTrials() })
})

researchRouter.get('/keywords', (_req: Request, res: Response) => {
  res.json({ keywords: NANOTECH_KEYWORDS })
})

// (admin) Runs the frozen keyword classifier over every trial in the frozen
// dataset, persists per-trial results, and returns them alongside the
// confusion-matrix metrics against ground truth. Idempotent — re-running
// overwrites the previous run's rows (run_at is updated) rather than
// duplicating them, since the classifier and dictionary are both frozen and
// deterministic; there is nothing to "accumulate" across runs.
researchRouter.post(
  '/keywords/run',
  requireAdmin,
  (_req: Request, res: Response) => {
    const trials = listResearchTrials()
    const now = new Date().toISOString()
    const results = trials.map((t) => {
      const input = buildClassifierInput(t)
      const { result, matchedTerms } = classifyByKeywords(input)
      return {
        nct_id: t.nct_id,
        keyword_result: result,
        matched_terms: matchedTerms,
        run_at: now,
      }
    })
    saveKeywordResults(results)

    const metrics = computeMetrics(
      trials.map((t) => ({
        ground_truth: t.ground_truth,
        predicted:
          results.find((r) => r.nct_id === t.nct_id)?.keyword_result ??
          'FALSE',
      }))
    )

    res.json({ results, metrics })
  }
)

researchRouter.get('/keywords/results', (_req: Request, res: Response) => {
  const trials = listResearchTrials()
  const results = listKeywordResults()
  const byId = new Map(results.map((r) => [r.nct_id, r]))

  const rows = trials.map((t) => ({
    nct_id: t.nct_id,
    title: t.title,
    ground_truth: t.ground_truth,
    keyword_result: byId.get(t.nct_id)?.keyword_result ?? null,
    matched_terms: byId.get(t.nct_id)?.matched_terms ?? [],
  }))

  const evaluated = rows.filter(
    (r): r is typeof r & { keyword_result: 'TRUE' | 'FALSE' } =>
      r.keyword_result !== null
  )

  const metrics =
    evaluated.length > 0
      ? computeMetrics(
          evaluated.map((r) => ({
            ground_truth: r.ground_truth,
            predicted: r.keyword_result,
          }))
        )
      : null

  res.json({ rows, metrics })
})

// (admin) Method 2: embeds every trial's input text (title + summary +
// conditions + interventions — the SAME text Method 1 sees, for a fair
// comparison), caching vectors so a re-run never re-pays for a trial already
// embedded with the current model. Classifies via nearest-centroid under
// deterministic 5-fold CV (see research/embeddingClassifier.ts — no manually
// tuned similarity threshold), persists results, returns them + metrics.
researchRouter.post(
  '/embeddings/run',
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const trials = listResearchTrials()
      const cached = getStoredEmbeddings()
      const model = config.OPENAI_EMBEDDING_MODEL

      const missing = trials.filter((t) => {
        const c = cached.get(t.nct_id)
        return !c || c.model !== model
      })
      if (missing.length > 0) {
        const vectors = await llm.embed(
          missing.map((t) => buildClassifierInput(t))
        )
        saveEmbeddings(
          missing.map((t, i) => ({
            nct_id: t.nct_id,
            model,
            embedding: vectors[i],
          }))
        )
        for (let i = 0; i < missing.length; i++) {
          cached.set(missing[i].nct_id, {
            nct_id: missing[i].nct_id,
            model,
            embedding: vectors[i],
          })
        }
      }

      const items = trials.map((t) => ({
        nct_id: t.nct_id,
        embedding: cached.get(t.nct_id)!.embedding,
        ground_truth: t.ground_truth,
      }))
      const classified = classifyNearestCentroidCV(items, 5)
      const now = new Date().toISOString()
      const results = trials.map((t) => {
        const c = classified.get(t.nct_id)!
        return {
          nct_id: t.nct_id,
          embedding_result: c.result,
          fold: c.fold,
          similarity_true: c.similarityTrue,
          similarity_false: c.similarityFalse,
          run_at: now,
        }
      })
      saveEmbeddingResults(results)

      const metrics = computeMetrics(
        trials.map((t) => ({
          ground_truth: t.ground_truth,
          predicted: classified.get(t.nct_id)!.result,
        }))
      )

      res.json({ results, metrics, model, newlyEmbedded: missing.length })
    } catch (err) {
      sendAiError(res, err)
    }
  }
)

researchRouter.get('/embeddings/results', (_req: Request, res: Response) => {
  const trials = listResearchTrials()
  const results = listEmbeddingResults()
  const byId = new Map(results.map((r) => [r.nct_id, r]))

  const rows = trials.map((t) => ({
    nct_id: t.nct_id,
    title: t.title,
    ground_truth: t.ground_truth,
    embedding_result: byId.get(t.nct_id)?.embedding_result ?? null,
    similarity_true: byId.get(t.nct_id)?.similarity_true ?? null,
    similarity_false: byId.get(t.nct_id)?.similarity_false ?? null,
  }))

  const evaluated = rows.filter(
    (r): r is typeof r & { embedding_result: 'TRUE' | 'FALSE' } =>
      r.embedding_result !== null
  )

  const metrics =
    evaluated.length > 0
      ? computeMetrics(
          evaluated.map((r) => ({
            ground_truth: r.ground_truth,
            predicted: r.embedding_result,
          }))
        )
      : null

  res.json({ rows, metrics })
})

// (admin) Method 3: zero-shot classification via the LLM (gpt-4o-mini),
// one call per trial, given the SAME text Methods 1 and 2 see (title +
// summary + conditions + interventions). Unlike Method 2 there is no
// training/CV step — each trial's classification depends only on that
// trial's own text and the fixed system prompt. Calls run with limited
// concurrency (5 at a time) to keep the run fast without hammering the
// provider's rate limits. A single failed call aborts the whole run (via
// sendAiError, same 502 policy as every other AI route) — nothing is
// persisted until every trial has a result, so a re-run after a transient
// failure never leaves partial/mixed-run rows in the database.
const LLM_CLASSIFY_CONCURRENCY = 5

researchRouter.post(
  '/llm/run',
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const trials = listResearchTrials()
      const model = config.OPENAI_MODEL
      const now = new Date().toISOString()

      const classifications = new Array<LlmClassification>(trials.length)
      for (let start = 0; start < trials.length; start += LLM_CLASSIFY_CONCURRENCY) {
        const batch = trials.slice(start, start + LLM_CLASSIFY_CONCURRENCY)
        const batchResults = await Promise.all(
          batch.map((t) =>
            llm.completeJSON<LlmClassification>({
              system: LLM_CLASSIFIER_SYSTEM_PROMPT,
              user: buildLlmClassifierPrompt(t),
              schema: llmClassificationSchema,
              schemaName: 'llm_classification',
              temperature: 0,
              maxTokens: 200,
            })
          )
        )
        batchResults.forEach((r, i) => {
          classifications[start + i] = r
        })
      }

      const results = trials.map((t, i) => ({
        nct_id: t.nct_id,
        llm_result: classifications[i].result,
        justification: classifications[i].justification,
        model,
        run_at: now,
      }))
      saveLlmResults(results)

      const metrics = computeMetrics(
        trials.map((t, i) => ({
          ground_truth: t.ground_truth,
          predicted: classifications[i].result,
        }))
      )

      res.json({ results, metrics, model })
    } catch (err) {
      sendAiError(res, err)
    }
  }
)

researchRouter.get('/llm/results', (_req: Request, res: Response) => {
  const trials = listResearchTrials()
  const results = listLlmResults()
  const byId = new Map(results.map((r) => [r.nct_id, r]))

  const rows = trials.map((t) => ({
    nct_id: t.nct_id,
    title: t.title,
    ground_truth: t.ground_truth,
    llm_result: byId.get(t.nct_id)?.llm_result ?? null,
    justification: byId.get(t.nct_id)?.justification ?? null,
  }))

  const evaluated = rows.filter(
    (r): r is typeof r & { llm_result: 'TRUE' | 'FALSE' } =>
      r.llm_result !== null
  )

  const metrics =
    evaluated.length > 0
      ? computeMetrics(
          evaluated.map((r) => ({
            ground_truth: r.ground_truth,
            predicted: r.llm_result,
          }))
        )
      : null

  res.json({ rows, metrics })
})
