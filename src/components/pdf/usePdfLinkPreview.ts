import { useCallback, useRef, useState, type MouseEvent, type RefObject } from 'react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { destinationPoint } from '../../model/pdfGeometry'
import { detectEntryBox, detectNumericCitation, findNumericReference, type PreviewTextItem } from '../../model/refPreview'

/** On-screen size cap (CSS px) for the internal-link hover preview. The crop
 *  is scaled down, never clipped, so a wide reference entry stays whole. */
const LINK_PREVIEW_MAX_W = 560
const LINK_PREVIEW_MAX_H = 240

type LinkPreviewImage = { img: string; width: number; height: number }

export interface LinkPreviewState extends LinkPreviewImage {
  left: number
  top?: number
  bottom?: number
}

/** Draw `page` into a detached canvas `cssWidth` CSS px wide, for a link
 *  preview whose target page has no drawn canvas (outside the window). */
async function drawPage(page: PDFPageProxy, cssWidth: number): Promise<HTMLCanvasElement | null> {
  const viewport = page.getViewport({
    scale: (cssWidth / page.getViewport({ scale: 1 }).width) * (window.devicePixelRatio || 1),
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  await page.render({ canvasContext: ctx, viewport }).promise
  return canvas
}

/** A page's text items in scale-1 viewport coordinates (`PreviewTextItem`). */
async function pageTextItems(page: PDFPageProxy): Promise<PreviewTextItem[]> {
  const vp = page.getViewport({ scale: 1 })
  const textContent = await page.getTextContent()
  return textContent.items.flatMap((it) => {
    if (!('str' in it)) return [] // TextMarkedContent — no geometry
    const [ix, iy] = vp.convertToViewportPoint(it.transform[4], it.transform[5])
    return [{ str: it.str, x: ix, y: iy - it.height, w: it.width, h: it.height }]
  })
}

interface UsePdfLinkPreviewOptions {
  pdfDocRef: RefObject<PDFDocumentProxy | null>
  pageRefs: RefObject<(HTMLDivElement | null)[]>
  pageNumberForNode: (node: Node | null) => number | null
}

/** Reference hovering: previews internal PDF link destinations and plain-text "[N]" citations. */
export function usePdfLinkPreview({
  pdfDocRef,
  pageRefs,
  pageNumberForNode,
}: UsePdfLinkPreviewOptions) {
  const linkHoverTokenRef = useRef(0)
  // Plain-text "[N]" citations (PDFs without link annotations): the hovered
  // citation's identity, so mousemove only re-resolves when it changes, and
  // each reference number's resolved entry location (null = not found) for
  // the current document.
  const citeHoverRef = useRef<string | null>(null)
  // [impl->req~pdf-40~1]
  const citeLookupRef = useRef<{
    doc: PDFDocumentProxy
    found: Map<number, { page: number; x: number; y: number } | null>
  } | null>(null)
  const [linkPreview, setLinkPreview] = useState<LinkPreviewState | null>(null)

  // [impl->req~pdf-20~1]
  const hideLinkPreview = useCallback(() => {
    linkHoverTokenRef.current++ // invalidates any in-flight resolution too
    citeHoverRef.current = null
    setLinkPreview(null)
  }, [])

  /** Copy the preview for a destination point (scale-1 viewport coordinates;
   *  `vx` null when the destination has no x) from page `targetIndex`'s
   *  drawn canvas (or a fresh `drawPage` one): fit the crop to the destination's entry
   *  (`detectEntryBox`, SumatraPDF-style), falling back to a page-wide window.
   *  Returns `null` for an unrendered page or a destination at its very edge. */
  const renderPreview = async (
    targetPage: PDFPageProxy,
    targetIndex: number,
    vx: number | null,
    vy: number,
  ): Promise<LinkPreviewImage | null> => {
    const pageEl = pageRefs.current[targetIndex]
    if (!pageEl) return null
    const rect = pageEl.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    const drawn = pageEl.querySelector('canvas')
    const canvas = drawn && drawn.width > 0 ? drawn : await drawPage(targetPage, rect.width)
    if (!canvas) return null
    const vp = targetPage.getViewport({ scale: 1 })

    const entry = detectEntryBox(await pageTextItems(targetPage), vx, vy, vp.height)

    // Crop in CSS px on the rendered page. Fallback (no entry to fit — a
    // figure/table/section target): a page-wide window below the destination.
    const k = rect.width / vp.width // CSS px per viewport unit
    const pad = 6
    let crop: { x: number; y: number; w: number; h: number }
    if (entry) {
      crop = { x: entry.x * k, y: entry.y * k, w: entry.w * k, h: entry.h * k }
    } else {
      const cx = Math.max(0, Math.min(1, (vx ?? 0) / vp.width) * rect.width - pad)
      const cy = Math.max(0, Math.min(1, vy / vp.height) * rect.height - pad)
      const cw = rect.width - cx
      crop = { x: cx, y: cy, w: cw, h: cw * (LINK_PREVIEW_MAX_H / LINK_PREVIEW_MAX_W) }
    }
    crop.x = Math.max(0, crop.x)
    crop.y = Math.max(0, crop.y)
    crop.w = Math.min(crop.w, rect.width - crop.x)
    crop.h = Math.min(crop.h, rect.height - crop.y)
    if (crop.w < 40 || crop.h < 12) return null // destination at the very page edge

    // Copy at the source canvas's full resolution; scale down only at
    // display time (the img's width/height), so a shrunk preview stays sharp.
    const scale = canvas.width / rect.width // backing px per CSS px
    const out = document.createElement('canvas')
    out.width = Math.round(crop.w * scale)
    out.height = Math.round(crop.h * scale)
    const ctx = out.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(canvas, crop.x * scale, crop.y * scale, crop.w * scale, crop.h * scale, 0, 0, out.width, out.height)
    const fit = Math.min(1, LINK_PREVIEW_MAX_W / crop.w, LINK_PREVIEW_MAX_H / crop.h)
    return { img: out.toDataURL(), width: Math.round(crop.w * fit), height: Math.round(crop.h * fit) }
  }

  /** Build the hover preview for an internal-link annotation: resolve its
   *  destination, then crop it via `renderPreview`. Returns `null` for
   *  external links or dangling destinations. */
  const resolveLinkPreview = async (
    doc: PDFDocumentProxy,
    pageNum: number,
    annotationId: string,
  ): Promise<LinkPreviewImage | null> => {
    const srcPage = await doc.getPage(pageNum)
    const annots: { id: string; url?: string; dest?: string | unknown[] }[] = await srcPage.getAnnotations()
    const annot = annots.find((a) => a.id === annotationId)
    if (!annot || annot.url || !annot.dest) return null // external link, or no jump target
    const dest = typeof annot.dest === 'string' ? await doc.getDestination(annot.dest) : annot.dest
    if (!Array.isArray(dest) || dest.length === 0) return null
    // The explicit destination's page: usually a Ref, but some producers
    // (and remote-destination edge cases) put a plain page index there.
    const targetIndex = typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0])
    const targetPage = await doc.getPage(targetIndex + 1)
    const { x, y } = destinationPoint(dest)
    const vp = targetPage.getViewport({ scale: 1 })
    const view = targetPage.view // [x0, y0, x1, y1] in PDF user space
    const [vx, vy] = vp.convertToViewportPoint(x ?? view[0], y ?? view[3])
    return renderPreview(targetPage, targetIndex, x !== null ? vx : null, vy)
  }

  /** Preview for plain-text citation `[num]` hovered on page `pageNum`: the
   *  reference list is searched from the last page back to the citing page
   *  (the list sits after its citations), like SumatraPDF does. */
  const resolveCitationPreview = async (
    doc: PDFDocumentProxy,
    pageNum: number,
    num: number,
  ): Promise<LinkPreviewImage | null> => {
    if (citeLookupRef.current?.doc !== doc) citeLookupRef.current = { doc, found: new Map() }
    const found = citeLookupRef.current.found
    if (!found.has(num)) {
      let hit: { page: number; x: number; y: number } | null = null
      for (let p = pageRefs.current.length; p >= pageNum && !hit; p--) {
        const at = findNumericReference(await pageTextItems(await doc.getPage(p)), num)
        if (at) hit = { page: p, ...at }
      }
      found.set(num, hit)
    }
    const hit = found.get(num)
    if (!hit) return null
    return renderPreview(await doc.getPage(hit.page), hit.page - 1, hit.x, hit.y)
  }

  /** Show a resolved preview next to `anchor` (captured before the async
   *  resolution) unless a newer hover superseded it (`token`). */
  const showPreview = (pending: Promise<LinkPreviewImage | null>, anchor: DOMRect, token: number) => {
    pending
      .then((p) => {
        if (!p || token !== linkHoverTokenRef.current) return
        // Same flip-up-when-cramped placement as `markTooltipCoords`, with the
        // preview's real height (known only now) instead of its fixed guess.
        const spaceBelow = window.innerHeight - anchor.bottom
        const openUp = spaceBelow < p.height + 12 && anchor.top > spaceBelow
        setLinkPreview({
          left: Math.max(8, Math.min(anchor.left, window.innerWidth - p.width - 16)),
          ...(openUp ? { bottom: window.innerHeight - anchor.top + 6 } : { top: anchor.bottom + 6 }),
          ...p,
        })
      })
      .catch(() => {}) // a malformed destination just means no preview
  }

  // Hover handlers for pdf.js's annotation-layer links, delegated from the
  // scroll container (the `<a>`s are pdf.js DOM, not React's). `relatedTarget`
  // checks keep the preview stable as mouseover/mouseout re-fire between a
  // link's descendants.
  const onPdfMouseOver = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null
    const a = target?.closest('.react-pdf__Page__annotations a')
    if (!(a instanceof HTMLAnchorElement)) return
    const from = e.relatedTarget instanceof Node ? e.relatedTarget : null
    if (from && a.contains(from)) return // still inside the same link
    const section = a.closest<HTMLElement>('section[data-annotation-id]')
    const annotationId = section?.dataset.annotationId
    const doc = pdfDocRef.current
    const pageNum = pageNumberForNode(a)
    if (!annotationId || !doc || pageNum === null) return
    citeHoverRef.current = null
    showPreview(resolveLinkPreview(doc, pageNum, annotationId), a.getBoundingClientRect(), ++linkHoverTokenRef.current)
  }

  const onPdfMouseOut = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null
    const a = target?.closest('.react-pdf__Page__annotations a')
    if (!a) return
    const to = e.relatedTarget instanceof Node ? e.relatedTarget : null
    if (to && a.contains(to)) return
    hideLinkPreview()
  }

  // Plain-text "[N]" citations: mousemove rather than mouseover, since one
  // text-layer span holds a whole line and so several citations.
  const onPdfMouseMove = (e: MouseEvent) => {
    if (e.buttons !== 0) return // selecting text
    const target = e.target as HTMLElement | null
    if (target?.closest('.react-pdf__Page__annotations a')) return // real link — handled by onPdfMouseOver
    let num: number | null = null
    let key: string | null = null
    let span: Element | null = null
    const caret = target?.closest('.react-pdf__Page__textContent')
      ? document.caretRangeFromPoint?.(e.clientX, e.clientY)
      : null
    const node = caret?.startContainer
    if (node instanceof Text && node.parentElement) {
      num = detectNumericCitation(node.data, caret!.startOffset)
      span = node.parentElement
      if (num !== null) key = `${num}:${node.data}`
    }
    if (key === citeHoverRef.current) return
    if (citeHoverRef.current !== null) hideLinkPreview()
    const doc = pdfDocRef.current
    const pageNum = span ? pageNumberForNode(span) : null
    if (num === null || !span || !doc || pageNum === null) return
    citeHoverRef.current = key
    const token = ++linkHoverTokenRef.current
    const line = span.getBoundingClientRect() // the span is one line; the cursor marks the citation's x
    showPreview(resolveCitationPreview(doc, pageNum, num), new DOMRect(e.clientX, line.top, 0, line.height), token)
  }

  return {
    linkPreview,
    hideLinkPreview,
    onPdfMouseOver,
    onPdfMouseOut,
    onPdfMouseMove,
  }
}
