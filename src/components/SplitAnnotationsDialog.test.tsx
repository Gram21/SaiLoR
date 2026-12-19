import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useStore, type AnnotationsSplit } from '../state/store'
import { SplitAnnotationsDialog } from './SplitAnnotationsDialog'

const A = '/d/a.json'
const B = '/d/b.json'

const split = (over: Partial<AnnotationsSplit> = {}): AnnotationsSplit => ({
  shared: 'annotations',
  projects: [
    { path: A, name: 'a.json', folder: 'a-annotations' },
    { path: B, name: 'b.json', folder: 'b-annotations' },
  ],
  rows: [
    { relPath: 'p1/reviewer-1.json', candidates: [A], targets: [A], reason: 'paper p1 is only in a.json', ambiguous: false },
    { relPath: 'p2/reviewer-1.json', candidates: [A, B], targets: [A, B], reason: 'both projects hold p2', ambiguous: true },
    { relPath: 'x/notes.json', candidates: [], targets: [], reason: 'no project', ambiguous: false },
  ],
  error: null,
  working: false,
  ...over,
})

const st = () => useStore.getState()

let runSplit: ReturnType<typeof vi.fn>

beforeEach(() => {
  runSplit = vi.fn(async () => {})
  useStore.setState({ annotationsSplit: split(), runSplit } as never)
})

describe('SplitAnnotationsDialog', () => {
  it('shows each project with its proposed folder and how many files it takes', () => {
    render(<SplitAnnotationsDialog />)

    expect(screen.getByLabelText('Annotations folder for a.json')).toHaveValue('a-annotations')
    expect(screen.getByLabelText('Annotations folder for b.json')).toHaveValue('b-annotations')
    expect(screen.getByText('2 files')).toBeInTheDocument()
    expect(screen.getByText('1 file')).toBeInTheDocument()
  })

  it('renames a project folder as the reviewer types', async () => {
    const user = userEvent.setup()
    render(<SplitAnnotationsDialog />)

    const input = screen.getByLabelText('Annotations folder for a.json')
    await user.clear(input)
    await user.type(input, 'thesis')

    expect(st().annotationsSplit?.projects[0].folder).toBe('thesis')
  })

  it('reports a folder named like the shared one and blocks the split', () => {
    useStore.setState({
      annotationsSplit: split({ projects: [{ path: A, name: 'a.json', folder: 'annotations' }, { path: B, name: 'b.json', folder: 'b-annotations' }] }),
    } as never)
    render(<SplitAnnotationsDialog />)

    expect(screen.getByText('Choose a name other than "annotations".')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Split' })).toBeDisabled()
  })

  it('reports two projects that would share one folder', () => {
    useStore.setState({
      annotationsSplit: split({ projects: [{ path: A, name: 'a.json', folder: 'same' }, { path: B, name: 'b.json', folder: 'SAME' }] }),
    } as never)
    render(<SplitAnnotationsDialog />)

    expect(screen.getAllByText('Another project already gets this folder.')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Split' })).toBeDisabled()
  })

  it('reports a folder name that cannot be used', () => {
    useStore.setState({
      annotationsSplit: split({ projects: [{ path: A, name: 'a.json', folder: '.hidden' }, { path: B, name: 'b.json', folder: 'b-annotations' }] }),
    } as never)
    render(<SplitAnnotationsDialog />)

    expect(screen.getByText(/Not a usable folder name/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Split' })).toBeDisabled()
  })

  it('lists the unclear files and lets the reviewer pick where each goes', async () => {
    const user = userEvent.setup()
    render(<SplitAnnotationsDialog />)

    const choice = screen.getByLabelText('Where p2/reviewer-1.json goes')
    expect(choice).toHaveValue('*')

    await user.selectOptions(choice, B)

    expect(st().annotationsSplit?.rows[1].targets).toEqual([B])
  })

  it('copies an unclear file to every candidate when "Copy to each" is chosen', async () => {
    const user = userEvent.setup()
    useStore.setState({
      annotationsSplit: split({ rows: [{ relPath: 'p2/reviewer-1.json', candidates: [A, B], targets: [A], reason: 'x', ambiguous: true }] }),
    } as never)
    render(<SplitAnnotationsDialog />)

    await user.selectOptions(screen.getByLabelText('Where p2/reviewer-1.json goes'), '*')

    expect(st().annotationsSplit?.rows[0].targets).toEqual([A, B])
  })

  it('says how many files stay in the shared folder', () => {
    render(<SplitAnnotationsDialog />)

    expect(screen.getByText(/1 file belong to no project here and stay in/)).toBeInTheDocument()
  })

  it('runs the split on confirm', async () => {
    const user = userEvent.setup()
    render(<SplitAnnotationsDialog />)

    await user.click(screen.getByRole('button', { name: 'Split' }))

    expect(runSplit).toHaveBeenCalledTimes(1)
  })

  it('leaves the files alone on Not now', async () => {
    const user = userEvent.setup()
    render(<SplitAnnotationsDialog />)

    await user.click(screen.getByRole('button', { name: 'Not now' }))

    expect(st().annotationsSplit).toBeNull()
    expect(runSplit).not.toHaveBeenCalled()
  })

  it('shows a split error and disables both buttons while working', () => {
    useStore.setState({ annotationsSplit: split({ error: 'Disk full', working: true }) } as never)
    render(<SplitAnnotationsDialog />)

    expect(screen.getByRole('alert')).toHaveTextContent('Disk full')
    expect(screen.getByRole('button', { name: 'Split' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Not now' })).toBeDisabled()
  })

  it('renders nothing without a pending split', () => {
    useStore.setState({ annotationsSplit: null } as never)
    const { container } = render(<SplitAnnotationsDialog />)

    expect(container).toBeEmptyDOMElement()
  })
})
