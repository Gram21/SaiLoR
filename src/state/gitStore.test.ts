import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { RecentEntry, SaveHandle } from '../platform/adapter'
import type {
  GitPlatform,
  GitRepoInfo,
  GitRun,
  PullStart,
  MergeStart,
  MergePreview,
  GitFileChange,
  SplitProject,
  GitBranch,
  BranchSwitchStart,
  LogBeginResult,
  LogRevisionFetch,
} from '../git/types'
import { conflictId, type FieldConflict } from '../git/merge'

/**
 * `runPull`'s orchestration is the one place all the pieces of this feature
 * meet: the dirty guard, the pull classification, the parse boundary, the
 * merge, and the resolution dialog. The platform is stubbed (same shape as
 * `store.saveas.test.ts`), and `beginPullResult`/`finishPullResult` let each
 * test drive the fake git through exactly the branch it means to exercise.
 */

const SCHEMA = [{ name: 'Study Type', type: 'string' as const }]

function projectText(studyType: string | null): string {
  return JSON.stringify({
    version: 1,
    config: { schema: SCHEMA },
    papers: [
      {
        id: 'a',
        title: 'Paper A',
        authors: [],
        pdf: 'a.pdf',
        annotations: { 'Study Type': [{ value: studyType }] },
      },
    ],
  })
}

function projectTextWithSchema(schema: unknown[]): string {
  return JSON.stringify({ version: 1, config: { schema }, papers: [] })
}

/** A project with one paper whose title (a paper-meta field, not bundled)
 *  is the only thing set — the minimal shape `detectFieldChanges` needs to
 *  report a genuine field-level change. */
function paperMetaText(title: string): string {
  return JSON.stringify({
    version: 1,
    config: { schema: SCHEMA },
    papers: [{ id: 'a', title, authors: [], pdf: 'a.pdf', annotations: {} }],
  })
}

/** Varies both a paper-meta field (title) and an annotation field (Study
 *  Type) at once — the minimal shape for a partial-discard test, where one
 *  row is marked discard and the other is left at the default 'use'. */
function twoChangeText(title: string, studyType: string | null): string {
  return JSON.stringify({
    version: 1,
    config: { schema: SCHEMA },
    papers: [
      {
        id: 'a',
        title,
        authors: [],
        pdf: 'a.pdf',
        annotations: { 'Study Type': [{ value: studyType }] },
      },
    ],
  })
}

const ok = (stdout = ''): GitRun => ({ ok: true, code: 0, stdout, stderr: '' })

let openedPaths: string[] = []
let abortCalls = 0
let finishCalls: { root: string; relPath: string; working: SplitProject }[] = []
let beginPullResult: PullStart = { kind: 'up-to-date' }
let beginMergeResult: MergeStart = { kind: 'up-to-date' }
let beginMergeCalls: string[] = []
let finishPullResult: GitRun = ok()
let previewResult: MergePreview = { kind: 'up-to-date' }
let previewCalls: (string | null)[] = []
let undoResult: GitRun = ok()
let undoCalls = 0

let infoResult: GitRepoInfo | null = null
let statusChanges: GitFileChange[] = []
let headContentResult: string | null = null
let workingContentResult: string | null = null
let commitPartialResult: GitRun = ok()
let commitPartialCalls: {
  root: string
  relPath: string
  committed: SplitProject
  working: SplitProject
  otherPaths: string[]
  message: string
  amend: boolean
}[] = []
let commitCalls: { root: string; paths: string[]; message: string; amend: boolean }[] = []
let lastCommitMessageResult: string | null = null
let writeWorkingResult: GitRun = ok()
let writeWorkingCalls: { root: string; relPath: string; working: SplitProject }[] = []

let branchesResult: GitBranch[] = []
let createBranchCalls: { root: string; name: string }[] = []
let createBranchResult: GitRun = ok()
let checkoutCalls: { root: string; branch: string }[] = []
let checkoutResult: GitRun = ok()
let beginBranchSwitchResult: BranchSwitchStart = { kind: 'no-changes' }
let branchSwitchFinishCalls: { root: string; relPath: string; resolved: SplitProject }[] = []
let branchSwitchFinishResult: GitRun = ok()
let branchSwitchAbortCalls: { root: string; sourceBranch: string }[] = []
let branchSwitchAbortResult: GitRun = ok()

let deleteBranchCalls: { root: string; branch: string }[] = []
let deleteBranchResult: GitRun = ok()
let logBeginResult: LogBeginResult = { commits: [], truncated: false, error: null }
let logDiffCalls: string[] = []
let logDiffResult: LogRevisionFetch = { kind: 'initial' }
let discardFileCalls: { root: string; relPath: string; projectRelPath: string }[] = []
let discardFileResult: GitRun = ok()

/** A `SplitProject`'s `files` entry with non-null text at `relPath`, parsed. */
function fileContent(split: SplitProject, relPath: string): unknown {
  const f = split.files.find((f) => f.relPath === relPath)
  return f?.text ? JSON.parse(f.text) : undefined
}

const fakeGit: GitPlatform = {
  probe: async () => ({ available: true, version: 'git 2.43.0', error: '' }),
  pickCloneDir: async () => null,
  clone: async () => ({ ok: false, error: 'not used here' }),
  pickProjectIn: async () => null,
  info: async () => infoResult,
  status: async () => ({ changes: statusChanges, diff: '', diffTruncated: false }),
  commit: async (root, paths, message, amend) => {
    commitCalls.push({ root, paths, message, amend })
    return ok()
  },
  lastCommitMessage: async () => lastCommitMessageResult,
  push: async () => ok(),
  beginPull: async () => beginPullResult,
  beginMerge: async (_root, _relPath, ref) => {
    beginMergeCalls.push(ref)
    return beginMergeResult
  },
  previewMerge: async (_root, _relPath, ref) => {
    previewCalls.push(ref)
    return previewResult
  },
  undoMerge: async () => {
    undoCalls++
    return undoResult
  },
  finishPull: async (root, relPath, working) => {
    finishCalls.push({ root, relPath, working })
    return finishPullResult
  },
  abortPull: async () => {
    abortCalls++
    return ok()
  },
  headContent: async () => headContentResult,
  workingContent: async () => workingContentResult,
  commitPartial: async (root, relPath, committed, working, otherPaths, message, amend) => {
    commitPartialCalls.push({ root, relPath, committed, working, otherPaths, message, amend })
    return commitPartialResult
  },
  writeWorking: async (root, relPath, working) => {
    writeWorkingCalls.push({ root, relPath, working })
    return writeWorkingResult
  },
  logBegin: async () => logBeginResult,
  logDiff: async (_root, _relPath, rev) => {
    logDiffCalls.push(rev)
    return logDiffResult
  },
  annotationAuthors: async () => ({ me: null, files: {} }),
  repoSetupStatus: async () => ({ upToDate: true, needsConsent: false, paths: [] }),
  applyRepoSetup: async () => ({ ok: true, code: 0, stdout: '', stderr: '' }),
  backgroundFetch: async () => ({ fetched: false, refused: false }),
  stashList: async () => [],
  stashPush: async () => ({ ok: true, code: 0, stdout: '', stderr: '' }),
  stashRestore: async () => ({ kind: 'restored' as const }),
  stashDrop: async () => ({ ok: true, code: 0, stdout: '', stderr: '' }),
  stashBranch: async () => ({ ok: true, code: 0, stdout: '', stderr: '' }),
  branches: async () => branchesResult,
  createBranch: async (root, name) => {
    createBranchCalls.push({ root, name })
    return createBranchResult
  },
  deleteBranch: async (root, branch) => {
    deleteBranchCalls.push({ root, branch })
    return deleteBranchResult
  },
  checkoutBranch: async (root, branch) => {
    checkoutCalls.push({ root, branch })
    return checkoutResult
  },
  beginBranchSwitch: async () => beginBranchSwitchResult,
  finishBranchSwitch: async (root, relPath, resolved) => {
    branchSwitchFinishCalls.push({ root, relPath, resolved })
    return branchSwitchFinishResult
  },
  abortBranchSwitch: async (root, sourceBranch) => {
    branchSwitchAbortCalls.push({ root, sourceBranch })
    return branchSwitchAbortResult
  },
  discardFile: async (root, relPath, projectRelPath) => {
    discardFileCalls.push({ root, relPath, projectRelPath })
    return discardFileResult
  },
}

const REPO = { root: '/repo', relPath: 'review.json', branch: 'main', upstream: 'origin/main', hasHead: true, behind: null, annotationsDir: 'annotations' }

const mockPlatform = {
  kind: 'electron' as const,
  getOsInfo: () => null,
  getRecents: () => [] as RecentEntry[],
  rememberProject: () => {},
  forgetRecent: () => [] as RecentEntry[],
  checkRecents: async (entries: RecentEntry[]) => entries,
  openProject: async () => null,
  openRecent: async (id: string) => {
    openedPaths.push(id)
    return { text: projectText('reloaded'), handle: { kind: 'electron' as const, path: id }, name: 'x.json' }
  },
  saveProject: async (_text: string, handle: SaveHandle) => handle,
  rebasePdfPaths: async (paths: string[]) => paths,
  getPdfSource: async () => ({ url: '' }),
  pickProjectLocation: async () => null,
  pickPdfs: async () => [],
  pickPdfFolder: async () => [],
  pickReferenceFile: async () => null,
  relativePdfPaths: async () => [],
  needsPdfFolderGrant: () => false,
  grantPdfFolderAccess: async () => {},
  listLlmConfigs: async () => [],
  saveLlmConfig: async () => [],
  deleteLlmConfig: async () => [],
  callLlm: async () => ({ ok: true, status: 200, body: '{}' }),
  getGit: () => fakeGit,
}

vi.mock('../platform', () => ({ getPlatform: () => mockPlatform }))

const { useStore } = await import('./store')
const { useGitStore } = await import('./gitStore')

beforeEach(async () => {
  openedPaths = []
  abortCalls = 0
  finishCalls = []
  finishPullResult = ok()
  previewResult = { kind: 'up-to-date' }
  previewCalls = []
  undoResult = ok()
  undoCalls = 0
  beginMergeResult = { kind: 'up-to-date' }
  beginMergeCalls = []
  infoResult = null
  statusChanges = []
  headContentResult = null
  workingContentResult = null
  commitPartialResult = ok()
  commitPartialCalls = []
  commitCalls = []
  lastCommitMessageResult = null
  writeWorkingResult = ok()
  writeWorkingCalls = []
  branchesResult = []
  createBranchCalls = []
  createBranchResult = ok()
  checkoutCalls = []
  checkoutResult = ok()
  beginBranchSwitchResult = { kind: 'no-changes' }
  branchSwitchFinishCalls = []
  branchSwitchFinishResult = ok()
  branchSwitchAbortCalls = []
  branchSwitchAbortResult = ok()
  deleteBranchCalls = []
  deleteBranchResult = ok()
  logBeginResult = { commits: [], truncated: false, error: null }
  logDiffCalls = []
  logDiffResult = { kind: 'initial' }
  discardFileCalls = []
  discardFileResult = ok()
  useStore.getState().loadFromText(projectText('mine'), { kind: 'electron', path: '/repo/review.json' }, 'review.json')
  useStore.setState({ dirty: false })
  useGitStore.setState({ probe: null, repo: { ...REPO }, clone: null, panel: null })
  await useGitStore.getState().openPanel()
})

describe('runPull', () => {
  // [utest->req~git-290~1]
  it('up to date: a notice, no reload, no abort', async () => {
    beginPullResult = { kind: 'up-to-date' }
    await useGitStore.getState().runPull()
    expect(useGitStore.getState().panel?.notice).toMatch(/up to date/i)
    expect(openedPaths).toEqual([])
    expect(abortCalls).toBe(0)
  })

  it('dirty on disk: an error naming the paths, no abort', async () => {
    beginPullResult = { kind: 'dirty', paths: ['pdfs/a.pdf'] }
    await useGitStore.getState().runPull()
    expect(useGitStore.getState().panel?.error).toMatch(/pdfs\/a\.pdf/)
    expect(abortCalls).toBe(0)
  })

  it('no upstream: an error, no merge state', async () => {
    beginPullResult = { kind: 'no-upstream', branch: 'main' }
    await useGitStore.getState().runPull()
    const panel = useGitStore.getState().panel
    expect(panel?.error).toMatch(/no upstream/i)
    expect(panel?.merge).toBeNull()
  })

  it('fast-forward: the open project is re-opened', async () => {
    beginPullResult = { kind: 'fast-forwarded' }
    await useGitStore.getState().runPull()
    expect(openedPaths).toEqual(['/repo/review.json'])
    expect(useStore.getState().project?.papers[0].annotations['Study Type'][0].value).toBe('reloaded')
  })

  it('a conflict-free merge finishes on its own — finishPull is called, no dialog opens', async () => {
    beginPullResult = {
      kind: 'merge',
      ref: 'origin/main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText(null), // unchanged on theirs' side — no conflict
    }
    await useGitStore.getState().runPull()
    expect(finishCalls).toHaveLength(1)
    const written = fileContent(finishCalls[0].working, 'a/consolidated.json') as {
      annotations: Record<string, { value: unknown }[]>
    }
    expect(written.annotations['Study Type'][0].value).toBe('mine')
    expect(useGitStore.getState().panel?.merge).toBeNull()
  })

  it('a real conflict opens the resolution dialog — finishPull is not yet called', async () => {
    beginPullResult = {
      kind: 'merge',
      ref: 'origin/main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText('theirs'),
    }
    await useGitStore.getState().runPull()
    const merge = useGitStore.getState().panel?.merge
    expect(merge).not.toBeNull()
    expect(merge?.conflicts).toHaveLength(1)
    expect(finishCalls).toHaveLength(0)
  })

  // [utest->req~git-210~1]
  // [utest->req~git-255~1]
  it('a schema both sides extended merges node by node instead of aborting', async () => {
    beginPullResult = {
      kind: 'merge',
      ref: 'origin/main',
      base: projectTextWithSchema(SCHEMA),
      ours: projectTextWithSchema([...SCHEMA, { name: 'Extra X', type: 'string' }]),
      theirs: projectTextWithSchema([...SCHEMA, { name: 'Extra Y', type: 'string' }]),
    }
    await useGitStore.getState().runPull()
    expect(abortCalls).toBe(0)
    expect(finishCalls).toHaveLength(1)
    const written = JSON.stringify(finishCalls[0])
    expect(written).toContain('Extra X')
    expect(written).toContain('Extra Y')
  })

  // [utest->req~git-130~1]
  it('an unparseable revision aborts the merge and writes nothing', async () => {
    beginPullResult = {
      kind: 'merge',
      ref: 'origin/main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: 'not valid json at all',
    }
    await useGitStore.getState().runPull()
    expect(abortCalls).toBe(1)
    expect(finishCalls).toHaveLength(0)
    expect(useGitStore.getState().panel?.error).toMatch(/origin\/main/)
  })

  it('refuses to run at all while the project has unsaved changes', async () => {
    useStore.setState({ dirty: true })
    let called = false
    beginPullResult = { kind: 'up-to-date' } // would flip `called` if reached
    const originalBeginPull = fakeGit.beginPull
    fakeGit.beginPull = async (...args) => {
      called = true
      return originalBeginPull(...args)
    }
    await useGitStore.getState().runPull()
    fakeGit.beginPull = originalBeginPull
    expect(called).toBe(false)
    expect(useGitStore.getState().panel?.error).toMatch(/save the project/i)
  })
})

// [utest->req~git-540~1]
// [utest->req~git-550~1]
// [utest->req~git-560~1]
describe('merge dry run and undo', () => {
  // [utest->req~git-140~1]
  const preview: MergePreview = {
    kind: 'preview',
    ref: 'origin/main',
    fastForward: false,
    files: ['review.json', 'annotations/a/consolidated.json'],
    papers: ['a'],
    conflicts: ['review.json'],
    conflictsElsewhere: [],
  }

  it('shows the summary and pulls only after the user accepts', async () => {
    previewResult = preview
    beginPullResult = { kind: 'fast-forwarded' }
    const summaries: string[] = []
    await useGitStore.getState().runPull((s) => {
      summaries.push(s)
      return true
    })
    expect(previewCalls).toEqual([null])
    expect(summaries[0]).toMatch(/Papers with changes: a\./)
    expect(summaries[0]).toMatch(/Git expects conflicts in review\.json/)
    expect(openedPaths).toEqual(['/repo/review.json'])
  })

  it('a cancelled summary starts no merge', async () => {
    previewResult = preview
    await useGitStore.getState().runMergeBranch('feature', () => false)
    expect(previewCalls).toEqual(['feature'])
    expect(beginMergeCalls).toEqual([])
    expect(useGitStore.getState().panel?.phase).toBe('idle')
  })

  it('a refused dry run is reported without asking', async () => {
    previewResult = { kind: 'error', message: 'HEAD is not on a branch (detached HEAD).' }
    let asked = false
    await useGitStore.getState().runMergeBranch('feature', () => (asked = true))
    expect(asked).toBe(false)
    expect(beginMergeCalls).toEqual([])
    expect(useGitStore.getState().panel?.error).toMatch(/detached HEAD/)
  })

  it('a dirty tree points at the stash flow', async () => {
    previewResult = { kind: 'dirty', paths: ['pdfs/a.pdf'] }
    await useGitStore.getState().runPull(() => true)
    expect(useGitStore.getState().panel?.error).toMatch(/Stash my changes/)
  })

  it('undo reloads the project on success and shows the reason on refusal', async () => {
    await useGitStore.getState().runUndoMerge()
    expect(undoCalls).toBe(1)
    expect(useGitStore.getState().panel?.notice).toMatch(/Undid the last merge/)

    undoResult = { ok: false, code: null, stdout: '', stderr: 'The branch changed after the last merge or pull.' }
    await useGitStore.getState().runUndoMerge()
    expect(useGitStore.getState().panel?.error).toMatch(/branch changed/)
  })

  it('undo refuses while the project has unsaved changes', async () => {
    useStore.setState({ dirty: true })
    await useGitStore.getState().runUndoMerge()
    expect(undoCalls).toBe(0)
    expect(useGitStore.getState().panel?.error).toMatch(/save the project/i)
  })
})

/**
 * `refreshFieldReview`'s branches — whether the open project's own file ends
 * up reviewed field by field, or falls back to the plain file-level
 * checkbox `panel.selected` already handles for every other changed file.
 */
describe('refreshFieldReview (via refreshStatus)', () => {
  it('the project file is untracked (no HEAD revision) — fieldReview stays null', async () => {
    statusChanges = [{ path: 'review.json', code: '??', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    expect(useGitStore.getState().panel?.fieldReview).toBeNull()
  })

  // [utest->req~git-150~1]
  it('a revision fails to read — fieldReview stays null, no error surfaced', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = null
    workingContentResult = paperMetaText('New Title')
    await useGitStore.getState().refreshStatus()
    expect(useGitStore.getState().panel?.fieldReview).toBeNull()
    expect(useGitStore.getState().panel?.error).toBeNull()
  })

  it('an unparseable revision — fieldReview stays null, no error surfaced', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Old Title')
    workingContentResult = 'not valid json at all'
    await useGitStore.getState().refreshStatus()
    expect(useGitStore.getState().panel?.fieldReview).toBeNull()
    expect(useGitStore.getState().panel?.error).toBeNull()
  })

  it('a structural difference — fieldReview stays null, falls back to the file checkbox', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = projectTextWithSchema(SCHEMA)
    workingContentResult = projectTextWithSchema([...SCHEMA, { name: 'Extra X', type: 'string' }])
    await useGitStore.getState().refreshStatus()
    expect(useGitStore.getState().panel?.fieldReview).toBeNull()
  })

  it('both revisions parse identically — fieldReview stays null', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Same Title')
    workingContentResult = paperMetaText('Same Title')
    await useGitStore.getState().refreshStatus()
    expect(useGitStore.getState().panel?.fieldReview).toBeNull()
  })

  it('a genuine field-level change is detected, defaults to "use", and clears the file checkbox', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Old Title')
    workingContentResult = paperMetaText('New Title')
    await useGitStore.getState().refreshStatus()
    const review = useGitStore.getState().panel?.fieldReview
    expect(review).toBeTruthy()
    expect(review?.changes.fields).toHaveLength(1)
    const fc = review!.changes.fields[0]
    expect(fc.canonical).toBe('title')
    expect(fc.headValue).toBe('Old Title')
    expect(fc.workingValue).toBe('New Title')
    // Absent from `decisions` means 'use' — no entry is written until the
    // reviewer actually touches the row.
    expect(review?.decisions[fc.id]).toBeUndefined()
    expect(useGitStore.getState().panel?.selected['review.json']).toBeUndefined()
  })

  it('a decision survives a refresh that leaves the same field changed', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Old Title')
    workingContentResult = paperMetaText('New Title')
    await useGitStore.getState().refreshStatus()
    const id = useGitStore.getState().panel!.fieldReview!.changes.fields[0].id
    useGitStore.getState().setFieldDisposition(id, 'ignore')

    await useGitStore.getState().refreshStatus()
    expect(useGitStore.getState().panel?.fieldReview?.decisions[id]).toBe('ignore')
  })

  it('a decision for a field no longer changed is dropped on refresh', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Old Title')
    workingContentResult = paperMetaText('New Title')
    await useGitStore.getState().refreshStatus()
    // [utest->req~git-200~1]
    const id = useGitStore.getState().panel!.fieldReview!.changes.fields[0].id
    useGitStore.getState().setFieldDisposition(id, 'discard')

    // The working copy now matches HEAD again — the field is no longer changed.
    workingContentResult = paperMetaText('Old Title')
    await useGitStore.getState().refreshStatus()
    expect(useGitStore.getState().panel?.fieldReview).toBeNull()
  })
})

describe('setFieldDisposition / setAllFieldDispositions', () => {
  beforeEach(async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Old Title')
    workingContentResult = paperMetaText('New Title')
    await useGitStore.getState().refreshStatus()
  })

  it('setFieldDisposition sets one row without touching others', () => {
    const id = conflictId('a', { kind: 'paper' }, 'title')
    useGitStore.getState().setFieldDisposition(id, 'discard')
    expect(useGitStore.getState().panel?.fieldReview?.decisions[id]).toBe('discard')
  })

  it('setAllFieldDispositions sets every field and paper row at once', () => {
    useGitStore.getState().setAllFieldDispositions('ignore')
    // [utest->req~git-180~1]
    const review = useGitStore.getState().panel!.fieldReview!
    for (const f of review.changes.fields) expect(review.decisions[f.id]).toBe('ignore')
    for (const p of review.changes.papers) expect(review.decisions[p.id]).toBe('ignore')
  })
})

describe('runCommit — field review (commitPartial)', () => {
  beforeEach(async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Old Title')
    workingContentResult = paperMetaText('New Title')
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().setCommitMessage('Update title')
  })

  it('composes committed/working content and calls commitPartial, not the whole-file commit', async () => {
    await useGitStore.getState().runCommit()
    expect(commitCalls).toHaveLength(0)
    expect(commitPartialCalls).toHaveLength(1)
    const call = commitPartialCalls[0]
    expect(call.root).toBe('/repo')
    expect(call.relPath).toBe('review.json')
    expect(call.message).toBe('Update title')
    const committed = JSON.parse(call.committed.metaText) as { papers: { title: string }[] }
    // The default disposition is 'use', so the committed content picks up
    // the working tree's new title.
    expect(committed.papers[0].title).toBe('New Title')
  })

  it('reloads the open project on success, since a "discard" may have rewritten the working file', async () => {
    await useGitStore.getState().runCommit()
    expect(openedPaths).toEqual(['/repo/review.json'])
    expect(useGitStore.getState().panel?.notice).toBe('Committed.')
  })

  it('a failed commitPartial surfaces the error and does not reload', async () => {
    commitPartialResult = { ok: false, code: 1, stdout: '', stderr: 'commit failed' }
    await useGitStore.getState().runCommit()
    expect(openedPaths).toEqual([])
    expect(useGitStore.getState().panel?.error).toMatch(/commit failed/)
    expect(useGitStore.getState().panel?.phase).toBe('idle')
  })

  it('resyncs the project data without resetting the reviewer\'s view', async () => {
    // Simulate a reviewer mid-session: a paper selected, a non-default
    // filter, and the schema-info dialog dismissed. A field-level commit
    // must refresh `project` from disk (the mocked `openRecent` above always
    // returns Study Type: 'reloaded') without touching any of this — that's
    // the whole point of `resyncProjectFromDisk` over `loadFromText`/
    // `reloadOpenProject`, which would reset all three.
    useStore.setState({ currentPaperId: 'a', screeningFilter: 'included', schemaInfoOpen: false })
    await useGitStore.getState().runCommit()
    expect(useStore.getState().project?.papers[0].annotations['Study Type']?.[0]?.value).toBe('reloaded')
    expect(useStore.getState().currentPaperId).toBe('a')
    expect(useStore.getState().screeningFilter).toBe('included')
    expect(useStore.getState().schemaInfoOpen).toBe(false)
  })

  it('a "discard" decision writes HEAD\'s value back into the working-tree output', async () => {
    const id = conflictId('a', { kind: 'paper' }, 'title')
    useGitStore.getState().setFieldDisposition(id, 'discard')
    await useGitStore.getState().runCommit()
    const call = commitPartialCalls[0]
    const committed = JSON.parse(call.committed.metaText) as { papers: { title: string }[] }
    const workingOut = JSON.parse(call.working.metaText) as { papers: { title: string }[] }
    // Discarded: the commit still keeps HEAD's value, and the working file is
    // rewritten to match it too — the local edit is erased.
    expect(committed.papers[0].title).toBe('Old Title')
    expect(workingOut.papers[0].title).toBe('Old Title')
  })

  // Bug 1, the most severe of the four: `refreshFieldReview` snapshots
  // `working` once and nothing re-reads it before `composeContents` writes
  // over the *entire* project. The routine way the file changes underneath
  // it: the dirty banner's own "Save project" button writes to disk without
  // refreshing this panel (`App.tsx`'s refresh effect doesn't key on a
  // save). This is the regression test for the guard that closes that hole.
  it('the working file changed on disk since the review was loaded — refuses to write, refreshes the review instead', async () => {
    // Simulates exactly that: Save (or an unattended autosave) wrote a
    // *different* title to disk after `refreshFieldReview` captured 'New
    // Title' into `review.working`.
    workingContentResult = paperMetaText('Newer Title')

    await useGitStore.getState().runCommit()

    expect(commitPartialCalls).toHaveLength(0)
    expect(commitCalls).toHaveLength(0)
    expect(openedPaths).toEqual([]) // no resync either — nothing was written
    expect(useGitStore.getState().panel?.error).toMatch(/changed on disk/i)
    expect(useGitStore.getState().panel?.phase).toBe('idle')
    // The review has been reloaded against the current file, so the
    // reviewer sees the real working value, not the stale one they were
    // about to commit over.
    const fc = useGitStore.getState().panel?.fieldReview?.changes.fields[0]
    expect(fc?.workingValue).toBe('Newer Title')
  })
})

describe('Amend', () => {
  it('setAmend(true) prefills an empty message with lastCommitMessage', async () => {
    lastCommitMessageResult = 'Previous commit subject'
    await useGitStore.getState().setAmend(true)
    expect(useGitStore.getState().panel?.amend).toBe(true)
    expect(useGitStore.getState().panel?.message).toBe('Previous commit subject')
  })

  it('setAmend(true) never overwrites a message the reviewer already typed', async () => {
    useGitStore.getState().setCommitMessage('My own message')
    lastCommitMessageResult = 'Previous commit subject'
    await useGitStore.getState().setAmend(true)
    expect(useGitStore.getState().panel?.message).toBe('My own message')
  })

  it('setAmend(false) just clears the flag, no fetch', async () => {
    await useGitStore.getState().setAmend(true)
    await useGitStore.getState().setAmend(false)
    expect(useGitStore.getState().panel?.amend).toBe(false)
    expect(useGitStore.getState().panel?.message).toBe('')
  })

  it('runCommit passes amend through to the whole-file commit call', async () => {
    statusChanges = [{ path: 'notes.txt', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().toggleSelected('notes.txt')
    useGitStore.getState().setCommitMessage('Fixed message')
    await useGitStore.getState().setAmend(true)
    await useGitStore.getState().runCommit()
    expect(commitCalls).toHaveLength(1)
    expect(commitCalls[0].amend).toBe(true)
    // Amend mode is cleared after a successful commit, same as the message.
    expect(useGitStore.getState().panel?.amend).toBe(false)
    expect(useGitStore.getState().panel?.notice).toBe('Amended.')
  })

  // [utest->req~git-310~1]
  it('runCommit passes amend through to commitPartial when a field review is active', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Old Title')
    workingContentResult = paperMetaText('New Title')
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().setCommitMessage('Fixed message')
    await useGitStore.getState().setAmend(true)
    await useGitStore.getState().runCommit()
    expect(commitPartialCalls).toHaveLength(1)
    expect(commitPartialCalls[0].amend).toBe(true)
  })
})

describe('runDiscard — field review (writeWorking)', () => {
  beforeEach(async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    headContentResult = paperMetaText('Old Title')
    workingContentResult = paperMetaText('New Title')
    await useGitStore.getState().refreshStatus()
  })

  it('composes workingOut and writes it via writeWorking, without committing', async () => {
    const id = conflictId('a', { kind: 'paper' }, 'title')
    useGitStore.getState().setFieldDisposition(id, 'discard')
    await useGitStore.getState().runDiscard()

    expect(commitCalls).toHaveLength(0)
    expect(commitPartialCalls).toHaveLength(0)
    expect(writeWorkingCalls).toHaveLength(1)
    const call = writeWorkingCalls[0]
    expect(call.root).toBe('/repo')
    expect(call.relPath).toBe('review.json')
    const written = JSON.parse(call.working.metaText) as { papers: { title: string }[] }
    // Discarded: the working file is rewritten back to HEAD's value.
    expect(written.papers[0].title).toBe('Old Title')
  })

  it('reloads the open project on success', async () => {
    const id = conflictId('a', { kind: 'paper' }, 'title')
    useGitStore.getState().setFieldDisposition(id, 'discard')
    await useGitStore.getState().runDiscard()

    expect(openedPaths).toEqual(['/repo/review.json'])
    expect(useGitStore.getState().panel?.notice).toBe('Reverted the discarded changes. Nothing was committed.')
  })

  it('a failed writeWorking surfaces the error and does not reload', async () => {
    writeWorkingResult = { ok: false, code: null, stdout: '', stderr: 'disk full' }
    const id = conflictId('a', { kind: 'paper' }, 'title')
    useGitStore.getState().setFieldDisposition(id, 'discard')
    await useGitStore.getState().runDiscard()

    expect(openedPaths).toEqual([])
    expect(useGitStore.getState().panel?.error).toMatch(/disk full/)
    expect(useGitStore.getState().panel?.phase).toBe('idle')
  })

  it('a partial discard reverts only the marked rows, leaving the rest at the working value', async () => {
    headContentResult = twoChangeText('Old Title', 'A')
    workingContentResult = twoChangeText('New Title', 'B')
    await useGitStore.getState().refreshStatus()

    const review = useGitStore.getState().panel!.fieldReview!
    const titleField = review.changes.fields.find((f) => f.canonical === 'title')!
    // Only the title row is marked discard; the Study Type row is left at
    // its default 'use'.
    useGitStore.getState().setFieldDisposition(titleField.id, 'discard')
    await useGitStore.getState().runDiscard()

    const call = writeWorkingCalls[0]
    const meta = JSON.parse(call.working.metaText) as { papers: { title: string }[] }
    // [utest->req~git-340~1]
    const annotations = fileContent(call.working, 'a/consolidated.json') as {
      annotations: { 'Study Type': { value: string }[] }
    }
    expect(meta.papers[0].title).toBe('Old Title') // reverted
    expect(annotations.annotations['Study Type'][0].value).toBe('B') // kept
  })

  it('is a no-op when nothing is marked discard', async () => {
    await useGitStore.getState().runDiscard()

    expect(writeWorkingCalls).toHaveLength(0)
    expect(openedPaths).toEqual([])
    expect(useGitStore.getState().panel?.notice).toBeNull()
  })

  // Bug 1's other half: `runDiscard` composes from the same stale
  // `review.working` snapshot `runCommit` does, and writes it via
  // `writeWorking` instead of `commitPartial` — the same hole, the same fix.
  it('the working file changed on disk since the review was loaded — refuses to write, refreshes the review instead', async () => {
    const id = conflictId('a', { kind: 'paper' }, 'title')
    useGitStore.getState().setFieldDisposition(id, 'discard')
    workingContentResult = paperMetaText('Newer Title')

    await useGitStore.getState().runDiscard()

    expect(writeWorkingCalls).toHaveLength(0)
    expect(openedPaths).toEqual([])
    expect(useGitStore.getState().panel?.error).toMatch(/changed on disk/i)
    expect(useGitStore.getState().panel?.phase).toBe('idle')
    const fc = useGitStore.getState().panel?.fieldReview?.changes.fields[0]
    expect(fc?.workingValue).toBe('Newer Title')
  })
})

describe('takeAll — scoped bulk resolution', () => {
  // Mirrors the hazard GitMergeDialog guards against: "Use all mine" must
  // not resolve a conflict in a *different* reviewer's own tree just because
  // it was passed a scope that excludes it.
  // [utest->req~git-350~1]
  const mine: FieldConflict = {
    id: conflictId('a', { kind: 'review', reviewer: '1' }, 'Study Type'),
    paperId: 'a',
    paperTitle: 'Paper A',
    tree: { kind: 'review', reviewer: '1' },
    canonical: 'Study Type',
    label: 'Study Type',
    type: 'string',
    base: 'A',
    ours: 'mine',
    theirs: 'remote-mine',
  }
  const theirsOwn: FieldConflict = {
    id: conflictId('a', { kind: 'review', reviewer: '2' }, 'Study Type'),
    paperId: 'a',
    paperTitle: 'Paper A',
    tree: { kind: 'review', reviewer: '2' },
    canonical: 'Study Type',
    label: 'Study Type',
    type: 'string',
    base: 'A',
    ours: 'local-copy-of-2',
    theirs: 'remote-copy-of-2',
  }

  beforeEach(() => {
    useGitStore.setState((s) => ({
      panel: {
        ...s.panel!,
        merge: {
          source: { kind: 'pull' },
          ref: 'origin/main',
          merged: useStore.getState().project!,
          conflicts: [mine, theirsOwn],
          resolutions: {},
          decided: {},
          notes: [],
        },
      },
    }))
  })

  it('with no scope, resolves every conflict (the original behavior)', () => {
    useGitStore.getState().takeAll('ours')
    const merge = useGitStore.getState().panel!.merge!
    expect(merge.resolutions[mine.id]).toBe('mine')
    expect(merge.resolutions[theirsOwn.id]).toBe('local-copy-of-2')
    expect(merge.decided[theirsOwn.id]).toBe(true)
  })

  it('with a scope, leaves excluded conflicts untouched and undecided', () => {
    useGitStore.getState().takeAll('ours', [mine.id])
    const merge = useGitStore.getState().panel!.merge!
    expect(merge.resolutions[mine.id]).toBe('mine')
    expect(merge.decided[mine.id]).toBe(true)
    expect(merge.resolutions[theirsOwn.id]).toBeUndefined()
    expect(merge.decided[theirsOwn.id]).toBeUndefined()
  })
})

describe('requestSwitchBranch / resolveBranchSwitchPrompt', () => {
  it('switches straight away when nothing is uncommitted — no prompt', async () => {
    statusChanges = []
    await useGitStore.getState().refreshStatus()

    useGitStore.getState().requestSwitchBranch('feature')
    // requestSwitchBranch fires the checkout as a floating promise — give it
    // a tick to land before asserting.
    await Promise.resolve()
    await Promise.resolve()

    expect(useGitStore.getState().panel?.branchSwitchPrompt).toBeNull()
    expect(checkoutCalls).toEqual([{ root: '/repo', branch: 'feature' }])
  })

  it('is a no-op for the branch already checked out', () => {
    useGitStore.getState().requestSwitchBranch('main')
    expect(checkoutCalls).toEqual([])
    expect(useGitStore.getState().panel?.branchSwitchPrompt).toBeNull()
  })

  it('refuses to switch when in-memory annotations are unsaved, even on a clean git status', async () => {
    statusChanges = []
    await useGitStore.getState().refreshStatus()
    useStore.setState({ dirty: true })

    useGitStore.getState().requestSwitchBranch('feature')
    await Promise.resolve()
    await Promise.resolve()

    expect(checkoutCalls).toEqual([])
    expect(useGitStore.getState().panel?.branchSwitchPrompt).toBeNull()
    expect(useGitStore.getState().panel?.error).toMatch(/save the project/i)
  })

  it('opens the three-way prompt when the project has uncommitted changes', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()

    useGitStore.getState().requestSwitchBranch('feature')
    expect(useGitStore.getState().panel?.branchSwitchPrompt).toEqual({ branch: 'feature' })
    expect(checkoutCalls).toEqual([])
  })

  it('"cancel" and "commitFirst" both just close the prompt — nothing is touched', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().requestSwitchBranch('feature')

    await useGitStore.getState().resolveBranchSwitchPrompt('cancel')
    expect(useGitStore.getState().panel?.branchSwitchPrompt).toBeNull()
    expect(checkoutCalls).toEqual([])
    expect(checkoutCalls.length + branchSwitchFinishCalls.length).toBe(0)

    useGitStore.getState().requestSwitchBranch('feature')
    await useGitStore.getState().resolveBranchSwitchPrompt('commitFirst')
    expect(useGitStore.getState().panel?.branchSwitchPrompt).toBeNull()
    expect(checkoutCalls).toEqual([])
    expect(branchSwitchFinishCalls).toEqual([])
  })

  // [utest->req~git-330~1]
  it('"carryOver" refuses when something outside the project is also dirty', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().requestSwitchBranch('feature')

    beginBranchSwitchResult = { kind: 'other-files-dirty', paths: ['README.md'] }
    await useGitStore.getState().resolveBranchSwitchPrompt('carryOver')

    expect(useGitStore.getState().panel?.error).toMatch(/README\.md/)
    expect(branchSwitchFinishCalls).toEqual([])
  })

  it('"carryOver" with no conflicts: finishes automatically', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().requestSwitchBranch('feature')

    beginBranchSwitchResult = {
      kind: 'merge',
      sourceBranch: 'main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText(null), // unchanged on theirs' side — no conflict
    }
    await useGitStore.getState().resolveBranchSwitchPrompt('carryOver')

    expect(branchSwitchFinishCalls).toHaveLength(1)
    const written = fileContent(branchSwitchFinishCalls[0].resolved, 'a/consolidated.json') as {
      annotations: Record<string, { value: unknown }[]>
    }
    expect(written.annotations['Study Type'][0].value).toBe('mine')
    expect(useGitStore.getState().panel?.notice).toMatch(/feature/)
    expect(useGitStore.getState().panel?.merge).toBeNull()
  })

  it('"carryOver" with a real conflict opens the resolution dialog, tagged as a branch-switch', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().requestSwitchBranch('feature')

    beginBranchSwitchResult = {
      kind: 'merge',
      sourceBranch: 'main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText('theirs'),
    }
    await useGitStore.getState().resolveBranchSwitchPrompt('carryOver')

    const merge = useGitStore.getState().panel?.merge
    expect(merge).not.toBeNull()
    expect(merge?.source).toEqual({ kind: 'branch-switch', sourceBranch: 'main' })
    expect(merge?.ref).toBe('feature')
    expect(merge?.conflicts).toHaveLength(1)
    expect(branchSwitchFinishCalls).toEqual([])
  })

  it('cancelling a branch-switch merge calls abortBranchSwitch with the source branch, not abortPull', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().requestSwitchBranch('feature')
    beginBranchSwitchResult = {
      kind: 'merge',
      sourceBranch: 'main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText('theirs'),
    }
    await useGitStore.getState().resolveBranchSwitchPrompt('carryOver')

    await useGitStore.getState().cancelMerge()

    expect(branchSwitchAbortCalls).toEqual([{ root: '/repo', sourceBranch: 'main' }])
    expect(abortCalls).toBe(0) // the pull-specific abort, untouched
    expect(useGitStore.getState().panel?.merge).toBeNull()
  })

  // [utest->req~git-230~1]
  it('finishing a branch-switch merge calls finishBranchSwitch, not finishPull', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().requestSwitchBranch('feature')
    beginBranchSwitchResult = {
      kind: 'merge',
      sourceBranch: 'main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText('theirs'),
    }
    await useGitStore.getState().resolveBranchSwitchPrompt('carryOver')

    useGitStore.getState().takeAll('ours')
    await useGitStore.getState().finishMerge()

    expect(branchSwitchFinishCalls).toHaveLength(1)
    expect(finishCalls).toEqual([]) // the pull-specific finish, untouched
  })
})

describe('runMergeBranch', () => {
  it('refuses while the project has unsaved annotations — nothing reaches git', async () => {
    useStore.setState({ dirty: true })
    await useGitStore.getState().runMergeBranch('feature')
    expect(useGitStore.getState().panel?.error).toMatch(/save the project first/i)
    expect(beginMergeCalls).toEqual([])
  })

  it('is a no-op for the branch already checked out', async () => {
    await useGitStore.getState().runMergeBranch('main')
    expect(beginMergeCalls).toEqual([])
  })

  it('passes the chosen ref through, remote-tracking ones included', async () => {
    await useGitStore.getState().runMergeBranch('origin/feature')
    expect(beginMergeCalls).toEqual(['origin/feature'])
    expect(useGitStore.getState().panel?.notice).toMatch(/up to date/i)
  })

  it('fast-forward: the open project is re-opened, and the notice names the branch', async () => {
    beginMergeResult = { kind: 'fast-forwarded' }
    await useGitStore.getState().runMergeBranch('feature')
    expect(openedPaths).toEqual(['/repo/review.json'])
    expect(useGitStore.getState().panel?.notice).toMatch(/feature/)
  })

  it('a conflict-free merge commits on its own via finishPull', async () => {
    beginMergeResult = {
      kind: 'merge',
      ref: 'feature',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText(null), // unchanged on theirs' side — no conflict
    }
    await useGitStore.getState().runMergeBranch('feature')

    expect(finishCalls).toHaveLength(1)
    expect(branchSwitchFinishCalls).toEqual([]) // not the branch-switch path
    expect(useGitStore.getState().panel?.merge).toBeNull()
    expect(useGitStore.getState().panel?.notice).toMatch(/merged feature into main/i)
  })

  it('a real conflict opens the resolution dialog, tagged as a merge-branch', async () => {
    beginMergeResult = {
      kind: 'merge',
      ref: 'feature',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText('theirs'),
    }
    await useGitStore.getState().runMergeBranch('feature')

    const merge = useGitStore.getState().panel?.merge
    expect(merge?.source).toEqual({ kind: 'merge-branch' })
    expect(merge?.ref).toBe('feature')
    expect(merge?.conflicts).toHaveLength(1)
    expect(finishCalls).toEqual([])
  })

  it('finishing and cancelling use the pull operations, not the branch-switch ones', async () => {
    beginMergeResult = {
      kind: 'merge',
      ref: 'feature',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: projectText('theirs'),
    }
    await useGitStore.getState().runMergeBranch('feature')
    await useGitStore.getState().cancelMerge()
    expect(abortCalls).toBe(1)
    expect(branchSwitchAbortCalls).toEqual([])

    await useGitStore.getState().runMergeBranch('feature')
    useGitStore.getState().takeAll('ours')
    await useGitStore.getState().finishMerge()
    expect(finishCalls).toHaveLength(1)
    expect(branchSwitchFinishCalls).toEqual([])
  })

  it('conflict-elsewhere is reported without opening the dialog', async () => {
    beginMergeResult = { kind: 'conflict-elsewhere', paths: ['pdfs/a.pdf'] }
    await useGitStore.getState().runMergeBranch('feature')
    expect(useGitStore.getState().panel?.error).toMatch(/pdfs\/a\.pdf/)
    expect(useGitStore.getState().panel?.merge).toBeNull()
  })
})

describe('Merge branch prompt', () => {
  beforeEach(() => {
    useGitStore.setState({
      branches: [
        { name: 'main', current: true, remote: false },
        { name: 'feature', current: false, remote: false },
        { name: 'origin/feature', current: false, remote: true },
      ],
    })
  })

  it('opens defaulted to the first mergeable branch, not the checked-out one', () => {
    useGitStore.getState().openMergeBranchPrompt()
    expect(useGitStore.getState().panel?.mergeBranchPrompt).toEqual({ branch: 'feature' })
  })

  // [utest->req~git-360~1]
  it('does nothing when there is no other branch to merge', () => {
    useGitStore.setState({ branches: [{ name: 'main', current: true, remote: false }] })
    useGitStore.getState().openMergeBranchPrompt()
    expect(useGitStore.getState().panel?.mergeBranchPrompt).toBeNull()
  })

  it('setMergeBranchPromptBranch / closeMergeBranchPrompt', () => {
    useGitStore.getState().openMergeBranchPrompt()
    useGitStore.getState().setMergeBranchPromptBranch('origin/feature')
    expect(useGitStore.getState().panel?.mergeBranchPrompt).toEqual({ branch: 'origin/feature' })

    useGitStore.getState().closeMergeBranchPrompt()
    expect(useGitStore.getState().panel?.mergeBranchPrompt).toBeNull()
  })

  it('confirming runs runMergeBranch against the picked branch and closes the dialog', async () => {
    useGitStore.getState().openMergeBranchPrompt()
    useGitStore.getState().setMergeBranchPromptBranch('origin/feature')

    await useGitStore.getState().confirmMergeBranchPrompt()

    expect(beginMergeCalls).toEqual(['origin/feature'])
    expect(useGitStore.getState().panel?.mergeBranchPrompt).toBeNull()
  })

  it('confirming with no prompt open is a no-op', async () => {
    await useGitStore.getState().confirmMergeBranchPrompt()
    expect(beginMergeCalls).toEqual([])
  })
})

describe('New branch', () => {
  it('openNewBranchPrompt / setNewBranchName / closeNewBranchPrompt', () => {
    useGitStore.getState().openNewBranchPrompt()
    expect(useGitStore.getState().panel?.newBranchPrompt).toEqual({ name: '', error: null })

    useGitStore.getState().setNewBranchName('feature/x')
    expect(useGitStore.getState().panel?.newBranchPrompt?.name).toBe('feature/x')

    useGitStore.getState().closeNewBranchPrompt()
    expect(useGitStore.getState().panel?.newBranchPrompt).toBeNull()
  })

  it('refuses an empty name without calling git', async () => {
    useGitStore.getState().openNewBranchPrompt()
    await useGitStore.getState().createAndSwitchBranch()
    expect(createBranchCalls).toEqual([])
    expect(useGitStore.getState().panel?.newBranchPrompt?.error).toMatch(/name/i)
  })

  it("git's own rejection (e.g. a name already taken) surfaces and leaves the dialog open", async () => {
    createBranchResult = { ok: false, code: 128, stdout: '', stderr: "fatal: a branch named 'x' already exists" }
    useGitStore.getState().openNewBranchPrompt()
    useGitStore.getState().setNewBranchName('x')
    await useGitStore.getState().createAndSwitchBranch()

    expect(useGitStore.getState().panel?.newBranchPrompt).not.toBeNull()
    expect(useGitStore.getState().panel?.newBranchPrompt?.error).toMatch(/already exists/)
  })

  it('creates the branch, closes the dialog, and switches to it — clean checkout, nothing dirty', async () => {
    statusChanges = []
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().openNewBranchPrompt()
    useGitStore.getState().setNewBranchName('feature/y')

    await useGitStore.getState().createAndSwitchBranch()
    await Promise.resolve()
    await Promise.resolve()

    expect(createBranchCalls).toEqual([{ root: '/repo', name: 'feature/y' }])
    expect(useGitStore.getState().panel?.newBranchPrompt).toBeNull()
    expect(checkoutCalls).toEqual([{ root: '/repo', branch: 'feature/y' }])
  })

  it('creating with uncommitted changes hands off to the ordinary three-way prompt', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().openNewBranchPrompt()
    useGitStore.getState().setNewBranchName('feature/z')

    await useGitStore.getState().createAndSwitchBranch()

    expect(createBranchCalls).toEqual([{ root: '/repo', name: 'feature/z' }])
    expect(useGitStore.getState().panel?.newBranchPrompt).toBeNull()
    expect(useGitStore.getState().panel?.branchSwitchPrompt).toEqual({ branch: 'feature/z' })
  })
})

describe('Delete branch prompt', () => {
  beforeEach(() => {
    useGitStore.setState({
      branches: [
        { name: 'main', current: true, remote: false },
        { name: 'feature', current: false, remote: false },
        { name: 'origin/feature', current: false, remote: true },
      ],
    })
  })

  it('opens defaulted to a non-current local branch, never a remote one', () => {
    useGitStore.getState().openDeleteBranchPrompt()
    expect(useGitStore.getState().panel?.deleteBranchPrompt).toEqual({ branch: 'feature' })
  })

  it('does nothing when there is no other local branch', () => {
    useGitStore.setState({ branches: [{ name: 'main', current: true, remote: false }] })
    useGitStore.getState().openDeleteBranchPrompt()
    expect(useGitStore.getState().panel?.deleteBranchPrompt).toBeNull()
  })

  it('setDeleteBranchPromptBranch / closeDeleteBranchPrompt', () => {
    useGitStore.getState().openDeleteBranchPrompt()
    useGitStore.getState().setDeleteBranchPromptBranch('other')
    expect(useGitStore.getState().panel?.deleteBranchPrompt).toEqual({ branch: 'other' })

    useGitStore.getState().closeDeleteBranchPrompt()
    expect(useGitStore.getState().panel?.deleteBranchPrompt).toBeNull()
  })

  it('confirming deletes the branch, closes the dialog, refreshes the list, and shows a notice', async () => {
    useGitStore.getState().openDeleteBranchPrompt()
    await useGitStore.getState().confirmDeleteBranchPrompt()

    expect(deleteBranchCalls).toEqual([{ root: '/repo', branch: 'feature' }])
    expect(useGitStore.getState().panel?.deleteBranchPrompt).toBeNull()
    expect(useGitStore.getState().panel?.notice).toMatch(/deleted feature/i)
  })

  it("git's refusal (not fully merged) surfaces as panel.error, not thrown", async () => {
    deleteBranchResult = { ok: false, code: 1, stdout: '', stderr: "error: branch 'feature' is not fully merged" }
    useGitStore.getState().openDeleteBranchPrompt()
    await useGitStore.getState().confirmDeleteBranchPrompt()

    expect(useGitStore.getState().panel?.error).toMatch(/not fully merged/)
    expect(useGitStore.getState().panel?.deleteBranchPrompt).toBeNull()
  })

  it('confirming with no prompt open is a no-op', async () => {
    await useGitStore.getState().confirmDeleteBranchPrompt()
    expect(deleteBranchCalls).toEqual([])
  })
})

describe('Commit history', () => {
  it('openHistory fetches and populates the commit list', async () => {
    logBeginResult = {
      commits: [{ hash: 'abc123', date: '2024-01-01T00:00:00Z', subject: 'Answer paper A' }],
      truncated: false,
      error: null,
    }
    await useGitStore.getState().openHistory()

    expect(useGitStore.getState().panel?.history?.commits).toEqual(logBeginResult.commits)
    expect(useGitStore.getState().panel?.history?.truncated).toBe(false)
  })

  it('closeHistory clears the panel', async () => {
    await useGitStore.getState().openHistory()
    useGitStore.getState().closeHistory()
    expect(useGitStore.getState().panel?.history).toBeNull()
  })

  it('loadCommitDiff is a no-op when already fetched or in flight', async () => {
    await useGitStore.getState().openHistory()
    const first = useGitStore.getState().loadCommitDiff('abc123')
    // A second call while the first is still in flight ('loading') must not
    // issue a second IPC call — this is what keeps the diff lazy and once-only.
    void useGitStore.getState().loadCommitDiff('abc123')
    await first
    await useGitStore.getState().loadCommitDiff('abc123')

    expect(logDiffCalls).toEqual(['abc123'])
  })

  it('an initial commit (no parent) resolves to kind "initial"', async () => {
    logDiffResult = { kind: 'initial' }
    await useGitStore.getState().openHistory()
    await useGitStore.getState().loadCommitDiff('abc123')

    expect(useGitStore.getState().panel?.history?.diffs['abc123']).toEqual({ kind: 'initial' })
  })

  it('an unreadable revision resolves to kind "error"', async () => {
    logDiffResult = { kind: 'error', message: 'Could not read this revision.' }
    await useGitStore.getState().openHistory()
    await useGitStore.getState().loadCommitDiff('abc123')

    expect(useGitStore.getState().panel?.history?.diffs['abc123']).toEqual({
      kind: 'error',
      message: 'Could not read this revision.',
    })
  })

  it('a genuine field change parses and diffs into kind "changes"', async () => {
    logDiffResult = { kind: 'texts', head: projectText('after'), parent: projectText('before') }
    await useGitStore.getState().openHistory()
    await useGitStore.getState().loadCommitDiff('abc123')

    const diff = useGitStore.getState().panel?.history?.diffs['abc123']
    expect(diff === 'loading' ? undefined : diff?.kind).toBe('changes')
    if (diff !== 'loading' && diff?.kind === 'changes') {
      expect(diff.changes.fields).toHaveLength(1)
      // `loadCommitDiff` calls `detectFieldChanges(parent, head)`, so
      // headValue is the older side (parent) and workingValue the newer (head).
      expect(diff.changes.fields[0].headValue).toBe('before')
      expect(diff.changes.fields[0].workingValue).toBe('after')
    }
  })

  it('a structural change (or unparsable revision) resolves to kind "structural"', async () => {
    logDiffResult = {
      kind: 'texts',
      head: projectTextWithSchema([{ name: 'Different', type: 'string' }]),
      parent: projectText('before'),
    }
    await useGitStore.getState().openHistory()
    await useGitStore.getState().loadCommitDiff('abc123')

    expect(useGitStore.getState().panel?.history?.diffs['abc123']).toEqual({ kind: 'structural' })
  })
})

describe('runDiscardFile', () => {
  it('reverts a tracked file, clears it from panel.selected, and refreshes status', async () => {
    statusChanges = [{ path: 'notes.txt', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().toggleSelected('notes.txt')

    await useGitStore.getState().runDiscardFile('notes.txt')

    expect(discardFileCalls).toEqual([{ root: '/repo', relPath: 'notes.txt', projectRelPath: 'review.json' }])
    expect(useGitStore.getState().panel?.selected['notes.txt']).toBeUndefined()
  })

  it('deletes an untracked file the same way, from the caller\'s perspective', async () => {
    statusChanges = [{ path: 'scratch.pdf', code: '??', unmerged: false }]
    await useGitStore.getState().refreshStatus()

    await useGitStore.getState().runDiscardFile('scratch.pdf')

    expect(discardFileCalls).toEqual([{ root: '/repo', relPath: 'scratch.pdf', projectRelPath: 'review.json' }])
  })

  it('a refusal (rename or conflict) surfaces as panel.error', async () => {
    discardFileResult = {
      ok: false,
      code: null,
      stdout: '',
      stderr: 'Discarding a merge conflict or a rename is not supported here — use git directly.',
    }
    await useGitStore.getState().runDiscardFile('renamed.txt')

    expect(useGitStore.getState().panel?.error).toMatch(/rename/)
  })

  // Bug 2's second layer: the project's own relPath is always passed through
  // so the main process — the real guard, not just the renderer's withheld
  // ↺ button — can refuse a discard that targets the project's own file or
  // its `annotations/` tree.
  it('passes the open project\'s own relPath through as projectRelPath', async () => {
    statusChanges = [{ path: 'exports/summary.csv', code: '??', unmerged: false }]
    await useGitStore.getState().refreshStatus()

    await useGitStore.getState().runDiscardFile('exports/summary.csv')

    expect(discardFileCalls).toEqual([
      { root: '/repo', relPath: 'exports/summary.csv', projectRelPath: 'review.json' },
    ])
  })

  // Bug 3: an untracked directory used to reach a bare `unlink()` in the main
  // process, which throws EISDIR — an uncaught rejection that left
  // `panel.phase` stuck at 'working' since nothing here awaited it inside a
  // `try`. The main process itself no longer throws for this case, but this
  // is the belt-and-suspenders match: any rejection, from any cause, must
  // still leave the panel usable.
  it('a rejecting discardFile leaves phase idle and sets panel.error, rather than wedging the panel', async () => {
    statusChanges = [{ path: 'exports/', code: '??', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    const original = fakeGit.discardFile
    fakeGit.discardFile = async () => {
      throw new Error('EISDIR: illegal operation on a directory')
    }

    await useGitStore.getState().runDiscardFile('exports/')
    fakeGit.discardFile = original

    expect(useGitStore.getState().panel?.phase).toBe('idle')
    expect(useGitStore.getState().panel?.error).toMatch(/EISDIR/)
  })
})

// [utest->req~git-350~1]
describe('a carry-over that cannot be put back is never silent', () => {
  // The original bug: when the automatic abort's stash pop failed, the panel
  // refreshed and looked clean while the reviewer's uncommitted readings sat
  // in a stash nobody was told about.
  it("appends why the changes did not come back to the abort's own error", async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().requestSwitchBranch('feature')
    beginBranchSwitchResult = {
      kind: 'merge',
      sourceBranch: 'main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: '{ not a project', // forces the automatic abort
    }
    branchSwitchAbortResult = {
      ok: false,
      code: 1,
      stdout: '',
      stderr: 'error: could not restore untracked files from stash\n\nYour uncommitted changes were not lost',
    }
    await useGitStore.getState().resolveBranchSwitchPrompt('carryOver')

    const error = useGitStore.getState().panel?.error ?? ''
    expect(branchSwitchAbortCalls).toHaveLength(1)
    expect(error).toMatch(/could not restore untracked files/)
    expect(error).toMatch(/not lost/)
  })

  it('adds nothing when the changes did come back', async () => {
    statusChanges = [{ path: 'review.json', code: ' M', unmerged: false }]
    await useGitStore.getState().refreshStatus()
    useGitStore.getState().requestSwitchBranch('feature')
    beginBranchSwitchResult = {
      kind: 'merge',
      sourceBranch: 'main',
      base: projectText(null),
      ours: projectText('mine'),
      theirs: '{ not a project',
    }
    await useGitStore.getState().resolveBranchSwitchPrompt('carryOver')
    expect(useGitStore.getState().panel?.error ?? '').not.toMatch(/stash/)
  })
})

// [utest->req~git-440~1]
describe('stashed changes', () => {
  // These tests swap single methods on the shared fake; put them back so no
  // later test inherits a stub it did not ask for.
  const original = { ...fakeGit }
  afterEach(() => {
    Object.assign(fakeGit, original)
  })

  const entry = {
    sha: 'a'.repeat(40),
    ref: 'stash@{0}',
    date: '2026-09-23T10:00:00Z',
    branch: 'main',
    message: 'sailor stash: wip',
    origin: 'sailor' as const,
  }

  it('will not stash with unsaved edits — the reload afterwards would drop them', async () => {
    let pushed = false
    fakeGit.stashPush = async () => {
      pushed = true
      return ok()
    }
    useStore.setState({ dirty: true })
    await useGitStore.getState().runStashPush('wip')
    expect(pushed).toBe(false)
    expect(useGitStore.getState().panel?.error).toMatch(/Save the project first/)
  })

  it('explains a restore that no longer fits and points at the way through', async () => {
    fakeGit.stashRestore = async () => ({ kind: 'conflict' })
    useGitStore.setState({ stashes: [entry] })
    await useGitStore.getState().runStashRestore(entry.sha)
    const error = useGitStore.getState().panel?.error ?? ''
    expect(error).toMatch(/Nothing was changed/)
    expect(error).toMatch(/Restore on a new branch/)
  })

  it('names what is in the way of a restore onto uncommitted work', async () => {
    fakeGit.stashRestore = async () => ({ kind: 'dirty', paths: ['annotations/p1/reviewer-1.json'] })
    await useGitStore.getState().runStashRestore(entry.sha)
    expect(useGitStore.getState().panel?.error).toMatch(/annotations\/p1\/reviewer-1\.json/)
  })

  // [utest->req~git-460~1]
  it('restores onto a branch that does not already exist', async () => {
    const calls: string[] = []
    fakeGit.stashBranch = async (_root, _rel, _sha, branch) => {
      calls.push(branch)
      return ok()
    }
    useGitStore.setState({
      stashes: [entry],
      branches: [{ name: 'restored-stash-2026-09-23', current: false, remote: false }],
    })
    await useGitStore.getState().runStashBranch(entry.sha)
    expect(calls).toEqual(['restored-stash-2026-09-23-2'])
    expect(useGitStore.getState().panel?.notice).toMatch(/restored-stash-2026-09-23-2/)
  })
})

// [utest->req~git-425~1]
describe('keeping the unpulled count fresh', () => {
  const original = { ...fakeGit }
  afterEach(() => {
    Object.assign(fakeGit, original)
  })

  it('fetches, then recounts from what the fetch brought in', async () => {
    const calls: string[] = []
    fakeGit.backgroundFetch = async () => {
      calls.push('fetch')
      return { fetched: true, refused: false }
    }
    fakeGit.info = async () => {
      calls.push('info')
      return { ...REPO, behind: 2 }
    }
    await useGitStore.getState().refreshUpstream()
    expect(calls).toEqual(['fetch', 'info'])
    expect(useGitStore.getState().behind).toBe(2)
  })

  it('still recounts from local refs when the repository refuses a background fetch', async () => {
    fakeGit.backgroundFetch = async () => ({ fetched: false, refused: true })
    fakeGit.info = async () => ({ ...REPO, behind: 1 })
    await useGitStore.getState().refreshUpstream()
    expect(useGitStore.getState().behind).toBe(1)
  })

  it('stays out of the way of a git operation the reviewer started', async () => {
    let fetched = false
    fakeGit.backgroundFetch = async () => {
      fetched = true
      return { fetched: true, refused: false }
    }
    useGitStore.setState((s) => {
      if (s.panel) s.panel.phase = 'working'
    })
    await useGitStore.getState().refreshUpstream()
    expect(fetched).toBe(false)
  })

  it('never runs two at once', async () => {
    let running = 0
    let peak = 0
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    fakeGit.backgroundFetch = async () => {
      running++
      peak = Math.max(peak, running)
      await gate
      running--
      return { fetched: true, refused: false }
    }
    const first = useGitStore.getState().refreshUpstream()
    const second = useGitStore.getState().refreshUpstream()
    release()
    await Promise.all([first, second])
    expect(peak).toBe(1)
  })

  it("makes the reviewer's pull wait for a background fetch rather than race it", async () => {
    const order: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    fakeGit.backgroundFetch = async () => {
      await gate
      order.push('background fetch done')
      return { fetched: true, refused: false }
    }
    const original = fakeGit.beginPull
    fakeGit.beginPull = async (...args) => {
      order.push('pull started')
      return original(...args)
    }
    const bg = useGitStore.getState().refreshUpstream()
    const pull = useGitStore.getState().runPull()
    await Promise.resolve()
    release()
    await Promise.all([bg, pull])
    expect(order.slice(0, 2)).toEqual(['background fetch done', 'pull started'])
  })

  it('refreshes when the Git panel opens', async () => {
    let fetched = false
    fakeGit.backgroundFetch = async () => {
      fetched = true
      return { fetched: true, refused: false }
    }
    await useGitStore.getState().openPanel()
    await Promise.resolve()
    expect(fetched).toBe(true)
  })

  it('does nothing without an upstream to be behind', async () => {
    let fetched = false
    fakeGit.backgroundFetch = async () => {
      fetched = true
      return { fetched: true, refused: false }
    }
    useGitStore.setState({ repo: { ...REPO, upstream: null } })
    await useGitStore.getState().refreshUpstream()
    expect(fetched).toBe(false)
  })

  it('recovers panel.phase to idle and records error when a git operation rejects', async () => {
    await useGitStore.getState().openPanel()
    fakeGit.push = async () => {
      throw new Error('network exploded')
    }
    await useGitStore.getState().runPush()
    expect(useGitStore.getState().panel?.phase).toBe('idle')
    expect(useGitStore.getState().panel?.error).toBe('network exploded')
  })
})
