import { useStore } from '../state/store'
import { useEditorStore } from '../state/editorStore'
import { useGitStore } from '../state/gitStore'
import { getPlatform } from '../platform'
import { formatRecentItem } from '../platform/recents'
import { NEW_ISSUE_URL } from '../model/version'
import { rich, useT } from '../i18n'

/** Start screen shown when no project or project editor is open. */
export function WelcomeScreen() {
  const t = useT()
  const openProject = useStore((s) => s.openProject)
  const recents = useStore((s) => s.recents)
  const openRecent = useStore((s) => s.openRecent)
  const forgetRecent = useStore((s) => s.forgetRecent)
  const startNew = useEditorStore((s) => s.startNew)
  const startEdit = useEditorStore((s) => s.startEdit)
  const startEditRecent = useEditorStore((s) => s.startEditRecent)
  const startFromScreening = useEditorStore((s) => s.startFromScreening)
  const appVersion = useStore((s) => s.appVersion)
  const update = useStore((s) => s.update)
  const nativeUpdate = useStore((s) => s.nativeUpdate)
  const updateProgress = useStore((s) => s.updateProgress)
  const updateReady = useStore((s) => s.updateReady)
  const updateError = useStore((s) => s.updateError)
  const downloadUpdate = useStore((s) => s.downloadUpdate)
  const installUpdate = useStore((s) => s.installUpdate)
  const gitProbe = useGitStore((s) => s.probe)
  const openClone = useGitStore((s) => s.openClone)

  return (
    <div className="welcome">
      <div className="welcome-box">
        {/* `BASE_URL`, not a root-absolute path: `base: './'` (vite.config.ts)
            is what lets the same build run from a server subpath and from
            the packaged app's asset URL, and a hard-coded "/logo.svg" would 404 under
            the latter. */}
        <img
          className="welcome-logo"
          src={`${import.meta.env.BASE_URL}logo.svg`}
          alt=""
          width={80}
          height={80}
        />
        <h1>SaiLoR</h1>
        <p>{t('app.welcome.intro')}</p>
        <button
          type="button"
          className="primary"
          onClick={() => void openProject()}
          title={t('app.welcome.openTitle')}
        >
          {t('app.welcome.open')}
        </button>
        <div className="welcome-create">
          <button type="button" onClick={() => void startNew()} title={t('app.welcome.newTitle')}>
            {t('app.welcome.new')}
          </button>
          <button
            type="button"
            onClick={() => void startEdit()}
            title={t('app.welcome.editTitle')}
          >
            {t('app.welcome.edit')}
          </button>
          <button
            type="button"
            onClick={() => void startFromScreening()}
            title={t('app.welcome.fromScreeningTitle')}
          >
            {t('app.welcome.fromScreening')}
          </button>
          {/* Absent in the browser build entirely — see GitCloneDialog's
              doc comment and PlatformAdapter.getGit() for why there is no
              "local git" for a browser page to fall back to. */}
          {getPlatform().getGit() && (
            <button
              type="button"
              onClick={() => openClone()}
              disabled={gitProbe !== null && !gitProbe.available}
              title={gitProbe && !gitProbe.available ? gitProbe.error : undefined}
            >
              {t('toolbar.git.importRemote')}
            </button>
          )}
        </div>
        {recents.length > 0 && (
          <div className="welcome-recents">
            <div className="welcome-recents-label">{t('toolbar.recent.header')}</div>
            {recents.map((item) => {
              // Keep the tail: the folder + file name are what tell two
              // same-named projects apart. Full path is on hover.
              // `undefined` means "not checked yet" — only an explicit false
              // greys the entry out, so nothing flickers on first paint.
              const { label, where, shortWhere, missing } = formatRecentItem(item)
              return (
                <div key={item.id} className="welcome-recent-row">
                  <button
                    type="button"
                    className={`welcome-recent${missing ? ' unavailable' : ''}`}
                    // The full text on hover, since both lines truncate.
                    title={missing ? t('toolbar.recent.missingHint', { where }) : `${label}\n${where}`}
                    disabled={missing}
                    onClick={() => void openRecent(item.id)}
                  >
                    {/* The project's own title, falling back to the file name. */}
                    <span className="recent-title">
                      {label}
                      {missing && <span className="recent-missing">{t('app.welcome.notFound')}</span>}
                    </span>
                    {/* The path distinguishes two projects sharing a name. */}
                    <span className="recent-path">{shortWhere}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn recent-edit"
                    title={t('app.welcome.editRecent')}
                    aria-label={t('app.welcome.editRecentAria', { name: label })}
                    disabled={missing}
                    onClick={() => void startEditRecent(item.id)}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="icon-btn recent-remove"
                    title={t('toolbar.recent.remove')}
                    aria-label={t('app.welcome.removeRecentAria', { name: label })}
                    onClick={() => forgetRecent(item.id)}
                  >
                    ×
                  </button>
                </div>
              )
            })}
          </div>
        )}

        <div className="welcome-version">
          {update && (
            <div className="update-notice">
              <span>
                {rich('app.update.available', { version: update.latest, current: appVersion })}
              </span>
              <span className="update-links">
                {nativeUpdate ? (
                  // A real, explicitly user-triggered download + install, never
                  // automatic. Only where the shell reported it can self-update
                  // (`checkForNativeUpdate`); elsewhere (e.g. a .deb/.rpm install,
                  // a Tauri .deb) the plain download link below stays.
                  updateReady ? (
                    <button
                      type="button"
                      className="update-download"
                      onClick={() => void installUpdate()}
                      title={t('app.update.restartTitle')}
                    >
                      {t('app.update.restart')}
                    </button>
                  ) : updateProgress != null ? (
                    <span>{t('app.update.progress', { percent: Math.round(updateProgress) })}</span>
                  ) : (
                    <button
                      type="button"
                      className="update-download"
                      onClick={() => void downloadUpdate()}
                      title={t('app.update.downloadTitle')}
                    >
                      {t('app.update.download')}
                    </button>
                  )
                ) : (
                  // When we know the machine, link straight at its installer;
                  // otherwise the release page is the best we can offer.
                  update.download && (
                    <a
                      className="update-download"
                      href={update.download.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={update.download.name}
                    >
                      {t('app.update.downloadFor', { label: update.download.label })}
                    </a>
                  )
                )}
                <a href={update.url} target="_blank" rel="noopener noreferrer">
                  {t('app.update.notes')}
                </a>
              </span>
              {updateError && (
                <span className="update-error">
                  {t('app.update.failed')}
                </span>
              )}
            </div>
          )}
          <span className="version-label">SaiLoR v{appVersion}</span>
          <a
            className="welcome-report-bug"
            href={NEW_ISSUE_URL}
            target="_blank"
            rel="noreferrer"
            title={t('app.report.title')}
          >
            {t('app.report.label')}
          </a>
        </div>
      </div>
    </div>
  )
}
