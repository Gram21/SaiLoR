import type { AiMode, ReviewRow } from '../state/aiStore'
import { PROVIDERS } from '../llm/providers'
import { displayPath, parsePath } from '../llm/paths'
import { estimateRun, estimateCost, estimateCostSplit, type TokenEstimate } from '../llm/cost'
import { chatInputBudget } from '../llm/budget'
import type { LlmConfig } from '../llm/types'
import { t, tp, getLanguage, type MessageKey } from '../i18n'

/** "Findings[1]/Claim" → "Findings #2 › Claim". Falls back to the raw path if unparsable. */
export function pathLabel(raw: string): string {
  const segs = parsePath(raw)
  return segs ? displayPath(segs) : raw
}

export function confidenceLabel(confidence: number | null): string {
  return confidence === null ? '—' : `${Math.round(confidence * 100)}%`
}

/**
 * What actually leaves the machine for this target. Mirrors `run()`: a target set
 * to "send the PDF" against a provider that cannot take one silently falls back to
 * the extracted text, and the consent line must not promise otherwise.
 */
export function deliveryOf(cfg: LlmConfig): 'text' | 'pdf' {
  return cfg.attach === 'pdf' && PROVIDERS[cfg.provider].supportsPdf ? 'pdf' : 'text'
}

// [impl->req~llm-430~1]
/** Rough token/request range, plus a cost range when both targets involved
 *  have prices set — see cost.ts. Never blocks Start: called with whatever
 *  page counts are cached so far. */
export function estimateLine(
  mode: AiMode,
  selected: LlmConfig,
  judgeCfg: LlmConfig | null,
  pages: number[],
  fields: number,
  fewShotTokens: number,
  webSearch: boolean,
  /** Answered fields per paper when re-check is on (0 = off): one more prompt-style request per paper. */
  recheckFields: number,
  /** Classify: requests the current paper needs; `approx` when it stands in for every paper. */
  systemOne: { requests: number; approx: boolean } = { requests: 1, approx: false },
): string {
  const input = {
    papers: pages.map((p) => ({ pages: p })),
    mode,
    delivery: deliveryOf(selected),
    fewShotTokens,
    contextTokens: selected.contextTokens,
    systemOneRequests: systemOne.requests,
  }
  let est = estimateRun({ ...input, fieldsPerPaper: fields, webSearch })
  if (recheckFields > 0) {
    const rc = estimateRun({ ...input, fieldsPerPaper: recheckFields })
    const sum = (a: TokenEstimate['low'], b: TokenEstimate['low']) => ({
      inputTokens: a.inputTokens + b.inputTokens,
      outputTokens: a.outputTokens + b.outputTokens,
    })
    est = {
      ...est,
      low: sum(est.low, rc.low),
      high: sum(est.high, rc.high),
      requests: { low: est.requests.low + rc.requests.low, high: est.requests.high + rc.requests.high },
    }
  }
  const cost =
    mode === 'agent' && judgeCfg ? estimateCostSplit(est, selected, judgeCfg) : estimateCost(est, selected)
  const loc = getLanguage()
  const tokens = t(mode === 'classify' && systemOne.approx ? 'ai.estimate.tokensApprox' : 'ai.estimate.tokens', {
    inLow: est.low.inputTokens.toLocaleString(loc),
    inHigh: est.high.inputTokens.toLocaleString(loc),
    outLow: est.low.outputTokens.toLocaleString(loc),
    outHigh: est.high.outputTokens.toLocaleString(loc),
    requests: tp('ai.estimate.requests', est.requests.high, { range: `${est.requests.low}–${est.requests.high}` }),
  })
  return cost
    ? t('ai.estimate.withCost', { tokens, low: `$${cost.low.toFixed(2)}`, high: `$${cost.high.toFixed(2)}` })
    : t('ai.estimate.noCost', { tokens })
}

/** Mid-range tokens per extracted page, between cost.ts's low and high guesses. */
const TOKENS_PER_PAGE = 750

// [impl->req~llm-740~1]
/** Whether the current paper probably exceeds the model's input window, from its page count alone. */
export function trimHint(selected: LlmConfig, mode: AiMode, pages: number | undefined, fewShotTokens: number): string | null {
  if (mode === 'classify' || deliveryOf(selected) === 'pdf' || pages === undefined) return null
  // ponytail: 2000 = cost.ts's low system-prompt guess; a large schema trims more than this predicts.
  const budget = chatInputBudget(selected, { systemTokens: 2000 + fewShotTokens })
  if (budget === null || pages * TOKENS_PER_PAGE <= budget) return null
  const fit = Math.max(1, Math.floor(budget / TOKENS_PER_PAGE))
  return t('ai.trim.hint', { pages, model: selected.model, fit })
}

// [impl->req~llm-300~1]
export const PHASE_LINE: Record<string, MessageKey> = {
  starting: 'ai.phase.starting',
  reading: 'ai.phase.reading',
  parsing: 'ai.phase.parsing',
}

// [impl->req~llm-380~1]
export const MODE_INFO: Record<AiMode, MessageKey> = {
  prompt: 'ai.mode.info.prompt',
  agent: 'ai.mode.info.agent',
  classify: 'ai.mode.info.classify',
}

/** A model with no price entered yet — shown next to a role picker so a blank
 *  cost estimate has an obvious reason. */
export function priceHint(cfg: LlmConfig | null): boolean {
  return !!cfg && (cfg.inputPrice === undefined || cfg.outputPrice === undefined)
}

// [impl->req~llm-390~1]
/** The consequences warning for turning on "annotate all papers", worded to stay
 *  accurate whichever mode is selected — shown both in the one-time confirmation
 *  and, once confirmed, as a standing reminder under the toggle. */
export function allPapersWarning(mode: AiMode, count: number, recheck: boolean, local: boolean): string {
  return t('ai.allPapers.warning', {
    papers: tp('ai.papers.count', count),
    perPaper: t(mode === 'agent' ? 'ai.allPapers.perPaper.agent' : 'ai.allPapers.perPaper.prompt'),
    cost: mode === 'agent' ? `, ${t('ai.allPapers.costAgent')}` : '',
    time: t(mode === 'agent' ? 'ai.allPapers.time.agent' : 'ai.allPapers.time.prompt'),
    location: t(local ? 'ai.allPapers.local' : 'ai.allPapers.remote'),
    recheck: recheck ? ` ${t('ai.allPapers.recheck')}` : '',
  })
}

/** Unique paper IDs in first-seen order across review rows. */
export function paperOrderOf(rows: ReviewRow[]): string[] {
  const order: string[] = []
  for (const r of rows) if (!order.includes(r.paperId)) order.push(r.paperId)
  return order
}
