import { useEffect, useRef, useState, type RefObject } from 'react'
import { useStore } from '../../state/store'
import { normalize } from '../../llm/verify'

// In-PDF search uses the CSS Custom Highlight API to tint matches without
// mutating react-pdf's text-layer DOM. Not in the TS lib yet, so reach for
// it dynamically and degrade gracefully.
const HL_NAME = 'slr-pdf-search'
const HL_NAME_ACTIVE = 'slr-pdf-search-active'
const highlightRegistry: Map<string, unknown> | undefined =
  typeof CSS !== 'undefined' ? (CSS as unknown as { highlights?: Map<string, unknown> }).highlights : undefined
const HighlightCtor: (new (...ranges: Range[]) => unknown) | undefined = (
  globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }
).Highlight
const canHighlight = !!highlightRegistry && !!HighlightCtor

function clearHighlights() {
  highlightRegistry?.delete(HL_NAME)
  highlightRegistry?.delete(HL_NAME_ACTIVE)
}

/** Find all ranges matching `query` within each text layer under `root`.
 *  Case-insensitive unless `caseSensitive` is set. */
function findMatches(root: HTMLElement, query: string, caseSensitive: boolean): Range[] {
  const ranges: Range[] = []
  const needle = caseSensitive ? query : query.toLowerCase()
  if (!needle) return ranges
  // [impl->req~pdf-50~1]
  const layers = root.querySelectorAll<HTMLElement>('.react-pdf__Page__textContent')
  layers.forEach((layer) => {
    // Concatenate the layer's text nodes so matches can span multiple spans.
    // [impl->req~pdf-55~1]
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
    // [impl->req~pdf-55~1]
    const nodes: Text[] = []
    const starts: number[] = []
    let hay = ''
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      starts.push(hay.length)
      nodes.push(n as Text)
      hay += (n as Text).data
    }
    const lower = caseSensitive ? hay : hay.toLowerCase()
    const locate = (offset: number): { node: Text; offset: number } | null => {
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (starts[i] <= offset) return { node: nodes[i], offset: offset - starts[i] }
      }
      return null
    }
    let idx = lower.indexOf(needle)
    while (idx !== -1) {
      const start = locate(idx)
      const end = locate(idx + needle.length)
      if (start && end) {
        const range = document.createRange()
        range.setStart(start.node, start.offset)
        range.setEnd(end.node, end.offset)
        ranges.push(range)
      }
      idx = lower.indexOf(needle, idx + needle.length)
    }
  })
  return ranges
}

// [impl->req~llm-460~1]
/**
 * Ranges matching an AI evidence quote, for the "jump from evidence to PDF"
 * flow (see `pdfFindRequest`). Extracted text never matches a PDF's text
 * layer byte-for-byte (curly quotes, ligatures, line-break hyphenation), so
 * this tries progressively looser queries via `findMatches` and stops at the
 * first that hits: the quote as-is, then normalized (straight quotes, no
 * hyphenation), then its first 8/5/3 words — landing near the passage beats
 * finding nothing.
 */
function findQuoteRanges(root: HTMLElement, quote: string): Range[] {
  const direct = findMatches(root, quote, false)
  if (direct.length > 0) return direct
  const normQuote = normalize(quote)
  if (!normQuote) return []
  const normed = findMatches(root, normQuote, false)
  if (normed.length > 0) return normed
  const words = normQuote.split(' ').filter(Boolean)
  for (const n of [8, 5, 3]) {
    if (words.length <= n) continue
    const found = findMatches(root, words.slice(0, n).join(' '), false)
    if (found.length > 0) return found
  }
  return []
}

interface UsePdfSearchOptions {
  containerRef: RefObject<HTMLDivElement | null>
  paperId: string | null
  numPages: number
  textRenderTick: number
  pageNumberForNode: (node: Node | null) => number | null
  setCurrentPage: (page: number) => void
}

/** Manages in-PDF text search, CSS Custom Highlight painting, Ctrl/Cmd+F, and AI evidence quote jumps. */
export function usePdfSearch({
  containerRef,
  paperId,
  numPages,
  textRenderTick,
  pageNumberForNode,
  setCurrentPage,
}: UsePdfSearchOptions) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false)
  // `findMatches` walks every page's text layer — real work for a long
  // document, so debounce it; the input still reflects `query` immediately.
  const [debouncedQuery, setDebouncedQuery] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 150)
    return () => window.clearTimeout(timer)
  }, [query])
  const [matchCount, setMatchCount] = useState(0)
  const [activeMatch, setActiveMatch] = useState(0)
  const matchesRef = useRef<Range[]>([])
  const searchInputRef = useRef<HTMLInputElement>(null)

  const focusSearchInput = () => {
    const el = searchInputRef.current
    if (!el) return
    el.focus()
    el.select()
  }

  const openSearch = () => {
    // If already open, focus now; the effect below covers the just-opened case
    // (the input isn't mounted yet on the open transition).
    setSearchOpen(true)
    focusSearchInput()
  }

  // Focus the search field once it mounts on open, so the user can type at once.
  useEffect(() => {
    if (searchOpen) focusSearchInput()
  }, [searchOpen])

  const closeSearch = () => {
    setSearchOpen(false)
    clearHighlights()
  }

  const goToMatch = (dir: 1 | -1) => {
    const n = matchesRef.current.length
    if (n === 0) return
    setActiveMatch((prev) => (prev + dir + n) % n)
  }

  // Ctrl/Cmd+F opens the search bar and focuses it (overriding the browser find).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault()
        openSearch()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Clear highlights when the viewer unmounts.
  useEffect(() => clearHighlights, [])

  // (Re)compute matches when the (debounced) query, page set, or a text layer
  // finishes rendering changes. Recomputes against text layers already in the DOM.
  useEffect(() => {
    if (!searchOpen || !debouncedQuery) {
      matchesRef.current = []
      setMatchCount(0)
      setActiveMatch(0)
      clearHighlights()
      return
    }
    const root = containerRef.current
    const ranges = root ? findMatches(root, debouncedQuery, searchCaseSensitive) : []
    matchesRef.current = ranges
    setMatchCount(ranges.length)
    setActiveMatch((prev) => (ranges.length ? Math.min(prev, ranges.length - 1) : 0))
  }, [debouncedQuery, searchOpen, searchCaseSensitive, numPages, textRenderTick, containerRef])

  // Paint the highlights and scroll the active match into view.
  useEffect(() => {
    const ranges = matchesRef.current
    if (!searchOpen || ranges.length === 0) {
      clearHighlights()
      return
    }
    if (canHighlight && HighlightCtor && highlightRegistry) {
      const others = ranges.filter((_, i) => i !== activeMatch)
      highlightRegistry.set(HL_NAME, new HighlightCtor(...others))
      const active = ranges[activeMatch]
      highlightRegistry.set(HL_NAME_ACTIVE, active ? new HighlightCtor(active) : new HighlightCtor())
    }
    // Center the active match within the scroll container.
    const active = ranges[activeMatch]
    const root = containerRef.current
    if (active && root) {
      const rect = active.getBoundingClientRect()
      // [impl->req~pdf-100~1]
      const rootRect = root.getBoundingClientRect()
      if (rect.height > 0) {
        root.scrollTop += rect.top - rootRect.top - root.clientHeight / 2
      }
    }
  }, [matchCount, activeMatch, searchOpen, containerRef])

  // A quote to locate requested from the AI review table's evidence column
  // (REQ-LLM-460). Text layers render page by page after the document loads,
  // so a request for a paper whose pages aren't all up yet is retried on every
  // `textRenderTick` rather than given up on immediately; `pdfFindTimeoutRef`
  // gives up and shows `quoteNotFound` if nothing turns up within a couple of
  // seconds of the *current* request (a fresh nonce restarts the clock).
  const pdfFindRequest = useStore((s) => s.pdfFindRequest)
  const clearPdfFindRequest = useStore((s) => s.clearPdfFindRequest)
  const [quoteNotFound, setQuoteNotFound] = useState(false)
  const pdfFindTimeoutRef = useRef<number | undefined>(undefined)
  const pdfFindNonceRef = useRef<number | null>(null)
  useEffect(() => {
    if (!pdfFindRequest || pdfFindRequest.paperId !== paperId) return
    if (pdfFindNonceRef.current !== pdfFindRequest.nonce) {
      pdfFindNonceRef.current = pdfFindRequest.nonce
      setQuoteNotFound(false)
      if (pdfFindTimeoutRef.current !== undefined) window.clearTimeout(pdfFindTimeoutRef.current)
      pdfFindTimeoutRef.current = window.setTimeout(() => {
        setQuoteNotFound(true)
        clearPdfFindRequest()
      }, 2500)
    }
    const root = containerRef.current
    if (!root || numPages === 0) return
    const ranges = findQuoteRanges(root, pdfFindRequest.text)
    const target = ranges[0]
    if (!target) return // not rendered yet (or truly absent) — the timeout above settles it
    if (pdfFindTimeoutRef.current !== undefined) window.clearTimeout(pdfFindTimeoutRef.current)
    if (canHighlight && HighlightCtor && highlightRegistry) {
      highlightRegistry.set(HL_NAME_ACTIVE, new HighlightCtor(target))
      window.setTimeout(() => highlightRegistry.delete(HL_NAME_ACTIVE), 2000)
    }
    const page = pageNumberForNode(target.startContainer)
    if (page) setCurrentPage(page)
    const rect = target.getBoundingClientRect()
    // [impl->req~pdf-130~1]
    const rootRect = root.getBoundingClientRect()
    if (rect.height > 0) root.scrollTop += rect.top - rootRect.top - root.clientHeight / 2
    clearPdfFindRequest()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfFindRequest, paperId, numPages, textRenderTick])

  useEffect(
    () => () => {
      if (pdfFindTimeoutRef.current !== undefined) window.clearTimeout(pdfFindTimeoutRef.current)
    },
    [],
  )

  // The "couldn't locate this quote" toast dismisses itself.
  useEffect(() => {
    if (!quoteNotFound) return
    const timer = window.setTimeout(() => setQuoteNotFound(false), 6000)
    return () => window.clearTimeout(timer)
  }, [quoteNotFound])

  return {
    searchOpen,
    query,
    setQuery,
    searchCaseSensitive,
    setSearchCaseSensitive,
    matchCount,
    activeMatch,
    setActiveMatch,
    searchInputRef,
    openSearch,
    closeSearch,
    goToMatch,
    quoteNotFound,
    setQuoteNotFound,
  }
}
