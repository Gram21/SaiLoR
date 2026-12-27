import { useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { MARK_COLORS, type PdfMark } from '../../model/pdfMarks'
import { useClampedAnchor } from '../../hooks/useClampedAnchor'
import { useDismiss } from '../../hooks/useDismiss'
import { useT, tp } from '../../i18n'

/** The subset of a mouse event `onOpen` needs — not `React.MouseEvent`,
 *  since `handleMarkMouseDown` also calls it from a plain native
 *  `MouseEvent` (a `document`-level listener), and both satisfy this shape. */
export type MarkOpenEvent = { clientX: number; clientY: number; stopPropagation: () => void }

/** Where a mark's hover tooltip should render, flipping up when there's no
 *  room below — computed from whichever rect the mouse is actually over. */
function markTooltipCoords(el: HTMLElement): { x: number; top?: number; bottom?: number } {
  const r = el.getBoundingClientRect()
  const spaceBelow = window.innerHeight - r.bottom
  const openUp = spaceBelow < 100 && r.top > spaceBelow
  return openUp ? { x: r.left, bottom: window.innerHeight - r.top + 6 } : { x: r.left, top: r.bottom + 6 }
}

/** One mark's rendered overlay plus its hover tooltip — split out of the
 *  memoized `pages` array so its own hover state doesn't force every page
 *  to re-render. */
export function MarkOverlayItem({
  mark,
  flash,
  onOpen,
  onMarkMouseDown,
  from,
}: {
  mark: PdfMark
  flash: string
  onOpen: (e: MarkOpenEvent) => void
  /** See `handleMarkMouseDown` — replaces plain `onClick` so a drag starting
   *  here can anchor a real text selection instead of grabbing the overlay div. */
  onMarkMouseDown: (e: MouseEvent<HTMLElement>, onOpen: (e: MarkOpenEvent) => void) => void
  /** Another project's highlight, shown read-only: who made it. */
  from?: string
}) {
  const [coords, setCoords] = useState<{ x: number; top?: number; bottom?: number } | null>(null)
  const hasInfo = !!(from || mark.comment || mark.text || (mark.linkedFields && mark.linkedFields.length > 0))
  const extra = from ? ' is-foreign' : ''
  const show = (e: MouseEvent<HTMLElement>) => {
    if (hasInfo) setCoords(markTooltipCoords(e.currentTarget))
  }
  const hide = () => setCoords(null)

  const tooltip = coords && (
    <div
      className="tip pdf-mark-tooltip"
      role="tooltip"
      style={{
        left: coords.x,
        ...(coords.top !== undefined ? { top: coords.top } : { bottom: coords.bottom }),
      }}
    >
      {from && <p className="pdf-mark-tooltip-from">{from}</p>}
      {(mark.comment || mark.text) && <p className="pdf-mark-tooltip-text">{mark.comment || mark.text}</p>}
      {mark.linkedFields && mark.linkedFields.length > 0 && (
        <ul className="pdf-mark-tooltip-links">
          {mark.linkedFields.map((l) => (
            <li key={l.path}>🔗 {l.label}</li>
          ))}
        </ul>
      )}
    </div>
  )

  if (mark.kind === 'note') {
    return (
      <>
        <div
          className={`pdf-mark-note${flash}${extra}`}
          style={{
            left: `${mark.rects[0].x * 100}%`,
            top: `${mark.rects[0].y * 100}%`,
            backgroundColor: mark.color,
          }}
          onMouseDown={(e) => onMarkMouseDown(e, onOpen)}
          onMouseEnter={show}
          onMouseLeave={hide}
        />
        {tooltip && createPortal(tooltip, document.body)}
      </>
    )
  }

  return (
    <div>
      {mark.rects.map((r, ri) => (
        <div
          key={ri}
          className={`pdf-mark-rect${flash}${extra}`}
          style={{
            left: `${r.x * 100}%`,
            top: `${r.y * 100}%`,
            width: `${r.width * 100}%`,
            height: `${r.height * 100}%`,
            background: mark.color,
          }}
          onMouseDown={(e) => onMarkMouseDown(e, onOpen)}
          onMouseEnter={show}
          onMouseLeave={hide}
        />
      ))}
      {mark.comment && (
        <div
          className="pdf-mark-comment-dot"
          style={{ left: `${mark.rects[0].x * 100}%`, top: `${mark.rects[0].y * 100}%` }}
          aria-hidden="true"
        />
      )}
      {tooltip && createPortal(tooltip, document.body)}
    </div>
  )
}

interface PdfMarkPopoverProps {
  mark: PdfMark
  anchor: { x: number; y: number }
  readOnly: boolean
  onSetColor: (markId: string, color: string) => void
  onSetComment: (markId: string, comment: string) => void
  onUnlinkField: (markId: string, path: string) => void
  onRemoveMark: (markId: string) => void
  onClose: () => void
}

/** Floating comment, recolor, linked-fields, and delete popover for an active PDF mark. */
export function PdfMarkPopover({
  mark,
  anchor,
  readOnly,
  onSetColor,
  onSetComment,
  onUnlinkField,
  onRemoveMark,
  onClose,
}: PdfMarkPopoverProps) {
  const t = useT()
  // [impl->req~pdf-150~1]
  const { ref, pos } = useClampedAnchor(anchor)
  useDismiss(true, ref, onClose, { ignoreSelector: '.pdf-highlight-toolbar' })

  return (
    <div
      ref={ref}
      className="pdf-mark-popover"
      style={
        pos
          ? { left: pos.left, top: pos.top }
          : { left: anchor.x, top: anchor.y, opacity: 0, pointerEvents: 'none' }
      }
      onClick={(e) => e.stopPropagation()}
    >
      <div className="pdf-mark-popover-colors">
        {MARK_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`pdf-color-swatch${mark.color === c ? ' active' : ''}`}
            style={{ background: c }}
            title={t('pdf.recolor')}
            aria-label={t('pdf.setColor', { color: c })}
            disabled={readOnly}
            onClick={() => onSetColor(mark.id, c)}
          />
        ))}
      </div>
      <textarea
        className="field-input field-textarea pdf-mark-comment-input"
        placeholder={t('pdf.commentPlaceholder')}
        value={mark.comment}
        autoFocus={!readOnly}
        readOnly={readOnly}
        onChange={(e) => onSetComment(mark.id, e.target.value)}
      />
      {mark.linkedFields && mark.linkedFields.length > 0 && (
        <ul className="pdf-mark-links">
          {mark.linkedFields.map((l) => (
            <li key={l.path}>
              <span className="pdf-mark-link-label" title={l.label}>
                {l.label}
              </span>
              <button
                type="button"
                className="field-link-unlink"
                title={t('pdf.unlink')}
                disabled={readOnly}
                onClick={() => onUnlinkField(mark.id, l.path)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="pdf-mark-popover-actions">
        <button
          type="button"
          className="pdf-mark-delete"
          title={t('pdf.deleteTitle')}
          disabled={readOnly}
          onClick={() => {
            const links = mark.linkedFields ?? []
            if (links.length > 0) {
              const ok = window.confirm(
                tp('pdf.deleteLinked', links.length, { labels: links.map((l) => l.label).join(', ') }),
              )
              if (!ok) return
            }
            onRemoveMark(mark.id)
            onClose()
          }}
        >
          {t('common.delete')}
        </button>
        <button type="button" className="primary" title={t('pdf.closePopover')} onClick={onClose}>
          {t('pdf.done')}
        </button>
      </div>
    </div>
  )
}
