import { getPlatform } from '../platform'
import { t, getLanguage } from '../i18n'
import { baseOf } from '../llm/providers'
import { chatInputBudget, estimateTokens, fitPaperText } from '../llm/budget'
import { isLocalHost } from '../llm/modelProfiles'
import type { LlmConfig } from '../llm/types'

/** Shared LLM defaults, input-window budgeting, local-runtime helpers, and IPC
 *  error formatting used by `aiStore`, `aiScreeningStore`, and `store`. */

export const DEFAULT_CONCURRENCY = 2
export const MAX_CONCURRENCY = 4
export const DEFAULT_THRESHOLD = 0.8

/** How much of a paper reached the model after it was cut to fit the window. */
export interface PaperFit {
  pagesKept: number
  pagesTotal: number
  droppedReferences: boolean
}

/** Less paper than this makes a read pointless: report the window as too small instead. */
const MIN_PAPER_TOKENS = 256
/** Room kept for hidden reasoning when a reasoning effort is configured. */
const THINK_RESERVE = 4096

const AGENT_MIN_CONTEXT = 32_000

/** Strip Electron's `Error invoking remote method '...': (Error: )?` wrapper. */
export function stripIpcError(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']*': (Error: )?/,
    '',
  )
}

// [impl->req~llm-741~1]
export function localTruncatedMessage(): string {
  return t('ai.error.localTruncated')
}

// [impl->req~llm-740~1]
/**
 * Cuts `paperText` to what is left of `cfg`'s window after `fixedText` (system
 * prompt, few-shot block and the user-message wrapper) and the reply. Unchanged
 * when the window is unknown. Throws when the fixed parts leave no room.
 */
export function fitForChat(cfg: LlmConfig, fixedText: string, paperText: string): { text: string; fit?: PaperFit } {
  const budget = chatInputBudget(cfg, {
    systemTokens: estimateTokens(fixedText),
    thinkReserve: cfg.reasoningEffort ? THINK_RESERVE : 0,
  })
  if (budget === null) return { text: paperText }
  if (budget < MIN_PAPER_TOKENS) {
    throw new Error(
      t('ai.fit.windowTooSmall', { tokens: cfg.contextTokens!.toLocaleString(getLanguage()) }),
    )
  }
  const f = fitPaperText(paperText, budget)
  if (!f.truncated) return { text: paperText }
  return { text: f.text, fit: { pagesKept: f.pagesKept, pagesTotal: f.pagesTotal, droppedReferences: f.droppedReferences } }
}

// [impl->req~llm-740~1]
/** The review note for a trimmed paper. */
export function describeFit(model: string, fit: PaperFit): string {
  const pages = fit.pagesKept <= 1 ? t('ai.fit.pageOne') : t('ai.fit.pageRange', { last: fit.pagesKept })
  return (
    t('ai.fit.trimmed', { model, pages, total: fit.pagesTotal }) +
    (fit.droppedReferences ? `, ${t('ai.fit.referencesDropped')}` : '')
  )
}

/** The more cut-down of two fits (the paper is judged by the least the model saw). */
export function worseFit(a: PaperFit | undefined, b: PaperFit | undefined): PaperFit | undefined {
  return !a || (b && b.pagesKept < a.pagesKept) ? (b ?? a) : a
}

// [impl->req~llm-743~1]
/** Why Agent mode cannot use this model, or null. Its tool results pile up in the window. */
export function agentContextReason(cfg: Pick<LlmConfig, 'contextTokens'>): string | null {
  return cfg.contextTokens !== undefined && cfg.contextTokens < AGENT_MIN_CONTEXT ? t('ai.agent.contextReason') : null
}

// [impl->req~llm-741~1]
// [impl->req~llm-743~1]
/** Why a run with these models must not start, or null. */
export function startBlocker(
  mode: 'prompt' | 'agent' | 'classify',
  annotator: LlmConfig,
  judge?: LlmConfig | null,
): string | null {
  if (annotator.provider === 'ollama' && !annotator.contextTokens) return t('ai.ollama.contextReason')
  if (mode !== 'agent') return null
  const own = agentContextReason(annotator)
  if (own) return own
  return judge && agentContextReason(judge) ? `${t('ai.agent.contextReason')} ${t('ai.agent.judgeTooSmall')}` : null
}

/** True when the model runs on this machine (app-managed, or a loopback server). */
export function isLocalModel(cfg: LlmConfig): boolean {
  return !!cfg.managed || isLocalHost(baseOf(cfg))
}

// [impl->req~llm-741~1]
/** Where a paper goes for this model, for the consent line. */
export function destinationNote(cfg: LlmConfig): string {
  if (isLocalModel(cfg)) return t('ai.dest.local')
  const host = cfg.systemOneFlavor === 'cloudflare' ? 'api.cloudflare.com' : hostOf(baseOf(cfg))
  return t('ai.dest.remote', { host })
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// [impl->req~llm-742~1]
/**
 * An app-managed local model starts on its first call, which can take seconds
 * and fail; start it here so the run can show that phase and the real error.
 */
export async function ensureLocalModel(cfg: LlmConfig, onStarting: () => void): Promise<void> {
  const rt = cfg.managed ? getPlatform().localRuntime : null
  if (!cfg.managed || !rt) return
  const id = cfg.managed.catalogId
  if ((await rt.status()).some((s) => s.catalogId === id && s.state === 'running')) return
  onStarting()
  try {
    await rt.start(id)
  } catch (err) {
    const msg = stripIpcError(err)
    throw new Error(t('ai.local.couldNotStart', { model: cfg.model || t('ai.local.fallbackModel'), message: msg }))
  }
}
