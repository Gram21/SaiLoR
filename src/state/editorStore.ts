// [impl->req~llm-470~1]
// [impl->req~plt-96~1]
import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { ScreeningConfig } from '../model/schema'
import { extractPdfMeta } from '../model/pdfMeta'
import { parseReferences } from '../model/references'
import {
  loadProject,
  aiSeatId,
  type Project,
  type ProjectProvenance,
  type ProjectProtocol,
} from '../model/project'
import { classifyImport } from '../model/duplicates'
import { parseYear } from '../model/year'
import type { MetadataEditMode } from '../model/metadata'
import { pdfFolderProblem } from '../model/pdfFolder'
import { getPlatform, type OpenedProject, type PickedPdf, type ProjectLocation } from '../platform'
import { DEFAULT_SCREENING_REASONS } from '../screening/schema'
import { pendingUnanimousDecisions } from '../screening/counts'
import { renameReasonInPapers } from '../screening/reasonUsage'
import { annotationsDirProblem, DEFAULT_ANNOTATIONS_DIR, defaultSplitDirName } from '../model/annotationsDir'
import { t, tp } from '../i18n'
import {
  amendVersion,
  newSchemaVersionId,
  parseSchemaHistory,
  type SchemaHistoryEntry,
} from '../model/schemaVersion'
import { useStore } from './store'
import { bulkAssign, type StrictConfig } from '../model/strict'
import type { PromptOverrides } from '../model/promptOverrides'
import { pushPast, stepHistory } from './history'
import {
  nextUid,
  makeNode,
  toAnnotationDefs,
  fromAnnotationDefs,
  findAndRemove,
  findNode,
  nodePathNames,
  parentUidOf,
  brokenGateFields,
  renameGateRefs,
  isSelfOrDescendant,
  moveNodeIn,
  pendingSchemaMoves,
  pdfKeys,
  uniqueId,
  makePaperFromPdf,
  splitAuthors,
  paperToDupRecord,
  refToDupRecord,
  findMatchingPaper,
  makePaperFromRef,
  summarizeImport,
  commitImport,
  anyPaperAnnotated,
  savedSchemaJsonOf,
  buildProjectJson,
  editorSeatFinished,
  validateDraft,
  partitionScreeningPapers,
  editorStateFromOpened,
  openError,
  type EditorNodeKind,
  type EditorNode,
  type EditorPaper,
  type EditorError,
  type DropPosition,
  type DuplicateDecision,
  type DuplicateReviewDraft,
  type ScreeningImportRow,
  type ScreeningImportDraft,
  type OpenedEditorState,
} from './editorTransforms'

export {
  makeNode,
  toAnnotationDefs,
  fromAnnotationDefs,
  findNode,
  nodePathNames,
  parentUidOf,
  brokenGateFields,
  isSelfOrDescendant,
  moveNodeIn,
  pendingSchemaMoves,
  pdfKeys,
  makePaperFromPdf,
  findMatchingPaper,
  makePaperFromRef,
  buildProjectJson,
  editorSeatFinished,
  validateDraft,
  editorStateFromOpened,
  type EditorNodeKind,
  type EditorNode,
  type EditorPaper,
  type DropPosition,
  type DuplicateDecision,
  type DuplicateReviewDraft,
  type ScreeningImportRow,
  type ScreeningImportDraft,
}

/**
 * Draft state for the project editor: build or edit a project JSON before/
 * without annotating. Works on the *raw* JSON shape rather than the loaded
 * `Project`, so existing papers' `annotations` are preserved verbatim while
 * the schema is edited — they're normalized against it next time the project
 * is opened for annotating.
 */

/**
 * One undo/redo snapshot of the draft. immer gives every field structural
 * sharing, so holding previous versions is cheap — only the edited path differs.
 */
interface EditorSnapshot {
  nodes: EditorNode[]
  papers: EditorPaper[]
  location: ProjectLocation | null
  version: number
  title: string
  aiEnabled: boolean
  finishCheckbox: boolean
  reviewers: number
  aiSeat: boolean
  metadataEdit: MetadataEditMode
  pdfFolder: string
  crossrefLookup: boolean
  screening: ScreeningConfig | null
  extra: Record<string, unknown>
  provenance: ProjectProvenance | null
  protocol: ProjectProtocol | null
  schemaInfo: string | null
  strict: StrictConfig | null
  promptOverrides: PromptOverrides
}

/** Last edited field: lets consecutive edits to the same input collapse into
 *  one undo step instead of one per keystroke. Mirrors the annotation store. */
let lastEditKey: string | null = null

/** Monotonic counter bumped on every draft mutation so `save()` can tell
 *  whether an edit landed while the write was in flight without serializing twice. */
let draftVersion = 0

/** True when `key` repeats the previous edit (one undo step); records `key` as the latest edit either way. */
function coalescesWithLast(key: string): boolean {
  const same = key === lastEditKey
  lastEditKey = key
  return same
}

/** How long a version stays open to further edits when there is no git to
 *  tell whether anyone else can have it yet. */
const PRIVATE_VERSION_MS = 6 * 60_000

/**
 * Has the current schema version not left this machine yet? In a repository:
 * HEAD does not have it, i.e. it was never committed. Without one: it is
 * younger than `PRIVATE_VERSION_MS`. When unsure (git fails), no.
 */
async function versionIsPrivate(st: EditorState): Promise<boolean> {
  const current = st.schemaHistory.find((e) => e.id === st.schemaVersion)
  if (!current || !st.location?.path) return false
  const git = getPlatform().getGit?.()
  const repo = git ? await git.info(st.location.path).catch(() => null) : null
  if (git && repo) {
    const head = await git.headContent(repo.root, repo.relPath).catch(() => undefined)
    if (head === undefined) return false
    if (head === null) return true
    try {
      const headHistory = parseSchemaHistory((JSON.parse(head) as { schemaHistory?: unknown }).schemaHistory)
      return !headHistory.some((e) => e.id === current.id || e.absorbed?.some((a) => a.id === current.id))
    } catch {
      return false
    }
  }
  return Date.now() - Date.parse(current.at) < PRIVATE_VERSION_MS
}

/**
 * The version a changed schema is saved under: the current one amended while
 * it is still private (so the history is not one entry per save), otherwise a
 * new one after it. Either way it records the renames and moves whose answers
 * should follow.
 */
async function nextSchemaVersion(
  st: EditorState,
): Promise<{ schemaVersion: string; schemaHistory: SchemaHistoryEntry[] }> {
  const moves = pendingSchemaMoves(st.savedNodes, st.nodes, st.keepHidden)
    .filter((m) => m.carried && !m.kept)
    .map(({ from, to }) => ({ from, to }))
  const at = new Date().toISOString()
  if (st.schemaVersion && (await versionIsPrivate(st))) {
    const amended = amendVersion(st.schemaHistory, st.schemaVersion, moves, at)
    if (amended) return { schemaVersion: amended.id, schemaHistory: amended.history }
  }
  const id = newSchemaVersionId()
  const entry: SchemaHistoryEntry = { id, parents: st.schemaVersion ? [st.schemaVersion] : [], at, moves }
  return { schemaVersion: id, schemaHistory: [...st.schemaHistory, entry] }
}

/** Shared by `startFromScreening`/`importFromScreening`: pick and parse a
 *  screening project, or set `error` and return null. */
async function pickScreeningProject(
  set: (fn: (s: EditorState) => void) => void,
): Promise<{ project: Project; opened: OpenedProject } | null> {
  const opened = await getPlatform().openProject()
  if (!opened) return null
  let project: Project
  try {
    project = loadProject(opened.text)
  } catch (err) {
    set((s) => {
      s.error = openError(err)
    })
    return null
  }
  if (project.screening === null) {
    set((s) => {
      s.error = {
        message: t('editor.store.notScreening'),
        details: [t('editor.store.notScreeningDetail')],
      }
    })
    return null
  }
  return { project, opened }
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

interface EditorSessionFields {
  open: boolean
  mode: 'new' | 'edit'
  location: ProjectLocation | null
  version: number
  title: string
  aiEnabled: boolean
  finishCheckbox: boolean
  reviewers: number
  aiSeat: boolean
  metadataEdit: MetadataEditMode
  pdfFolder: string
  crossrefLookup: boolean
  screening: ScreeningConfig | null
  extra: Record<string, unknown>
  provenance: ProjectProvenance | null
  protocol: ProjectProtocol | null
  schemaInfo: string | null
  schemaVersion: string | null
  schemaHistory: SchemaHistoryEntry[]
  savedNodes: EditorNode[]
  savedSchemaJson: string
  keepHidden: Record<string, true>
  annotationsDir: string
  savedAnnotationsDir: string
  nodes: EditorNode[]
  papers: EditorPaper[]
  dirty: boolean
  busy: boolean
  error: EditorError | null
  issues: string[]
  notice: string | null
  extracting: number
  justAdded: Record<string, true>
  past: EditorSnapshot[]
  future: EditorSnapshot[]
  screeningImport: ScreeningImportDraft | null
  duplicateReview: DuplicateReviewDraft | null
  strict: StrictConfig | null
  promptOverrides: PromptOverrides
}

interface EditorState extends EditorSessionFields {
  startNew: () => Promise<void>
  startEdit: () => Promise<void>
  /** Open a recent project (by its recents id) straight into the schema editor. */
  startEditRecent: (id: string) => Promise<void>
  close: () => void
  changeLocation: () => Promise<boolean>
  setTitle: (title: string) => void
  setAiEnabled: (enabled: boolean) => void
  setReviewers: (n: number) => void
  /** Toggle hand sign-off for this project — see `Project.finishCheckbox`.
   *  Its own undo step, like `setScreening`. */
  setFinishCheckbox: (on: boolean) => void
  /** Toggle whether the AI takes one reviewer seat — see `Project.aiSeat`.
   *  Its own undo step, same shape as `setFinishCheckbox`. */
  setAiSeat: (on: boolean) => void
  /** Its own undo step, same shape as `setFinishCheckbox`. */
  setMetadataEdit: (mode: MetadataEditMode) => void
  setPdfFolder: (folder: string) => void
  setCrossrefLookup: (on: boolean) => void
  setStrictEnabled: (on: boolean) => void
  addPerson: () => void
  renamePerson: (id: string, name: string) => void
  /** Refused with `error` when the person has finished work on a paper. */
  removePerson: (id: string) => void
  /** Refused with `error` when the work on that seat, or the person's other seat, is finished. */
  setAssignment: (paperUid: string, seat: number, personId: string | null) => void
  bulkAssignStrict: (perPaper: number) => void
  reopenWork: (paperUid: string, seat: number) => void
  /** Turn screening on (seeding `DEFAULT_SCREENING_REASONS`) or off. Its own undo step. */
  setScreening: (on: boolean) => void
  setScreeningReasons: (reasons: string[]) => void
  /** Rewrite an exclusion reason across every paper that recorded it (see
   *  `renameReasonInPapers`), so a rename doesn't orphan existing decisions.
   *  Its own undo step. */
  migrateScreeningReason: (from: string, to: string) => void
  /** Replace the whole authored protocol; pass `null` to clear it. Coalesced
   *  like `setTitle` so a burst of typing is one undo step. */
  setProtocol: (protocol: ProjectProtocol | null) => void
  /** Replace the schema-wide info comment. Pass `null` to clear it. Coalesced
   *  like `setProtocol` so a burst of typing is one undo step. */
  setSchemaInfo: (schemaInfo: string | null) => void
  setPromptOverrides: (patch: PromptOverrides, coalesce?: boolean) => void

  addNode: (parentUid: string | null) => void
  updateNode: (uid: string, patch: Partial<EditorNode>) => void
  removeNode: (uid: string) => void
  /** Follow a committed rename in every gate condition that watched the node. */
  renameGateRefs: (uid: string, from: string) => void
  moveNode: (dragUid: string, targetUid: string, position: DropPosition) => void
  toggleCollapsed: (uid: string) => void

  addPdfs: () => Promise<void>
  addPdfFolder: () => Promise<void>
  importReferences: () => Promise<void>
  /** The reviewer has looked at this row; drop its "just added" highlight. */
  confirmAdded: (uid: string) => void
  updatePaper: (uid: string, patch: Partial<EditorPaper>) => void
  removePaper: (uid: string) => void
  movePaper: (dragUid: string, targetUid: string, position: 'before' | 'after') => void

  /** Create a new project (annotation or screening, reviewer's choice) from a
   *  screening project's included papers: pick the JSON, then open the
   *  pre-commit summary (`screeningImport`) before anything is written. */
  startFromScreening: () => Promise<void>
  /** The papers-only half of the above, for an editor session already open. */
  importFromScreening: () => Promise<void>
  /** Choose what `target: 'start'` builds. No-op with no pending import, or
   *  one targeting an already-open session. Not undoable — session-only. */
  setScreeningImportKind: (kind: 'annotation' | 'screening') => void
  /** Answer the pre-commit import summary opened by either action above. */
  resolveScreeningImport: (choice: 'include-undecided' | 'skip-undecided' | 'cancel') => Promise<void>

  /** Decide one probable-duplicate row in the open `duplicateReview`. A no-op
   *  if there is no open review, or the row isn't `'probable'`. */
  setDuplicateDecision: (entryIndex: number, decision: DuplicateDecision) => void
  /** Decide every still-open `'probable'` row at once. */
  setAllDuplicateDecisions: (decision: DuplicateDecision) => void
  /** `'apply'` commits the batch (every `'probable'` row must already be
   *  decided — see `DuplicateReviewDialog`); `'cancel'` discards it all.
   *  Synchronous: `importReferences` already did the file reading. */
  resolveDuplicateReview: (choice: 'apply' | 'cancel') => void

  undo: () => void
  redo: () => void

  /** Write the JSON and stay in the editor. */
  save: () => Promise<boolean>
  /** Leave the answers of a renamed or moved node hidden, or move them after all. */
  setKeepHidden: (uid: string, keep: boolean) => void
  setAnnotationsDir: (name: string) => void
  /** Pick a new location, then write there. */
  saveAs: () => Promise<boolean>
  /** Write the JSON, then open it in the annotation view. */
  saveAndAnnotate: () => Promise<boolean>
  clearError: () => void
  clearNotice: () => void
}

/** Fresh blank editor session fields, with fresh arrays/objects per call. */
function blankEditorSession(): EditorSessionFields {
  return {
    open: false,
    mode: 'new',
    location: null,
    version: 1,
    title: '',
    // Off by default: the project's author must explicitly allow AI-assisted annotation.
    aiEnabled: false,
    // Enabled by default: hand sign-off is every project's behavior unless opted out.
    finishCheckbox: true,
    reviewers: 1,
    aiSeat: false,
    metadataEdit: 'off',
    pdfFolder: '',
    crossrefLookup: false,
    promptOverrides: {},
    screening: null,
    extra: {},
    provenance: null,
    protocol: null,
    schemaInfo: null,
    strict: null,
    schemaVersion: null,
    schemaHistory: [],
    savedNodes: [],
    savedSchemaJson: '',
    keepHidden: {},
    annotationsDir: '',
    savedAnnotationsDir: '',
    nodes: [],
    papers: [],
    dirty: false,
    busy: false,
    error: null,
    issues: [],
    notice: null,
    extracting: 0,
    justAdded: {},
    past: [],
    future: [],
    screeningImport: null,
    duplicateReview: null,
  }
}

/** Reset all session fields to a blank baseline, then apply `overrides`. */
function resetEditorSession(s: EditorState, overrides: Partial<EditorSessionFields>): void {
  Object.assign(s, blankEditorSession(), overrides)
}

/** The parts of the draft that undo/redo restores. */
function snapshotOf(s: EditorState): EditorSnapshot {
  return {
    nodes: s.nodes,
    papers: s.papers,
    location: s.location,
    version: s.version,
    title: s.title,
    aiEnabled: s.aiEnabled,
    finishCheckbox: s.finishCheckbox,
    reviewers: s.reviewers,
    aiSeat: s.aiSeat,
    metadataEdit: s.metadataEdit,
    pdfFolder: s.pdfFolder,
    crossrefLookup: s.crossrefLookup,
    screening: s.screening,
    extra: s.extra,
    provenance: s.provenance,
    protocol: s.protocol,
    schemaInfo: s.schemaInfo,
    strict: s.strict,
    promptOverrides: s.promptOverrides,
  }
}

function applySnapshot(s: EditorState, snap: EditorSnapshot): void {
  s.nodes = snap.nodes
  s.papers = snap.papers
  s.location = snap.location
  s.version = snap.version
  s.title = snap.title
  s.aiEnabled = snap.aiEnabled
  s.finishCheckbox = snap.finishCheckbox
  s.reviewers = snap.reviewers
  s.aiSeat = snap.aiSeat
  s.metadataEdit = snap.metadataEdit
  s.pdfFolder = snap.pdfFolder
  s.crossrefLookup = snap.crossrefLookup
  s.screening = snap.screening
  s.extra = snap.extra
  s.provenance = snap.provenance
  s.protocol = snap.protocol
  s.schemaInfo = snap.schemaInfo
  s.strict = snap.strict
  s.promptOverrides = snap.promptOverrides
}

/** Commit a parsed project into the editor as a fresh "edit" session. */
function openEditorSession(s: EditorState, st: OpenedEditorState): void {
  resetEditorSession(s, {
    open: true,
    mode: 'edit',
    ...st,
    savedNodes: st.nodes,
    savedSchemaJson: savedSchemaJsonOf(st),
    savedAnnotationsDir: st.annotationsDir,
  })
}

/** Apply `resolveScreeningImport` for `target === 'start'`: start a new draft seeded from the screening project. */
function applyStartScreeningImport(
  s: EditorState,
  draft: ScreeningImportDraft,
  location: ProjectLocation,
  rows: EditorPaper[],
  importedAt: string,
): void {
  const screeningTarget = draft.startKind === 'screening'
  resetEditorSession(s, {
    open: true,
    mode: 'new',
    location,
    // A second screening pass keeps the same team (PRISMA-reportable); an
    // annotation target starts with its own independent staffing default.
    reviewers: screeningTarget ? draft.reviewers : 1,
    // Seeded from the source's own reasons (pre-registered vocabulary).
    screening: screeningTarget ? { reasons: [...draft.screening.reasons] } : null,
    // Derived from `screening.reasons`, not authored.
    nodes: screeningTarget ? [] : [makeNode()],
    papers: rows,
    dirty: true,
    notice: `${tp('editor.store.importedFrom', rows.length, { source: draft.sourceName })}.`,
    justAdded: Object.fromEntries(rows.map((r) => [r.uid, true as const])),
    // A folder of its own next to the source's so ids cannot collide.
    annotationsDir: defaultSplitDirName(location.name),
    provenance: {
      kind: 'screening-import',
      source: {
        file: draft.sourceName,
        ...(draft.sourceTitle ? { title: draft.sourceTitle } : {}),
      },
      importedAt,
      counts: {
        included: draft.included.length,
        undecided: draft.undecided.length,
        excluded: draft.excludedCount,
        carried: rows.length,
      },
    },
  })
}

/** Apply `resolveScreeningImport` for `target === 'import'`: merge non-duplicate rows into the open draft. */
function applyMergeScreeningImport(
  s: EditorState,
  draft: ScreeningImportDraft,
  rows: EditorPaper[],
  importSnap: EditorSnapshot,
): void {
  const existingIds = new Set(s.papers.map((p) => p.id))
  for (const id of draft.sourceIds) existingIds.add(id)
  const toAdd: EditorPaper[] = []
  let skipped = 0
  for (const row of rows) {
    const match = findMatchingPaper(s.papers, {
      title: row.title,
      authors: splitAuthors(row.authors),
      doi: row.doi,
      year: parseYear(row.year),
    })
    if (match) {
      skipped++
      continue
    }
    const id = uniqueId(row.id, existingIds)
    existingIds.add(id)
    row.id = id
    toAdd.push(row)
  }
  if (toAdd.length > 0) {
    pushPast(s, importSnap)
    for (const row of toAdd) {
      s.papers.push(row)
      s.justAdded[row.uid] = true
    }
    s.dirty = true
    draftVersion++
  }
  s.notice =
    tp('editor.store.importedFrom', toAdd.length, { source: draft.sourceName }) +
    (skipped > 0 ? t('editor.store.skippedSuffix', { count: skipped }) : '.')
}

/**
 * Take focus off the field being typed into, firing its `blur` handler — the
 * schema field name / screening reason editors hang their confirm-before-
 * losing-answers guard there (`SchemaTreeEditor.tsx`'s `commitRename`), and
 * neither a keyboard shortcut nor a macOS/Chromium button click moves focus
 * on its own. Called at the top of `save`/`saveAs` (rather than by each
 * caller) so the native quit dialog's Save button gets the same guard.
 * Synchronous, so the rest of `save`/`saveAs` sees the result.
 */
function commitFocusedEdit(): void {
  const el = document.activeElement
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.blur()
}

export const useEditorStore = create<EditorState>()(
  immer((set, get) => {
    /** Push an undo snapshot (optionally coalescing consecutive edits on the
     *  same `coalesceKey`), run `fn`, mark dirty, and bump `draftVersion`.
     *  Return `false` from `fn` to abort a no-op without polluting history. */
    const mutateDraft = (fn: (s: EditorState) => boolean | void, coalesceKey?: string): void => {
      const coalesce = coalesceKey !== undefined ? coalescesWithLast(coalesceKey) : ((lastEditKey = null), false)
      const snap = snapshotOf(get())
      set((s) => {
        if (fn(s) === false) return
        if (!coalesce) pushPast(s, snap)
        s.dirty = true
        draftVersion++
      })
    }

    /** Shared by `startFromScreening` and `importFromScreening`. */
    const beginScreeningImport = async (target: 'start' | 'import'): Promise<void> => {
      set((s) => {
        s.busy = true
      })
      const picked = await pickScreeningProject(set)
      if (!picked) {
        set((s) => {
          s.busy = false
        })
        return
      }
      const { project, opened } = picked
      const partition = partitionScreeningPapers(project)
      set((s) => {
        s.busy = false
        s.screeningImport = {
          target,
          // For `start`, the reviewer opts into a second screening pass via its radio;
          // for `import`, the open session's kind is already fixed.
          startKind: 'annotation',
          sourceHandle: opened.handle,
          sourceName: opened.name,
          sourceTitle: project.title,
          screening: project.screening!,
          ...partition,
          pendingUnanimousCount: pendingUnanimousDecisions(project),
          reviewers: project.reviewers,
          sourceIds: project.papers.map((p) => p.id),
        }
      })
    }

    const applyHistoryStep = (direction: 'undo' | 'redo'): void => {
      const st = get()
      if ((direction === 'undo' ? st.past.length : st.future.length) === 0) return
      lastEditKey = null
      const current = snapshotOf(st)
      set((s) => {
        const entry = stepHistory(s, direction, current)
        if (!entry) return
        applySnapshot(s, entry)
        s.dirty = true
        draftVersion++
      })
    }

    /**
     * Shared by `addPdfs`/`addPdfFolder` (differ only in how PDFs are picked).
     * Skips already-referenced PDFs, adds a row per new one with a
     * name-derived placeholder marked "just added", then reads title/authors
     * in the background without clobbering anything typed meanwhile.
     */
    const addPickedPdfs = async (picked: PickedPdf[]) => {
      if (picked.length === 0) return
      const platform = getPlatform()
      const rel = await platform.relativePdfPaths(picked, get().location)

      // Skip PDFs already referenced: match on absolute path when we have one,
      // else the stored relative path, so re-picking a file doesn't duplicate it.
      const seen = new Set(get().papers.flatMap(pdfKeys))
      const fresh: { uid: string; placeholder: string; read?: () => Promise<ArrayBuffer> }[] = []
      const skipped: string[] = []
      const snap = snapshotOf(get())
      lastEditKey = null

      set((s) => {
        pushPast(s, snap)
        const ids = new Set(s.papers.map((p) => p.id))
        picked.forEach((pdf, i) => {
          const relPath = rel[i] ?? pdf.name
          if ((pdf.path && seen.has(pdf.path)) || seen.has(relPath)) {
            skipped.push(pdf.name)
            return
          }
          if (pdf.path) seen.add(pdf.path)
          seen.add(relPath)
          const paper = makePaperFromPdf(pdf.name, relPath, pdf.path, ids)
          ids.add(paper.id)
          s.papers.push(paper)
          s.justAdded[paper.uid] = true
          fresh.push({ uid: paper.uid, placeholder: paper.title, read: pdf.read })
        })
        if (fresh.length > 0) {
          s.dirty = true
          draftVersion++
        }
        s.notice =
          skipped.length > 0
            ? t('editor.store.alreadySkipped', { list: skipped.join(', ') })
            : null
        s.extracting += fresh.length
      })

      // Read each PDF's title/authors in the background: the rows are already on
      // screen with a name-derived placeholder, so this only improves them.
      await Promise.all(
        fresh.map(async (entry) => {
          try {
            const meta = entry.read ? await extractPdfMeta(await entry.read()) : {}
            set((s) => {
              const paper = s.papers.find((p) => p.uid === entry.uid)
              if (!paper) return
              let changed = false
              // Don't clobber anything the user typed while we were reading.
              if (meta.title && paper.title === entry.placeholder) {
                paper.title = meta.title
                changed = true
              }
              if (meta.authors?.length && !paper.authors.trim()) {
                paper.authors = meta.authors.join(', ')
                changed = true
              }
              if (meta.abstract && !paper.abstract.trim()) {
                paper.abstract = meta.abstract
                paper.abstractFromPdf = true
                changed = true
              }
              if (changed) draftVersion++
            })
          } catch {
            // Unreadable PDF — keep the name-derived placeholder.
          } finally {
            set((s) => {
              s.extracting = Math.max(0, s.extracting - 1)
            })
          }
        }),
      )
    }

    return {
    ...blankEditorSession(),

    startNew: async () => {
      const platform = getPlatform()
      // The location is chosen up front: PDF paths are stored relative to it.
      const location = await platform.pickProjectLocation('project.json')
      if (!location) return
      lastEditKey = null
      draftVersion++
      set((s) => {
        resetEditorSession(s, { open: true, mode: 'new', location, nodes: [makeNode()] })
      })
    },

    startEdit: async () => {
      const platform = getPlatform()
      set((s) => {
        s.busy = true
      })
      try {
        const opened = await platform.openProject()
        if (!opened) {
          set((s) => {
            s.busy = false
          })
          return
        }
        const st = editorStateFromOpened(opened)
        lastEditKey = null
        draftVersion++
        set((s) => openEditorSession(s, st))
      } catch (err) {
        set((s) => {
          s.busy = false
          s.error = openError(err)
        })
      }
    },

    startEditRecent: async (id) => {
      const platform = getPlatform()
      set((s) => {
        s.busy = true
      })
      let opened: OpenedProject | null
      try {
        opened = await platform.openRecent(id)
      } catch (err) {
        set((s) => {
          s.busy = false
          s.error = openError(err)
        })
        return
      }
      if (!opened) {
        // File gone: grey the entry (the drive may come back) and surface the
        // error on the welcome screen, as store.openRecent does for annotate.
        set((s) => {
          s.busy = false
        })
        useStore.getState().markRecentMissing(id, {
          message: t('editor.store.loadFailed'),
          details: [t('editor.store.loadMovedHint')],
        })
        return
      }
      try {
        const st = editorStateFromOpened(opened)
        lastEditKey = null
        draftVersion++
        set((s) => openEditorSession(s, st))
      } catch (err) {
        set((s) => {
          s.busy = false
          s.error = openError(err)
        })
      }
    },

    close: () => {
      lastEditKey = null
      set((s) => {
        s.open = false
        s.error = null
        s.issues = []
        s.notice = null
        s.justAdded = {}
        // Clear dirty: otherwise the quit guard (`useCloseGuard`,
        // which prompts when either store is dirty) keeps claiming unsaved
        // changes for a draft the user already chose to discard.
        s.dirty = false
        s.past = []
        s.future = []
        s.screeningImport = null
        s.duplicateReview = null
      })
    },

    clearError: () =>
      set((s) => {
        s.error = null
      }),

    clearNotice: () =>
      set((s) => {
        s.notice = null
      }),

    changeLocation: async () => {
      const platform = getPlatform()
      const current = get().location
      const location = await platform.pickProjectLocation(current?.name ?? 'project.json')
      if (!location) return false
      // PDFs are relative to the JSON, so moving it re-derives every path.
      const papers = get().papers
      const withSource = papers.filter((p) => p.sourcePath)
      let rederived: string[] = []
      if (withSource.length > 0) {
        rederived = await platform.relativePdfPaths(
          withSource.map((p) => ({ name: p.pdf, path: p.sourcePath })),
          location,
        )
      }
      const withoutSource = papers.filter((p) => !p.sourcePath)
      let rebased: string[] = []
      if (withoutSource.length > 0 && current) {
        rebased = await platform.rebasePdfPaths(
          withoutSource.map((p) => p.pdf),
          current.handle,
          location.handle,
        )
      }
      mutateDraft((s) => {
        s.location = location
        let i = 0
        let j = 0
        for (const p of s.papers) {
          if (p.sourcePath) p.pdf = rederived[i++] ?? p.pdf
          else p.pdf = rebased[j++] ?? p.pdf
        }
      })
      return true
    },

    setTitle: (title) => mutateDraft((s) => { s.title = title }, 'project:title'),

    setAiEnabled: (enabled) => mutateDraft((s) => { s.aiEnabled = enabled }),

    setProtocol: (protocol) => mutateDraft((s) => { s.protocol = protocol }, 'project:protocol'),

    setSchemaInfo: (schemaInfo) => mutateDraft((s) => { s.schemaInfo = schemaInfo }, 'project:schemaInfo'),

    // [impl->req~llm-794~1]
    setPromptOverrides: (patch, coalesce = true) =>
      mutateDraft(
        (s) => { s.promptOverrides = { ...s.promptOverrides, ...patch } },
        coalesce ? `project:promptOverrides:${Object.keys(patch).join(',')}` : undefined,
      ),

    setReviewers: (n) => {
      const clamped = Math.max(1, Math.min(10, Math.round(n)))
      mutateDraft((s) => { s.reviewers = clamped })
    },

    setFinishCheckbox: (on) => mutateDraft((s) => { s.finishCheckbox = on }),

    setAiSeat: (on) => mutateDraft((s) => { s.aiSeat = on }),

    // [impl->req~edt-180~1]
    setMetadataEdit: (mode) => mutateDraft((s) => { s.metadataEdit = mode }),

    // [impl->req~edt-200~1]
    setPdfFolder: (folder) => mutateDraft((s) => { s.pdfFolder = folder }, 'project:pdfFolder'),

    // [impl->req~edt-200~1]
    setCrossrefLookup: (on) => mutateDraft((s) => { s.crossrefLookup = on }),

    // [impl->req~edt-130~1]
    setStrictEnabled: (on) =>
      mutateDraft((s) => {
        s.strict = { persons: [], assignments: {}, ...s.strict, enabled: on }
      }),

    // [impl->req~edt-130~1]
    addPerson: () =>
      mutateDraft((s) => {
        const strict = (s.strict ??= { enabled: false, persons: [], assignments: {} })
        const free = (taken: (n: number) => boolean) => {
          let n = 1
          while (taken(n)) n++
          return n
        }
        const id = `p${free((n) => strict.persons.some((p) => p.id === `p${n}`))}`
        const name = `Person ${free((n) => strict.persons.some((p) => p.name.trim().toLowerCase() === `person ${n}`))}`
        strict.persons.push({ id, name })
      }),

    // [impl->req~edt-130~1]
    renamePerson: (id, name) =>
      mutateDraft((s) => {
        const person = s.strict?.persons.find((p) => p.id === id)
        if (!person) return false
        person.name = name
      }, `person:${id}`),

    // [impl->req~edt-130~1]
    removePerson: (id) => {
      const st = get()
      const strict = st.strict
      if (!strict) {
        lastEditKey = null
        return
      }
      const finished = st.papers.filter((p) =>
        (strict.assignments[p.uid] ?? []).some((a) => a.person === id && editorSeatFinished(p, a.seat)),
      )
      if (finished.length > 0) {
        lastEditKey = null
        set((s) => {
          s.error = {
            message: t('editor.store.personFinished'),
            details: [t('editor.store.personFinishedDetail', { ids: finished.map((p) => p.id).join(', ') })],
          }
        })
        return
      }
      mutateDraft((s) => {
        if (!s.strict) return false
        s.strict.persons = s.strict.persons.filter((p) => p.id !== id)
        for (const key of Object.keys(s.strict.assignments)) {
          s.strict.assignments[key] = s.strict.assignments[key].filter((a) => a.person !== id)
          if (s.strict.assignments[key].length === 0) delete s.strict.assignments[key]
        }
      })
    },

    // [impl->req~edt-140~1]
    setAssignment: (paperUid, seat, personId) => {
      const st = get()
      const paper = st.papers.find((p) => p.uid === paperUid)
      const list = st.strict?.assignments[paperUid] ?? []
      const replaced = list.filter((a) => a.seat === seat || (personId !== null && a.person === personId))
      if (replaced.some((a) => editorSeatFinished(paper, a.seat))) {
        lastEditKey = null
        set((s) => {
          s.error = {
            message: t('editor.store.assignmentFinished'),
            details: [t('editor.store.assignmentFinishedDetail')],
          }
        })
        return
      }
      const next = list.filter((a) => !replaced.includes(a))
      if (personId !== null) next.push({ person: personId, seat })
      next.sort((a, b) => a.seat - b.seat)
      mutateDraft((s) => {
        const strict = (s.strict ??= { enabled: false, persons: [], assignments: {} })
        if (next.length > 0) strict.assignments[paperUid] = next
        else delete strict.assignments[paperUid]
      })
    },

    // [impl->req~edt-150~1]
    bulkAssignStrict: (perPaper) => {
      const st = get()
      if (!st.strict) {
        lastEditKey = null
        return
      }
      const ai = aiSeatId({ aiSeat: st.aiSeat, aiEnabled: st.aiEnabled, reviewers: st.reviewers, screening: st.screening })
      const seats = Array.from({ length: st.reviewers }, (_, i) => i + 1).filter((n) => String(n) !== ai)
      const assignments = bulkAssign(
        st.strict.persons,
        st.papers.map((p) => p.uid),
        st.strict.assignments,
        perPaper,
        seats,
      )
      mutateDraft((s) => {
        if (!s.strict) return false
        s.strict.assignments = assignments
        s.strict.personsPerPaper = perPaper
      })
    },

    // [impl->req~edt-170~1]
    reopenWork: (paperUid, seat) =>
      mutateDraft((s) => {
        const paper = s.papers.find((p) => p.uid === paperUid)
        if (!paper?.extra || !editorSeatFinished(paper, seat)) return false
        const finished = paper.extra.reviewsFinished as Record<string, unknown>
        delete finished[String(seat)]
        if (Object.keys(finished).length === 0) delete paper.extra.reviewsFinished
        // [impl->req~con-570~1]
        const lock = (paper.extra.reviewsLock ?? {}) as Record<string, unknown>
        lock[String(seat)] = { reopenedAt: new Date().toISOString() }
        paper.extra.reviewsLock = lock
      }),

    setScreening: (on) =>
      mutateDraft((s) => {
        s.screening = on ? { reasons: [...DEFAULT_SCREENING_REASONS] } : null
      }),

    setScreeningReasons: (reasons) =>
      mutateDraft((s) => {
        if (!s.screening) return false
        s.screening.reasons = reasons
      }),

    migrateScreeningReason: (from, to) =>
      mutateDraft((s) => {
        const next = renameReasonInPapers(s.papers, from, to)
        // Nothing referenced the old reason after all — leave the draft (and
        // its undo stack) untouched rather than push a no-op step.
        if (next === s.papers || next.every((p, i) => p === s.papers[i])) return false
        s.papers = next
      }),

    addNode: (parentUid) =>
      mutateDraft((s) => {
        const node = makeNode()
        if (!parentUid) {
          s.nodes.push(node)
          return
        }
        const parent = findNode(s.nodes, parentUid)
        if (!parent) return false
        parent.children.push(node)
        parent.collapsed = false
      }),

    updateNode: (uid, patch) =>
      mutateDraft((s) => {
        const node = findNode(s.nodes, uid)
        if (!node) return false
        Object.assign(node, patch)
        // Enum options only exist on string fields.
        if (node.kind !== 'string') node.options = []
        // `required` is meaningless on a group (no value) or boolean (never empty).
        if (node.kind === 'group' || node.kind === 'boolean') node.required = false
      }, `node:${uid}:${Object.keys(patch).sort().join(',')}`),

    renameGateRefs: (uid, from) =>
      set((s) => {
        renameGateRefs(s.nodes, uid, from)
        draftVersion++
      }),

    removeNode: (uid) =>
      mutateDraft((s) => {
        findAndRemove(s.nodes, uid)
      }),

    moveNode: (dragUid, targetUid, position) =>
      mutateDraft((s) => {
        // Only an actual move is worth an undo step.
        if (!moveNodeIn(s.nodes, dragUid, targetUid, position)) return false
      }),

    toggleCollapsed: (uid) =>
      set((s) => {
        const node = findNode(s.nodes, uid)
        if (node) node.collapsed = !node.collapsed
      }),

    addPdfs: async () => {
      await addPickedPdfs(await getPlatform().pickPdfs())
    },

    addPdfFolder: async () => {
      await addPickedPdfs(await getPlatform().pickPdfFolder())
    },

    importReferences: async () => {
      const picked = await getPlatform().pickReferenceFile()
      if (!picked) return
      const entries = parseReferences(picked.text, picked.name)
      if (entries.length === 0) {
        set((s) => {
          s.notice = t('editor.store.noReferences', { name: picked.name })
        })
        return
      }

      // Classified before the mutating `set` below — `classifyImport` is pure
      // and synchronous, so nothing changes between this read and that call.
      const papers = get().papers
      const existingUids = papers.map((p) => p.uid)
      const verdicts = classifyImport(papers.map(paperToDupRecord), entries.map(refToDupRecord))

      // A probable match always goes through the reviewer, never silently
      // merged or duplicated; `certain`/`new` don't, or a routine re-import
      // of an unchanged `.bib` would be a wall of prompts.
      if (verdicts.some((v) => v.kind === 'probable')) {
        set((s) => {
          s.duplicateReview = { sourceName: picked.name, entries, verdicts, existingUids, decisions: {} }
        })
        return
      }

      const snap = snapshotOf(get())
      lastEditKey = null
      set((s) => {
        pushPast(s, snap)
        const { updated, unchanged, added } = commitImport(s, entries, verdicts, {}, existingUids)
        if (updated > 0 || added > 0) {
          s.dirty = true
          draftVersion++
        }
        s.notice = summarizeImport(entries.length, updated, unchanged)
      })
    },

    confirmAdded: (uid) => {
      // Common case: every field focus in an untouched list calls this, so
      // don't churn the store for a mark that isn't there.
      if (!get().justAdded[uid]) return
      set((s) => {
        delete s.justAdded[uid]
      })
    },

    updatePaper: (uid, patch) =>
      mutateDraft((s) => {
        const paper = s.papers.find((p) => p.uid === uid)
        if (!paper) return false
        Object.assign(paper, patch)
      }, `paper:${uid}:${Object.keys(patch).sort().join(',')}`),

    removePaper: (uid) =>
      mutateDraft((s) => {
        s.papers = s.papers.filter((p) => p.uid !== uid)
      }),

    movePaper: (dragUid, targetUid, position) =>
      mutateDraft((s) => {
        if (dragUid === targetUid) return false
        const from = s.papers.findIndex((p) => p.uid === dragUid)
        if (from === -1) return false
        const [paper] = s.papers.splice(from, 1)
        const at = s.papers.findIndex((p) => p.uid === targetUid)
        if (at === -1) {
          s.papers.push(paper)
        } else {
          s.papers.splice(position === 'before' ? at : at + 1, 0, paper)
        }
      }),

    startFromScreening: () => beginScreeningImport('start'),

    importFromScreening: async () => {
      // Importing into an open screening project stays blocked: the two-pass
      // workflow is already served by `startFromScreening`.
      if (get().screening !== null) return
      await beginScreeningImport('import')
    },

    setScreeningImportKind: (kind) =>
      set((s) => {
        if (s.screeningImport) s.screeningImport.startKind = kind
      }),

    // [impl->req~edt-46~1]
    resolveScreeningImport: async (choice) => {
      const draft = get().screeningImport
      if (!draft) return
      if (choice === 'cancel') {
        set((s) => {
          s.screeningImport = null
        })
        return
      }
      const carried =
        choice === 'include-undecided' ? [...draft.included, ...draft.undecided] : draft.included

      set((s) => {
        s.busy = true
      })
      const platform = getPlatform()

      let location: ProjectLocation | null = null
      if (draft.target === 'start') {
        const baseName = (draft.sourceHandle.path ?? draft.sourceName).split(/[\\/]/).pop() ?? draft.sourceName
        const suffix = draft.startKind === 'screening' ? 'fulltext' : 'annotation'
        const suggested = `${baseName.replace(/\.json$/i, '')}-${suffix}.json`
        location = await platform.siblingProjectLocation(draft.sourceHandle, suggested)
        if (!location) location = await platform.pickProjectLocation(suggested)
        if (!location) {
          set((s) => {
            s.busy = false
          })
          return
        }
      }

      const absolutes = await platform.absolutePdfPaths(carried.map((p) => p.pdf), draft.sourceHandle)
      let rebased: string[] = []
      if (draft.target !== 'start') {
        const withSource = carried
          .map((p, i) => ({ name: p.pdf, path: absolutes[i] }))
          .filter((x): x is { name: string; path: string } => !!x.path)
        if (withSource.length > 0) {
          rebased = await platform.relativePdfPaths(withSource, get().location)
        }
      }

      lastEditKey = null
      const importSnap = snapshotOf(get())
      const importedAt = new Date().toISOString()

      set((s) => {
        s.busy = false
        let rebasedIdx = 0
        const taken = new Set(draft.sourceIds)
        const rows: EditorPaper[] = carried.map((p, i) => {
          const hasSource = !!absolutes[i]
          const pdf = draft.target !== 'start' && hasSource ? (rebased[rebasedIdx++] ?? p.pdf) : p.pdf
          let id = p.id
          if (draft.target === 'start') {
            id = uniqueId(p.id, taken)
            taken.add(id)
          }
          return {
            uid: nextUid(),
            id,
            title: p.title,
            authors: p.authors.join(', '),
            doi: p.doi ?? '',
            year: p.year !== undefined ? String(p.year) : '',
            venue: p.venue ?? '',
            abstract: p.abstract ?? '',
            abstractFromPdf: p.abstract && p.abstractFromPdf ? true : undefined,
            pdf,
            sourcePath: p.pdf ? absolutes[i] : undefined,
            annotations: {},
          }
        })

        if (draft.target === 'start') {
          if (!location) return
          applyStartScreeningImport(s, draft, location, rows, importedAt)
          draftVersion++
        } else {
          applyMergeScreeningImport(s, draft, rows, importSnap)
        }
        s.screeningImport = null
      })
    },

    setDuplicateDecision: (entryIndex, decision) =>
      set((s) => {
        if (!s.duplicateReview) return
        if (s.duplicateReview.verdicts[entryIndex]?.kind !== 'probable') return
        s.duplicateReview.decisions[entryIndex] = decision
      }),

    setAllDuplicateDecisions: (decision) =>
      set((s) => {
        const draft = s.duplicateReview
        if (!draft) return
        draft.verdicts.forEach((v, i) => {
          if (v.kind === 'probable') draft.decisions[i] = decision
        })
      }),

    resolveDuplicateReview: (choice) => {
      const draft = get().duplicateReview
      if (!draft) return
      if (choice === 'cancel') {
        set((s) => {
          s.duplicateReview = null
        })
        return
      }

      const snap = snapshotOf(get())
      lastEditKey = null
      set((s) => {
        pushPast(s, snap)
        const { updated, unchanged, added } = commitImport(
          s,
          draft.entries,
          draft.verdicts,
          draft.decisions,
          draft.existingUids,
        )
        if (updated > 0 || added > 0) {
          s.dirty = true
          draftVersion++
        }
        s.notice = summarizeImport(draft.entries.length, updated, unchanged)
        s.duplicateReview = null
      })
    },

    undo: () => applyHistoryStep('undo'),

    redo: () => applyHistoryStep('redo'),

    save: async () => {
      // Must run before anything below reads the draft — see
      // `commitFocusedEdit`'s own comment.
      commitFocusedEdit()
      const st = get()
      const savedVersion = draftVersion
      if (!st.location) {
        set((s) => {
          s.error = { message: t('editor.store.chooseLocation'), details: [] }
        })
        return false
      }
      const issues = validateDraft(st)
      const pdfIssue = st.pdfFolder.trim() ? pdfFolderProblem(st.pdfFolder.trim()) : null
      if (pdfIssue) issues.push(t('editor.store.pdfFolderProblem', { folder: st.pdfFolder.trim(), problem: pdfIssue }))
      const folder = st.annotationsDir.trim() || DEFAULT_ANNOTATIONS_DIR
      const folderProblem = st.annotationsDir.trim() ? annotationsDirProblem(folder) : null
      if (folderProblem) issues.push(t('editor.store.folderProblem', { folder, problem: folderProblem }))
      else if (st.location.path) {
        const ids = st.papers.map((p) => p.id.trim())
        const users = (await getPlatform().annotationsDirUsers?.(st.location.path, folder, ids, st.screening !== null).catch(() => [])) ?? []
        if (users.length > 0) {
          issues.push(t('editor.store.folderShared', { folder, users: users.join(', ') }))
        }
      }
      if (issues.length > 0) {
        set((s) => {
          s.issues = issues
        })
        return false
      }
      const broken = brokenGateFields(st.nodes)
      if (broken.size > 0) {
        const list = [...broken].map(([uid, fields]) => {
          const name = (nodePathNames(st.nodes, uid) ?? [uid]).join(' / ')
          return `• ${name}: ${fields.map((f) => `"${f}"`).join(', ')}`
        })
        if (!window.confirm(t('editor.store.brokenGatesConfirm', { list: list.join('\n') }))) return false
      }
      set((s) => {
        s.busy = true
        s.issues = []
        s.notice = null
      })
      try {
        // A changed schema is a new version, recording the renames and moves
        // whose answers should follow. Only kept in state once written, so a
        // failed save does not leave a version behind that no file has.
        const schemaJson = savedSchemaJsonOf(st)
        // The first version is only recorded once an answer exists to protect;
        // before that, edits to a brand-new schema leave no history behind.
        const unversioned = !st.schemaVersion && !anyPaperAnnotated(st.papers)
        const versioned = schemaJson === st.savedSchemaJson || unversioned ? st : { ...st, ...(await nextSchemaVersion(st)) }
        // An existing project's folder moves before the project file says so;
        // the move records the new name itself, and is refused rather than
        // half-done.
        const savedFolder = st.savedAnnotationsDir.trim() || DEFAULT_ANNOTATIONS_DIR
        // (`savedSchemaJson` is set once the file exists: opened, or saved before.)
        const moved = st.savedSchemaJson !== '' && !!st.location.path && folder !== savedFolder
        if (moved) await getPlatform().moveAnnotationsDir(st.location.path!, folder)
        const text = JSON.stringify(buildProjectJson(versioned), null, 2)
        let handle
        try {
          handle = await getPlatform().saveProject(text, st.location.handle)
        } catch (err) {
          // The folder moved before the project file said so; put it back.
          if (moved) await getPlatform().moveAnnotationsDir(st.location.path!, savedFolder).catch(() => {})
          throw err
        }
        set((s) => {
          s.schemaVersion = versioned.schemaVersion
          s.schemaHistory = versioned.schemaHistory
          s.savedNodes = st.nodes
          s.savedSchemaJson = schemaJson
          s.keepHidden = {}
          s.savedAnnotationsDir = st.annotationsDir
          s.busy = false
          if (s.location) s.location.handle = handle
          // Saving only writes the file — the user stays in the editor.
          s.notice = t('editor.store.savedTo', { name: st.location?.name ?? t('editor.store.projectFile') })
          s.justAdded = {}
          // An edit made while the write was in flight bumped `draftVersion`: stay dirty.
          s.dirty = draftVersion !== savedVersion
        })
        // The project's title may have just changed, and the recents list shows
        // it — re-read so closing the editor doesn't reveal the old one.
        void useStore.getState().refreshRecents()
        return true
      } catch (err) {
        set((s) => {
          s.busy = false
          s.error = { message: t('editor.store.saveFailed'), details: [String(err)] }
        })
        return false
      }
    },

    setAnnotationsDir: (name) => {
      set((s) => {
        s.annotationsDir = name
        s.dirty = true
        draftVersion++
      })
    },

    setKeepHidden: (uid, keep) => {
      set((s) => {
        if (keep) s.keepHidden[uid] = true
        else delete s.keepHidden[uid]
        draftVersion++
      })
    },

    saveAs: async () => {
      if (!(await get().changeLocation())) return false
      return get().save()
    },

    saveAndAnnotate: async () => {
      if (!(await get().save())) return false
      const st = get()
      if (!st.location) return false
      // Hand the saved project straight to the annotation view.
      const text = JSON.stringify(buildProjectJson(st), null, 2)
      useStore.getState().loadFromText(text, st.location.handle, st.location.name)
      set((s) => {
        s.open = false
        s.notice = null
      })
      return true
    },
    }
  }),
)
