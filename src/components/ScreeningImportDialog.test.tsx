import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEditorStore, type ScreeningImportDraft, type ScreeningImportRow } from '../state/editorStore'
import { ScreeningImportDialog } from './ScreeningImportDialog'

const row = (id: string): ScreeningImportRow => ({ id, title: `Paper ${id}`, authors: [], pdf: `${id}.pdf` })

const draft = (over: Partial<ScreeningImportDraft> = {}): ScreeningImportDraft => ({
  target: 'start',
  startKind: 'annotation',
  sourceHandle: { kind: 'electron', path: '/reviews/screen.json' },
  sourceName: 'screen.json',
  screening: { reasons: ['Wrong population', 'Wrong design'] },
  included: [row('a')],
  undecided: [row('c'), row('d')],
  excludedCount: 2,
  excludedByReason: { 'Wrong population': 1, 'Wrong design': 1 },
  pendingUnanimousCount: 0,
  reviewers: 1,
  sourceIds: ['a', 'b', 'c', 'd'],
  ...over,
})

let resolveScreeningImport: ReturnType<typeof vi.fn>

beforeEach(() => {
  resolveScreeningImport = vi.fn(async () => {})
  useEditorStore.setState({
    screeningImport: draft(),
    busy: false,
    resolveScreeningImport,
  } as never)
})

describe('ScreeningImportDialog', () => {
  it('names the source and totals every screened paper', () => {
    render(<ScreeningImportDialog />)

    expect(screen.getByText('Import from screen.json')).toBeInTheDocument()
    expect(screen.getByText('5 papers in this screening project.')).toBeInTheDocument()
  })

  it('lists the excluded papers under each reason', () => {
    render(<ScreeningImportDialog />)

    expect(screen.getByText('Wrong population: 1')).toBeInTheDocument()
    expect(screen.getByText('Wrong design: 1')).toBeInTheDocument()
  })

  it('imports the undecided papers too when the reviewer keeps them', async () => {
    const user = userEvent.setup()
    render(<ScreeningImportDialog />)

    await user.click(screen.getByRole('button', { name: 'Import 3 papers' }))

    expect(resolveScreeningImport).toHaveBeenCalledWith('include-undecided')
  })

  it('leaves the undecided papers out when the reviewer skips them', async () => {
    const user = userEvent.setup()
    render(<ScreeningImportDialog />)

    await user.click(screen.getByRole('button', { name: /Leave out the 2 not-screened-yet papers/ }))

    expect(resolveScreeningImport).toHaveBeenCalledWith('skip-undecided')
  })

  it('cancels from the Cancel button and from the close cross', async () => {
    const user = userEvent.setup()
    render(<ScreeningImportDialog />)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))

    expect(resolveScreeningImport).toHaveBeenNthCalledWith(1, 'cancel')
    expect(resolveScreeningImport).toHaveBeenNthCalledWith(2, 'cancel')
  })

  it('switches the kind of project created and explains a screening project', async () => {
    const user = userEvent.setup()
    render(<ScreeningImportDialog />)

    await user.click(screen.getByRole('radio', { name: /Screening project/ }))

    expect(useEditorStore.getState().screeningImport?.startKind).toBe('screening')
    expect(screen.getByText(/screen them again/)).toBeInTheDocument()
  })

  it('offers no kind choice when importing into an open project', () => {
    useEditorStore.setState({ screeningImport: draft({ target: 'import' }) } as never)
    render(<ScreeningImportDialog />)

    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('warns about unanimous undecided papers only for a multi-reviewer project', () => {
    useEditorStore.setState({ screeningImport: draft({ reviewers: 2, pendingUnanimousCount: 3 }) } as never)
    const { unmount } = render(<ScreeningImportDialog />)
    expect(screen.getByText('Adopt all')).toBeInTheDocument()
    unmount()

    useEditorStore.setState({ screeningImport: draft({ reviewers: 1, pendingUnanimousCount: 3 }) } as never)
    render(<ScreeningImportDialog />)
    expect(screen.queryByText('Adopt all')).not.toBeInTheDocument()
  })

  it('disables every choice while the import runs', () => {
    useEditorStore.setState({ busy: true } as never)
    render(<ScreeningImportDialog />)

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Leave out the 2 not-screened-yet papers/ })).toBeDisabled()
    expect(screen.getAllByRole('radio').every((r) => (r as HTMLInputElement).disabled)).toBe(true)
  })

  it('renders nothing without a pending import', () => {
    useEditorStore.setState({ screeningImport: null } as never)
    const { container } = render(<ScreeningImportDialog />)

    expect(container).toBeEmptyDOMElement()
  })
})
