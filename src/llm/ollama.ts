import type { MessageKey } from '../i18n'
import type { LlmConfig } from './types'
import { isRecord } from '../model/json'

/**
 * Renderer-side helpers and shared IPC types for a local Ollama server (native
 * API) and the other local servers (LM Studio, llama.cpp, vLLM) the app can
 * discover. Discovery, manifest sizing, and pull parsing live in
 * `src-tauri/src/ollama.rs`.
 *
 * Why the native `/api/chat` and not Ollama's `/v1/chat/completions`: the
 * OpenAI-compatible route cannot set the context window, and Ollama then
 * silently drops the FRONT of an over-long prompt (the instructions) while
 * answering 200. So every Ollama request sets `options.num_ctx` explicitly and
 * the answer is checked for truncation afterwards.
 */

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)

// ---- Context window ----

/** Conservative ~3 chars/token for sizing Ollama's `num_ctx` (errs higher than
 *  `budget.ts`'s 3.2 so the request window is never undersized). */
const OLLAMA_CHARS_PER_TOKEN = 3
const NUM_CTX_STEP = 1024
const DEFAULT_NUM_CTX = 8192
/** Ollama's reported prompt tokens within this many of num_ctx means the prompt filled the window. */
const TRUNCATION_MARGIN = 64

// [impl->req~llm-720~1]
/**
 * The `num_ctx` to send: prompt + reply (+ hidden reasoning) rounded up to a
 * multiple of 1024, never above the model's own limit when known.
 */
export function computeNumCtx(p: {
  promptTokens: number
  outputReserve: number
  thinkReserve?: number
  modelMax?: number
}): number {
  const need = Math.max(0, p.promptTokens) + Math.max(0, p.outputReserve) + Math.max(0, p.thinkReserve ?? 0)
  const rounded = Math.max(NUM_CTX_STEP, Math.ceil(need / NUM_CTX_STEP) * NUM_CTX_STEP)
  return p.modelMax && p.modelMax > 0 ? Math.min(rounded, p.modelMax) : rounded
}

// [impl->req~llm-720~1]
/**
 * The window for a request: the target's configured one, else sized from the
 * request (never below 8192 — cheap, and small prompts grow across agent rounds).
 */
export function ollamaNumCtx(cfg: Pick<LlmConfig, 'contextTokens'>, promptChars: number, outputReserve: number): number {
  if (cfg.contextTokens && cfg.contextTokens > 0) return cfg.contextTokens
  const computed = computeNumCtx({ promptTokens: Math.ceil(promptChars / OLLAMA_CHARS_PER_TOKEN), outputReserve })
  return Math.max(computed, DEFAULT_NUM_CTX)
}

// [impl->req~llm-721~1]
/**
 * True when Ollama had to cut the prompt. ponytail: prompt-cache reuse can make
 * `prompt_eval_count` smaller than the real prompt, so a truncation after a
 * cache hit can go unseen; real fix is to compare against a client-side count.
 */
export function inputWasTruncated(json: unknown, numCtx: number | undefined): boolean {
  if (!isRecord(json) || numCtx === undefined) return false
  const used = num(json.prompt_eval_count)
  return used !== undefined && used >= numCtx - TRUNCATION_MARGIN
}

const KEEP_ALIVE = '10m'

/** `think` field: off unless an effort is configured; "on" means plain true, a level goes through (gpt-oss). */
function thinkOf(effort: string | undefined): boolean | string {
  if (!effort) return false
  return effort === 'on' || effort === 'true' ? true : effort
}

// [impl->req~llm-720~1]
/**
 * Body for the native `POST /api/chat`. `num_ctx` is always set (see file
 * comment); `num_predict` bounds reasoning + answer together.
 */
export function ollamaChatBody(
  cfg: Pick<LlmConfig, 'model' | 'contextTokens' | 'reasoningEffort'>,
  messages: unknown[],
  tools: unknown[] | undefined,
  maxTokens: number,
): string {
  const promptChars = JSON.stringify(messages).length + (tools ? JSON.stringify(tools).length : 0)
  return JSON.stringify({
    model: cfg.model,
    messages,
    stream: false,
    keep_alive: KEEP_ALIVE,
    think: thinkOf(cfg.reasoningEffort),
    options: { num_ctx: ollamaNumCtx(cfg, promptChars, maxTokens), temperature: 0, num_predict: maxTokens },
    ...(tools?.length ? { tools } : {}),
  })
}

// [impl->req~llm-721~1]
export const INPUT_TRUNCATED_MESSAGE =
  'The local model cut off the start of the prompt (context window too small). Raise the target\'s context size or use a shorter paper.'

/** The `num_ctx` a built `/api/chat` request body carried. */
export function numCtxOfBody(body: string | undefined): number | undefined {
  if (!body) return undefined
  try {
    const parsed = JSON.parse(body) as unknown
    return isRecord(parsed) && isRecord(parsed.options) ? num(parsed.options.num_ctx) : undefined
  } catch {
    return undefined
  }
}

// ---- Response types & live helpers ----

export interface OllamaModel {
  name: string
  sizeBytes: number
  digest?: string
  parameterSize?: string
  quantization?: string
  family?: string
}

// [impl->req~llm-722~1]
/** `GET /api/tags`. */
export function parseTags(json: unknown): OllamaModel[] {
  if (!isRecord(json) || !Array.isArray(json.models)) return []
  return json.models.flatMap((m): OllamaModel[] => {
    if (!isRecord(m)) return []
    const name = str(m.name) ?? str(m.model)
    if (!name) return []
    const d = isRecord(m.details) ? m.details : {}
    return [
      {
        name,
        sizeBytes: num(m.size) ?? 0,
        digest: str(m.digest),
        parameterSize: str(d.parameter_size),
        quantization: str(d.quantization_level),
        family: str(d.family),
      },
    ]
  })
}

export interface OllamaRunning {
  name: string
  sizeBytes: number
  sizeVram: number
  contextLength?: number
  expiresAt?: string
}

// [impl->req~llm-723~1]
/** Where a loaded model runs: all on GPU, split (slow), or CPU only. */
export function gpuStatus(e: Pick<OllamaRunning, 'sizeBytes' | 'sizeVram'>): { kind: 'gpu' | 'split' | 'cpu'; pct: number } {
  if (e.sizeVram <= 0) return { kind: 'cpu', pct: 0 }
  if (e.sizeBytes <= 0 || e.sizeVram >= e.sizeBytes) return { kind: 'gpu', pct: 100 }
  return { kind: 'split', pct: Math.round((e.sizeVram / e.sizeBytes) * 100) }
}

export interface PullProgress {
  status: string
  digest?: string
  total?: number
  completed?: number
  error?: string
}

// ---- Other local servers ----

export type LocalServerKind = 'ollama' | 'lmstudio' | 'llamacpp' | 'vllm' | 'unknown'

export interface LocalServerModel {
  id: string
  contextTokens?: number
  sizeBytes?: number
  loaded?: boolean
}

export interface LocalServerInfo {
  kind: LocalServerKind
  models: LocalServerModel[]
}

// ---- Curated shortlist ----

export interface ShortlistModel {
  tag: string
  label: string
  /** Default (q4) pull size, bytes. Re-verify with the registry manifest at consent time. */
  approxBytes: number
  /** Model's own maximum context, tokens. */
  contextTokens: number
  /** Rough RAM/VRAM to run it comfortably. */
  minRamGB: number
  notes: MessageKey
  verifiedAt: string
}

const GB = 1e9
const VERIFIED = '2026-10-02'
const entry = (
  tag: string,
  label: string,
  gb: number,
  contextTokens: number,
  minRamGB: number,
  notes: MessageKey,
): ShortlistModel => ({ tag, label, approxBytes: Math.round(gb * GB), contextTokens, minRamGB, notes, verifiedAt: VERIFIED })

// Tags checked in the Ollama library on 2026-10-02. Annotation quality (JSON
// output) is NOT benchmarked for any of them. phi4 is excluded: 16K context.
// [impl->req~llm-723~1]
export const OLLAMA_SHORTLIST: ShortlistModel[] = [
  entry('qwen3.5:4b', 'Qwen 3.5 4B', 3.4, 256_000, 8, 'llm.catalog.shortlist.smallest'),
  entry('ministral-3:3b', 'Ministral 3 3B', 3.0, 256_000, 8, 'llm.catalog.shortlist.smallest'),
  entry('qwen3.5:9b', 'Qwen 3.5 9B', 6.6, 256_000, 12, 'llm.catalog.shortlist.default16'),
  entry('gemma4:e4b', 'Gemma 4 E4B', 6.6, 128_000, 12, 'llm.catalog.shortlist.compact'),
  entry('ministral-3:8b', 'Ministral 3 8B', 6.0, 256_000, 12, 'llm.catalog.shortlist.midSize'),
  entry('gemma4:12b', 'Gemma 4 12B', 8.0, 128_000, 16, 'llm.catalog.shortlist.midSize'),
  entry('ministral-3:14b', 'Ministral 3 14B', 9.1, 256_000, 16, 'llm.catalog.shortlist.largerMinistral'),
  entry('gpt-oss:20b', 'gpt-oss 20B', 14, 128_000, 24, 'llm.catalog.shortlist.reasoning'),
  entry('mistral-small3.2', 'Mistral Small 3.2', 15, 128_000, 24, 'llm.catalog.shortlist.largerGeneral'),
  entry('qwen3.6:27b', 'Qwen 3.6 27B', 17, 256_000, 32, 'llm.catalog.shortlist.largest'),
]
