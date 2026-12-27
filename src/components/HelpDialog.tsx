// [impl->req~ui-100~1]
import { useRef } from 'react'
import { useStore } from '../state/store'
import { useEditorStore } from '../state/editorStore'
import { NEW_ISSUE_URL } from '../model/version'
import { t, useT } from '../i18n'
import { Modal } from './Modal'
import { buildHelpContent, type HelpMode } from './helpContent'

// [impl->req~ui-150~1]
/** Modal explaining the current mode and listing its keyboard shortcuts. */
export function HelpDialog() {
  const open = useStore((s) => s.helpOpen)
  const setHelpOpen = useStore((s) => s.setHelpOpen)
  const setUserSettingsOpen = useStore((s) => s.setUserSettingsOpen)
  // The help must describe the screen the user is actually looking at: the
  // editor, an open project, or the start screen with neither.
  const editing = useEditorStore((s) => s.open)
  const hasProject = useStore((s) => s.project !== null)
  const screening = useStore((s) => s.project?.screening != null)
  const mode: HelpMode = editing ? 'editor' : hasProject ? (screening ? 'screening' : 'annotate') : 'start'
  const bodyRef = useRef<HTMLDivElement>(null)
  useT()

  if (!open) return null

  const { lead, sections } = buildHelpContent(mode)

  // Scroll the modal's own body rather than the page: an `href="#id"` would
  // navigate the SPA (and do nothing at all under file:// in the packaged app).
  // Instant, not smooth — matching the PDF pane's link jumps, and because a
  // smooth scroll inside this container was observed to silently do nothing.
  const jumpTo = (id: string) => {
    bodyRef.current?.querySelector(`#help-${id}`)?.scrollIntoView({ block: 'start' })
  }
  // Back to the contents at the top, which is the only thing worth returning
  // to — set scrollTop rather than scrolling the lead into view, so this can
  // never be a no-op when the body happens to already be near the top.
  const jumpToTop = () => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }

  return (
    <Modal onClose={() => setHelpOpen(false)} className="help-dialog">
      <div className="modal-head">
        <strong>
          {t('help.title')}{' '}
          <span className="help-mode">
            {mode === 'editor'
              ? t('help.mode.editor')
              : mode === 'screening'
                ? t('help.mode.screening')
                : mode === 'annotate'
                  ? t('help.mode.annotate')
                  : t('help.mode.start')}
          </span>
        </strong>
        <div className="modal-head-actions">
          <button
            type="button"
            className="icon-btn"
            title={t('help.openSettingsTitle')}
            onClick={() => {
              setHelpOpen(false)
              setUserSettingsOpen(true)
            }}
          >
            {t('help.keys.openSettings')}
          </button>
          <a
            className="icon-btn help-report-bug"
            href={NEW_ISSUE_URL}
            target="_blank"
            rel="noreferrer"
            title={t('help.reportBugTitle')}
          >
            {t('help.reportBug')}
          </a>
          <button
            type="button"
            className="icon-btn"
            title={t('help.closeTitle')}
            onClick={() => setHelpOpen(false)}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>
      </div>

      <div className="modal-body" ref={bodyRef}>
        <div className="help-lead">{lead}</div>

        <nav className="help-toc" aria-label={t('help.tocLabel')}>
          <span className="help-toc-title">{t('help.tocTitle')}</span>
          <ul>
            {sections.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="help-toc-link"
                  title={t('help.tocJump', { title: s.title })}
                  onClick={() => jumpTo(s.id)}
                >
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {sections.map((s) => (
          <section key={s.id}>
            <h3 id={`help-${s.id}`}>{s.title}</h3>
            {s.body}
            {/* Every section is a plausible place to have finished reading,
                and the contents are only at the top. */}
            <div className="help-top-row">
              <button
                type="button"
                className="help-top-link"
                title={t('help.backToTopTitle')}
                onClick={jumpToTop}
              >
                {t('help.backToTop')}
              </button>
            </div>
          </section>
        ))}
      </div>
    </Modal>
  )
}
