import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useStore } from '../state/store'
import type { ValidationIssue } from '../model/validate'
import { ValidationDialog } from './ValidationDialog'

const st = () => useStore.getState()

function projectJson() {
  return JSON.stringify({
    version: 1,
    title: 'My Review',
    config: { reviewers: 1, schema: [{ name: 'Finding', type: 'string', required: true }] },
    papers: [
      { id: 'a', title: 'Paper A', authors: [], pdf: 'a.pdf', annotations: {} },
      { id: 'b', title: 'Paper B', authors: [], pdf: 'b.pdf', annotations: {} },
      { id: 'c', title: 'Paper C', authors: [], pdf: 'c.pdf', annotations: {} },
    ],
  })
}

const issue = (over: Partial<ValidationIssue>): ValidationIssue => ({
  paperId: 'a',
  paperTitle: 'Paper A',
  path: 'Finding #1',
  canonicalPath: 'Finding[0]',
  kind: 'required',
  message: 'Finding is required',
  ...over,
})

const ISSUES: ValidationIssue[] = [
  issue({ paperId: '', paperTitle: '', path: 'schema', canonicalPath: '', kind: 'schema', message: 'Unknown field type' }),
  issue({ path: 'Finding #1', canonicalPath: 'Finding[0]', message: 'Finding is required' }),
  issue({ path: 'Finding #2', canonicalPath: 'Finding[1]', kind: 'type', message: 'Expected a number' }),
  issue({ paperId: 'b', paperTitle: 'Paper B', path: 'Finding #1', canonicalPath: 'Finding[0]', message: 'Finding is required' }),
]

beforeEach(() => {
  st().loadFromText(projectJson(), null, 'test.json')
  useStore.setState({
    currentPaperId: 'a',
    validation: ISSUES,
    validationUnannotated: [{ paperId: 'c', paperTitle: 'Paper C' }],
    validationOpen: true,
  })
})

describe('ValidationDialog', () => {
  it('shows the problem count and the schema problems', () => {
    render(<ValidationDialog />)

    expect(screen.getByText('4 problems')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Schema' })).toBeInTheDocument()
    expect(screen.getByText('Unknown field type')).toBeInTheDocument()
  })

  it('lists the open paper problems under "Current paper" with their kind', () => {
    render(<ValidationDialog />)

    const current = screen.getByText('Current paper').closest('section') as HTMLElement
    expect(within(current).getByText('Finding is required')).toBeInTheDocument()
    expect(within(current).getByText('Expected a number')).toBeInTheDocument()
    expect(within(current).getByText('Missing')).toBeInTheDocument()
    expect(within(current).queryByText('Paper B')).not.toBeInTheDocument()
  })

  it('says so when the open paper has no problems', () => {
    useStore.setState({ currentPaperId: 'c' })
    render(<ValidationDialog />)

    expect(screen.getByText('No problems.')).toBeInTheDocument()
  })

  it('jumps to a field of the open paper, then closes', async () => {
    const user = userEvent.setup()
    render(<ValidationDialog />)

    await user.click(screen.getByText('Expected a number').closest('button') as HTMLElement)

    expect(st().currentPaperId).toBe('a')
    expect(st().pendingFieldJump).toBe('Finding[1]')
    expect(st().validationOpen).toBe(false)
  })

  it('keeps the dialog open when a paper is jumped to from the other papers list', async () => {
    const user = userEvent.setup()
    render(<ValidationDialog />)

    await user.click(screen.getByRole('button', { name: /Other papers/ }))
    await user.click(screen.getByRole('button', { name: 'Jump to this paper: Paper B' }))

    expect(st().currentPaperId).toBe('b')
    expect(st().validationOpen).toBe(true)
  })

  it('expands another paper to show its problems and jumps to one of them', async () => {
    const user = userEvent.setup()
    render(<ValidationDialog />)

    await user.click(screen.getByRole('button', { name: /Other papers/ }))
    const other = screen.getByRole('button', { name: /Other papers/ }).closest('section') as HTMLElement
    await user.click(within(other).getByText('Paper B', { selector: '.validation-paper-title' }))
    await user.click(within(other).getByRole('button', { name: /Finding is required/ }))

    expect(st().currentPaperId).toBe('b')
    expect(st().pendingFieldJump).toBe('Finding[0]')
    expect(st().validationOpen).toBe(false)
  })

  it('filters other papers by title', async () => {
    const user = userEvent.setup()
    render(<ValidationDialog />)

    await user.click(screen.getByRole('button', { name: /Other papers/ }))
    await user.type(screen.getByRole('textbox', { name: 'Filter other papers' }), 'zzz')

    expect(screen.getByText('No matching papers.')).toBeInTheDocument()
  })

  it('lists papers not started yet and offers a jump to each', async () => {
    const user = userEvent.setup()
    render(<ValidationDialog />)

    await user.click(screen.getByRole('button', { name: /Not started yet/ }))
    await user.click(screen.getByRole('button', { name: 'Jump to this paper: Paper C' }))

    expect(st().currentPaperId).toBe('c')
    expect(st().validationOpen).toBe(true)
  })

  it('goes back and forward through papers jumped to from this dialog', async () => {
    const user = userEvent.setup()
    render(<ValidationDialog />)

    const back = screen.getByRole('button', { name: 'No earlier paper to go back to' })
    expect(back).toHaveAttribute('aria-disabled', 'true')

    await user.click(screen.getByRole('button', { name: /Other papers/ }))
    await user.click(screen.getByRole('button', { name: 'Jump to this paper: Paper B' }))
    await user.click(screen.getByRole('button', { name: 'Back to the previous paper: Paper A' }))
    expect(st().currentPaperId).toBe('a')

    await user.click(screen.getByRole('button', { name: 'Forward to the next paper: Paper B' }))
    expect(st().currentPaperId).toBe('b')
  })

  it('closes on Escape and on the close button', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<ValidationDialog />)

    await user.keyboard('{Escape}')
    expect(st().validationOpen).toBe(false)
    unmount()

    useStore.setState({ validationOpen: true })
    render(<ValidationDialog />)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(st().validationOpen).toBe(false)
  })

  it('renders nothing while closed', () => {
    useStore.setState({ validationOpen: false })
    const { container } = render(<ValidationDialog />)

    expect(container).toBeEmptyDOMElement()
  })
})
