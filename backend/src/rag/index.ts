import { config } from '../config.js'
import { llm } from '../ai/llm.js'
import { getAllTrials } from '../db/trials.js'
import {
  getAllChunks,
  getChunkedTrialIds,
  replaceChunksForTrial,
  countChunks,
} from '../db/protocolChunks.js'
import { chunkTrial } from './chunk.js'
import { VectorStore, type RetrievedChunk } from './vectorStore.js'

// RAG service for the "Ask about this trial" grounded Q&A. Owns the in-memory
// vector store and the startup index build. Feature routes call `retrieve()`;
// they never touch the store or the embedder directly.

/** The process-wide in-memory index (loaded from `protocol_chunks` at startup). */
export const store = new VectorStore()

/**
 * Build the RAG index: embed any not-yet-embedded trial (its description +
 * each criterion), persist the chunks, then load the whole index into memory.
 * Idempotent — already-embedded trials are skipped, so restarts are cheap and
 * don't re-spend on embeddings.
 *
 * Never throws: a missing API key or a per-trial embedding failure is logged
 * and the build continues (the Ask feature then degrades to its calm fallback).
 * Logs the final chunk count so an empty index is never silent.
 */
export async function buildRagIndex(): Promise<void> {
  if (!config.OPENAI_API_KEY) {
    console.warn(
      '[rag] OPENAI_API_KEY is not set — skipping index build. ' +
        '"Ask about this trial" will return the calm fallback until a key is configured.'
    )
    store.load(getAllChunks())
    console.log(`[rag] index loaded: ${store.size} chunk(s) from cache`)
    return
  }

  const trials = getAllTrials()
  const alreadyIndexed = getChunkedTrialIds()
  const todo = trials.filter((t) => !alreadyIndexed.has(t.id))

  console.log(
    `[rag] building index: ${trials.length} trial(s), ${todo.length} to embed, ` +
      `${alreadyIndexed.size} cached`
  )

  let embeddedTrials = 0
  for (const trial of todo) {
    const chunks = chunkTrial(trial)
    if (chunks.length === 0) continue
    try {
      const vectors = await llm.embed(chunks.map((c) => c.text))
      replaceChunksForTrial(
        trial.id,
        chunks.map((c, i) => ({ ...c, embedding: vectors[i] }))
      )
      embeddedTrials++
    } catch (err) {
      // Never let one trial abort the whole build — log and move on.
      console.error(
        `[rag] failed to embed trial ${trial.id}:`,
        err instanceof Error ? err.message : String(err)
      )
    }
  }

  store.load(getAllChunks())
  console.log(
    `[rag] index ready: ${store.size} chunk(s) across ${countChunks() > 0 ? getChunkedTrialIds().size : 0} trial(s) ` +
      `(${embeddedTrials} newly embedded)`
  )
}

/**
 * Retrieve the top-`k` most relevant chunks for a question, scoped to ONE
 * trial. Embeds the question with the same model used for the index. Requires a
 * configured API key (throws `LlmError` otherwise) so the route degrades to the
 * calm fallback rather than answering ungrounded.
 */
export async function retrieve(
  trialId: string,
  question: string,
  k = 4
): Promise<RetrievedChunk[]> {
  const vectors = await llm.embed([question])
  const [queryVector] = vectors
  if (config.AI_DEBUG) {
    console.log(
      `[rag] retrieve(trial=${trialId}): embedded question → ${vectors.length} ` +
        `vector(s) of dim ${queryVector?.length ?? 0}; index holds ${store.size} chunk(s)`
    )
  }
  if (!queryVector) return []
  return store.search(trialId, queryVector, k)
}
