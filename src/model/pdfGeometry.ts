import type { MarkRect, PdfMark } from './pdfMarks'

/**
 * Whether a mark's rect already sits inside the scroll container's visible
 * band. Pure (no DOM reads) so it's unit-testable; `pageRect`/`rootRect` are
 * `getBoundingClientRect()` results passed in by the caller.
 */
export function markVerticallyVisible(mark: PdfMark, pageRect: DOMRect, rootRect: DOMRect): boolean {
  const rect = mark.rects[0]
  if (!rect) return false
  const top = pageRect.top + rect.y * pageRect.height
  const bottom = top + rect.height * pageRect.height
  return top >= rootRect.top && bottom <= rootRect.bottom
}

/** Fraction of `b`'s area overlapping `a` — catches near-duplicate rects
 *  without flagging rects that merely sit side by side (overlap ~0). */
export function overlapRatio(a: MarkRect, b: MarkRect): number {
  const left = Math.max(a.x, b.x)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const top = Math.max(a.y, b.y)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  if (right <= left || bottom <= top) return 0
  const area = b.width * b.height
  return area > 0 ? ((right - left) * (bottom - top)) / area : 0
}

/**
 * `Range.getClientRects()` can report the same visual line twice (a
 * cross-browser quirk, not a pdf.js bug), which would render as a double-
 * opacity "marked twice" line. Rects that substantially overlap are folded
 * into their union; rects merely side by side on the same line (~0 overlap)
 * are left alone.
 */
export function dedupeOverlappingRects(rects: MarkRect[]): MarkRect[] {
  const out: MarkRect[] = []
  for (const r of rects) {
    const i = out.findIndex((o) => overlapRatio(o, r) > 0.6 || overlapRatio(r, o) > 0.6)
    if (i === -1) {
      out.push(r)
      continue
    }
    const o = out[i]
    const left = Math.min(o.x, r.x)
    const top = Math.min(o.y, r.y)
    const right = Math.max(o.x + o.width, r.x + r.width)
    const bottom = Math.max(o.y + o.height, r.y + r.height)
    out[i] = { x: left, y: top, width: right - left, height: bottom - top }
  }
  return out
}

/** The x/y a PDF explicit destination points at, in PDF user space; `null`
 *  for each axis the destination kind leaves unspecified. Exported for its
 *  unit test — the rest of the link-preview flow needs a live pdf.js doc. */
export function destinationPoint(dest: unknown[]): { x: number | null; y: number | null } {
  const kind = (dest[1] as { name?: string } | null | undefined)?.name
  const num = (v: unknown): number | null => (typeof v === 'number' ? v : null)
  switch (kind) {
    case 'XYZ':
      return { x: num(dest[2]), y: num(dest[3]) }
    case 'FitH':
    case 'FitBH':
      return { x: null, y: num(dest[2]) }
    case 'FitV':
    case 'FitBV':
      return { x: num(dest[2]), y: null }
    case 'FitR':
      // [ref, {FitR}, x1, y1, x2, y2] — anchor at the rectangle's top-left.
      return { x: num(dest[2]), y: num(dest[5]) }
    default:
      return { x: null, y: null }
  }
}
