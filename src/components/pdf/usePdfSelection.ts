import { useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import { MARK_COLORS, type MarkRect } from '../../model/pdfMarks'
import { dedupeOverlappingRects } from '../../model/pdfGeometry'
import type { MarkOpenEvent } from './PdfMarkPopover'

export interface SelectionToolbarState {
  x: number
  y: number
  spans: { page: number; rects: MarkRect[] }[]
  text: string
}

/** Fraction of page height (from top and bottom) treated as a likely
 *  running header/footer when auto-extending a selection onto a page the
 *  reviewer didn't start/end their drag on — never applied to the page(s)
 *  they actually clicked/released on. */
const AUTO_EXTEND_MARGIN = 0.08

/** Every text node inside `root`, via a `SHOW_TEXT` walk rather than
 *  `root.lastChild`/children: pdf.js appends a trailing `.endOfContent`
 *  marker div (extends the hit-area for "select to end of page") that can
 *  get stuck expanded to the whole page — `SHOW_TEXT` skips it for free,
 *  where `setEndAfter(lastChild)` used to include it and blow out the rect. */
function textNodesOf(root: Node): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text)
  return nodes
}

/** Top of `node` as a fraction of `pageEl`'s own height (0 = page top),
 *  the same coordinate space `rectsForPageRange` renders marks in. */
function textNodeTopFraction(node: Text, pageEl: HTMLDivElement): number {
  const r = document.createRange()
  r.selectNode(node)
  const rect = r.getBoundingClientRect()
  const pageRect = pageEl.getBoundingClientRect()
  return pageRect.height > 0 ? (rect.top - pageRect.top) / pageRect.height : 0
}

/** Rects for one page's (sub-)range, as fractions of that page's own
 *  rendered size — the same math every single-page selection has always
 *  used, factored out so a cross-page selection can reuse it per page. */
function rectsForPageRange(range: Range, pageEl: HTMLDivElement): MarkRect[] {
  const pageRect = pageEl.getBoundingClientRect()
  const rects = Array.from(range.getClientRects())
    .filter((r) => r.width > 1 && r.height > 1)
    .map((r) => ({
      x: (r.left - pageRect.left) / pageRect.width,
      y: (r.top - pageRect.top) / pageRect.height,
      width: r.width / pageRect.width,
      height: r.height / pageRect.height,
    }))
  return dedupeOverlappingRects(rects)
}

interface UsePdfSelectionOptions {
  containerRef: RefObject<HTMLDivElement | null>
  pageRefs: RefObject<(HTMLDivElement | null)[]>
  setPdfSelection: (text: string) => void
  addHighlight: (
    page: number,
    rects: MarkRect[],
    color?: string,
    kind?: 'highlight' | 'note',
    text?: string,
    groupId?: string,
  ) => string | null
  setLastCreatedMarkId: (id: string | null) => void
  onOpenMark: (mark: { id: string; x: number; y: number } | null) => void
}

/** Handles text selection capture, cross-page highlight geometry, mark-drag selection, and highlight commit. */
export function usePdfSelection({
  containerRef,
  pageRefs,
  setPdfSelection,
  addHighlight,
  setLastCreatedMarkId,
  onOpenMark,
}: UsePdfSelectionOptions) {
  // Color-swatch toolbar offered after a text selection, near where it ends.
  const [selectionToolbar, setSelectionToolbar] = useState<SelectionToolbarState | null>(null)
  // True for the span of a mousedown-to-mouseup gesture that started on a
  // mark and turned into a drag — see `handleMarkMouseDown`. Adds
  // `.pdf-marks-dragging`, which lets the drag's mousemoves reach the text
  // layer underneath the mark.
  const [markDragActive, setMarkDragActive] = useState(false)

  /** Which rendered page (1-indexed) `node` sits inside — matched via
   *  `pageRefs` rather than trusting a pdf.js/react-pdf internal attribute. */
  const pageNumberForNode = useCallback(
    (node: Node | null): number | null => {
      const el = node instanceof Element ? node : node?.parentElement ?? null
      const pageEl = el?.closest<HTMLElement>('.react-pdf__Page')
      if (!pageEl) return null
      const idx = pageRefs.current.indexOf(pageEl as HTMLDivElement)
      return idx === -1 ? null : idx + 1
    },
    [pageRefs],
  )

  /** Split a Range crossing page boundaries into one sub-range per page
   *  (`startPage`..`endPage`), clamped to that page's text layer. On pages
   *  other than the true start/end, the boundary stops before a likely
   *  header/footer (see `AUTO_EXTEND_MARGIN`). A page that ends up empty
   *  (e.g. entirely header/footer) is omitted. */
  const splitRangeByPage = (range: Range, startPage: number, endPage: number): { page: number; range: Range }[] => {
    const out: { page: number; range: Range }[] = []
    for (let p = startPage; p <= endPage; p++) {
      const pageEl = pageRefs.current[p - 1]
      const textLayer = pageEl?.querySelector('.react-pdf__Page__textContent')
      if (!pageEl || !textLayer) continue
      const nodes = textNodesOf(textLayer)

      // Header-clipped start / footer-clipped end for an auto-extended
      // boundary (see `AUTO_EXTEND_MARGIN`). `null` means the whole page
      // read as header/footer — handled below by contributing no range.
      const clippedStart = nodes.find((n) => textNodeTopFraction(n, pageEl) >= AUTO_EXTEND_MARGIN) ?? null
      let clippedEnd: Text | null = null
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (textNodeTopFraction(nodes[i], pageEl) <= 1 - AUTO_EXTEND_MARGIN) {
          clippedEnd = nodes[i]
          break
        }
      }

      const sub = document.createRange()
      try {
        if (p === startPage) {
          sub.setStart(range.startContainer, range.startOffset)
        } else if (clippedStart) {
          sub.setStart(clippedStart, 0)
        } else {
          continue // whole page is header/footer — nothing of it belongs in this highlight
        }
        if (p === endPage) {
          sub.setEnd(range.endContainer, range.endOffset)
        } else if (clippedEnd) {
          sub.setEnd(clippedEnd, clippedEnd.length)
        } else {
          continue
        }
      } catch {
        // Clipped boundary landed on the wrong side of the reviewer's real
        // click/release point (e.g. selection started inside a footer) —
        // fall back to this page's full, unclipped text.
        sub.setStart(p === startPage ? range.startContainer : textLayer, p === startPage ? range.startOffset : 0)
        // [impl->req~pdf-70~1]
        // [impl->req~pdf-80~1]
        const last = nodes[nodes.length - 1]
        if (p === endPage) sub.setEnd(range.endContainer, range.endOffset)
        else if (last) sub.setEnd(last, last.length)
        else sub.setEnd(textLayer, 0)
      }
      out.push({ page: p, range: sub })
    }
    return out
  }

  /** Offers the highlight color toolbar for a real text selection — a single
   *  page, or a selection spanning a contiguous forward page range (split
   *  into one highlight fragment per page via `splitRangeByPage`). Hides it
   *  otherwise (nothing selected, or a malformed/backward range). */
  const updateSelectionToolbar = (sel: Selection | null, text: string) => {
    if (!sel || sel.isCollapsed || !text.trim()) {
      setSelectionToolbar(null)
      return
    }
    const range = sel.getRangeAt(0)
    const startPage = pageNumberForNode(range.startContainer)
    const endPage = pageNumberForNode(range.endContainer)
    if (startPage === null || endPage === null || endPage < startPage) {
      setSelectionToolbar(null)
      return
    }

    if (startPage === endPage) {
      const pageEl = pageRefs.current[startPage - 1]
      if (!pageEl) {
        setSelectionToolbar(null)
        return
      }
      const rects = rectsForPageRange(range, pageEl)
      if (rects.length === 0) {
        setSelectionToolbar(null)
        return
      }
      const clientRects = Array.from(range.getClientRects())
      const anchor = clientRects[clientRects.length - 1] ?? range.getBoundingClientRect()
      onOpenMark(null)
      setSelectionToolbar({ x: anchor.right, y: anchor.bottom, spans: [{ page: startPage, rects }], text })
      return
    }

    const perPage = splitRangeByPage(range, startPage, endPage)
    const spans: { page: number; rects: MarkRect[] }[] = []
    let anchor: { x: number; y: number } | null = null
    for (const { page, range: pageRange } of perPage) {
      const pageEl = pageRefs.current[page - 1]
      if (!pageEl) continue
      const rects = rectsForPageRange(pageRange, pageEl)
      if (rects.length === 0) continue
      spans.push({ page, rects })
      const clientRects = Array.from(pageRange.getClientRects())
      const last = clientRects[clientRects.length - 1] ?? pageRange.getBoundingClientRect()
      anchor = { x: last.right, y: last.bottom }
    }
    if (spans.length === 0 || !anchor) {
      setSelectionToolbar(null)
      return
    }
    onOpenMark(null)
    setSelectionToolbar({ x: anchor.x, y: anchor.y, spans, text })
  }

  // Capture the current text selection inside the viewer.
  const captureSelection = () => {
    const sel = window.getSelection()
    // NFC: pdf.js can split an accented letter's base + combining mark across
    // adjacent spans (see pdfText.ts's identical fix), so a selection crossing
    // that boundary reads back decomposed unless normalized here.
    // [impl->req~pdf-60~1]
    const text = (sel?.toString() ?? '').normalize('NFC')
    if (text.trim()) setPdfSelection(text)
    updateSelectionToolbar(sel, text)
  }

  // [impl->req~pdf-140~1]
  /**
   * A mark's overlay div sits on top of pdf.js's text layer so it can be
   * clicked/hovered, but that means a mousedown starting on a mark could
   * never anchor a native text selection — dragging to select text "through"
   * a highlight landed on the empty overlay div instead of the real text.
   *
   * Fix: turn off pointer-events on marks for the whole gesture (via
   * `.pdf-marks-dragging`, one class on the scroll container) so
   * `document.caretRangeFromPoint` can see the real text underneath, and
   * drive selection manually (anchor on mousedown, extend on mousemove past
   * a threshold) since disabling pointer-events also kills the native click
   * and drag-selection this used to rely on.
   */
  const handleMarkMouseDown = (e: ReactMouseEvent<HTMLElement>, onOpen: (e: MarkOpenEvent) => void) => {
    if (e.button !== 0) return // left button only — never hijack a right-click
    // Browser's own mousedown handling would reset the selection set below.
    e.preventDefault()
    // Applied synchronously too: the state only lands after a re-render, and
    // `caretRangeFromPoint` below must already see through the mark.
    containerRef.current?.classList.add('pdf-marks-dragging')
    setMarkDragActive(true)

    const startX = e.clientX
    // [impl->req~pdf-140~1]
    const startY = e.clientY
    const sel = window.getSelection()
    const anchor = document.caretRangeFromPoint(startX, startY)
    if (sel && anchor) {
      sel.removeAllRanges()
      sel.addRange(anchor)
    }

    // Double/triple click: `preventDefault` above also cancels the native
    // word/paragraph selection, so select that granularity by hand.
    if (e.detail >= 2 && sel && anchor) {
      const unit = e.detail === 2 ? 'word' : 'paragraphboundary'
      sel.modify?.('move', 'backward', unit)
      sel.modify?.('extend', 'forward', unit)
      const end = () => {
        document.removeEventListener('mouseup', end)
        containerRef.current?.classList.remove('pdf-marks-dragging')
        setMarkDragActive(false)
      }
      document.addEventListener('mouseup', end)
      return
    }

    let dragging = false
    const DRAG_THRESHOLD_PX = 4
    const onMove = (ev: MouseEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return
        dragging = true
      }
      const focus = sel && document.caretRangeFromPoint(ev.clientX, ev.clientY)
      if (focus) sel.extend(focus.startContainer, focus.startOffset)
    }
    const onUp = (ev: MouseEvent) => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      containerRef.current?.classList.remove('pdf-marks-dragging')
      setMarkDragActive(false)
      // Not a drag: restore click-to-open, which native `onClick` can no
      // longer provide (see this function's doc comment).
      if (!dragging) onOpen(ev)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  /** Highlights the pending selection in `color`, closes the toolbar, and
   *  opens the new mark's comment popover right away so a note can be typed
   *  at once — the same flow as clicking an existing highlight. */
  const commitHighlight = (color: string) => {
    if (!selectionToolbar) return
    const { x, y, spans, text } = selectionToolbar
    const groupId = spans.length > 1 ? crypto.randomUUID() : undefined
    let id: string | null = null
    for (const span of spans) {
      const spanId = addHighlight(span.page, span.rects, color, undefined, text, groupId)
      if (id === null) id = spanId
    }
    setSelectionToolbar(null)
    window.getSelection()?.removeAllRanges()
    if (id) {
      onOpenMark({ id, x, y })
      setLastCreatedMarkId(id)
    }
  }

  // Pressing "a" while the highlight toolbar is up is a shortcut for its
  // first color swatch — guarded against firing while typing elsewhere.
  useEffect(() => {
    if (!selectionToolbar) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'a' && e.key !== 'A') return
      const target = e.target
      const editable =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      if (editable) return
      e.preventDefault()
      commitHighlight(MARK_COLORS[0])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionToolbar])

  return {
    selectionToolbar,
    setSelectionToolbar,
    markDragActive,
    pageNumberForNode,
    captureSelection,
    handleMarkMouseDown,
    commitHighlight,
  }
}
