// [impl->req~ui-140~1]
// [impl->req~plt-400~1]
// [impl->req~ui-70~1]
import { useEffect, useRef, useState } from 'react'
import { useStore } from './state/store'
import { useEditorStore } from './state/editorStore'
import { useGitStore } from './state/gitStore'
import { isTauri } from './platform/adapter'
import { ProjectEditor } from './components/ProjectEditor'
import { Toolbar } from './components/Toolbar'
import { PaperList } from './components/PaperList'
import { PdfViewer } from './components/PdfViewer'
import { AnnotationPanel } from './components/AnnotationPanel'
import { ScreeningPanel } from './components/ScreeningPanel'
import { ScreeningRecord } from './components/ScreeningRecord'
import { WelcomeScreen } from './components/WelcomeScreen'
import { AppDialogs } from './components/AppDialogs'
import { Splitter, offsetFromStart } from './components/Splitter'
import { useKeybindings } from './hooks/useKeybindings'
import { useDirtyGuard } from './hooks/useDirtyGuard'
import { useCloseGuard } from './hooks/useCloseGuard'
import { useWindowTitle } from './hooks/useWindowTitle'
import { useConsolidationAlignment } from './hooks/useConsolidationAlignment'
import { useAutosave } from './hooks/useAutosave'
import { useUpstreamPolling } from './hooks/useUpstreamPolling'
import {
  loadPaneWidths,
  savePaneWidths,
  PANE_LEFT_MIN,
  PANE_LEFT_MAX,
  PANE_RIGHT_MIN,
  PANE_RIGHT_MAX,
} from './state/settings'
import { useLanguage, useT } from './i18n'
import { getBridge } from './platform/bridge'
import { DEMO_MODE } from './demo/mode'
import { DEMO_SCHEMA_MODE } from './demo/schemaMode'
import { DemoBanner } from './components/DemoBanner'

export function App() {
  const t = useT()
  useKeybindings()
  useDirtyGuard()
  useCloseGuard()
  useWindowTitle()
  useConsolidationAlignment()
  useAutosave()
  useUpstreamPolling()

  const hasProject = useStore((s) => s.project !== null)
  const sidebarCollapsed = useStore((s) => s.sidebarCollapsed)
  const openProject = useStore((s) => s.openProject)
  const refreshRecents = useStore((s) => s.refreshRecents)
  const screening = useStore((s) => s.project?.screening != null)
  const screeningShowPdf = useStore((s) => s.screeningShowPdf)
  const editorOpen = useEditorStore((s) => s.open)
  const startNew = useEditorStore((s) => s.startNew)
  const checkForUpdate = useStore((s) => s.checkForUpdate)

  const saveHandle = useStore((s) => s.saveHandle)
  const projectGeneration = useStore((s) => s.projectGeneration)
  const pdfFolder = useStore((s) => s.project?.pdfFolder)
  const scanPdfFolder = useStore((s) => s.scanPdfFolder)
  const probeGit = useGitStore((s) => s.probeGit)
  const refreshRepo = useGitStore((s) => s.refreshRepo)

  const workspaceRef = useRef<HTMLDivElement>(null)
  const [panes, setPanes] = useState(loadPaneWidths)
  const language = useLanguage()

  // [impl->req~plt-400~1]
  useEffect(() => {
    if (isTauri()) getBridge().setLanguage(language)
  }, [language])

  // Look for a newer release once per launch (the result is cached for a day).
  // [impl->req~plt-447~1]
  useEffect(() => {
    if (!DEMO_MODE) void checkForUpdate()
  }, [checkForUpdate])

  // [impl->req~plt-445~1]
  // [impl->req~plt-456~1]
  useEffect(() => {
    if (DEMO_SCHEMA_MODE) void startNew()
    else if (DEMO_MODE && !useStore.getState().project) void openProject()
  }, [openProject, startNew])

  // Find out which recent projects still exist, so the gone ones grey out.
  useEffect(() => {
    void refreshRecents()
  }, [refreshRecents])

  // Whether this machine has git at all — asked once per launch, distinct
  // from whether the *runtime* can reach one (`getPlatform().getGit()`).
  useEffect(() => {
    void probeGit()
  }, [probeGit])

  // The open project's JSON may or may not sit in a repository, and "save as"
  // can move it into or out of one — an effect, not a call from store.ts,
  // because gitStore reads the main store and the main store must not read
  // back (see gitStore.ts's own doc comment).
  //
  // Keyed on the handle's *path*, not its object identity: `gitStore`'s own
  // `reloadOpenProject` (after a field-level commit/discard, a pull, or a
  // branch switch) re-opens the *same* file and hands back a fresh handle
  // object every time, purely as a side effect of going through the ordinary
  // open path. Keying on identity re-ran `refreshRepo` on every one of those
  // reloads too — which starts by nulling `gitStore`'s `repo` — racing the
  // very `refreshStatus()` call those same flows make right afterward. When
  // `refreshRepo`'s null won that race, `refreshStatus` saw `repo` as null
  // and silently skipped refreshing `panel.status`, leaving the Git dialog's
  // changes list stuck showing the just-committed change until the reviewer
  // clicked the manual ↻ refresh. The repo itself cannot change from a
  // same-path reload, so there is nothing to re-probe.
  useEffect(() => {
    void refreshRepo(saveHandle)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveHandle?.path, refreshRepo])

  // [impl->req~ann-210~1]
  useEffect(() => {
    if (!pdfFolder) return
    void scanPdfFolder()
    const onFocus = () => void scanPdfFolder()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [projectGeneration, pdfFolder, scanPdfFolder])

  // Persist pane widths whenever they change (avoids stale-closure saves).
  useEffect(() => {
    savePaneWidths(panes)
  }, [panes])

  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

  const resizeLeft = (clientX: number) => {
    const rect = workspaceRef.current?.getBoundingClientRect()
    if (!rect) return
    setPanes((p) => ({ ...p, left: clamp(offsetFromStart(clientX, rect), PANE_LEFT_MIN, PANE_LEFT_MAX) }))
  }
  const resizeRight = (clientX: number) => {
    const rect = workspaceRef.current?.getBoundingClientRect()
    if (!rect) return
    setPanes((p) => ({ ...p, right: clamp(rect.width - offsetFromStart(clientX, rect), PANE_RIGHT_MIN, PANE_RIGHT_MAX) }))
  }

  // Build the grid template from the current pane widths.
  const gridTemplateColumns = sidebarCollapsed
    ? `minmax(0, 1fr) 6px ${panes.right}px`
    : `${panes.left}px 6px minmax(0, 1fr) 6px ${panes.right}px`

  // SaiLoR for the web is discontinued as of the split-annotation-file storage
  // change: too much of the app (multi-file save/load, git) depends on real
  // filesystem access the File System Access API never gave us reliably
  // enough across browsers. Gate before any project-opening UI ever renders —
  // no file picker, no drag-and-drop, nothing that could start a session this
  // build can't finish.
  if (!isTauri() && !DEMO_MODE) {
    return (
      <div className="app">
        <div className="welcome">
          <div className="welcome-box">
            <img
              className="welcome-logo"
              src={`${import.meta.env.BASE_URL}logo.svg`}
              alt=""
              width={80}
              height={80}
            />
            <h1>SaiLoR</h1>
            <p>{t('app.web.discontinued')}</p>
            <p>{t('app.web.useDesktop')}</p>
            <a
              className="primary"
              href="https://github.com/Gram21/SaiLoR/releases"
              target="_blank"
              rel="noreferrer"
            >
              {t('app.web.download')}
            </a>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="app">
      {/* [impl->req~plt-448~1] */}
      {DEMO_MODE && <DemoBanner />}
      <Toolbar />
      {editorOpen ? (
        <ProjectEditor />
      ) : hasProject ? (
        <div className="workspace" ref={workspaceRef} style={{ gridTemplateColumns }}>
          {!sidebarCollapsed && (
            <>
              <PaperList />
              <Splitter onResize={resizeLeft} />
            </>
          )}
          {screening && !screeningShowPdf ? <ScreeningRecord /> : <PdfViewer />}
          <Splitter onResize={resizeRight} />
          {screening ? <ScreeningPanel /> : <AnnotationPanel />}
        </div>
      ) : (
        <WelcomeScreen />
      )}
      <AppDialogs />
    </div>
  )
}
