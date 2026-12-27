import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ResolvedDef } from '../model/schema'
import { linkifyText, type LinkifySegment } from '../model/linkify'
import { usesCmdKey } from '../hooks/useModKey'
import { useClampedAnchor } from '../hooks/useClampedAnchor'
import { useDismiss } from '../hooks/useDismiss'
import { useT } from '../i18n'
import { LinkifiedText } from './LinkifiedText'

/** The one link to jump straight to on modifier-click, or `undefined` when the
 *  description has none or more than one — a multi-link description still
 *  needs the right-click popover since there's no way to guess "which one". */
export function findSingleLink(segments: LinkifySegment[]): string | undefined {
  // [impl->req~ann-60~1]
  const links = segments.filter((s) => s.href)
  return links.length === 1 ? links[0].href : undefined
}

/**
 * Renders an annotation node's name. When the node has a `description`, the name
 * gets an ⓘ marker and shows a tooltip on hover/focus. The tooltip is rendered
 * in a portal with fixed positioning so it is never clipped by the annotation
 * panel's scroll container.
 *
 * The hover tooltip is necessarily unusable for a description that contains a
 * link: it is `pointer-events: none` and closes the moment the mouse leaves the
 * field name, so moving toward the tooltip to click something in it closes the
 * tooltip first. Right-click opens a second, persistent view of the same text
 * instead — dismissed by outside click or Escape rather than by the mouse
 * moving away — with its text selectable and any URL in it turned into a real
 * link. Left-click keeps its existing meaning (marking the field as read); this
 * is additive, not a replacement.
 */
// Mirrors `.tip { max-width: 280px }` in src/styles/index.css — keep in sync.
const TIP_MAX_WIDTH = 280
const TIP_MARGIN = 8

export function NodeName({
  def,
  className = 'anno-name',
  onClick,
}: {
  def: ResolvedDef
  className?: string
  /** Clicking the label counts as reading the field — used to clear its AI mark. */
  onClick?: () => void
}) {
  const t = useT()
  const ref = useRef<HTMLSpanElement>(null)
  const [coords, setCoords] = useState<{ x: number; top?: number; bottom?: number } | null>(null)

  // The persistent popover. `origin` is where the right-click landed;
  // clamping to the viewport lives inside `DescriptionPopover`.
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null)

  // A required field is marked so the reviewer sees it before validating.
  // [impl->req~ann-70~1]
  const label = (
    <>
      {def.name}
      {def.required && (
        <abbr className="anno-required" title={t('annotation.name.requiredTitle')}>
          *
        </abbr>
      )}
    </>
  )

  if (!def.description) {
    return (
      <span className={className} onClick={onClick}>
        {label}
      </span>
    )
  }

  // Opens above the label instead, when there isn't enough room below (a
  // field near the bottom of the panel) but there is above — same "flip
  // toward whichever side has room" rule `ComboBox`'s menu follows. A short
  // description rarely exceeds ~80px tall; a `bottom` anchor (rather than
  // computing `top` from an as-yet-unrendered height) grows it upward
  // without needing to know that height in advance.
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const spaceBelow = window.innerHeight - r.bottom
    const openUp = spaceBelow < 80 && r.top > spaceBelow
    const x = Math.max(TIP_MARGIN, Math.min(r.left, window.innerWidth - TIP_MAX_WIDTH - TIP_MARGIN))
    setCoords(openUp ? { x, bottom: window.innerHeight - r.top + 6 } : { x, top: r.bottom + 6 })
  }
  const hide = () => setCoords(null)

  const openPopover = (e: React.MouseEvent) => {
    e.preventDefault()
    hide() // the hover tooltip would otherwise render behind/over this
    setOrigin({ x: e.clientX, y: e.clientY })
  }
  const closePopover = () => setOrigin(null)

  // Ctrl/Cmd-click a single-link description to open it directly, skipping
  // the right-click popover — a shortcut for the common case, not a
  // replacement: plain click still marks the field read as before.
  const singleLink = findSingleLink(linkifyText(def.description))
  const handleClick = (e: React.MouseEvent) => {
    if ((e.ctrlKey || e.metaKey) && singleLink) {
      e.preventDefault()
      window.open(singleLink, '_blank', 'noopener,noreferrer')
    }
    onClick?.()
  }

  return (
    <span
      ref={ref}
      className={`${className} has-desc`}
      tabIndex={0}
      onClick={handleClick}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onContextMenu={openPopover}
      aria-label={t('annotation.name.ariaLabel', {
        name: def.name,
        description: def.description,
        hint: singleLink
          ? t('annotation.name.openLink', { modifier: usesCmdKey() ? '⌘' : t('annotation.name.ctrlKey') })
          : '',
      })}
    >
      {label}
      <span className="info-dot" aria-hidden="true">
        ⓘ
      </span>
      {coords &&
        createPortal(
          <span
            className="tip"
            role="tooltip"
            style={{
              left: coords.x,
              ...(coords.top !== undefined ? { top: coords.top } : { bottom: coords.bottom }),
            }}
          >
            {def.description}
          </span>,
          document.body,
        )}
      {origin && (
        <DescriptionPopover
          name={def.name}
          description={def.description}
          origin={origin}
          onClose={closePopover}
        />
      )}
    </span>
  )
}

/**
 * The right-click popover itself, split out of `NodeName` only because a
 * component (not a plain portal call) is what lets it own the outside-click /
 * Escape listeners and the two-pass positioning without re-deriving them on
 * every `NodeName` render.
 */
function DescriptionPopover({
  name,
  description,
  origin,
  onClose,
}: {
  name: string
  description: string
  origin: { x: number; y: number }
  onClose: () => void
}) {
  const t = useT()
  const { ref, pos } = useClampedAnchor(origin)
  useDismiss(true, ref, onClose)

  return createPortal(
    <div
      ref={ref}
      className="desc-popover"
      role="dialog"
      aria-label={t('annotation.name.popoverLabel', { name })}
      // Hidden until `pos` is known, so the unclamped first-pass position (top-left
      // of the eventual box, anchored at the click point) is never visible.
      style={pos ? { left: pos.left, top: pos.top } : { left: origin.x, top: origin.y, visibility: 'hidden' }}
    >
      <div className="desc-popover-head">
        <span className="desc-popover-title">{name}</span>
        <button
          type="button"
          className="desc-popover-close"
          aria-label={t('common.close')}
          title={t('common.close')}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <p className="desc-popover-text">
        <LinkifiedText text={description} />
      </p>
    </div>,
    document.body,
  )
}
