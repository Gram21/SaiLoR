// [impl->req~edt-10~1]
// [impl->req~edt-300~1]
import { useEffect, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { useEditorStore } from '../state/editorStore'
import { usesCmdKey } from '../hooks/useModKey'
import { rich, tp, useT, type MessageKey } from '../i18n'
import { SchemaTreeEditor } from './SchemaTreeEditor'
import { ScreeningReasonsEditor } from './ScreeningReasonsEditor'
import { PapersEditor } from './PapersEditor'
import { SchemaPreview } from './SchemaPreview'
import { ProjectSettingsTab } from './ProjectSettingsTab'
import '../styles/editor.css'

/** Issues stay a flat string list (`validateDraft` in editorStore.ts) rather
 *  than structured per-paper objects, so a "Paper N: …" line is recognized by
 *  its leading number instead — enough to jump to it without reshaping the
 *  validator just for this. */
const ISSUE_PAPER_PREFIX = /^Paper (\d+)/
/** Past this many, the list stops rendering the rest inline — at a few
 *  hundred papers `validateDraft` emits one line per paper, which otherwise
 *  pushes the whole editor off-screen (see PapersEditor.tsx / #82). */
const ISSUE_DISPLAY_LIMIT = 12

type EditorTab = 'schema' | 'papers' | 'settings' | 'preview'
const TAB_LABELS: Record<EditorTab, MessageKey> = {
  schema: 'editor.tabs.schema',
  papers: 'editor.tabs.papers',
  settings: 'editor.tabs.settings',
  preview: 'editor.tabs.preview',
}

/**
 * Full-screen editor for a project JSON: pick where it lives, build the
 * annotation schema, and attach the PDFs to annotate. Shown instead of the
 * annotation workspace while `open` is true.
 *
 * The "Allow AI-assisted annotation" toggle in `ProjectSettingsTab` binds
 * `EditorState.aiEnabled`, which defaults to `false` for a new project (see
 * the initial state / `startNew` in editorStore.ts) — on is an explicit opt-in.
 * For a screening draft it reads "Allow AI-assisted screening".
 */
export function ProjectEditor() {
  const t = useT()
  const open = useEditorStore((s) => s.open)
  const mode = useEditorStore((s) => s.mode)
  const location = useEditorStore((s) => s.location)
  const screening = useEditorStore((s) => s.screening)
  const schemaInfo = useEditorStore((s) => s.schemaInfo)
  const setSchemaInfo = useEditorStore((s) => s.setSchemaInfo)
  const dirty = useEditorStore((s) => s.dirty)
  const busy = useEditorStore((s) => s.busy)
  const error = useEditorStore((s) => s.error)
  const issues = useEditorStore((s) => s.issues)
  const notice = useEditorStore((s) => s.notice)
  const extracting = useEditorStore((s) => s.extracting)
  const changeLocation = useEditorStore((s) => s.changeLocation)
  const save = useEditorStore((s) => s.save)
  const saveAndAnnotate = useEditorStore((s) => s.saveAndAnnotate)
  const close = useEditorStore((s) => s.close)
  const clearError = useEditorStore((s) => s.clearError)
  const clearNotice = useEditorStore((s) => s.clearNotice)
  const [tab, setTab] = useState<EditorTab>('schema')
  useEffect(() => {
    if (!open) setTab('schema')
  }, [open])

  if (!open) return null

  const tabs: EditorTab[] = screening ? ['schema', 'papers', 'settings'] : ['schema', 'papers', 'settings', 'preview']
  const activeTab = tab === 'preview' && screening ? 'schema' : tab
  const tabPanel = (id: EditorTab) => ({
    role: 'tabpanel',
    id: `editor-panel-${id}`,
    'aria-labelledby': `editor-tab-${id}`,
    hidden: activeTab !== id,
  })
  const onTabKey = (e: KeyboardEvent) => {
    const rtl = document.documentElement.dir === 'rtl'
    const i = tabs.indexOf(activeTab)
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key]
    const next =
      e.key === 'Home'
        ? tabs[0]
        : e.key === 'End'
          ? tabs[tabs.length - 1]
          : step
            ? tabs[(i + step + tabs.length) % tabs.length]
            : null
    if (!next) return
    e.preventDefault()
    setTab(next)
    document.getElementById(`editor-tab-${next}`)?.focus()
  }

  const onClose = () => {
    if (dirty && !window.confirm(t('editor.project.discardConfirm'))) return
    close()
  }

  // "Paper N: …" issues carry which row they're about; scroll to and focus
  // it in the (never-modal) Papers tab, switched to first.
  const jumpToPaper = (index: number) => {
    flushSync(() => setTab('papers'))
    const row = document.getElementById(`papers-row-${index}`)
    if (!row) return
    row.scrollIntoView({ behavior: 'smooth', block: 'center' })
    row.querySelector<HTMLInputElement>('input')?.focus()
  }

  // The full path is the useful bit on the desktop; in the browser only a name exists.
  const locationLabel = location ? (location.path ?? location.name) : t('editor.project.notSet')
  const mod = usesCmdKey() ? '⌘' : t('editor.project.ctrl')

  return (
    <div className="editor">
      <div className="editor-head">
        <div className="editor-title">
          <strong>{mode === 'new' ? t('editor.project.newTitle') : t('editor.project.editTitle')}</strong>
          {dirty && (
            <span className="editor-dirty" title={t('editor.project.dirtyTitle')}>
              ●
            </span>
          )}
        </div>
        <div className="editor-actions">
          <button type="button" onClick={onClose} disabled={busy} title={t('editor.project.cancelTitle')}>
            {t('common.cancel')}
          </button>
          <button type="button" onClick={() => void save()} disabled={busy} title={t('editor.project.saveTitle', { mod })}>
            {busy ? t('editor.project.saving') : t('editor.project.saveJson')}
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => void saveAndAnnotate()}
            disabled={busy}
            title={t('editor.project.saveAndAnnotateTitle')}
          >
            {t('editor.project.saveAndAnnotate')}
          </button>
        </div>
      </div>

      <div className="editor-location">
        <span className="editor-location-label">{t('editor.project.jsonFile')}</span>
        <code className="editor-location-path" title={locationLabel}>
          {locationLabel}
        </code>
        <button type="button" onClick={() => void changeLocation()} disabled={busy} title={t('editor.project.changeLocationTitle')}>
          {t('editor.project.change')}
        </button>
      </div>

      {error && (
        <div className="editor-error" role="alert">
          <div className="editor-error-head">
            <strong>{error.message}</strong>
            <button
              type="button"
              className="icon-btn"
              onClick={clearError}
              aria-label={t('editor.project.dismiss')}
              title={t('editor.project.dismissErrorTitle')}
            >
              ×
            </button>
          </div>
          {error.details.length > 0 && (
            <ul>
              {error.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {issues.length > 0 && (
        <div className="editor-issues" role="alert">
          <strong>{t('editor.project.fixBeforeSaving')}</strong>
          <ul>
            {issues.slice(0, ISSUE_DISPLAY_LIMIT).map((issue, i) => {
              const m = ISSUE_PAPER_PREFIX.exec(issue)
              return (
                <li key={i}>
                  {m ? (
                    <button
                      type="button"
                      className="editor-issue-jump"
                      onClick={() => jumpToPaper(Number(m[1]) - 1)}
                      title={t('editor.project.issueJumpTitle')}
                    >
                      {issue}
                    </button>
                  ) : (
                    issue
                  )}
                </li>
              )
            })}
          </ul>
          {issues.length > ISSUE_DISPLAY_LIMIT && (
            <p className="editor-issues-more">
              {t('editor.project.issuesMore', { count: issues.length - ISSUE_DISPLAY_LIMIT })}
            </p>
          )}
        </div>
      )}

      <div className="editor-tabs" role="tablist" aria-label={t('editor.tabs.label')} onKeyDown={onTabKey}>
        {tabs.map((id) => (
          <button
            key={id}
            id={`editor-tab-${id}`}
            type="button"
            role="tab"
            className="editor-tab"
            aria-selected={activeTab === id}
            aria-controls={`editor-panel-${id}`}
            tabIndex={activeTab === id ? 0 : -1}
            onClick={() => setTab(id)}
          >
            {t(TAB_LABELS[id])}
          </button>
        ))}
      </div>

      <div {...tabPanel('schema')} className="editor-body">
        <section className="editor-section">
          {/* Same "open when already recorded" rule as the protocol section
              in settings, for the same reason. */}
          <details className="editor-protocol-details" open={schemaInfo !== null}>
            <summary>
              <h2>{t('editor.project.schemaInfoTitle')}</h2>
              <span className="editor-protocol-summary-hint">
                {schemaInfo ? t('editor.project.recorded') : t('editor.project.optional')}
              </span>
            </summary>
            <p className="editor-hint">{rich('editor.project.schemaInfoHint')}</p>
            <textarea
              className="protocol-textarea"
              rows={4}
              value={schemaInfo ?? ''}
              placeholder={t('editor.project.schemaInfoPlaceholder')}
              onChange={(e) => setSchemaInfo(e.target.value.trim() === '' ? null : e.target.value)}
            />
          </details>
        </section>

        {screening ? (
          <section className="editor-section">
            <h2>{t('editor.project.exclusionReasonsTitle')}</h2>
            <p className="editor-hint">{t('editor.project.exclusionReasonsHint')}</p>
            <ScreeningReasonsEditor />
          </section>
        ) : (
          <section className="editor-section">
            <h2>{t('editor.project.schemaTitle')}</h2>
            <p className="editor-hint">{rich('editor.project.schemaHint')}</p>
            <SchemaTreeEditor />
          </section>
        )}
      </div>

      <div {...tabPanel('papers')} className="editor-body">
        <section className="editor-section">
          <h2>{t('editor.project.papersTitle')}</h2>
          <p className="editor-hint">{t('editor.project.papersHint')}</p>
          {notice && (
            <div className="editor-notice">
              <span>{notice}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={clearNotice}
                aria-label={t('editor.project.dismiss')}
                title={t('editor.project.dismissNoticeTitle')}
              >
                ×
              </button>
            </div>
          )}
          {extracting > 0 && (
            <p className="editor-hint" role="status">
              {tp('editor.project.readingPdfs', extracting)}
            </p>
          )}
          <PapersEditor />
        </section>
      </div>

      <div {...tabPanel('settings')} className="editor-tabpanel">
        <ProjectSettingsTab />
      </div>

      {activeTab === 'preview' && (
        <div {...tabPanel('preview')} className="editor-body">
          <SchemaPreview />
        </div>
      )}
    </div>
  )
}
