import type { LlmConfig, LlmHttpRequest, Provider } from './types'
import { API_KEY_SENTINEL } from './types'
import { ollamaChatBody } from './ollama'
import { isRecord } from '../model/json'

/**
 * Everything that differs between the LLM vendors: where to POST, how to
 * authenticate, how to shape the body, how to read the answer back out.
 *
 * Two rules hold for every provider here: no API key (headers carry
 * `API_KEY_SENTINEL`, substituted by the main process, see `types.ts`), and
 * no throwing on a bad response (`extractText` degrades to `''`, `extractError`
 * always yields something readable).
 */

// [impl->req~llm-20~1]
export interface ProviderInfo {
  id: Provider
  label: string
  defaultBaseUrl: string
  /** Whether the user may edit baseUrl (true only for 'openai-compatible'). */
  editableBaseUrl: boolean
  /** Whether this provider can accept a PDF natively (the fallback path). */
  supportsPdf: boolean
  /**
   * False only for `openai-compatible`: an arbitrary self-hosted server has no
   * safe-to-assume list-models endpoint/shape, so this app never queries it —
   * the reviewer types the model name and it's never validated for this provider.
   */
  supportsModelListing: boolean
  // [impl->req~llm-620~1]
  /**
   * Whether agent mode can enable this provider's built-in web search
   * alongside our function tools (chat.ts `webSearch`). Decisions, checked
   * against docs 2026-09: anthropic (server tool web_search_20250305,
   * platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool) and
   * openrouter (plugin {id:'web'}, openrouter.ai/docs/guides/features/plugins/web-search)
   * yes. google: google_search + functionDeclarations only for Gemini 3 in the
   * Interactions API (ai.google.dev/gemini-api/docs/tool-combination), not the
   * generateContent path used here. openai: full web_search tool is Responses-API
   * only; Chat Completions has only dedicated search models
   * (developers.openai.com/api/docs/guides/tools-web-search). Rest: no equivalent.
   */
  supportsWebSearch: boolean
  /**
   * Output-length param for an OpenAI-shaped body (ignored by `anthropic`/`google`,
   * which have their own fields). Not uniform across "OpenAI-compatible" APIs:
   * OpenAI's newer models and xAI/Groq reject `max_tokens` in favor of
   * `max_completion_tokens`, while OpenRouter/Mistral/DeepSeek/self-hosted
   * servers still expect `max_tokens`. Verified per-provider in providers.test.ts.
   */
  tokenParam: 'max_tokens' | 'max_completion_tokens'
}

// [impl->req~llm-10~1]
// [impl->req~llm-110~1]
export const PROVIDERS: Record<Provider, ProviderInfo> = {
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com',
    editableBaseUrl: false,
    supportsPdf: true,
    supportsModelListing: true,
    supportsWebSearch: true,
    tokenParam: 'max_tokens', // unused: Anthropic has its own body shape below
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com',
    editableBaseUrl: false,
    supportsPdf: true,
    supportsModelListing: true,
    supportsWebSearch: false,
    // Required by o-series/current GPT models (OpenAI rejects `max_tokens` on
    // them); still accepted on older models, so this name is safe to send always.
    tokenParam: 'max_completion_tokens',
  },
  google: {
    id: 'google',
    label: 'Google (Gemini)',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    editableBaseUrl: false,
    supportsPdf: true,
    supportsModelListing: true,
    supportsWebSearch: false,
    tokenParam: 'max_tokens', // unused: Gemini has its own body shape below
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api',
    editableBaseUrl: false,
    supportsPdf: true,
    supportsModelListing: true,
    supportsWebSearch: true,
    // OpenRouter fronts many backends behind one contract and documents
    // `max_tokens`; it does the per-backend translation, not the caller.
    tokenParam: 'max_tokens',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    defaultBaseUrl: 'https://api.groq.com/openai',
    editableBaseUrl: false,
    // No inline document/file input on chat completions — text only.
    supportsPdf: false,
    supportsModelListing: true,
    supportsWebSearch: false,
    tokenParam: 'max_completion_tokens',
  },
  mistral: {
    id: 'mistral',
    label: 'Mistral',
    defaultBaseUrl: 'https://api.mistral.ai',
    editableBaseUrl: false,
    // Mistral only accepts a PDF via `document_url` (a fetchable URL); no
    // inline-base64 variant, and a local file has no URL to give it.
    supportsPdf: false,
    supportsModelListing: true,
    supportsWebSearch: false,
    tokenParam: 'max_tokens',
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com',
    editableBaseUrl: false,
    supportsPdf: false, // text-only; no file/vision input on any current model
    supportsModelListing: true,
    supportsWebSearch: false,
    tokenParam: 'max_tokens',
  },
  xai: {
    id: 'xai',
    label: 'xAI (Grok)',
    defaultBaseUrl: 'https://api.x.ai',
    editableBaseUrl: false,
    // Grok requires uploading a file first and referencing its id in a second
    // call; this app only sends single-request inline attachments.
    supportsPdf: false,
    supportsModelListing: true,
    supportsWebSearch: false,
    tokenParam: 'max_completion_tokens',
  },
  'openai-compatible': {
    id: 'openai-compatible',
    label: 'OpenAI-compatible',
    defaultBaseUrl: '',
    editableBaseUrl: true,
    // A self-hosted server (llama.cpp, LM Studio, vLLM…) almost never takes a PDF.
    supportsPdf: false,
    supportsModelListing: false,
    supportsWebSearch: false,
    // The de facto standard these servers implement; no confirmed support for
    // the OpenAI-specific `max_completion_tokens` rename.
    tokenParam: 'max_tokens',
  },
  // [impl->req~llm-520~1]
  systemone: {
    id: 'systemone',
    label: 'System One (Jev-compatible)',
    // TypeSafe's hosted Jev; a local `laya-serve` (e.g. http://localhost:8000)
    // is the other documented target — hence editable, unlike the other
    // fixed-URL providers.
    defaultBaseUrl: 'https://api.typesafe.ai',
    editableBaseUrl: true,
    // A closed-form decision model, not a chat completion — no document input,
    // no listing endpoint, no reasoning-effort dial. See `systemone.ts`, which
    // builds and parses this provider's one request shape (`/v1/systemone`)
    // itself; `buildRequest`/`extractText` below never handle it.
    supportsPdf: false,
    supportsModelListing: false,
    supportsWebSearch: false,
    tokenParam: 'max_tokens', // unused — systemone.ts builds its own request body
  },
  // [impl->req~llm-720~1]
  ollama: {
    id: 'ollama',
    label: 'Ollama (local)',
    defaultBaseUrl: 'http://localhost:11434',
    editableBaseUrl: true,
    supportsPdf: false,
    supportsModelListing: true,
    supportsWebSearch: false,
    // Native /api/chat (see ollama.ts): output length is options.num_predict.
    tokenParam: 'max_tokens',
  },
}

export const PROVIDER_LIST: ProviderInfo[] = Object.values(PROVIDERS)

/** The paper, as handed to the model. */
export type PaperPart =
  | { kind: 'text'; text: string }
  | { kind: 'pdf'; base64: string; filename: string }

/**
 * On reasoning-capable models, hidden reasoning tokens share the output budget
 * with the visible answer, so long reasoning can exhaust it before any visible
 * text is written (a silent "cut off with no text", not an error). There's no
 * reliable cross-provider way to disable reasoning, so generous headroom is
 * the mitigation — costs nothing on ordinary models since they stop early anyway.
 */
export const DEFAULT_MAX_TOKENS = 8192

/** Accompanies an attached PDF: both APIs want the attachment next to some
 * text, and an attachment-only turn is undefined behaviour on some servers. */
const PDF_USER_TEXT = 'The paper is attached as a PDF. Annotate it as instructed.'

const CHAT_PATH = '/v1/chat/completions'
const OLLAMA_CHAT_PATH = '/api/chat'

/**
 * Append `path` to `base` without duplicating what the user already typed —
 * a user-supplied `openai-compatible` base may already include `/v1` or the
 * full `/v1/chat/completions`, so we add only whatever suffix of `path` is missing.
 */
export function join(base: string, path: string): string {
  const b = base.trim().replace(/\/+$/, '')
  const p = path.startsWith('/') ? path : `/${path}`
  const segs = p.split('/').filter(Boolean)

  for (let i = segs.length; i > 0; i--) {
    const overlap = `/${segs.slice(0, i).join('/')}`
    if (b.toLowerCase().endsWith(overlap.toLowerCase())) {
      const rest = segs.slice(i)
      return rest.length === 0 ? b : `${b}/${rest.join('/')}`
    }
  }
  return b + p
}

/** The endpoint root actually in use: the configured one, or the provider's fixed default. */
export function baseOf(cfg: LlmConfig): string {
  const configured = cfg.baseUrl?.trim() ?? ''
  return configured || PROVIDERS[cfg.provider].defaultBaseUrl
}

export function anthropicContent(user: PaperPart): unknown[] {
  if (user.kind === 'text') return [{ type: 'text', text: user.text }]
  return [
    {
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: user.base64 },
    },
    { type: 'text', text: PDF_USER_TEXT },
  ]
}

// [impl->req~llm-280~1]
export function openaiContent(user: PaperPart): unknown {
  // A plain string keeps the text path portable: some OpenAI-compatible servers
  // don't know the newer parts-array form.
  if (user.kind === 'text') return user.text
  return [
    {
      type: 'file',
      file: {
        filename: user.filename,
        file_data: `data:application/pdf;base64,${user.base64}`,
      },
    },
    { type: 'text', text: PDF_USER_TEXT },
  ]
}

/** Gemini's `Part[]` shape: a plain string user turn becomes one text part. */
export function googleParts(user: PaperPart): unknown[] {
  if (user.kind === 'text') return [{ text: user.text }]
  return [
    { inline_data: { mime_type: 'application/pdf', data: user.base64 } },
    { text: PDF_USER_TEXT },
  ]
}

/**
 * Gemini 3.x takes named `thinkingLevel`, 2.5.x takes numeric `thinkingBudget`
 * — mutually exclusive; sending both is an error.
 */
export function googleThinkingMechanism(id: string): 'level' | 'budget' {
  return /^gemini-3/.test(id) ? 'level' : 'budget'
}

/** Token counts standing in for "low/medium/high" on 2.5-era models; within
 * the documented range for every 2.5-series model (128–32768 on 2.5 Pro). */
export const GOOGLE_BUDGET_BY_LEVEL: Record<string, number> = { low: 2000, medium: 8000, high: 24000 }

/** Anthropic's reasoning-effort fields: adaptive thinking must be turned on for
 *  `output_config.effort` to have anything to apply to. `{}` when no effort is set. */
function anthropicThinkingFields(effort?: string): Record<string, unknown> {
  return effort ? { thinking: { type: 'adaptive' }, output_config: { effort } } : {}
}

/** Gemini's `thinkingConfig`, or null when no effort is set — the two shapes
 *  (`thinkingLevel` vs `thinkingBudget`) are mutually exclusive on one request. */
function googleThinkingConfig(model: string, effort?: string): Record<string, unknown> | null {
  if (!effort) return null
  return googleThinkingMechanism(model) === 'level'
    ? { thinkingLevel: effort }
    : { thinkingBudget: GOOGLE_BUDGET_BY_LEVEL[effort] ?? GOOGLE_BUDGET_BY_LEVEL.medium }
}

/** The OpenAI-family reasoning-effort field: OpenRouter nests its own dial,
 *  every other provider in this family takes a flat field. `{}` when unset. */
function openaiReasoningFields(provider: Provider, effort?: string): Record<string, unknown> {
  if (!effort) return {}
  return provider === 'openrouter' ? { reasoning: { effort } } : { reasoning_effort: effort }
}

export type WireFormat = 'anthropic' | 'google' | 'ollama' | 'openai'

export function wireFormatOf(provider: Provider): WireFormat {
  if (provider === 'anthropic' || provider === 'google' || provider === 'ollama') return provider
  return 'openai'
}

export interface WireBodyOptions {
  maxTokens: number
  cacheSystem?: boolean
  tools?: unknown[]
  plugins?: unknown[]
}

interface WireFormatAdapter {
  endpoint(cfg: LlmConfig, base: string): { url: string; headers: Record<string, string> }
  singleTurnMessages(user: PaperPart): unknown[]
  buildBody(cfg: LlmConfig, system: string, messages: unknown[], opts: WireBodyOptions): string
  extractText(json: Record<string, unknown>): string
  wasTruncated(json: Record<string, unknown>): boolean
}

function textOfParts(parts: unknown[]): string {
  return parts
    .map((p) => (isRecord(p) && typeof p.text === 'string' ? p.text : ''))
    .join('')
}

const WIRE_FORMATS: Record<WireFormat, WireFormatAdapter> = {
  anthropic: {
    endpoint: (_cfg, base) => ({
      url: join(base, '/v1/messages'),
      headers: {
        'content-type': 'application/json',
        'x-api-key': API_KEY_SENTINEL,
        'anthropic-version': '2023-06-01',
      },
    }),
    singleTurnMessages: (user) => [{ role: 'user', content: anthropicContent(user) }],
    buildBody: (cfg, system, messages, opts) =>
      JSON.stringify({
        model: cfg.model,
        max_tokens: opts.maxTokens,
        system: opts.cacheSystem
          ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }]
          : system,
        messages,
        ...(opts.tools?.length ? { tools: opts.tools } : {}),
        ...anthropicThinkingFields(cfg.reasoningEffort),
      }),
    extractText: (json) => {
      const content = json.content
      if (!Array.isArray(content)) return ''
      // Anthropic returns a list of blocks; only the text ones carry the answer,
      // anything else (thinking, tool_use…) is not ours to read.
      return content
        .map((b) => (isRecord(b) && b.type === 'text' && typeof b.text === 'string' ? b.text : ''))
        .join('')
    },
    wasTruncated: (json) => json.stop_reason === 'max_tokens',
  },
  google: {
    // Model lives in the URL path, not the body — a genuinely different shape
    // than the OpenAI family. Auth uses the `x-goog-api-key` header (Google's
    // documented alternative to `?key=`) so the key never sits in a URL, matching
    // this app's header-only sentinel-substitution.
    endpoint: (cfg, base) => ({
      url: join(base, `/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`),
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': API_KEY_SENTINEL,
      },
    }),
    singleTurnMessages: (user) => [{ role: 'user', parts: googleParts(user) }],
    buildBody: (cfg, system, contents, opts) => {
      const thinkingConfig = googleThinkingConfig(cfg.model, cfg.reasoningEffort)
      return JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: system }] },
        ...(opts.tools?.length ? { tools: opts.tools } : {}),
        generationConfig: {
          maxOutputTokens: opts.maxTokens,
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      })
    },
    extractText: (json) => {
      const candidates = json.candidates
      if (!Array.isArray(candidates) || candidates.length === 0) return ''
      const content = candidates[0]
      if (!isRecord(content) || !isRecord(content.content)) return ''
      const parts = content.content.parts
      // A part can carry only a thoughtSignature and no text (thinking models),
      // so filter rather than assume every part has one.
      if (!Array.isArray(parts)) return ''
      return textOfParts(parts)
    },
    wasTruncated: (json) => {
      const candidates = json.candidates
      if (!Array.isArray(candidates) || candidates.length === 0) return false
      const first = candidates[0]
      return isRecord(first) && first.finishReason === 'MAX_TOKENS'
    },
  },
  ollama: {
    endpoint: (_cfg, base) => ({
      url: join(base, OLLAMA_CHAT_PATH),
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${API_KEY_SENTINEL}` },
    }),
    singleTurnMessages: (user) => {
      if (user.kind === 'pdf') throw new Error('Ollama cannot take a PDF; attach the paper as text.')
      return [{ role: 'user', content: user.text }]
    },
    buildBody: (cfg, system, messages, opts) =>
      ollamaChatBody(
        cfg,
        [{ role: 'system', content: system }, ...messages],
        opts.tools,
        opts.maxTokens,
      ),
    extractText: (json) =>
      isRecord(json.message) && typeof json.message.content === 'string' ? json.message.content : '',
    wasTruncated: (json) => json.done_reason === 'length',
  },
  openai: {
    endpoint: (_cfg, base) => ({
      url: join(base, CHAT_PATH),
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${API_KEY_SENTINEL}`,
      },
    }),
    singleTurnMessages: (user) => [{ role: 'user', content: openaiContent(user) }],
    buildBody: (cfg, system, messages, opts) => {
      const { tokenParam } = PROVIDERS[cfg.provider]
      return JSON.stringify({
        model: cfg.model,
        [tokenParam]: opts.maxTokens,
        messages: [{ role: 'system', content: system }, ...messages],
        ...(opts.tools?.length ? { tools: opts.tools } : {}),
        ...(opts.plugins?.length ? { plugins: opts.plugins } : {}),
        ...openaiReasoningFields(cfg.provider, cfg.reasoningEffort),
      })
    },
    extractText: (json) => {
      const choices = json.choices
      if (!Array.isArray(choices) || choices.length === 0) return ''
      const first = choices[0]
      if (!isRecord(first)) return ''
      const message = first.message
      if (!isRecord(message)) return ''
      const content = message.content
      if (typeof content === 'string') return content
      if (Array.isArray(content)) return textOfParts(content)
      return ''
    },
    wasTruncated: (json) => {
      const choices = json.choices
      if (!Array.isArray(choices) || choices.length === 0) return false
      const first = choices[0]
      return isRecord(first) && first.finish_reason === 'length'
    },
  },
}

/** Shared wire-request assembly for both single-shot (`buildRequest`) and multi-turn (`buildChatRequest`). */
export function buildWireRequest(
  cfg: LlmConfig,
  system: string,
  messages: unknown[],
  opts: WireBodyOptions,
): LlmHttpRequest & { body: string } {
  const adapter = WIRE_FORMATS[wireFormatOf(cfg.provider)]
  return {
    configId: cfg.id,
    ...adapter.endpoint(cfg, baseOf(cfg)),
    body: adapter.buildBody(cfg, system, messages, opts),
  }
}

// [impl->req~llm-720~1]
export function buildRequest(
  cfg: LlmConfig,
  system: string,
  user: PaperPart,
  opts?: { maxTokens?: number },
): LlmHttpRequest & { body: string } {
  const adapter = WIRE_FORMATS[wireFormatOf(cfg.provider)]
  return buildWireRequest(cfg, system, adapter.singleTurnMessages(user), {
    maxTokens: opts?.maxTokens ?? DEFAULT_MAX_TOKENS,
  })
}

// [impl->req~llm-310~1]
/** Pull the assistant's text out of a provider's JSON response. Returns '' if absent. */
export function extractText(provider: Provider, json: unknown): string {
  if (!isRecord(json)) return ''
  return WIRE_FORMATS[wireFormatOf(provider)].extractText(json)
}

/**
 * True when a (2xx) response was cut off by the token budget rather than the
 * model finishing on its own. Lets a caller distinguish "nothing to say" from
 * "cut off before it could say anything" (which `extractText` alone can't).
 */
export function wasTruncated(provider: Provider, json: unknown): boolean {
  if (!isRecord(json)) return false
  return WIRE_FORMATS[wireFormatOf(provider)].wasTruncated(json)
}

/** Keep an error readable in the UI: an HTML error page or a huge body helps nobody. */
function truncate(s: string, max = 200): string {
  const flat = s.trim().replace(/\s+/g, ' ')
  return flat.length <= max ? flat : `${flat.slice(0, max)}…`
}

// [impl->req~llm-713~1]
export function extractError(provider: Provider, status: number, body: string): string {
  const label = PROVIDERS[provider]?.label ?? provider
  const fallback = body.trim()
    ? `${label}: HTTP ${status} — ${truncate(body)}`
    : `${label}: HTTP ${status}`

  let json: unknown
  try {
    json = JSON.parse(body) as unknown
  } catch {
    return fallback
  }
  if (!isRecord(json)) return fallback

  // The usual shape is { error: { message } }, but plenty of servers flatten it
  // to { error: "…" } or { message: "…" }.
  const error = json.error
  if (isRecord(error) && typeof error.message === 'string' && error.message.trim()) {
    return `${label}: ${error.message.trim()}`
  }
  if (typeof error === 'string' && error.trim()) {
    const hint = provider === 'ollama' && status === 404 && /not found/i.test(error) ? ' — pull the model first' : ''
    return `${label}: ${error.trim()}${hint}`
  }
  if (typeof json.message === 'string' && json.message.trim()) {
    return `${label}: ${json.message.trim()}`
  }
  // Cloudflare envelope: { success: false, errors: [{ code, message }] }.
  const first = Array.isArray(json.errors) ? json.errors[0] : undefined
  if (isRecord(first) && typeof first.message === 'string' && first.message.trim()) {
    return `${label}: ${first.message.trim()}${typeof first.code === 'number' ? ` (code ${first.code})` : ''}`
  }
  return fallback
}
