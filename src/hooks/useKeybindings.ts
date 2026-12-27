// [impl->req~ui-100~1]
// [impl->req~scr-140~1]
import { useEffect } from 'react'
import { activePerson, useStore } from '../state/store'
import { personPapers } from '../model/strict'
import { useEditorStore } from '../state/editorStore'
import { DECISION_EXCLUDE, DECISION_INCLUDE } from '../screening/schema'
import { isTauri } from '../platform/adapter'
import { getBridge } from '../platform/bridge'

// [impl->req~lst-50~1]
// [impl->req~ui-10~1]
// [impl->req~plt-120~1]
// [impl->req~plt-310~1]
/**
 * Global keyboard shortcuts:
 *  - Ctrl/Cmd+S         → Save
 *  - Ctrl/Cmd+Shift+S   → Save as
 *  - Ctrl/Cmd+O         → Open
 *  - Ctrl/Cmd+R, F5     → Reload, through the unsaved-changes guard (Tauri only)
 *  - Ctrl/Cmd+Z         → Undo
 *  - Ctrl/Cmd+Shift+Z / Ctrl+Y → Redo
 *  - Ctrl/Cmd +/-/0        → PDF zoom in / out / reset
 *  - Ctrl/Cmd+Shift +/-/0  → App font size in / out / reset
 *  - Ctrl/Cmd+,            → Settings
 *  - Alt+ArrowDown / ]  → next paper
 *  - Alt+ArrowUp   / [  → previous paper
 *  - I / E / U          → screening: include / exclude / un-decide (screening
 *                          projects only, not while typing)
 *  - 1..9                → screening: exclude with the Nth configured reason
 *
 * While the project editor is open, save/undo/redo act on the draft, not the
 * project, and project-only bindings (open, paper nav, PDF zoom) are inert.
 *
 * Copy/cut/paste are left to the WebView's native handling so they still work
 * natively in inputs and the PDF text layer.
 */
export function useKeybindings() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const editing = useEditorStore.getState().open

      if (handleSave(e, mod, editing)) return

      // Opening a project mid-edit would strand the draft, so ignore it there.
      if (mod && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault()
        if (!editing) useStore.getState().requestOpenProject()
        return
      }

      if (handleUndoRedo(e, mod, editing)) return

      // The WebView would reload at once and skip the unsaved-changes guard.
      if (e.key === 'F5' || (mod && (e.key === 'r' || e.key === 'R'))) {
        if (!isTauri()) return
        e.preventDefault()
        getBridge().requestReload()
        return
      }

      if (e.key === 'F1') {
        e.preventDefault()
        // Blocked while another dialog is up: Escape closes both stacked dialogs
        // (losing reviewed AI proposals), and Help would render behind it anyway.
        // ReviewerPrompt is exempt (see BLOCKING_SURFACES_FOR_HELP) — it unmounts
        // instead of stacking, and F1 is its documented escape hatch.
        if (document.querySelector(BLOCKING_SURFACES_FOR_HELP)) return
        useStore.getState().setHelpOpen(true)
        return
      }

      if (mod && e.key === ',') {
        e.preventDefault()
        if (document.querySelector(BLOCKING_SURFACES)) return
        useStore.getState().setUserSettingsOpen(true)
        return
      }

      if (handleZoomFont(e, mod, editing)) return

      if (editing) return
      // Skip bare-key bindings below while a modal is open — they'd otherwise
      // act invisibly on the paper behind the dialog (e.g. `3` excluding a
      // hidden paper while reading Help's shortcut table).
      if (aModalIsOpen()) return
      const inField = isEditable(e.target)

      if (handleScreeningShortcut(e, mod, inField)) return

      const nav = (dir: 1 | -1) => {
        e.preventDefault()
        stepPaper(dir)
      }
      // PaperList's onListKeyDown already handles this combo (and calls
      // preventDefault) when a row has DOM focus; re-running nav() here would
      // double-advance, so defer via e.defaultPrevented. Side effect: Alt+Arrow
      // is swallowed when ComboBox/ModelPicker's input has focus.
      if (e.altKey && e.key === 'ArrowDown' && !e.defaultPrevented) return nav(1)
      if (e.altKey && e.key === 'ArrowUp' && !e.defaultPrevented) return nav(-1)
      if (!inField && e.key === ']') return nav(1)
      if (!inField && e.key === '[') return nav(-1)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

function handleSave(e: KeyboardEvent, mod: boolean, editing: boolean): boolean {
  if (!mod || (e.key !== 's' && e.key !== 'S')) return false
  e.preventDefault()
  // A keyboard save never blurs the field, but the unsaved-edit confirm
  // guard hangs on `blur` — so `editorStore.save`/`saveAs` commit the
  // focused edit themselves first (see `commitFocusedEdit`).
  const target = editing ? useEditorStore.getState() : useStore.getState()
  if (e.shiftKey) void target.saveAs()
  else void target.save()
  return true
}

function handleUndoRedo(e: KeyboardEvent, mod: boolean, editing: boolean): boolean {
  if (!mod) return false
  const isZ = e.key === 'z' || e.key === 'Z'
  const isY = !e.shiftKey && (e.key === 'y' || e.key === 'Y')
  if (!isZ && !isY) return false
  e.preventDefault()
  const target = editing ? useEditorStore.getState() : useStore.getState()
  if (isY || e.shiftKey) target.redo()
  else target.undo()
  return true
}

function handleZoomFont(e: KeyboardEvent, mod: boolean, editing: boolean): boolean {
  // +/-/0 vary by Shift and keyboard layout, so match char or numpad code;
  // reset uses the digit-0 code (avoids e.g. German Shift+0 → '=').
  if (!mod) return false
  const reset = e.code === 'Digit0' || e.code === 'Numpad0'
  const inc = !reset && (e.key === '+' || e.key === '=' || e.key === '*' || e.code === 'NumpadAdd')
  const dec = !reset && (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract')
  if (!inc && !dec && !reset) return false
  e.preventDefault()
  const st = useStore.getState()
  if (e.shiftKey) {
    if (inc) st.increaseFont()
    else if (dec) st.decreaseFont()
    else st.resetFont()
  } else if (!editing) {
    // No PDF on screen while editing.
    if (inc) st.zoomInPdf()
    else if (dec) st.zoomOutPdf()
    else st.resetPdfZoom()
  }
  return true
}

function handleScreeningShortcut(e: KeyboardEvent, mod: boolean, inField: boolean): boolean {
  // Screening hundreds of papers is faster as a keystroke than a click;
  // never while typing, same rule as `[`/`]` below.
  const st = useStore.getState()
  if (!st.project?.screening || inField || mod || e.altKey) return false
  if (e.key === 'i' || e.key === 'I') {
    e.preventDefault()
    st.setScreeningDecision(DECISION_INCLUDE)
    return true
  }
  if (e.key === 'e' || e.key === 'E') {
    e.preventDefault()
    st.setScreeningDecision(DECISION_EXCLUDE)
    return true
  }
  if (e.key === 'u' || e.key === 'U') {
    e.preventDefault()
    st.setScreeningDecision(null)
    return true
  }
  // Exclusion + reason is one decision, so one keystroke and one undo step.
  const n = Number(e.key)
  if (Number.isInteger(n) && n >= 1 && n <= 9) {
    const reason = st.project.screening.reasons[n - 1]
    if (reason) {
      e.preventDefault()
      st.setScreeningDecision(DECISION_EXCLUDE, reason)
    }
    return true
  }
  return false
}

// [impl->req~lst-50~1]
// [impl->req~ui-10~1]
// [impl->req~con-460~1]
function stepPaper(dir: 1 | -1) {
  const { project, currentPaperId, selectPaper } = useStore.getState()
  if (!project) return

  // Step through the DOM rows (filtered/search order), not the project's raw
  // order, so a search filter and [ / ] / Alt+Arrow agree on "next" — the
  // list's filter state lives locally, not in the store.
  const rows = document.querySelectorAll<HTMLElement>('.paper-list [role="option"][data-paper-id]')
  if (rows.length > 0) {
    const ids = Array.from(rows, (r) => r.dataset.paperId!)
    const idx = ids.indexOf(currentPaperId ?? '')
    const next = idx + dir
    if (next >= 0 && next < ids.length) selectPaper(ids[next])
    return
  }

  // Falls back to the project's own order when the list isn't mounted (the
  // sidebar is collapsed) — there is no visible filter to disagree with then.
  const person = activePerson(useStore.getState())
  const ids = person ? personPapers(project, person) : project.papers.map((p) => p.id)
  const next = ids.indexOf(currentPaperId ?? '') + dir
  if (next >= 0 && next < ids.length) selectPaper(ids[next])
}

// [impl->req~lst-50~1]
// [impl->req~ui-10~1]
function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

/**
 * Anything blocking-shaped on screen? Bare-key bindings act invisibly on the
 * paper *behind* it. Covers `.modal-overlay` dialogs plus `ErrorPanel`'s
 * `.error-overlay` and an open `Dropdown`'s `.menu` — both missed by an
 * earlier `.modal-overlay`-only check.
 */
const BLOCKING_SURFACES = '.modal-overlay, .error-overlay, .menu'

// Same, but excludes ReviewerPrompt's overlay (opted out via its marker
// attribute) so F1 can open Help while that prompt is up.
const BLOCKING_SURFACES_FOR_HELP =
  '.modal-overlay:not([data-yields-to-help]), .error-overlay, .menu'

function aModalIsOpen(): boolean {
  return document.querySelector(BLOCKING_SURFACES) !== null
}
