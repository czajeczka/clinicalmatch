import { z } from 'zod'

// Method 3 of the thesis experiment: zero-shot classification via an LLM
// (gpt-4o-mini, through the shared abstraction in src/ai/llm.ts).
//
// Unlike Method 2, there is no training/cross-validation step here — each
// trial is classified independently by the model, given only its own text
// (the SAME title + brief summary + conditions + interventions field set
// used by Methods 1 and 2, for a fair comparison) and a fixed instruction.
// Determinism is approximated with temperature: 0, but is not guaranteed
// bit-for-bit by the provider — worth noting as a methodological limitation
// in the thesis (unlike Methods 1 and 2, which are exactly reproducible).

export interface LlmClassification {
  result: 'TRUE' | 'FALSE'
  justification: string
}

/** The shape the model must return. */
export const llmClassificationSchema = z.object({
  result: z.enum(['TRUE', 'FALSE']),
  justification: z.string(),
}) satisfies z.ZodType<LlmClassification>

export const LLM_CLASSIFIER_SYSTEM_PROMPT =
  'You are a classifier for a master\u2019s-thesis experiment on clinical-trial ' +
  'discovery. Given a clinical trial\u2019s title, brief summary, conditions and ' +
  'interventions, decide whether the trial is related to NANOTECHNOLOGY ' +
  '(e.g. nanoparticles, nanocarriers, nanomedicine, nanostructured materials, ' +
  'or nanotechnology-based diagnostics/delivery systems used or studied in the ' +
  'trial). Reply with JSON only, matching the schema: `result` is exactly ' +
  '"TRUE" or "FALSE"; `justification` is one concise sentence citing the ' +
  'specific text that drove the decision. Base the decision ONLY on the ' +
  'provided text \u2014 do not assume anything not stated. If the text is ' +
  'ambiguous or only tangentially related, prefer "FALSE".'

/** Build the per-trial user prompt from the same fields every method sees. */
export function buildLlmClassifierPrompt(trial: {
  title: string
  brief_summary: string
  conditions: string
  interventions: string
}): string {
  return [
    `Title: ${trial.title}`,
    `Brief summary: ${trial.brief_summary || '(none provided)'}`,
    `Conditions: ${trial.conditions || '(none provided)'}`,
    `Interventions: ${trial.interventions || '(none provided)'}`,
  ].join('\n')
}
