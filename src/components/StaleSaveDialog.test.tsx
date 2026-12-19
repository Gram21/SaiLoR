import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useStore, type StaleSave } from '../state/store'
import { conflictId, type FieldConflict } from '../git/merge'
import { StaleSaveDialog, describeClash } from './StaleSaveDialog'

const st = () => useStore.getState()

function projectJson() {
  return JSON.stringify({
    version: 1,
    title: 'My Review',
    config: { reviewers: 2, schema: [{ name: 'Finding', type: 'string' }] },
    papers: [{ id: 'p1', title: 'First Paper', authors: [], pdf: 'p1.pdf', annotations: {} }],
  })
}

const staleSave = (over: Partial<StaleSave> = {}): StaleSave => ({
  paths: ['annotations/p1/reviewer-2.json'],
  refusal: null,
  merge: null,
  error: null,
  dismissed: false,
  ...over,
})

const conflict: FieldConflict = {
  id: conflictId('p1', { kind: 'annotations' }, 'Finding'),
  paperId: 'p1',
  paperTitle: 'First Paper',
  tree: { kind: 'annotations' },
  canonical: 'Finding',
  label: 'Finding',
  type: 'string',
  base: 'base',
  ours: 'mine',
  theirs: 'theirs',
}

let resolveStaleSave: ReturnType<typeof vi.fn>

beforeEach(() => {
  st().loadFromText(projectJson(), null, 'test.json')
  resolveStaleSave = vi.fn(async () => {})
  useStore.setState({ staleSave: staleSave(), busy: false, resolveStaleSave } as never)
})

describe('describeClash', () => {
  it('names the paper and whose answers a clashing file holds', () => {
    expect(describeClash('annotations/p1/reviewer-2.json', st().project)).toBe("First Paper — Reviewer 2's answers")
  })

  it('names the project file for any path outside the annotations folder', () => {
    expect(describeClash('review.json', st().project)).toBe('The project file (schema, settings, and the list of papers)')
  })
})

describe('StaleSaveDialog', () => {
  it('says what clashed and that nothing has been saved yet', () => {
    render(<StaleSaveDialog />)

    expect(screen.getByText('Someone else changed these files')).toBeInTheDocument()
    expect(screen.getByText("First Paper — Reviewer 2's answers")).toBeInTheDocument()
    expect(screen.getByText(/Nothing has been saved yet/)).toBeInTheDocument()
  })

  it('counts the clashing files beyond the first ten', () => {
    const paths = Array.from({ length: 12 }, (_, i) => `annotations/p${i}/reviewer-1.json`)
    useStore.setState({ staleSave: staleSave({ paths }) } as never)
    render(<StaleSaveDialog />)

    expect(screen.getByText('…and 2 more')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(11)
  })

  it.each([
    ['Overwrite with my version', 'overwrite'],
    ['Keep theirs, drop my changes to these files', 'discard'],
    ['Combine both', 'combine'],
  ])('resolves the save with "%s" as %s', async (label, choice) => {
    const user = userEvent.setup()
    render(<StaleSaveDialog />)

    await user.click(screen.getByRole('button', { name: new RegExp(label) }))

    expect(resolveStaleSave).toHaveBeenCalledWith(choice)
  })

  it('blocks combining and shows the reason when the files cannot be combined', () => {
    useStore.setState({ staleSave: staleSave({ refusal: 'Both sides renamed the paper.' }) } as never)
    render(<StaleSaveDialog />)

    expect(screen.getByRole('button', { name: /Combine both/ })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Both sides renamed the paper.')
  })

  it('shows a save error to the reviewer', () => {
    useStore.setState({ staleSave: staleSave({ error: 'Could not read the file' }) } as never)
    render(<StaleSaveDialog />)

    expect(screen.getByRole('alert')).toHaveTextContent('Could not read the file')
  })

  it('disables every choice while a save runs', () => {
    useStore.setState({ busy: true } as never)
    render(<StaleSaveDialog />)

    expect(screen.getByRole('button', { name: /Overwrite with my version/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Combine both/ })).toBeDisabled()
  })

  it('closes for now without writing, and the next save asks again', async () => {
    const user = userEvent.setup()
    const { container } = render(<StaleSaveDialog />)

    await user.click(screen.getByRole('button', { name: 'Not now' }))

    expect(st().staleSave?.dismissed).toBe(true)
    expect(container).toBeEmptyDOMElement()
    expect(resolveStaleSave).not.toHaveBeenCalled()
  })

  it('opens the field-by-field merge when a combine leaves conflicts, and goes back', async () => {
    const user = userEvent.setup()
    useStore.setState({
      staleSave: staleSave({
        merge: { merged: st().project!, conflicts: [conflict], resolutions: {}, decided: {}, notes: [] },
      }),
    } as never)
    render(<StaleSaveDialog />)

    expect(screen.getByText('Combine with the changes on disk')).toBeInTheDocument()
    expect(screen.queryByText('Someone else changed these files')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back' }))

    expect(st().staleSave?.merge).toBeNull()
    expect(screen.getByText('Someone else changed these files')).toBeInTheDocument()
  })

  it('renders nothing when no save is stale or the reviewer chose later', () => {
    useStore.setState({ staleSave: null } as never)
    const { container, unmount } = render(<StaleSaveDialog />)
    expect(container).toBeEmptyDOMElement()
    unmount()

    useStore.setState({ staleSave: staleSave({ dismissed: true }) } as never)
    const second = render(<StaleSaveDialog />)
    expect(second.container).toBeEmptyDOMElement()
  })
})
