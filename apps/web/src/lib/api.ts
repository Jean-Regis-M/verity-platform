import { toUtf16Offsets, type Edit } from './text'

export const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/$/, '')

export class ApiError extends Error {}

/** `slow` is called when a request takes long enough that the free server is probably waking up. */
export async function api<T>(path: string, body?: unknown, options: { signal?: AbortSignal; slow?: () => void } = {}): Promise<T> {
  const slowTimer = options.slow ? setTimeout(options.slow, 4000) : undefined
  try {
    for (let attempt = 0; ; attempt++) {
      const timeout = AbortSignal.timeout(75_000)
      const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
      let response: Response
      try {
        response = await fetch(API_URL + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal,
        })
      } catch (error) {
        if (options.signal?.aborted) throw error
        if (attempt < 1) continue
        throw new ApiError(
          'Could not reach the VERITY server. It may be waking up, or your network may block it. Grammar checking still works offline.',
        )
      }
      // a sleeping or restarting host answers 502/503 briefly
      if ((response.status === 502 || response.status === 503) && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 3000))
        continue
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        const detail = Array.isArray(data.detail) ? data.detail.map((d: { field: string; message: string }) => `${d.field}: ${d.message}`).join('; ') : data.detail
        throw new ApiError(detail || `The server returned an error (${response.status}).`)
      }
      return (await response.json()) as T
    }
  } finally {
    clearTimeout(slowTimer)
  }
}

export interface Check {
  name: string
  status: 'pass' | 'warn' | 'fail'
  detail: string
}
export interface Validation {
  verdict: 'pass' | 'review' | 'fail'
  checks: Check[]
  note: string
}
export interface Finding {
  start: number
  end: number
  passage: string
  kind: string
  problem: string
  suggestion: string
  severity: string
}
export type Readability = Record<string, number>

export interface RewriteResult {
  original: string
  revised: string
  edits: Edit[]
  withheld: number
  validation: Validation
  readability: { before: Readability; after: Readability }
  findings: Finding[]
  notes: string[]
}

export interface Match {
  start: number
  end: number
  passage: string
  source_passage: string
  alignment: 'exact' | 'near' | 'paraphrase'
  similarity: number
  matched_tokens: number
  type: string
  explanation: string
  recommendation: string
  attribution: { quoted: boolean; cited: boolean }
  source: { title: string; url: string; author: string; published: string; collection: string; licence: string; retrieved_at: string; key: string }
  discovery: string
  also_in?: { title: string; url: string }[]
}
export interface SimilarityResult {
  matches: Match[]
  summary: Record<string, number>
  sources: (Match['source'] & { discovery: string; matches: number; matched_tokens: number })[]
  semantic_candidates?: { source: Match['source']; discovery: string; sentences: string[] }[]
  coverage?: {
    indexed_corpus_documents: number
    providers: Record<string, { ok: number; failed: number; results: number; error: string }>
    statement: string
    checked_at: string
    search_queries: string[]
  }
}
export interface DetectionResult {
  assessment: { label: string; headline: string; score: number | null; disagreement: number; uncertainty: string; reasons: string[] }
  detectors: {
    name: string
    version: string
    raw_score: number | null
    calibrated: number | null
    processing_ms: number
    error: string
    measured: { auroc?: number }
    explanation: { signals?: { feature: string; pushes_towards: string; strength: number }[]; computed?: string; model?: string }
  }[]
  sections: { start: number; end: number; stylometry: number }[]
  words: number
  model_version: string
  datasets: string[]
  processing_ms: number
  limitations: string[]
  attribution?: { status: string; statement: string }
  readiness?: Readiness
}
export interface Readiness {
  stage: string
  calibrated_for_academic_writing: boolean
  failed_criteria: string[]
  statement: string
}
export interface Intelligence {
  registry: {
    key: string
    kind: string
    provider: string
    public_name: string
    model_id: string
    category: string
    status: string
    license: string
    revision: string
    detection_evaluation: string
    identifiers_observed: string[]
    limitations: string[]
    model_card_url: string
    documentation_url: string
    last_verified: string
  }[]
  updates: { id: string; kind: string; title: string; url: string; retrieved_at: string; status: string; detail: { gates?: { gate: string; result: string }[] } }[]
  sources: { name: string; failures: number; last_success: string; error: string }[]
  metrics: { runs: number; monitoring_success_rate: number | null; last_run: string; failing_sources: number; dead_letter_sources: number; pending: number }
  readiness: Readiness
}

/** Convert the API's code-point offsets to JavaScript offsets, in place. */
export function fixOffsets<T extends { start: number; end: number }>(text: string, items: T[]): T[] {
  const at = toUtf16Offsets(text)
  return items.map((item) => ({ ...item, start: at(item.start), end: at(item.end) }))
}
