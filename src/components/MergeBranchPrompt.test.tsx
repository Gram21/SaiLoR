import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useGitStore } from '../state/gitStore'
import { MergeBranchPrompt } from './MergeBranchPrompt'

type Panel = NonNullable<ReturnType<typeof useGitStore.getState>['panel']>

const idlePanel: Panel = {
  phase: 'idle',
  status: null,
  message: '',
  amend: false,
  selected: {},
  fieldReview: null,
  error: null,
  notice: null,
  merge: null,
  branchSwitchPrompt: null,
  newBranchPrompt: null,
  mergeBranchPrompt: { branch: 'feature' },
  deleteBranchPrompt: null,
  history: null,
}

const repo = {
  root: '/repo',
  relPath: 'review.json',
  branch: 'main',
  upstream: null,
  hasHead: true,
  behind: null,
  annotationsDir: 'annotations',
}

const branches = [
  { name: 'main', current: true, remote: false },
  { name: 'feature', current: false, remote: false },
  { name: 'origin/main', current: false, remote: true },
]

const git = () => useGitStore.getState()

function seed(panel: Partial<Panel> = {}) {
  useGitStore.setState({ repo, branches, panel: { ...idlePanel, ...panel } })
}

let runMergeBranch: ReturnType<typeof vi.fn>

beforeEach(() => {
  runMergeBranch = vi.fn(async () => {})
  useGitStore.setState({ runMergeBranch } as never)
  seed()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('MergeBranchPrompt', () => {
  it('names the chosen branch and the current branch in the confirmation', () => {
    render(<MergeBranchPrompt />)

    expect(screen.getByRole('combobox')).toHaveValue('feature')
    expect(screen.getByText('feature', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getByText('main', { selector: 'strong' })).toBeInTheDocument()
  })

  it('offers every branch except the checked-out one, local and remote', () => {
    render(<MergeBranchPrompt />)

    expect(screen.getByRole('option', { name: 'feature' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'origin/main' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'main' })).not.toBeInTheDocument()
  })

  it('hides the remote group when the repository has no remote branches', () => {
    useGitStore.setState({ branches: branches.filter((b) => !b.remote) })
    render(<MergeBranchPrompt />)

    expect(screen.queryByRole('group', { name: /remote/i })).not.toBeInTheDocument()
  })

  it('moves the pending merge to the branch picked in the list', async () => {
    const user = userEvent.setup()
    render(<MergeBranchPrompt />)

    await user.selectOptions(screen.getByRole('combobox'), 'origin/main')

    expect(git().panel?.mergeBranchPrompt?.branch).toBe('origin/main')
  })

  it('closes without merging on Cancel', async () => {
    const user = userEvent.setup()
    render(<MergeBranchPrompt />)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(git().panel?.mergeBranchPrompt).toBeNull()
    expect(runMergeBranch).not.toHaveBeenCalled()
  })

  it('closes without merging on Escape', async () => {
    const user = userEvent.setup()
    render(<MergeBranchPrompt />)

    await user.keyboard('{Escape}')

    expect(git().panel?.mergeBranchPrompt).toBeNull()
    expect(runMergeBranch).not.toHaveBeenCalled()
  })

  it('merges the picked branch on OK and passes a confirm prompt through', async () => {
    const user = userEvent.setup()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<MergeBranchPrompt />)

    await user.click(screen.getByRole('button', { name: 'OK' }))

    expect(runMergeBranch).toHaveBeenCalledTimes(1)
    expect(runMergeBranch.mock.calls[0][0]).toBe('feature')
    const confirm = runMergeBranch.mock.calls[0][1] as (summary: string) => boolean
    expect(confirm('Merge feature')).toBe(true)
    expect(confirmSpy).toHaveBeenCalledWith('Merge feature')
  })

  it('disables the picker and buttons while a merge runs', () => {
    seed({ phase: 'working' })
    render(<MergeBranchPrompt />)

    expect(screen.getByRole('combobox')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Merging…' })).toBeDisabled()
  })

  it('renders nothing without a pending prompt or a repository', () => {
    seed({ mergeBranchPrompt: null })
    const { container, unmount } = render(<MergeBranchPrompt />)
    expect(container).toBeEmptyDOMElement()
    unmount()

    useGitStore.setState({ repo: null })
    const second = render(<MergeBranchPrompt />)
    expect(second.container).toBeEmptyDOMElement()
  })
})
