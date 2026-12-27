// [impl->req~dat-410~1]
// [impl->req~edt-310~1]
import { useContext, useEffect, useRef, useState } from 'react'
import {
  deferredConsolidationKey,
  fieldPath,
  useStore,
  useAiMark,
  useLinkedMarkCount,
  type PathSeg,
} from '../state/store'
import type { ResolvedDef } from '../model/schema'
import type { FieldValue } from '../model/annotations'
import { parseYear, YEAR_MIN, YEAR_MAX } from '../model/year'
import { useT, tp } from '../i18n'
import { ComboBox } from './ComboBox'
import { useConsolidationFieldStatus } from './ConsolidationVerdicts'
import { AnnotationFormContext, ConsolidationReadyContext } from './AnnotationFormContext'
import { FieldLinkPopover } from './FieldLinkPopover'

const MAX_TEXTAREA_HEIGHT = 240

interface FieldProps {
  def: ResolvedDef
  path: PathSeg[]
  index: number
  value: FieldValue
  /** Accessible name for the control — its `NodeName` is a separate element,
   *  not a `<label>`, so without this the control has none. */
  ariaLabel?: string
}

// [impl->req~ann-20~1]
/** Renders the editable control for a single field instance, plus a "grab from PDF" button. */
export function Field({ def, path, index, value, ariaLabel }: FieldProps) {
  const t = useT()
  const form = useContext(AnnotationFormContext)
  const storeSetFieldValue = useStore((s) => s.setFieldValue)
  const setFieldValue = form?.setFieldValue ?? storeSetFieldValue
  const [hint, setHint] = useState<string | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const set = (v: FieldValue, typed?: string) => {
    const refused = setFieldValue(path, def.name, index, v)
    setHint(refused)
    setDraft(refused !== null && typed !== undefined ? typed : null)
  }
  const hintNote = hint && (
    <p className="field-dup-hint" role="alert">
      {hint}
    </p>
  )

  // Reaching the control at all — clicking it, or tabbing into it — is the
  // reviewer confirming they have seen what the AI put there, so the mark goes.
  const [aiMarked, confirmAiMark] = useAiMark(path, def.name, index)
  const marked = aiMarked && !form
  const confirm = form ? () => {} : confirmAiMark
  const markClass = marked ? ' ai-marked' : ''
  const canonical = fieldPath(path, def.name, index)
  const linkPopoverOpen = useStore((s) => s.openLinkPopoverField === canonical)
  const setOpenLinkPopoverField = useStore((s) => s.setOpenLinkPopoverField)
  const deferred = useStore((s) => {
    if (s.currentReviewer !== 'consolidation' || !s.currentPaperId) return false
    return !!s.deferredConsolidations[deferredConsolidationKey(s.currentPaperId, canonical)]
  })
  const deferredClass = deferred && !form ? ' consolidation-pending' : ''
  const verdict = useConsolidationFieldStatus(canonical)
  const verdictClass = verdict && !form ? ` consolidation-${verdict}` : ''

  // Only Consolidation gets the compare popup — everyone else has one tree to reconcile.
  const isConsolidation = useStore((s) => s.currentReviewer === 'consolidation')
  const openConsolidation = useStore((s) => s.openConsolidation)
  // ...and only once every reviewer has had their say — computed once per
  // AnnotationPanel and shared via context instead of per-field selectors.
  const ready = useContext(ConsolidationReadyContext)
  // [impl->req~ann-100~1]
  const compareBtn = isConsolidation && !form && (
    <button
      type="button"
      className="compare-btn"
      disabled={!ready}
      title={ready ? t('field.compare.title') : t('field.compare.notReady')}
      onClick={() => openConsolidation(path, def.name, index)}
    >
      ⇄
    </button>
  )

  // "Why did I pick this value" — link a PDF highlight/note as evidence. Applies to
  // every field type, not just `canGrab` ones: a checkbox deserves a reason too.
  const linkCount = useLinkedMarkCount(path, def.name, index)
  const linkBtnRef = useRef<HTMLButtonElement>(null)
  // [impl->req~ann-50~1]
  const linkBtn = !form && (
    <div className="field-link-wrap">
      <button
        ref={linkBtnRef}
        type="button"
        className={`link-btn${linkCount > 0 ? ' has-links' : ''}`}
        title={linkCount > 0 ? tp('field.link.linked', linkCount) : t('field.link.add')}
        onClick={() => setOpenLinkPopoverField(linkPopoverOpen ? null : canonical)}
      >
        <span className="link-icon">🔗</span>
        {linkCount > 0 && <span className="link-count">{linkCount}</span>}
      </button>
      {linkPopoverOpen && (
        <FieldLinkPopover
          path={path}
          name={def.name}
          index={index}
          triggerRef={linkBtnRef}
          onClose={() => setOpenLinkPopoverField(null)}
        />
      )}
    </div>
  )

  const grabFromPdf = () => {
    // [impl->req~ann-50~1]
    const sel = useStore.getState().pdfSelection.trim()
    if (!sel) return
    if (def.type === 'number') {
      const n = parseNumber(sel)
      if (n !== null) set(n)
    } else if (def.type === 'year') {
      // Not `parseNumber`: "Vol. 12, 2021" would read as `12`. `parseYear` looks
      // specifically for a plausible four-digit year instead.
      const y = parseYear(sel)
      if (y !== undefined) set(y)
    } else {
      set(sel)
    }
  }

  if (def.type === 'boolean') {
    return (
      <>
        <div className="field-row">
          <input
            type="checkbox"
            className={`field-checkbox${markClass}${deferredClass}${verdictClass}`}
            checked={value === true}
            aria-label={ariaLabel}
            onFocus={confirm}
            onClick={confirm}
            onChange={(e) => set(e.target.checked)}
          />
          {linkBtn}
          {compareBtn}
        </div>
        {hintNote}
      </>
    )
  }

  // A string field with `options` is an enum → dropdown (no free-text grab).
  const isEnum = def.type === 'string' && !!def.options && def.options.length > 0
  const canGrab = !form && (def.type === 'number' || def.type === 'year' || (def.type === 'string' && !isEnum))

  return (
    <>
      <div className="field-row">
        {def.type === 'number' || def.type === 'year' ? (
          <input
            type="number"
            className={`field-input${markClass}${deferredClass}${verdictClass}`}
            value={draft ?? (value === null || value === undefined ? '' : String(value))}
            aria-label={ariaLabel}
            // Bounded, whole-number control for `year` — catches an implausible value
            // or decimal before it's saved, rather than only reporting it later.
            {...(def.type === 'year' ? { min: YEAR_MIN, max: YEAR_MAX, step: 1 } : {})}
            onFocus={confirm}
            onClick={confirm}
            onBlur={() => setDraft(null)}
            onChange={(e) =>
              set(e.target.value === '' ? null : Number(e.target.value), e.target.value)
            }
          />
        ) : isEnum ? (
          <ComboBox
            value={typeof value === 'string' ? value : null}
            options={def.options!}
            onChange={(v) => set(v)}
            className={`${markClass}${deferredClass}${verdictClass}`.trim()}
            onInteract={confirm}
            ariaLabel={ariaLabel}
          />
        ) : (
          <StringField
            value={draft ?? (value === null || value === undefined ? '' : String(value))}
            onChange={(v) => set(v === '' ? null : v, v)}
            onLeave={() => setDraft(null)}
            className={`${markClass}${deferredClass}${verdictClass}`}
            onInteract={confirm}
            ariaLabel={ariaLabel}
          />
        )}
        {canGrab && (
          <button
            type="button"
            className="grab-btn"
            title={t('field.grab.title')}
            onClick={grabFromPdf}
          >
            ⧉
          </button>
        )}
        {linkBtn}
        {compareBtn}
      </div>
      {hintNote}
    </>
  )
}

interface StringFieldProps {
  value: string
  onChange: (v: string) => void
  className?: string
  onInteract?: () => void
  onLeave?: () => void
  ariaLabel?: string
}

// [impl->req~ann-20~1]
/** Auto-expanding text field: single-line when idle, grows downward (capped) while focused. */
function StringField({ value, onChange, className = '', onInteract, onLeave, ariaLabel }: StringFieldProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [expanded, setExpanded] = useState(false)

  const resize = () => {
    const el = ref.current
    if (!el) return
    if (!expanded) {
      el.style.height = ''
      return
    }
    // Reset first so scrollHeight reflects the content, not the current box.
    el.style.height = ''
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`
  }

  useEffect(resize, [expanded, value])

  return (
    <textarea
      ref={ref}
      rows={1}
      maxLength={500}
      className={
        (expanded ? 'field-input field-textarea expanded' : 'field-input field-textarea') + className
      }
      value={value}
      aria-label={ariaLabel}
      onClick={onInteract}
      onFocus={() => {
        onInteract?.()
        setExpanded(true)
      }}
      onBlur={() => {
        setExpanded(false)
        if (ref.current) ref.current.style.height = ''
        onLeave?.()
      }}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

// [impl->req~ann-20~1]
function parseNumber(s: string): number | null {
  // Grab the first numeric token from the selection (tolerates surrounding text).
  const match = s.replace(',', '.').match(/-?\d+(\.\d+)?/)
  if (!match) return null
  const n = Number(match[0])
  return Number.isFinite(n) ? n : null
}
