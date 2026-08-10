import type { Response } from 'express'
import { z } from 'zod'
import { config } from '../config.js'
import { LlmError, describeProviderError } from '../ai/llm.js'

// Shared failure handling for the AI feature routes. A final LLM failure
// (`LlmError`) is a calm, expected outcome for the *client* — it renders an
// inline fallback and the rest of the app keeps working — so it maps to 502
// with a non-alarming message. Anything else is a genuine bug (500).
//
// The client message is calm on purpose, but the *server* is never silent: we
// always log the full reason ([ai] tag, matching the repo's console-logging
// convention) — the summary, the provider error (OpenAI status + body), any
// Zod validation issues, and the stack. And when `AI_DEBUG` is on, we RETURN
// the real reason to the client instead of the calm fallback, so failures can
// be debugged from the UI / curl without reading container logs.

export const AI_UNAVAILABLE_MESSAGE =
  "The assistant couldn't complete this right now. Please try again in a moment."

interface ErrorDetail {
  summary: string
  provider?: string
  validation?: unknown
  stack?: string
}

/** Pull the useful bits out of an error. `LlmError` wraps the original cause
 *  (an OpenAI SDK error with `status`, or a `ZodError` with `issues`), so we
 *  unwrap one level to recover it. */
function detailFor(err: unknown): ErrorDetail {
  const cause =
    err instanceof LlmError ? (err as { cause?: unknown }).cause : undefined
  const root = cause ?? err
  const detail: ErrorDetail = {
    summary: err instanceof Error ? err.message : String(err),
  }
  if (root instanceof z.ZodError) {
    detail.validation = root.issues
  } else if (root && typeof (root as { status?: number }).status === 'number') {
    detail.provider = describeProviderError(root)
  }
  const stackHolder =
    root instanceof Error ? root : err instanceof Error ? err : null
  if (stackHolder?.stack) detail.stack = stackHolder.stack
  return detail
}

/** Respond to an AI-route failure. Logs the full reason server-side (always),
 *  then either returns the real error (AI_DEBUG) or the calm fallback (502 for
 *  an LlmError; anything else rethrows to the generic 500 handler).
 *  `context` labels which endpoint failed, e.g. 'find-matching-trials'. */
export function sendAiError(res: Response, err: unknown, context = 'ai'): void {
  const detail = detailFor(err)
  const status = err instanceof LlmError ? 502 : 500

  // Never silent (suppressed only in tests, where 502s are expected and would
  // spam the reporter).
  if (config.NODE_ENV !== 'test') {
    console.error(`[ai] ${context} failed → HTTP ${status}: ${detail.summary}`)
    if (detail.provider)
      console.error(`[ai] ${context} provider error:`, detail.provider)
    if (detail.validation)
      console.error(
        `[ai] ${context} validation issues:`,
        JSON.stringify(detail.validation, null, 2)
      )
    if (detail.stack) console.error(`[ai] ${context} stack:\n${detail.stack}`)
  }

  if (config.AI_DEBUG) {
    // Debugging: expose the ACTUAL reason instead of the calm fallback.
    res.status(status).json({
      error: detail.summary,
      debug: {
        context,
        status,
        message: detail.summary,
        provider: detail.provider ?? null,
        validation: detail.validation ?? null,
        stack: detail.stack ?? null,
      },
    })
    return
  }

  if (err instanceof LlmError) {
    res.status(502).json({ error: AI_UNAVAILABLE_MESSAGE })
    return
  }
  throw err
}
