import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useGitStore, type LogDiffResult } from '../state/gitStore'
import { GitHistoryDialog } from './GitHistoryDialog'

type History = NonNullable<NonNullable<ReturnType<typeof useGitStore.getState>['panel']>['history']>

const NEWEST = { hash: 'abc1234ffff0000', date: '2026-03-02T10:00:00+00:00', subject: 'Mark paper 2 as relevant' }
const OLDEST = { hash: 'def5678eeee1111', date: '2026-03-01T09:00:00+00:00', subject: 'Initial review' }

const history = (over: Partial<History> = {}): History => ({
  commits: [NEWEST, OLDEST],
  truncated: false,
  error: null,
  diffs: {},
  ...over,
})

const git = () => useGitStore.getState()

function seed(h: History | null) {
  useGitStore.setState({
    panel: h === null ? null : ({ history: h } as never),
  } as never)
}

let loadCommitDiff: ReturnType<typeof vi.fn>

beforeEach(() => {
  loadCommitDiff = vi.fn(async () => {})
  useGitStore.setState({ loadCommitDiff } as never)
  seed(history())
})

describe('GitHistoryDialog', () => {
  it('lists each commit with its subject and short hash', () => {
    render(<GitHistoryDialog />)

    expect(screen.getByText('Mark paper 2 as relevant')).toBeInTheDocument()
    expect(screen.getByText('abc1234')).toBeInTheDocument()
    expect(screen.getByText('Initial review')).toBeInTheDocument()
    expect(screen.getByText('def5678')).toBeInTheDocument()
  })

  it('says nothing has been committed when the file has no history', () => {
    seed(history({ commits: [] }))
    render(<GitHistoryDialog />)

    expect(screen.getByText('Nothing has been committed to this file yet.')).toBeInTheDocument()
  })

  it('shows the git error instead of the empty message', () => {
    seed(history({ commits: [], error: 'git log failed' }))
    render(<GitHistoryDialog />)

    expect(screen.getByText('git log failed')).toBeInTheDocument()
    expect(screen.queryByText('Nothing has been committed to this file yet.')).not.toBeInTheDocument()
  })

  it('notes when the log was cut off at the commit cap', () => {
    seed(history({ truncated: true }))
    render(<GitHistoryDialog />)

    expect(screen.getByText('Showing the latest 2 commits — use git log for more.')).toBeInTheDocument()
  })

  it('loads the diff of a commit when its row is opened and shows a loading note', async () => {
    const user = userEvent.setup()
    render(<GitHistoryDialog />)

    const row = screen.getByRole('button', { name: /Mark paper 2 as relevant/ })
    await user.click(row)

    expect(loadCommitDiff).toHaveBeenCalledWith(NEWEST.hash)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('shows the before and after value of each changed field', async () => {
    const change: LogDiffResult = {
      kind: 'changes',
      changes: {
        fields: [
          {
            id: 'f1',
            paperId: 'p1',
            paperTitle: 'Paper One',
            tree: { kind: 'annotations' },
            canonical: 'Relevant',
            label: 'Relevant',
            type: 'string',
            headValue: 'no',
            workingValue: 'yes',
            bundled: [],
          },
        ],
        papers: [],
      },
    }
    seed(history({ diffs: { [NEWEST.hash]: change } }))
    const user = userEvent.setup()
    const { container } = render(<GitHistoryDialog />)

    await user.click(screen.getByRole('button', { name: /Mark paper 2 as relevant/ }))

    const diff = container.querySelector('.git-history-diff') as HTMLElement
    expect(within(diff).getByText('Paper One')).toBeInTheDocument()
    expect(within(diff).getByText('Relevant')).toBeInTheDocument()
    expect(within(diff).getByText('Was: no')).toBeInTheDocument()
    expect(within(diff).getByText('Now: yes')).toBeInTheDocument()
  })

  it('explains a commit that has no field-level diff', async () => {
    const user = userEvent.setup()
    const cases: [LogDiffResult, string][] = [
      [{ kind: 'initial' }, 'Initial commit — nothing to compare.'],
      [{ kind: 'structural' }, 'The schema, protocol, or another structural field changed in this commit — no field-level diff available.'],
      [{ kind: 'changes', changes: { fields: [], papers: [] } }, 'No annotation changes in this commit.'],
      [{ kind: 'error', message: 'bad blob' }, 'bad blob'],
    ]
    for (const [result, text] of cases) {
      seed(history({ diffs: { [OLDEST.hash]: result } }))
      const { unmount } = render(<GitHistoryDialog />)
      await user.click(screen.getByRole('button', { name: /Initial review/ }))
      expect(screen.getByText(text)).toBeInTheDocument()
      unmount()
    }
  })

  it('closes the history panel on the close button and on Escape', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<GitHistoryDialog />)

    await user.click(screen.getByRole('button', { name: 'Close' }))

    expect(git().panel?.history).toBeNull()
    unmount()

    seed(history())
    render(<GitHistoryDialog />)
    await user.keyboard('{Escape}')
    expect(git().panel?.history).toBeNull()
  })

  it('renders nothing when no history is open', () => {
    seed(null)
    const { container } = render(<GitHistoryDialog />)

    expect(container).toBeEmptyDOMElement()
  })
})
