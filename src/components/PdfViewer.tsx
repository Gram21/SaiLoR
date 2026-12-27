// [impl->req~pdf-10~1]
// [impl->req~pdf-185~1]
// [impl->req~ui-80~1]
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Document, Page } from 'react-pdf'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import 'react-pdf/dist/Page/TextLayer.css'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import { useStore, selectCurrentPaper, PDF_ZOOM_MIN, PDF_ZOOM_MAX } from '../state/store'
import { MARK_COLORS, sortMarksForCycling, type PdfMark } from '../model/pdfMarks'
import { markVerticallyVisible, dedupeOverlappingRects, destinationPoint } from '../model/pdfGeometry'
import { screeningSeatLabel } from '../model/screeningMarks'
import { getPlatform } from '../platform'
import { useT } from '../i18n'
import { safeGet, safeSet } from '../state/settings'
import { DEMO_MODE } from '../demo/mode'
import { DEMO_NO_PDF, DEMO_READ_ON_ARXIV, demoArxivUrl } from '../demo/text'
import { useClampedAnchor } from '../hooks/useClampedAnchor'
import { useDismiss } from '../hooks/useDismiss'
import { usePdfJumpHistory } from './pdf/usePdfJumpHistory'
import { usePdfSearch } from './pdf/usePdfSearch'
import { usePdfLinkPreview } from './pdf/usePdfLinkPreview'
import { usePdfSelection } from './pdf/usePdfSelection'
import { MarkOverlayItem, PdfMarkPopover } from './pdf/PdfMarkPopover'
// Side-effect import: configures the pdf.js worker.
import '../platform/pdfjs'

export { markVerticallyVisible, dedupeOverlappingRects, destinationPoint }

/**
 * Page cap: every page keeps its own text/annotation layer (only canvases are
 * windowed, see `CANVAS_MARGIN`), and a hostile PDF can claim millions of pages
 * from a tiny file — see `onLoadSuccess`.
 */
const MAX_PDF_PAGES = 5000

const SINGLE_PAGE_KEY = 'slr.pdf.singlePage'

/** Canvases drawn before the current page and after the last page on screen.
 *  Pages outside that window keep only their text and annotation layers, so
 *  search, quote jumps, selection and marks still see every page. */
const CANVAS_MARGIN = 2

const PdfPage = memo(function PdfPage({
  pageNumber,
  width,
  hidden,
  drawCanvas,
  pageRefs,
  onAspect,
  onTextLayerRendered,
  children,
}: {
  pageNumber: number
  width: number
  hidden: boolean
  drawCanvas: boolean
  pageRefs: React.RefObject<(HTMLDivElement | null)[]>
  onAspect: (aspect: number) => void
  onTextLayerRendered: () => void
  children: ReactNode
}) {
  return (
    <Page
      pageNumber={pageNumber}
      width={width}
      className={hidden ? 'pdf-page-hidden' : undefined}
      renderMode={drawCanvas ? 'canvas' : 'none'}
      onLoadSuccess={(pg) => {
        const vp = pg.getViewport({ scale: 1 })
        if (pageNumber === 1) onAspect(vp.width / vp.height)
        // Page takes no style prop. Without a canvas its div would collapse,
        // so pin it to the size the canvas would have.
        const el = pageRefs.current[pageNumber - 1]
        if (el) {
          el.style.width = `${Math.floor(width)}px`
          el.style.height = `${Math.floor((width * vp.height) / vp.width)}px`
        }
      }}
      inputRef={(el) => {
        pageRefs.current[pageNumber - 1] = el
      }}
      renderTextLayer
      renderAnnotationLayer
      onRenderTextLayerSuccess={onTextLayerRendered}
    >
      {children}
    </Page>
  )
})

/** Middle pane: renders the current paper's PDF and captures text selection. */
export function PdfViewer() {
  // Subscribe to primitive fields only — the whole paper object changes
  // identity on every annotation edit (immer), which would re-trigger the
  // load effect and briefly blank the PDF.
  const paperId = useStore((s) => selectCurrentPaper(s)?.id ?? null)
  const pdfPath = useStore((s) => selectCurrentPaper(s)?.pdf ?? null)
  const title = useStore((s) => selectCurrentPaper(s)?.title ?? '')
  const demoArxiv = useStore((s) => (DEMO_MODE ? demoArxivUrl(selectCurrentPaper(s)?.venue) : null))
  const authors = useStore((s) => (selectCurrentPaper(s)?.authors ?? []).join(', '))
  const doi = useStore((s) => selectCurrentPaper(s)?.doi)
  const saveHandle = useStore((s) => s.saveHandle)
  // "Continue where you left off": paper/page to land on after a project
  // opens (populated by `loadFromText`), plus the write side that keeps it
  // current as the reviewer scrolls.
  const initialPdfPosition = useStore((s) => s.initialPdfPosition)
  const clearInitialPdfPosition = useStore((s) => s.clearInitialPdfPosition)
  const noteReadingPosition = useStore((s) => s.noteReadingPosition)
  const setPdfSelection = useStore((s) => s.setPdfSelection)
  const screening = useStore((s) => s.project?.screening != null)
  const toggleScreeningPdf = useStore((s) => s.toggleScreeningPdf)

  // PDF highlights/comments. See `pdfMarks.ts` for why these are SaiLoR's
  // own overlay data rather than real PDF annotation objects.
  const marks = useStore((s) => s.currentPdfMarks())
  // The screeners' highlights, read-only, when asked for — see `ScreeningMark`.
  const screeningMarks = useStore((s) => (s.showScreeningMarks && paperId ? s.screeningMarks?.[paperId] : undefined))
  const addHighlight = useStore((s) => s.addHighlight)
  const setMarkComment = useStore((s) => s.setMarkComment)
  const setMarkColor = useStore((s) => s.setMarkColor)
  const removeMark = useStore((s) => s.removeMark)
  const readOnly = useStore((s) => s.readOnly)
  const unlinkMarkFromField = useStore((s) => s.unlinkMarkFromField)
  const setExportPdfOpen = useStore((s) => s.setExportPdfOpen)
  const setLastCreatedMarkId = useStore((s) => s.setLastCreatedMarkId)
  const t = useT()

  // The comment/color popover for one existing highlight, opened by clicking it
  // (or automatically right after creating one, so a note can be typed at once).
  const [activeMark, setActiveMark] = useState<{ id: string; x: number; y: number } | null>(null)

  // Annotation-tools row: sticky notes plus cycling through every mark.
  const [annotationToolbarOpen, setAnnotationToolbarOpen] = useState(false)
  const [placingNote, setPlacingNote] = useState(false)
  const [cycleIndex, setCycleIndex] = useState<number | null>(null)
  const [flashMarkId, setFlashMarkId] = useState<string | null>(null)
  const flashTimeoutRef = useRef<number | undefined>(undefined)
  const sortedMarks = useMemo(() => sortMarksForCycling(marks), [marks])

  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [numPages, setNumPages] = useState(0)
  /** The document's real page count when it exceeded `MAX_PDF_PAGES`, else 0. */
  const [truncatedPages, setTruncatedPages] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const [width, setWidth] = useState(600)
  const [paneHeight, setPaneHeight] = useState(800)
  const [aspect, setAspect] = useState(0.77)
  // [impl->req~pdf-190~1]
  const [single, setSingle] = useState(() => safeGet(SINGLE_PAGE_KEY) === '1')
  const flipToBottom = useRef(false)
  const lastFlip = useRef(0)
  useEffect(() => safeSet(SINGLE_PAGE_KEY, single ? '1' : '0'), [single])
  const containerRef = useRef<HTMLDivElement>(null)
  const pageRefs = useRef<(HTMLDivElement | null)[]>([])
  const pageInputRef = useRef<HTMLInputElement>(null)
  const revokeRef = useRef<(() => void) | undefined>(undefined)
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null)
  const [textRenderTick, setTextRenderTick] = useState(0)

  const {
    selectionToolbar,
    setSelectionToolbar,
    markDragActive,
    pageNumberForNode,
    captureSelection,
    handleMarkMouseDown,
    commitHighlight,
  } = usePdfSelection({
    containerRef,
    pageRefs,
    setPdfSelection,
    addHighlight,
    setLastCreatedMarkId,
    onOpenMark: setActiveMark,
  })

  const showSelectionToolbar = !!selectionToolbar && !readOnly
  const { ref: toolbarRef, pos: toolbarPos } = useClampedAnchor(showSelectionToolbar ? selectionToolbar : null)
  useDismiss(showSelectionToolbar, toolbarRef, () => setSelectionToolbar(null), {
    ignoreSelector: '.pdf-mark-popover',
  })

  const {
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
  } = usePdfSearch({
    containerRef,
    paperId,
    numPages,
    textRenderTick,
    pageNumberForNode,
    setCurrentPage,
  })

  const { linkPreview, hideLinkPreview, onPdfMouseOver, onPdfMouseOut, onPdfMouseMove } = usePdfLinkPreview({
    pdfDocRef,
    pageRefs,
    pageNumberForNode,
  })

  const { canJumpBack, canJumpForward, recordJumpIfMoved, jumpBack, jumpForward, resetJumpHistory } =
    usePdfJumpHistory(containerRef)

  // PDF zoom lives in the store so keyboard shortcuts (Ctrl +/-) can drive it too.
  const zoom = useStore((s) => s.pdfZoom)
  const zoomIn = useStore((s) => s.zoomInPdf)
  const zoomOut = useStore((s) => s.zoomOutPdf)
  const resetZoom = useStore((s) => s.resetPdfZoom)
  // The page renders at the fit-to-width base size scaled by the zoom factor.
  // Single-page view fits the whole page into the pane at zoom 100 %.
  const renderWidth = Math.round((single ? Math.min(width, Math.max(120, (paneHeight - 28) * aspect)) : width) * zoom)

  // Resolve the PDF source only when the paper identity or its pdf path changes.
  useEffect(() => {
    let cancelled = false
    setError(null)
    setNumPages(0)
    setTruncatedPages(0)
    setCurrentPage(1)
    setPageInput('1')
    pageRefs.current = []
    resetJumpHistory()
    setUrl(null)
    setSelectionToolbar(null)
    setActiveMark(null)
    setPlacingNote(false)
    setCycleIndex(null)
    setFlashMarkId(null)
    pdfDocRef.current = null
    hideLinkPreview()
    if (flashTimeoutRef.current !== undefined) window.clearTimeout(flashTimeoutRef.current)
    revokeRef.current?.()
    revokeRef.current = undefined
    // A pending "land on this page" request belongs to whichever paper it
    // was computed for — drop it if the reviewer switched papers before it
    // was reached. Read fresh so this effect doesn't need it as a dependency.
    const pending = useStore.getState().initialPdfPosition
    if (pending && pending.paperId !== paperId) clearInitialPdfPosition()
    if (!pdfPath) return

    getPlatform()
      .getPdfSource(pdfPath, saveHandle ?? { kind: 'download' })
      .then((src) => {
        if (cancelled) {
          src.revoke?.()
          return
        }
        revokeRef.current = src.revoke
        setUrl(src.url)
      })
      .catch((err) => !cancelled && setError(String(err?.message ?? err)))
    return () => {
      cancelled = true
    }
  }, [paperId, pdfPath, saveHandle, clearInitialPdfPosition, hideLinkPreview, resetJumpHistory, setSelectionToolbar])

  // Revoke the last object URL when the viewer itself unmounts (the effect
  // above already revokes on every paper/handle change, via revokeRef).
  useEffect(() => () => revokeRef.current?.(), [])

  // Clear a pending flash timeout when the viewer unmounts (the load effect
  // above already clears it on every paper change).
  useEffect(
    () => () => {
      if (flashTimeoutRef.current !== undefined) window.clearTimeout(flashTimeoutRef.current)
    },
    [],
  )

  // Track container width so pages scale to fit.
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      // [impl->req~pdf-30~1]
      const w = entries[0]?.contentRect.width ?? 600
      setWidth(Math.max(240, Math.floor(w - 24)))
      setPaneHeight(Math.floor(entries[0]?.contentRect.height ?? 800))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Current page = last page whose top has scrolled into the upper viewport.
  // Runs on every scroll, so it also reflects jumps from internal PDF links.
  const updateCurrentPage = () => {
    // [impl->req~pdf-30~1]
    const root = containerRef.current
    if (!root || single) return
    const rootTop = root.getBoundingClientRect().top
    const threshold = root.clientHeight * 0.3
    let cur = 1
    for (let i = 0; i < pageRefs.current.length; i++) {
      const el = pageRefs.current[i]
      if (el && el.getBoundingClientRect().top - rootTop <= threshold) cur = i + 1
    }
    setCurrentPage(cur)
    // Popovers are fixed-position at a captured client point; scrolling invalidates it.
    setSelectionToolbar(null)
    setActiveMark(null)
    hideLinkPreview()
  }

  // Keep the page input in sync with the current page (unless the user is editing it).
  useEffect(() => {
    if (document.activeElement !== pageInputRef.current) setPageInput(String(currentPage))
  }, [currentPage])

  /** How far scrolled into `pageNumber`, as a fraction of its rendered height
   *  (0 = top) — same convention as `MarkRect`. Reads live refs, so it's safe
   *  to call without being a `useEffect` dependency. */
  const readOffsetFraction = (pageNumber: number): number => {
    const root = containerRef.current
    const pageEl = pageRefs.current[pageNumber - 1]
    if (!root || !pageEl) return 0
    const pageRect = pageEl.getBoundingClientRect()
    if (pageRect.height <= 0) return 0
    const fraction = (root.getBoundingClientRect().top - pageRect.top) / pageRect.height
    return Math.min(1, Math.max(0, fraction))
  }

  // "Continue where you left off": persists page + scroll offset, debounced
  // so fast scrolling doesn't spam localStorage. `paperId` is captured in the
  // closure rather than read fresh, so a late-firing timeout can't attribute
  // this position to a paper the reviewer has since switched to.
  useEffect(() => {
    if (!paperId) return
    const timer = window.setTimeout(
      () => noteReadingPosition(paperId, currentPage, readOffsetFraction(currentPage)),
      500,
    )
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId, currentPage, noteReadingPosition])

  const scrollToPage = (n: number) => {
    const count = pageRefs.current.length
    if (count === 0) return
    const clamped = Math.min(Math.max(1, n), count)
    setCurrentPage(clamped)
    pageRefs.current[clamped - 1]?.scrollIntoView({ block: 'start' })
  }

  // Jump to the remembered page/offset once this paper's pages mount, and
  // consume the one-shot request. Re-applied on every `textRenderTick`
  // (not just once) because pages start at placeholder height and grow as
  // their text layers render, which would otherwise push the target out
  // from under an already-applied scroll position.
  useEffect(() => {
    if (numPages === 0 || !initialPdfPosition || initialPdfPosition.paperId !== paperId) return
    const root = containerRef.current
    const pageEl = pageRefs.current[initialPdfPosition.page - 1]
    if (root && pageEl) {
      // Same rect-delta technique as `scrollToMark`, not `scrollIntoView` +
      // a manual adjustment — mixing the two let the page land right while
      // the offset within it didn't.
      const pageRect = pageEl.getBoundingClientRect()
      const rootRect = root.getBoundingClientRect()
      const targetTop = pageRect.top + initialPdfPosition.offsetFraction * pageRect.height
      root.scrollTop += targetTop - rootRect.top
      setCurrentPage(initialPdfPosition.page)
    } else {
      // Pages not mounted yet — fall back to the plain page jump; the next
      // render tick (pages now present) retries with the full rect math above.
      scrollToPage(initialPdfPosition.page)
    }
    const timer = window.setTimeout(clearInitialPdfPosition, 800)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numPages, initialPdfPosition, paperId, textRenderTick])

  /** Scroll to a mark's position on its page, centering it like the in-PDF
   *  search's active match. Falls back to `scrollToPage` if not rendered yet
   *  (shouldn't happen — every page element stays mounted). */
  const scrollToMark = (mark: PdfMark) => {
    const root = containerRef.current
    const pageEl = pageRefs.current[mark.page - 1]
    if (!root || !pageEl) {
      scrollToPage(mark.page)
      return
    }
    setCurrentPage(mark.page)
    const pageRect = pageEl.getBoundingClientRect()
    const rootRect = root.getBoundingClientRect()
    const markTop = pageRect.top + (mark.rects[0]?.y ?? 0) * pageRect.height
    root.scrollTop += markTop - rootRect.top - root.clientHeight / 2
  }

  // Commit a typed page number: clamp to [1, numPages] and jump there.
  const commitPageInput = () => {
    const n = parseInt(pageInput, 10)
    if (Number.isNaN(n)) {
      setPageInput(String(currentPage))
      return
    }
    const clamped = Math.min(Math.max(1, n), Math.max(1, numPages))
    setPageInput(String(clamped))
    scrollToPage(clamped)
  }

  /** Flash a mark, scrolling to it first unless `onlyIfHidden` says it's
   *  already on screen. Cycling always scrolls (Next/Prev means "move,
   *  centering it"); `onlyIfHidden` is for callers where the mark was only
   *  named, not navigated to — jumping the page would be disorienting. */
  const flashAndScrollTo = (mark: PdfMark, opts: { onlyIfHidden?: boolean } = {}) => {
    const root = containerRef.current
    const pageEl = pageRefs.current[mark.page - 1]
    const alreadyVisible =
      !!opts.onlyIfHidden &&
      !!root &&
      !!pageEl &&
      markVerticallyVisible(mark, pageEl.getBoundingClientRect(), root.getBoundingClientRect())
    if (!alreadyVisible) scrollToMark(mark)
    setFlashMarkId(mark.id)
    if (flashTimeoutRef.current !== undefined) window.clearTimeout(flashTimeoutRef.current)
    flashTimeoutRef.current = window.setTimeout(() => setFlashMarkId(null), 1500)
  }

  /** Advance the annotation-cycling cursor and flash the mark it lands on.
   *  `cycleIndex` starts `null` (nothing cycled to yet); the first Next/Prev
   *  then lands on the first/last mark respectively. */
  const cycleTo = (dir: 1 | -1) => {
    const total = sortedMarks.length
    if (total === 0) return
    const i = cycleIndex ?? (dir === 1 ? -1 : 0)
    const next = (i + dir + total) % total
    setCycleIndex(next)
    flashAndScrollTo(sortedMarks[next])
  }

  // A jump requested from elsewhere (the field-link popover) — flash the
  // mark and clear the request, leaving that popover open.
  const pendingMarkJump = useStore((s) => s.pendingMarkJump)
  const setPendingMarkJump = useStore((s) => s.setPendingMarkJump)
  useEffect(() => {
    if (!pendingMarkJump) return
    const mark = marks.find((m) => m.id === pendingMarkJump)
    if (mark) flashAndScrollTo(mark, { onlyIfHidden: true })
    setPendingMarkJump(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingMarkJump])

  /** While `placingNote` is active, a plain click inside a page drops a
   *  sticky note at that point and opens its comment popover — one shot,
   *  same as `commitHighlight` does for a selection. */
  const placeNote = (e: React.MouseEvent) => {
    if (!placingNote || readOnly) return
    const page = pageNumberForNode(e.target as Node)
    if (page === null) return
    const pageEl = pageRefs.current[page - 1]
    if (!pageEl) return
    const pageRect = pageEl.getBoundingClientRect()
    const x = (e.clientX - pageRect.left) / pageRect.width
    const y = (e.clientY - pageRect.top) / pageRect.height
    // [impl->req~pdf-90~1]
    const id = addHighlight(page, [{ x, y, width: 0.02, height: 0.02 }], undefined, 'note')
    setPlacingNote(false)
    if (id) {
      setActiveMark({ id, x: e.clientX, y: e.clientY })
      setLastCreatedMarkId(id)
    }
  }

  const onPdfClickCapture = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement | null
    if (!el?.closest('a')) return
    hideLinkPreview() // the jump is about to move the view out from under it
    const root = containerRef.current
    if (root) recordJumpIfMoved(root.scrollTop)
  }

  // Ctrl/Cmd+wheel zooms instead of scrolling (matches trackpad pinch-zoom).
  // Needs a real DOM listener with `passive: false` — React's synthetic
  // wheel handler is passive, so `preventDefault` on it would no-op.
  useEffect(() => {
    const root = containerRef.current
    if (!root) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) {
        if (!single || e.deltaY === 0) return
        const down = e.deltaY > 0
        const atEdge = down
          ? root.scrollTop + root.clientHeight >= root.scrollHeight - 1
          : root.scrollTop <= 0
        if (!atEdge) return
        e.preventDefault()
        const now = Date.now()
        if (now - lastFlip.current < 300) return
        lastFlip.current = now
        flipToBottom.current = !down
        scrollToPage(currentPage + (down ? 1 : -1))
        return
      }
      e.preventDefault()
      if (e.deltaY < 0) zoomIn()
      else if (e.deltaY > 0) zoomOut()
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomIn, zoomOut, single, currentPage, numPages])

  // After a flip in single-page view, show the top of the next page or the bottom of the previous one.
  useEffect(() => {
    const root = containerRef.current
    if (!single || !root) return
    root.scrollTop = flipToBottom.current ? root.scrollHeight : 0
    flipToBottom.current = false
  }, [single, currentPage])

  // Stable callback so the memoized pages below don't change identity (which
  // would tear down and re-render the text layers on every search keystroke).
  const onTextLayerRendered = useCallback(() => setTextRenderTick((tick) => tick + 1), [])

  // Each page's mark overlays, memoized so `PdfPage` (memo) only re-renders
  // when its own props change: unrelated re-renders (typing in search, match
  // updates) and moving the canvas window leave the other pages untouched.
  const overlays = useMemo(
    () =>
      Array.from({ length: numPages }, (_, i) => {
        const pageNumber = i + 1
        const pageMarks = marks.filter((m) => m.page === pageNumber)
        const pageScreeningMarks = (screeningMarks ?? []).filter((m) => m.mark.page === pageNumber)
        if (pageMarks.length === 0 && pageScreeningMarks.length === 0) return null
        return (
          <>
            {pageScreeningMarks.length > 0 && (
              <div className="pdf-marks-overlay">
                {pageScreeningMarks.map(({ seat, mark }) => (
                  <MarkOverlayItem
                    key={`screening:${seat}:${mark.id}`}
                    mark={mark}
                    flash=""
                    from={screeningSeatLabel(seat)}
                    // Read-only: nothing to open, but a drag across it still selects text.
                    onOpen={() => {}}
                    onMarkMouseDown={handleMarkMouseDown}
                  />
                ))}
              </div>
            )}
            {pageMarks.length > 0 && (
              <div className="pdf-marks-overlay">
                {pageMarks.map((mark) => (
                  <MarkOverlayItem
                    key={mark.id}
                    mark={mark}
                    flash={flashMarkId === mark.id ? ' flash' : ''}
                    onOpen={(e) => {
                      e.stopPropagation()
                      setSelectionToolbar(null)
                      setActiveMark({ id: mark.id, x: e.clientX, y: e.clientY })
                    }}
                    onMarkMouseDown={handleMarkMouseDown}
                  />
                ))}
              </div>
            )}
          </>
        )
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [numPages, marks, screeningMarks, flashMarkId],
  )

  const shownPage = single ? currentPage : null
  const pagesOnScreen = Math.ceil(paneHeight / Math.max(1, renderWidth / aspect))
  const drawFrom = single ? currentPage : currentPage - CANVAS_MARGIN
  const drawTo = single ? currentPage : currentPage + pagesOnScreen + CANVAS_MARGIN
  const pages = Array.from({ length: numPages }, (_, i) => (
    <PdfPage
      key={i}
      pageNumber={i + 1}
      width={renderWidth}
      hidden={shownPage !== null && i + 1 !== shownPage}
      drawCanvas={i + 1 >= drawFrom && i + 1 <= drawTo}
      pageRefs={pageRefs}
      onAspect={setAspect}
      onTextLayerRendered={onTextLayerRendered}
    >
      {overlays[i]}
    </PdfPage>
  ))

  if (!paperId) {
    return <div className="panel pdf empty">{t('pdf.noPaper')}</div>
  }

  // Reachable now that a screening project may relax `pdf` to `""` (a
  // non-screening project's `pdf` is still required — `model/schema.ts`).
  if (!pdfPath) {
    return (
      <div className="panel pdf empty">
        <div>
          {t('pdf.noPdf')}
          {screening && (
            <>
              {' '}
              <button type="button" onClick={toggleScreeningPdf} title={t('pdf.backToRecordTitle')}>
                {t('pdf.backToRecord')}
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  const activeMarkObj = activeMark ? marks.find((m) => m.id === activeMark.id) ?? null : null

  return (
    <div className="panel pdf">
      <div className="pdf-head">
        <div className="pdf-meta">
          <span className="pdf-title">{title}</span>
          {authors && <span className="pdf-authors">{authors}</span>}
          {doi && (
            <span className="pdf-doi">
              {t('pdf.doi')} <code>{doi}</code>
            </span>
          )}
        </div>
        <div className="pdf-tools">
          {screening && (
            <button type="button" onClick={toggleScreeningPdf} title={t('pdf.backToRecordTitle')}>
              {t('pdf.backToRecord')}
            </button>
          )}
          {(canJumpBack || canJumpForward) && (
            <div className="pdf-history" role="group" aria-label={t('pdf.jumpHistory')}>
              <button
                type="button"
                className="icon-btn"
                title={t('pdf.jumpBackTitle')}
                aria-label={t('pdf.jumpBack')}
                onClick={jumpBack}
                disabled={!canJumpBack}
              >
                ↩
              </button>
              <button
                type="button"
                className="icon-btn"
                title={t('pdf.jumpForward')}
                aria-label={t('pdf.jumpForward')}
                onClick={jumpForward}
                disabled={!canJumpForward}
              >
                ↪
              </button>
            </div>
          )}
          {numPages > 1 && (
            <div className="pdf-pages" role="group" aria-label={t('pdf.pageNavigation')}>
              <button
                type="button"
                className="icon-btn"
                title={t('pdf.previousPage')}
                aria-label={t('pdf.previousPage')}
                onClick={() => scrollToPage(currentPage - 1)}
                disabled={currentPage <= 1}
              >
                ‹
              </button>
              <input
                ref={pageInputRef}
                className="pdf-page-input"
                type="text"
                inputMode="numeric"
                aria-label={t('pdf.currentPage')}
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ''))}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={commitPageInput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitPageInput()
                    e.currentTarget.blur()
                  }
                }}
              />
              <span
                className="pdf-page-total"
                title={
                  truncatedPages
                    ? t('pdf.truncatedPages', { total: truncatedPages, shown: numPages })
                    : undefined
                }
              >
                / {numPages}
                {truncatedPages ? '+' : ''}
              </span>
              <button
                type="button"
                className="icon-btn"
                title={t('pdf.nextPage')}
                aria-label={t('pdf.nextPage')}
                onClick={() => scrollToPage(currentPage + 1)}
                disabled={currentPage >= numPages}
              >
                ›
              </button>
            </div>
          )}
          <button
            type="button"
            className={`icon-btn${annotationToolbarOpen ? ' active' : ''}`}
            title={t('pdf.annotationTools')}
            aria-label={t('pdf.annotationTools')}
            aria-pressed={annotationToolbarOpen}
            onClick={() =>
              setAnnotationToolbarOpen((open) => {
                if (open) setPlacingNote(false)
                return !open
              })
            }
          >
            📝
          </button>
          <button
            type="button"
            className={`icon-btn${searchOpen ? ' active' : ''}`}
            title={t('pdf.searchTitle')}
            aria-label={t('pdf.search')}
            aria-pressed={searchOpen}
            onClick={() => (searchOpen ? closeSearch() : openSearch())}
          >
            🔍
          </button>
          <div className="pdf-zoom" role="group" aria-label={t('pdf.zoom')}>
            <button
              type="button"
              className="icon-btn"
              title={t('pdf.zoomOutTitle')}
              aria-label={t('pdf.zoomOut')}
              onClick={zoomOut}
              disabled={zoom <= PDF_ZOOM_MIN}
            >
              −
            </button>
            <button
              type="button"
              className="icon-btn pdf-zoom-level"
              title={t('pdf.resetZoom')}
              aria-label={t('pdf.resetZoom')}
              onClick={resetZoom}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t('pdf.zoomInTitle')}
              aria-label={t('pdf.zoomIn')}
              onClick={zoomIn}
              disabled={zoom >= PDF_ZOOM_MAX}
            >
              +
            </button>
          </div>
          <button
            type="button"
            className={`icon-btn${single ? ' active' : ''}`}
            title={t('pdf.singlePageTitle')}
            aria-label={t('pdf.singlePage')}
            aria-pressed={single}
            onClick={() => setSingle((v) => !v)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
              {single ? (
                <>
                  <rect x="3.5" y="1.5" width="9" height="13" rx="1" />
                  <path d="M5.5 5h5M5.5 7.5h5M5.5 10h5" />
                </>
              ) : (
                <>
                  <rect x="3.5" y="1.5" width="9" height="6" rx="1" />
                  <path d="M5.5 4.5h5" />
                  <path d="M3.5 15v-5.5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1V15" />
                  <path d="M5.5 12h5" />
                </>
              )}
            </svg>
          </button>
        </div>
      </div>
      {searchOpen && (
        <div className="pdf-search" role="search">
          <input
            ref={searchInputRef}
            className="pdf-search-input"
            type="text"
            placeholder={t('pdf.searchPlaceholder')}
            aria-label={t('pdf.search')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveMatch(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                goToMatch(e.shiftKey ? -1 : 1)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                closeSearch()
              }
            }}
          />
          <span className="pdf-search-count">
            {query ? (matchCount ? `${activeMatch + 1} / ${matchCount}` : '0 / 0') : ''}
          </span>
          <button
            type="button"
            className={`icon-btn pdf-search-case${searchCaseSensitive ? ' active' : ''}`}
            title={
              searchCaseSensitive
                ? t('pdf.caseSensitiveOn')
                : t('pdf.caseSensitiveOff')
            }
            aria-label={t('pdf.caseToggle')}
            aria-pressed={searchCaseSensitive}
            onClick={() => setSearchCaseSensitive((c) => !c)}
          >
            Aa
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('pdf.previousMatchTitle')}
            aria-label={t('pdf.previousMatch')}
            onClick={() => goToMatch(-1)}
            disabled={matchCount === 0}
          >
            ‹
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('pdf.nextMatchTitle')}
            aria-label={t('pdf.nextMatch')}
            onClick={() => goToMatch(1)}
            disabled={matchCount === 0}
          >
            ›
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('pdf.closeSearchTitle')}
            aria-label={t('pdf.closeSearch')}
            onClick={closeSearch}
          >
            ×
          </button>
        </div>
      )}
      {annotationToolbarOpen && (
        <div className="pdf-annotation-toolbar" role="toolbar" aria-label={t('pdf.annotationTools')}>
          <button
            type="button"
            className={`icon-btn${placingNote ? ' active' : ''}`}
            title={t('pdf.addNote')}
            aria-label={t('pdf.addNote')}
            aria-pressed={placingNote}
            disabled={readOnly}
            onClick={() => setPlacingNote((v) => !v)}
          >
            <span className="postit-icon" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('pdf.previousAnnotation')}
            aria-label={t('pdf.previousAnnotation')}
            onClick={() => cycleTo(-1)}
            disabled={sortedMarks.length === 0}
          >
            ‹
          </button>
          <span className="pdf-search-count">
            {sortedMarks.length === 0
              ? '0 / 0'
              : `${cycleIndex === null ? '–' : cycleIndex + 1} / ${sortedMarks.length}`}
          </span>
          <button
            type="button"
            className="icon-btn"
            title={t('pdf.nextAnnotation')}
            aria-label={t('pdf.nextAnnotation')}
            onClick={() => cycleTo(1)}
            disabled={sortedMarks.length === 0}
          >
            ›
          </button>
          <button
            type="button"
            className="icon-btn pdf-annotation-toolbar-export"
            title={t('exportPdf.title')}
            aria-label={t('exportPdf.title')}
            onClick={() => setExportPdfOpen(true)}
            disabled={marks.length === 0}
          >
            📤
          </button>
        </div>
      )}
      <div
        className={`pdf-scroll${placingNote ? ' placing-note' : ''}${markDragActive ? ' pdf-marks-dragging' : ''}`}
        ref={containerRef}
        onMouseUp={captureSelection}
        onKeyUp={captureSelection}
        onScroll={updateCurrentPage}
        onClickCapture={onPdfClickCapture}
        onClick={placeNote}
        onMouseOver={onPdfMouseOver}
        onMouseOut={onPdfMouseOut}
        onMouseMove={onPdfMouseMove}
      >
        {/* [impl->req~plt-453~1] */}
        {error ? (
          DEMO_MODE && error === DEMO_NO_PDF ? (
            <div className="pdf-notice">
              <p>{DEMO_NO_PDF}</p>
              {demoArxiv && (
                <a href={demoArxiv} target="_blank" rel="noopener noreferrer">
                  {DEMO_READ_ON_ARXIV}
                </a>
              )}
            </div>
          ) : (
            <div className="pdf-error">{t('pdf.loadError', { error })}</div>
          )
        ) : url ? (
          <Document
            file={url}
            onLoadSuccess={(doc) => {
              // Cap what we mount: pdf.js ignores a lying /Count but doesn't
              // dedupe a DAG page tree — a 2.4 KB file can report 16M pages,
              // which without virtualization would try to build 16M page
              // elements (measured 3.6s/3.6GB), a certain renderer crash.
              setNumPages(Math.min(doc.numPages, MAX_PDF_PAGES))
              setTruncatedPages(doc.numPages > MAX_PDF_PAGES ? doc.numPages : 0)
              pdfDocRef.current = doc // for resolving link destinations on hover
            }}
            onLoadError={(err) => setError(String(err?.message ?? err))}
            loading={<div className="pdf-loading">{t('pdf.loading')}</div>}
            // External links open in a new tab instead of navigating the app
            // away; the shell must route it to the system browser
            // (REQ-PLT-250, not yet ported to Tauri: docs/tauri-migration.md
            // section 20.6). Internal links are unaffected — LinkService just scrolls.
            externalLinkTarget="_blank"
            externalLinkRel="noopener noreferrer"
          >
            {pages}
          </Document>
        ) : (
          <div className="pdf-loading">{t('pdf.loading')}</div>
        )}
      </div>
      {showSelectionToolbar && selectionToolbar && (
        <div
          ref={toolbarRef}
          className="pdf-highlight-toolbar"
          style={
            toolbarPos
              ? { left: toolbarPos.left, top: toolbarPos.top }
              : { left: selectionToolbar.x, top: selectionToolbar.y, opacity: 0, pointerEvents: 'none' }
          }
          onClick={(e) => e.stopPropagation()}
        >
          {MARK_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className="pdf-color-swatch"
              style={{ background: c }}
              title={t('pdf.highlight')}
              aria-label={t('pdf.highlightIn', { color: c })}
              onClick={() => commitHighlight(c)}
            />
          ))}
        </div>
      )}
      {activeMark && activeMarkObj && (
        <PdfMarkPopover
          mark={activeMarkObj}
          anchor={activeMark}
          readOnly={readOnly}
          onSetColor={setMarkColor}
          onSetComment={setMarkComment}
          onUnlinkField={unlinkMarkFromField}
          onRemoveMark={removeMark}
          onClose={() => setActiveMark(null)}
        />
      )}
      {linkPreview &&
        createPortal(
          <div
            className="pdf-link-preview"
            role="tooltip"
            style={{
              left: linkPreview.left,
              ...(linkPreview.top !== undefined ? { top: linkPreview.top } : { bottom: linkPreview.bottom }),
            }}
          >
            <img src={linkPreview.img} width={linkPreview.width} height={linkPreview.height} alt={t('pdf.linkPreviewAlt')} />
          </div>,
          document.body,
        )}
      {quoteNotFound && (
        <div className="toast" role="status">
          <span className="toast-text">{t('pdf.quoteNotFound')}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setQuoteNotFound(false)}
            title={t('pdf.dismiss')}
            aria-label={t('pdf.dismiss')}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}
