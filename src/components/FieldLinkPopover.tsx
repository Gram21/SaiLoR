import { useEffect, useRef, useState } from 'react'
import { fieldPath, useStore, type PathSeg } from '../state/store'
import { dedupeMarkGroups, orderMarksForLinking } from '../model/pdfMarks'
import { useDismiss } from '../hooks/useDismiss'
import { useT, tp } from '../i18n'

export interface FieldLinkPopoverProps {
  path: PathSeg[]
  name: string
  index: number
  /** The button that opened this popover — its bottom edge (plus a 1px gap)
   *  is where the popover's top sits; see `placement` below. */
  triggerRef: React.RefObject<HTMLButtonElement | null>
  onClose: () => void
}

/** Shows marks already linked to this field, plus a fold-out picker to link more.
 *  The only entry point for creating a link — `PdfViewer.tsx`'s popover only shows/unlinks. */
export function FieldLinkPopover({ path, name, index, triggerRef, onClose }: FieldLinkPopoverProps) {
  const t = useT()
  const popoverRef = useRef<HTMLDivElement>(null)
  const marks = dedupeMarkGroups(useStore((s) => s.currentPdfMarks()))
  const linkMark = useStore((s) => s.linkMarkToField)
  const unlinkMark = useStore((s) => s.unlinkMarkFromField)
  const jumpToMark = useStore((s) => s.setPendingMarkJump)
  const lastCreatedMarkId = useStore((s) => s.lastCreatedMarkId)
  const lastCreatedMarkAllowedField = useStore((s) => s.lastCreatedMarkAllowedField)
  const setLastCreatedMarkId = useStore((s) => s.setLastCreatedMarkId)
  // Rebuilt each render from the store's array — cheap at these sizes, avoids
  // a second piece of state to keep in sync.
  const sessionCreatedMarkIds = new Set(useStore((s) => s.sessionCreatedMarkIds))
  const canonical = fieldPath(path, name, index)
  const isLinkedNow = (m: (typeof marks)[number]) => m.linkedFields?.some((l) => l.path === canonical) ?? false

  // Whether the mark the reviewer just made (if any) belongs to *this* field's
  // popover — see `lastCreatedMarkAllowedField`. Read once at first render, before
  // the effect below acts on it, so it also seeds this popover's `pickerOpen` below.
  const [willAutoLink] = useState(
    () => !!lastCreatedMarkId && (lastCreatedMarkAllowedField === null || lastCreatedMarkAllowedField === canonical),
  )

  // Marks already linked before this popover opened. The top list only shows these,
  // so a mark linked this session stays in the picker (button flipped to "×") until
  // reopened. Computed once, before the auto-link effect runs, so it's excluded too.
  const [initiallyLinkedIds] = useState(() => new Set(marks.filter(isLinkedNow).map((m) => m.id)))

  const [pickerOpen, setPickerOpen] = useState(willAutoLink)
  const [search, setSearch] = useState('')

  // Auto-link the mark the reviewer just made, once — see `lastCreatedMarkId`.
  // `linkMarkToField` already no-ops on an unknown id or existing link.
  useEffect(() => {
    if (willAutoLink) {
      linkMark(lastCreatedMarkId!, path, name, index)
      setLastCreatedMarkId(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Centered on the annotation panel (not the trigger button), under the button that
  // opened it. Seeded once at open so a manual CSS resize isn't fought on rerender.
  // Flips above the button when there isn't room below; height capped either way,
  // with overflow scrollable via the popover's own `overflow: auto`.
  const [placement] = useState<React.CSSProperties | undefined>(() => {
    const panel = document.querySelector('.panel.annotations')
    const button = triggerRef.current
    if (!panel || !button) return undefined
    const panelRect = panel.getBoundingClientRect()
    const buttonRect = button.getBoundingClientRect()
    const left = panelRect.left + panelRect.width / 2
    const width = panelRect.width * 0.95

    const MARGIN = 8 // breathing room against the viewport edge
    const MIN_BELOW = 180 // below this, flipping above is worth it
    const below = window.innerHeight - buttonRect.bottom - 1 - MARGIN
    const above = buttonRect.top - 1 - MARGIN
    if (below < MIN_BELOW && above > below) {
      return { left, width, bottom: window.innerHeight - buttonRect.top + 1, maxHeight: above }
    }
    return { left, width, top: buttonRect.bottom + 1, maxHeight: below }
  })

  // `.link-btn` stops the trigger from reopening the popover it just closed via
  // this same mousedown, before its own `onClick` can fire.
  useDismiss(true, popoverRef, onClose, { ignoreSelector: '.link-btn' })

  // Only marks both initially-linked and still linked now — unlinking still drops
  // immediately; only newly-linked marks are held back by `initiallyLinkedIds`.
  const topList = marks.filter((m) => initiallyLinkedIds.has(m.id) && isLinkedNow(m))
  // Header count reflects the live state, unlike `topList` which hides links made this session.
  const linkedCount = marks.filter(isLinkedNow).length
  // Everything not initially linked, recently-added first then page order (see
  // `orderMarksForLinking`) — fixed regardless of link state, so linking/unlinking
  // during this session never reshuffles the picker.
  const candidates = orderMarksForLinking(
    marks.filter((m) => !initiallyLinkedIds.has(m.id)),
    sessionCreatedMarkIds,
  )
  // Not just "the first 3 of `candidates`": with fewer than 3 session marks that would
  // misclassify page-ordered marks as pinned too. Filtering to session marks first
  // recovers exactly the pinned set regardless of how many `orderMarksForLinking` pinned.
  const recentIds = new Set(
    candidates.filter((m) => sessionCreatedMarkIds.has(m.id)).slice(0, 3).map((m) => m.id),
  )
  const needle = search.trim().toLowerCase()
  const filteredCandidates = needle
    ? candidates.filter((m) => (m.comment || m.text || '').toLowerCase().includes(needle))
    : candidates

  // Where "recently added" gives way to page-ordered rest, for a visual seam —
  // only meaningful when both groups survive the search filter.
  const gapBeforeIndex = filteredCandidates.findIndex(
    (m, i) => i > 0 && recentIds.has(filteredCandidates[i - 1].id) && !recentIds.has(m.id),
  )

  // Clicking a mark's text jumps to it in the PDF without linking/unlinking or
  // closing the popover — a way to see which mark is which before committing.
  const snippetOf = (m: (typeof marks)[number]) => (
    <button
      type="button"
      className="field-link-snippet-btn"
      title={m.comment || m.text || t('field.popover.page', { page: m.page })}
      onClick={() => jumpToMark(m.id)}
    >
      {m.comment || m.text || t('field.popover.pageShort', { page: m.page })}
    </button>
  )

  return (
    <div ref={popoverRef} className="field-link-popover" style={placement} onClick={(e) => e.stopPropagation()}>
      <div className="modal-head field-link-head">
        <strong>{tp('field.popover.links', linkedCount)}</strong>
        <button type="button" className="icon-btn" title={t('common.close')} onClick={onClose} aria-label={t('common.close')}>
          ×
        </button>
      </div>
      <div className="field-link-body">
        {topList.length === 0 ? (
          <p className="field-link-empty">{t('field.popover.empty')}</p>
        ) : (
          <ul className="field-link-list">
            {topList.map((m) => (
              <li key={m.id}>
                <span className="pdf-color-swatch" style={{ background: m.color }} aria-hidden="true" />
                {snippetOf(m)}
                <button
                  type="button"
                  className="field-link-action field-link-unlink"
                  title={t('field.popover.unlink')}
                  onClick={() => unlinkMark(m.id, canonical)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="field-link-toggle"
          title={pickerOpen ? t('field.popover.cancelPickerTitle') : t('field.popover.linkPickerTitle')}
          onClick={() => setPickerOpen((v) => !v)}
        >
          {pickerOpen ? t('common.cancel') : t('field.popover.linkNew')}
        </button>
        {pickerOpen && (
          <div className="field-link-picker">
            <ul className="field-link-list field-link-picker-list">
              {filteredCandidates.length === 0 ? (
                <li className="field-link-empty">
                  {candidates.length === 0 ? t('field.popover.noMarks') : t('field.popover.noMatches')}
                </li>
              ) : (
                filteredCandidates.map((m, i) => {
                  const linked = isLinkedNow(m)
                  return (
                    <li key={m.id} className={i === gapBeforeIndex ? 'field-link-gap' : undefined}>
                      <span className="pdf-color-swatch" style={{ background: m.color }} aria-hidden="true" />
                      {snippetOf(m)}
                      {linked ? (
                        <button
                          type="button"
                          className="field-link-action field-link-unlink"
                          title={t('field.popover.unlink')}
                          onClick={() => unlinkMark(m.id, canonical)}
                        >
                          ×
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="field-link-action"
                          title={t('field.popover.linkTitle')}
                          onClick={() => linkMark(m.id, path, name, index)}
                        >
                          {t('field.popover.link')}
                        </button>
                      )}
                    </li>
                  )
                })
              )}
            </ul>
            <input
              type="text"
              className="field-link-search"
              // The picker opens to search, so put the caret there right away.
              autoFocus
              placeholder={t('field.popover.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>
      <button type="button" className="primary" title={t('field.popover.closeTitle')} onClick={onClose}>
        {t('field.popover.done')}
      </button>
    </div>
  )
}
