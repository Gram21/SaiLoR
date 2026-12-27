import { splitPages } from './tools'
import type { LlmConfig } from './types'

const DEFAULT_CHARS_PER_TOKEN = 3.2

// [impl->req~llm-710~1]
// [impl->req~llm-712~1]
/** Conservative for scientific text (symbols, numbers, citations); the one place for this heuristic. */
export function estimateTokens(text: string, charsPerToken = DEFAULT_CHARS_PER_TOKEN): number {
  return Math.ceil(text.length / charsPerToken)
}

/** Largest string length whose `estimateTokens` stays at or below `budgetTokens`. */
export function maxCharsForTokens(budgetTokens: number, charsPerToken = DEFAULT_CHARS_PER_TOKEN): number {
  const budget = Math.floor(budgetTokens)
  if (budget <= 0) return 0
  let max = Math.floor(budget * charsPerToken)
  if (Math.ceil(max / charsPerToken) > budget) max--
  return Math.max(0, max)
}

export interface FittedText {
  text: string
  truncated: boolean
  pagesKept: number
  pagesTotal: number
  droppedReferences: boolean
}

// Heading alone on its line, optionally numbered.
const REFERENCES_HEADING = /^[ \t]*(?:\d+[.)]?[ \t]+)?(?:references|bibliography|literaturverzeichnis)[ \t:]*$/im

// [impl->req~llm-712~1]
/**
 * Fits `[page N]`-marked paper text into `budgetTokens`: drops the reference
 * list first, then trailing pages, then cuts inside page 1. Never exceeds the
 * budget.
 */
export function fitPaperText(paperText: string, budgetTokens: number): FittedText {
  const whole = (kept: number, total: number, text: string, truncated: boolean, droppedReferences: boolean): FittedText => ({
    text,
    truncated,
    pagesKept: kept,
    pagesTotal: total,
    droppedReferences,
  })
  const parsed = splitPages(paperText)
  const marked = parsed.length > 0
  const pages = marked ? parsed : [{ page: 1, text: paperText.trim() }]
  const total = pages.length
  if (estimateTokens(paperText) <= budgetTokens) return whole(total, total, paperText, false, false)

  // Drop the reference list: first heading at/after the last third of the text.
  let kept = pages
  let droppedReferences = false
  const sum = pages.reduce((n, p) => n + p.text.length, 0)
  let offset = 0
  for (let i = 0; i < pages.length; i++) {
    const m = REFERENCES_HEADING.exec(pages[i].text)
    if (m && offset + m.index >= (sum * 2) / 3) {
      const head = pages[i].text.slice(0, m.index).trim()
      kept = [...pages.slice(0, i), ...(head ? [{ page: pages[i].page, text: head }] : [])]
      droppedReferences = true
      break
    }
    offset += pages[i].text.length
  }
  if (kept.length === 0) kept = pages.slice(0, 1) // heading on page 1: keep going, the cut below fits it

  const noteFor = (ps: typeof pages) => {
    const omitted = total - ps.length
    return omitted > 0 ? `[... ${omitted} pages omitted to fit the model's context ...]` : droppedReferences ? '[... reference list omitted ...]' : ''
  }
  const render = (ps: typeof pages) => {
    const note = noteFor(ps)
    return [...ps.map((p) => (marked ? `[page ${p.page}]\n${p.text}` : p.text)), note].filter(Boolean).join('\n\n')
  }

  let out = render(kept)
  while (kept.length > 1 && estimateTokens(out) > budgetTokens) {
    kept = kept.slice(0, -1)
    out = render(kept)
  }
  // A single page still too long: clamp the kept text directly before appending the omission note.
  if (estimateTokens(out) > budgetTokens) {
    const maxChars = maxCharsForTokens(budgetTokens)
    const p = kept[0]
    const prefix = marked ? `[page ${p.page}]\n` : ''
    const note = noteFor(kept)
    if (maxChars === 0) {
      out = ''
    } else if (note && note.length <= maxChars) {
      const room = maxChars - prefix.length - 2 - note.length
      out = room > 0 ? `${prefix}${p.text.slice(0, room)}\n\n${note}` : note
    } else {
      out = `${prefix}${p.text}`.slice(0, maxChars)
    }
  }
  return whole(kept.length, total, out, true, droppedReferences)
}

// [impl->req~llm-710~1]
/**
 * Tokens left for paper text in a chat request: the model's window minus what
 * the prompt already spends. Null when the window is unknown (callers send
 * everything, as before).
 */
export function chatInputBudget(
  cfg: Pick<LlmConfig, 'contextTokens'>,
  r: { systemTokens: number; fewShotTokens?: number; outputReserve?: number; thinkReserve?: number },
): number | null {
  if (!cfg.contextTokens) return null
  const reserved = r.systemTokens + (r.fewShotTokens ?? 0) + (r.outputReserve ?? 4096) + (r.thinkReserve ?? 0)
  return Math.max(0, cfg.contextTokens - reserved)
}
