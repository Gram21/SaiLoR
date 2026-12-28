// [utest->req~llm-320~1]
// [utest->req~llm-470~1]
// [utest->req~llm-630~1]
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { RecentEntry } from '../platform/recents'
import type { GitProbe, GitRepoInfo } from '../git/types'
import { createMockPlatform } from '../test/factories/platform'

const mockPlatform = createMockPlatform({ kind: 'browser' })

vi.mock('../platform', () => ({ getPlatform: () => mockPlatform }))

const { useStore } = await import('../state/store')
const { Toolbar, gitButtonState, aiButtonState } = await import('./Toolbar')
const { useGitStore } = await import('../state/gitStore')
const { useEditorStore } = await import('../state/editorStore')

const st = () => useStore.getState()

function projectJson(opts: { reviewers?: number } = {}) {
  return JSON.stringify({
    version: 1,
    config: {
      screening: { reasons: ['Wrong topic', 'Duplicate'] },
      ai: true,
      ...(opts.reviewers ? { reviewers: opts.reviewers } : {}),
    },
    papers: [{ id: 'p1', title: 'Paper One', authors: [], pdf: '', annotations: {} }],
  })
}

function annotationProjectJson(opts: { reviewers?: number; ai?: boolean } = {}) {
  return JSON.stringify({
    version: 1,
    config: {
      schema: [{ name: 'Field', type: 'string' }],
      ai: true,
      ...(opts.reviewers ? { reviewers: opts.reviewers } : {}),
      ...(opts.ai === false ? { ai: false } : {}),
    },
    papers: [{ id: 'p1', title: 'Paper One', authors: [], pdf: 'p1.pdf', annotations: {} }],
  })
}

beforeEach(() => {
  useStore.setState({
    project: null,
    saveHandle: null,
    projectName: '',
    projectTitle: '',
    dirty: false,
    busy: false,
    recents: [],
    currentReviewer: null,
  })
  useGitStore.setState({ annotationAuthors: null, repo: null, behind: null, repoSetupNotice: null })
})

describe('REQ-UI-30: seat switcher in toolbar', () => {
  it('renders no reviewer switch for a single-reviewer project', () => {
    st().loadFromText(projectJson(), null, 'test.json')
    render(<Toolbar />)
    expect(screen.queryByRole('group', { name: 'Reviewer' })).not.toBeInTheDocument()
  })

  it('renders no reviewer switch at all when no project is open', () => {
    render(<Toolbar />)
    expect(screen.queryByRole('group', { name: 'Reviewer' })).not.toBeInTheDocument()
  })

  it('shows a pill per reviewer plus Consolidation, and clicking a pill selects that reviewer', async () => {
    st().loadFromText(projectJson({ reviewers: 2 }), null, 'test.json')
    render(<Toolbar />)
    const group = screen.getByRole('group', { name: 'Reviewer' })
    expect(within(group).getByRole('button', { name: '1' })).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: '2' })).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'Consolidation' })).toBeInTheDocument()

    await userEvent.click(within(group).getByRole('button', { name: '2' }))
    expect(st().currentReviewer).toBe('2')
    expect(within(group).getByRole('button', { name: '2' })).toHaveClass('active')
    expect(within(group).getByRole('button', { name: '1' })).not.toHaveClass('active')
  })

})

// [utest->req~llm-80~1]
describe('the AI button in the toolbar', () => {
  it('is enabled for a normal, single-reviewer annotation project', () => {
    st().loadFromText(annotationProjectJson(), null, 'test.json')
    render(<Toolbar />)
    expect(screen.getByRole('button', { name: 'AI' })).not.toBeDisabled()
  })

  it('is disabled for the Consolidation seat', () => {
    st().loadFromText(annotationProjectJson({ reviewers: 2 }), null, 'test.json')
    act(() => st().selectReviewer('consolidation'))
    render(<Toolbar />)
    expect(screen.getByRole('button', { name: 'AI' })).toBeDisabled()
  })

  it('is not rendered with no project open', () => {
    render(<Toolbar />)
    expect(screen.queryByRole('button', { name: 'AI' })).not.toBeInTheDocument()
  })

  // [utest->req~llm-80~1]
  it('is not rendered when the project does not set config.ai', () => {
    st().loadFromText(JSON.stringify({ version: 1, config: { schema: [{ name: 'F', type: 'string' }] }, papers: [] }), null, 't.json')
    render(<Toolbar />)
    expect(screen.queryByRole('button', { name: 'AI' })).not.toBeInTheDocument()
  })

  // [utest->req~llm-80~1]
  it('is not rendered when the project turns AI off', () => {
    st().loadFromText(annotationProjectJson({ ai: false }), null, 'test.json')
    render(<Toolbar />)
    expect(screen.queryByRole('button', { name: 'AI' })).not.toBeInTheDocument()
  })
})

// [utest->req~ui-160~1]
// [utest->req~ui-170~1]
describe('toolbar entries that need a project or AI', () => {
  const names = [/Validate/, /Git/, /^Save/, /^Result view/]

  it('hides project-only entries when no project is open', () => {
    render(<Toolbar />)
    for (const name of names) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  })

  it('shows project-only entries when a project is open', () => {
    st().loadFromText(annotationProjectJson({ ai: false }), null, 'test.json')
    render(<Toolbar />)
    for (const name of names) expect(screen.getByRole('button', { name })).toBeInTheDocument()
  })

  it('keeps the knowledge graph export out of the Result view menu and the toolbar', async () => {
    st().loadFromText(annotationProjectJson({ ai: false }), null, 'test.json')
    render(<Toolbar />)
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Result view/ }))
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent ?? '')
    expect(items[0]).toMatch(/^Explore knowledge graph/)
    expect(items[1]).toMatch(/^Create diagrams/)
    expect(items).toHaveLength(2)
  })

  it('offers the graph export in the Save menu too', async () => {
    st().loadFromText(annotationProjectJson({ ai: false }), null, 'test.json')
    render(<Toolbar />)
    await userEvent.click(screen.getByRole('button', { name: /^Save/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: /^Export/ }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  // [utest->req~ui-190~1]
  it('opens the knowledge graph view from the Result view menu', async () => {
    st().loadFromText(annotationProjectJson({ ai: false }), null, 'test.json')
    render(<Toolbar />)
    await userEvent.click(screen.getByRole('button', { name: /^Result view/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: /Explore knowledge graph/ }))
    expect(screen.getByRole('dialog', { name: 'Result view' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Knowledge graph' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  // [utest->req~ui-270~1]
  it('opens the diagrams from the Result view menu', async () => {
    st().loadFromText(annotationProjectJson({ ai: false }), null, 'test.json')
    render(<Toolbar />)
    await userEvent.click(screen.getByRole('button', { name: /^Result view/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: /Create diagrams/ }))
    expect(screen.getByRole('tab', { name: 'Diagrams' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('combobox', { name: /Count papers by/ })).toBeInTheDocument()
  })

  it('never shows the AI evaluation on the toolbar', () => {
    st().loadFromText(annotationProjectJson({ reviewers: 2 }), null, 'test.json')
    render(<Toolbar />)
    expect(screen.queryByRole('button', { name: 'AI evaluation' })).not.toBeInTheDocument()
  })
})

// [utest->req~plt-62~1]
describe('unreadable annotation files stay visible for the whole session', () => {
  it('shows a warning that re-opens the list, and none when every file parsed', async () => {
    st().loadFromText(projectJson({ reviewers: 2 }), null, 'test.json')
    const { rerender } = render(<Toolbar />)
    expect(screen.queryByRole('button', { name: /unreadable/ })).not.toBeInTheDocument()

    // What the open path sets when `loadPaperFiles` could not parse a file.
    act(() => {
      useStore.setState({ corruptFiles: ['a/reviewer-2.json'] })
    })
    rerender(<Toolbar />)

    // The load-time banner is dismissible; this is the way back to it.
    expect(st().loadError).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /unreadable/ }))
    expect(st().loadError?.details.join(' ')).toContain('annotations/a/reviewer-2.json')
  })
})

describe('REQ-UI-20: toolbar project controls', () => {
  it('lists recent projects in the Open dropdown', async () => {
    useStore.setState({
      recents: [{ id: 'r1', name: 'old.json', title: 'Old Project' } as RecentEntry],
    })
    render(<Toolbar />)
    await userEvent.click(screen.getByRole('button', { name: /Open/ }))
    expect(screen.getByRole('menuitem', { name: 'Old Project' })).toBeInTheDocument()
  })

  it('shows "No recent files" when there are none', async () => {
    render(<Toolbar />)
    await userEvent.click(screen.getByRole('button', { name: /Open/ }))
    expect(screen.getByRole('menuitem', { name: 'No recent files' })).toBeInTheDocument()
  })

  it('clicking Save in the Save menu calls the store\'s save action', async () => {
    st().loadFromText(projectJson(), null, 'test.json')
    const saveSpy = vi.fn(async () => true)
    useStore.setState({ save: saveSpy })
    render(<Toolbar />)
    await userEvent.click(screen.getByRole('button', { name: /Save/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: /^Save Ctrl/ }))
    expect(saveSpy).toHaveBeenCalledTimes(1)
  })

  it('the autosave toggle in the Save menu flips autosaveEnabled', async () => {
    st().loadFromText(projectJson(), null, 'test.json')
    useStore.setState({ autosaveEnabled: false })
    render(<Toolbar />)
    await userEvent.click(screen.getByRole('button', { name: /Save/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: /Autosave every 5 minutes/ }))
    expect(st().autosaveEnabled).toBe(true)
  })

  it('opens Settings from its toolbar button (REQ-UI-100)', async () => {
    useStore.setState({ userSettingsOpen: false })
    render(<Toolbar />)
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(st().userSettingsOpen).toBe(true)
  })

  // [utest->req~ui-20~1]
  it('always renders Close project to keep the layout stable, hidden and disabled without a project', async () => {
    const { rerender } = render(<Toolbar />)
    const hidden = screen.getByTitle('Close project')
    expect(hidden).toBeDisabled()
    expect(hidden).toHaveAttribute('aria-hidden', 'true')
    expect(hidden).toHaveAttribute('tabindex', '-1')
    expect(hidden).toHaveStyle({ visibility: 'hidden' })

    act(() => st().loadFromText(projectJson(), null, 'test.json'))
    rerender(<Toolbar />)
    const close = screen.getByRole('button', { name: 'Close project' })
    expect(close).toBeEnabled()
    expect(close).toHaveAttribute('title', 'Close project')
    await userEvent.click(close)
    expect(st().project).toBeNull()
    expect(screen.getByTitle('Close project')).toBeDisabled()
  })

  it('no longer offers Close project in the Open menu nor shows the project name', async () => {
    act(() => st().loadFromText(projectJson(), null, 'test.json'))
    render(<Toolbar />)
    expect(screen.queryByText('test.json')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Open/ }))
    expect(screen.getByRole('menuitem', { name: /^Open file…/ })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Close project' })).not.toBeInTheDocument()
  })

  it('groups Validate and AI as review tools, apart from the file and Git controls', () => {
    st().loadFromText(projectJson(), null, 'test.json')
    render(<Toolbar />)
    const tools = screen.getByRole('group', { name: 'Review tools' })
    expect(within(tools).getByRole('button', { name: 'Validate' })).toBeInTheDocument()
    expect(within(tools).getByRole('button', { name: 'AI' })).toBeInTheDocument()
    expect(within(tools).queryByRole('button', { name: 'Git' })).not.toBeInTheDocument()
  })

  it('the Validate button runs validation for a picked single-reviewer seat', () => {
    st().loadFromText(projectJson(), null, 'test.json')
    render(<Toolbar />)
    // Single-reviewer projects have an implicit seat (no picker needed).
    expect(screen.getByRole('button', { name: 'Validate' })).not.toBeDisabled()
  })

  it('the appearance controls (font size, theme) are present and clickable', async () => {
    render(<Toolbar />)
    const before = st().theme
    await userEvent.click(screen.getByRole('button', { name: 'Toggle theme' }))
    expect(st().theme).not.toBe(before)
    expect(screen.getByRole('group', { name: 'Font size' })).toBeInTheDocument()
  })
})

// [utest->req~git-420~1]
describe('unpulled work and repository setup are visible in the toolbar', () => {
  const repo = (behind: number | null) => ({
    root: '/repo',
    relPath: 'x.json',
    branch: 'main',
    upstream: 'origin/main',
    hasHead: true,
    behind,
    annotationsDir: 'annotations',
  })

  it('offers to pull when the repository already knows work is waiting', async () => {
    st().loadFromText(projectJson(), null, 'test.json')
    useGitStore.setState({ repo: repo(3), behind: 3 })
    render(<Toolbar />)
    expect(screen.getByRole('button', { name: /3 to pull/ })).toBeInTheDocument()
  })

  it('says nothing at zero — "behind" is only ever as fresh as the last fetch', async () => {
    // Silence must not read as "you are up to date"; only a fetch could say
    // that, and opening a project does not do one.
    st().loadFromText(projectJson(), null, 'test.json')
    useGitStore.setState({ repo: repo(0), behind: 0 })
    render(<Toolbar />)
    expect(screen.queryByRole('button', { name: /to pull/ })).not.toBeInTheDocument()
  })

})

// [utest->req~plt-443~1]
describe('features over the whole project wait while it loads', () => {
  const hint = 'Available once every paper has loaded.'

  it('disables validation, AI, saving and the exports with the reason', async () => {
    st().loadFromText(annotationProjectJson(), null, 'test.json')
    useStore.setState({ loadState: 'loading', loadProgress: { loaded: 0, total: 1 } })
    render(<Toolbar />)
    for (const name of [/Validate/, 'AI']) {
      const button = screen.getByRole('button', { name })
      expect(button).toBeDisabled()
      expect(button).toHaveAttribute('title', hint)
    }
    await userEvent.click(screen.getByRole('button', { name: /^Save/ }))
    for (const name of [/^Save(?! as)/i, /^Save as/i]) {
      const item = screen.getByRole('menuitem', { name })
      expect(item).toBeDisabled()
      expect(item).toHaveAttribute('title', hint)
    }
    await userEvent.click(screen.getByRole('button', { name: /^Result view/ }))
    for (const name of [/Explore knowledge graph/, /Create diagrams/]) {
      const item = screen.getByRole('menuitem', { name })
      expect(item).toBeDisabled()
      expect(item).toHaveAttribute('title', hint)
    }
  })

  it('enables them again once every paper has loaded', () => {
    st().loadFromText(annotationProjectJson(), null, 'test.json')
    render(<Toolbar />)
    expect(screen.getByRole('button', { name: /Validate/ })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: 'AI' })).not.toBeDisabled()
  })
})

// [utest->req~ui-410~1]
describe('the undo and redo buttons in the toolbar', () => {
  it('are disabled with no history, and step through the annotation history', async () => {
    st().loadFromText(annotationProjectJson(), null, 'test.json')
    render(<Toolbar />)
    const undo = screen.getByRole('button', { name: 'Undo' })
    const redo = screen.getByRole('button', { name: 'Redo' })
    expect(undo).toHaveAttribute('title', expect.stringContaining('Z'))
    expect(undo).toBeDisabled()
    expect(redo).toBeDisabled()
    act(() => st().selectPaper('p1'))
    act(() => st().setFieldValue([], 'Field', 0, 'x'))
    expect(undo).not.toBeDisabled()
    await userEvent.click(undo)
    expect(undo).toBeDisabled()
    expect(redo).not.toBeDisabled()
    await userEvent.click(redo)
    expect(undo).not.toBeDisabled()
  })
})

// [utest->req~ui-410~1]
describe('the undo and redo buttons while the project editor is open', () => {
  it('stay in the toolbar and act on the draft', async () => {
    useEditorStore.setState({ open: true })
    render(<Toolbar />)
    const undo = screen.getByRole('button', { name: 'Undo' })
    expect(undo).toBeDisabled()
    act(() => useEditorStore.getState().setFinishCheckbox(false))
    expect(undo).not.toBeDisabled()
    await userEvent.click(undo)
    expect(useEditorStore.getState().finishCheckbox).toBe(true)
    expect(screen.getByRole('button', { name: 'Redo' })).not.toBeDisabled()
    useEditorStore.setState({ open: false })
  })
})

const GIT_REPO: GitRepoInfo = {
  root: '/r',
  relPath: 'p.slr.json',
  branch: 'main',
  upstream: 'origin/main',
  hasHead: true,
  behind: null,
  annotationsDir: 'annotations',
}
const GIT_AVAILABLE: GitProbe = { available: true, version: 'git version 2.43.0', error: '' }
const BROWSER_HINT = 'BROWSER_HINT'

describe('gitButtonState', () => {
  it('is disabled with a reason when there is no git, probe failed, no project, or project is outside a repo', () => {
    const noGit = gitButtonState(false, null, false, null, false, false, BROWSER_HINT)
    expect(noGit.disabled).toBe(true)
    expect(noGit.title).toBe(BROWSER_HINT)

    const probeFailed = gitButtonState(true, { available: false, version: '', error: 'git not found' }, false, null, false, false, BROWSER_HINT)
    expect(probeFailed.disabled).toBe(true)
    expect(probeFailed.title).toBe('git not found')

    const noProject = gitButtonState(true, GIT_AVAILABLE, false, null, false, false, BROWSER_HINT)
    expect(noProject.disabled).toBe(true)
    expect(noProject.title).toMatch(/git repository/i)

    const outsideRepo = gitButtonState(true, GIT_AVAILABLE, true, null, false, false, BROWSER_HINT)
    expect(outsideRepo.disabled).toBe(true)
    expect(outsideRepo.title).toMatch(/git repository/i)
  })

  it('is enabled with the current branch (or detached HEAD) when everything lines up', () => {
    const onBranch = gitButtonState(true, GIT_AVAILABLE, true, GIT_REPO, false, false, BROWSER_HINT)
    expect(onBranch.disabled).toBe(false)
    expect(onBranch.title).toContain('main')

    const detached = gitButtonState(true, GIT_AVAILABLE, true, { ...GIT_REPO, branch: null }, false, false, BROWSER_HINT)
    expect(detached.disabled).toBe(false)
    expect(detached.title).toContain('detached HEAD')
  })

  it('busy or an open editor disables without dropping the repo tooltip', () => {
    const busy = gitButtonState(true, GIT_AVAILABLE, true, GIT_REPO, true, false, BROWSER_HINT)
    expect(busy.disabled).toBe(true)
    expect(busy.title).toContain('main')

    const editorOpen = gitButtonState(true, GIT_AVAILABLE, true, GIT_REPO, false, true, BROWSER_HINT)
    expect(editorOpen.disabled).toBe(true)
    expect(editorOpen.title).toContain('main')
  })
})

describe('aiButtonState', () => {
  it('is enabled for annotation and screening projects, with distinct tooltips', () => {
    const annotation = aiButtonState(true, false, false, false, true, false, false, false)
    expect(annotation.disabled).toBe(false)
    expect(annotation.title).toMatch(/AI/i)

    const screening = aiButtonState(true, true, false, false, true, false, false, false)
    expect(screening.disabled).toBe(false)
    expect(screening.title).toMatch(/include\/exclude/i)
  })

  it('disables on Consolidation, missing reviewer, project opt-out, busy, or open editor', () => {
    const consolidation = aiButtonState(true, false, true, false, true, false, false, false)
    expect(consolidation.disabled).toBe(true)
    expect(consolidation.title).toContain('Consolidation')

    const noReviewer = aiButtonState(true, false, false, true, true, false, false, false)
    expect(noReviewer.disabled).toBe(true)
    expect(noReviewer.title).toMatch(/reviewer/i)

    const optedOut = aiButtonState(true, false, false, false, false, false, false, false)
    expect(optedOut.disabled).toBe(true)
    expect(optedOut.title).toMatch(/turned off/i)

    // Same blocks apply to screening projects.
    expect(aiButtonState(true, true, true, false, true, false, false, false).disabled).toBe(true)
    expect(aiButtonState(true, true, false, true, true, false, false, false).disabled).toBe(true)
    expect(aiButtonState(true, true, false, false, false, false, false, false).disabled).toBe(true)

    // Busy / open editor disable without rewriting the usable tooltip.
    const normalTitle = aiButtonState(true, false, false, false, true, false, false, false).title
    expect(aiButtonState(true, false, false, false, true, true, false, false)).toEqual({ disabled: true, title: normalTitle })
    expect(aiButtonState(true, false, false, false, true, false, true, false)).toEqual({ disabled: true, title: normalTitle })
  })

  it('with an AI seat (REQ-LLM-470), enables on Consolidation and no-reviewer, while respecting project opt-out', () => {
    expect(aiButtonState(true, false, true, false, true, false, false, true).disabled).toBe(false)
    expect(aiButtonState(true, false, false, true, true, false, false, true).disabled).toBe(false)
    expect(aiButtonState(true, true, true, false, true, false, false, true).disabled).toBe(false)
    expect(aiButtonState(true, false, false, false, false, false, false, true).disabled).toBe(true)
  })
})
