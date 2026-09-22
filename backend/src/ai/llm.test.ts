import { describe, it, expect, vi } from 'vitest'
import { z } from 'zod'
import { createLlmClient, LlmError } from './llm.js'

// Unit tests for the LLM abstraction layer. We inject a fake `fetch` so no real
// network call happens — the OpenAI SDK runs against our canned responses.

const resultSchema = z.object({
  verdict: z.enum(['likely', 'possibly', 'unlikely']),
  headline: z.string(),
})

/** Build a Response the OpenAI SDK will parse as a chat completion. */
function completionResponse(content: string): Response {
  return new Response(
    JSON.stringify({
      id: 'cmpl-test',
      object: 'chat.completion',
      created: 0,
      model: 'gpt-4o-mini',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

const CALL = {
  system: 'system',
  user: 'user',
  schema: resultSchema,
  schemaName: 'result',
} as const

describe('createLlmClient.completeJSON', () => {
  it('validates and returns good JSON', async () => {
    const fetchImpl = vi.fn(async () =>
      completionResponse(
        JSON.stringify({ verdict: 'likely', headline: 'Looks good' })
      )
    )
    const client = createLlmClient({
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    const out = await client.completeJSON(CALL)

    expect(out).toEqual({ verdict: 'likely', headline: 'Looks good' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('retries once then throws LlmError on repeated malformed output', async () => {
    // Not valid JSON → JSON.parse throws → retryable → retried once → still bad.
    const fetchImpl = vi.fn(async () => completionResponse('not-json-at-all'))
    const client = createLlmClient({
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    await expect(client.completeJSON(CALL)).rejects.toBeInstanceOf(LlmError)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('retries once then throws LlmError when JSON fails schema validation', async () => {
    const fetchImpl = vi.fn(async () =>
      completionResponse(JSON.stringify({ verdict: 'maybe', headline: 1 }))
    )
    const client = createLlmClient({
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    await expect(client.completeJSON(CALL)).rejects.toBeInstanceOf(LlmError)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('throws LlmError immediately when the API key is empty (no network call)', async () => {
    const fetchImpl = vi.fn(async () =>
      completionResponse(JSON.stringify({ verdict: 'likely', headline: 'x' }))
    )
    const client = createLlmClient({
      apiKey: '',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    await expect(client.completeJSON(CALL)).rejects.toBeInstanceOf(LlmError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

/** Build a Response the OpenAI SDK will parse as an embeddings response. */
function embeddingsResponse(vectors: number[][]): Response {
  return new Response(
    JSON.stringify({
      object: 'list',
      model: 'text-embedding-3-small',
      data: vectors.map((embedding, index) => ({
        object: 'embedding',
        index,
        embedding,
      })),
      usage: { prompt_tokens: 1, total_tokens: 1 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

describe('createLlmClient.embed', () => {
  it('returns one vector per input, in order', async () => {
    const fetchImpl = vi.fn(async () =>
      embeddingsResponse([
        [0.1, 0.2],
        [0.3, 0.4],
      ])
    )
    const client = createLlmClient({
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    const out = await client.embed(['a', 'b'])

    expect(out).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('returns an empty array for empty input without calling the API', async () => {
    const fetchImpl = vi.fn()
    const client = createLlmClient({
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    expect(await client.embed([])).toEqual([])
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('batches more than 96 inputs into multiple requests, preserving order', async () => {
    let calls = 0
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      calls++
      const body = JSON.parse(String(init.body)) as { input: string[] }
      return embeddingsResponse(body.input.map((_, i) => [calls, i]))
    })
    const client = createLlmClient({
      apiKey: 'test-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    const texts = Array.from({ length: 130 }, (_, i) => `text-${i}`)

    const out = await client.embed(texts)

    expect(fetchImpl).toHaveBeenCalledTimes(2) // 96 + 34
    expect(out).toHaveLength(130)
    expect(out[0]).toEqual([1, 0])
    expect(out[96]).toEqual([2, 0]) // first item of the second batch
  })

  it('throws LlmError immediately when the API key is empty (no network call)', async () => {
    const fetchImpl = vi.fn(async () => embeddingsResponse([[0.1]]))
    const client = createLlmClient({
      apiKey: '',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    await expect(client.embed(['x'])).rejects.toBeInstanceOf(LlmError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
