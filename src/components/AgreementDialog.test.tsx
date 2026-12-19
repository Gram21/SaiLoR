// [utest->req~con-440~1]
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useStore } from '../state/store'
import { AgreementDialog } from './AgreementDialog'

const st = () => useStore.getState()

/**
 * REQ-CON-330: the agreement dialog warns when a paper has a repeatable node
 * two or more reviewers recorded entries in, but Consolidation hasn't
 * reviewed yet (`needsAlignment` in `consolidate/readiness.ts`) — reading such
 * entries at a fixed index can read as disagreement between reviewers who
 * actually agreed, just in a different order.
 */
function projectJson(opts: { findingsConsolidated: boolean }) {
  const findingsInstance = (claim: string) => ({ children: { Claim: [{ value: claim }] } })
  return JSON.stringify({
    version: 1,
    title: 'My Review',
    config: {
      schema: [{ name: 'Findings', min: 1, max: null, children: [{ name: 'Claim', type: 'string' }] }],
      reviewers: 2,
    },
    papers: [
      {
        id: 'p1',
        title: 'A Paper',
        authors: [],
        pdf: 'a.pdf',
        annotations: opts.findingsConsolidated
          ? { Findings: [findingsInstance('A'), findingsInstance('B')] }
          : {},
        reviews: {
          '1': { Findings: [findingsInstance('A'), findingsInstance('B')] },
          '2': { Findings: [findingsInstance('B'), findingsInstance('A')] },
        },
      },
    ],
  })
}

beforeEach(() => {
  useStore.setState({ project: null, agreementOpen: false })
})

describe('AgreementDialog: unaligned-papers warning', () => {
  it('warns when two reviewers recorded repeatable entries Consolidation has not reviewed yet', () => {
    st().loadFromText(projectJson({ findingsConsolidated: false }), null, 'test.json')
    useStore.setState({ agreementOpen: true })
    render(<AgreementDialog />)
    expect(screen.getByRole('alert')).toHaveTextContent(/repeated entries/)
  })

  it('does not warn once Consolidation has recorded an answer for that node', () => {
    st().loadFromText(projectJson({ findingsConsolidated: true }), null, 'test.json')
    useStore.setState({ agreementOpen: true })
    render(<AgreementDialog />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('AgreementDialog: per-entry table (REQ-CON-440)', () => {
  it('lists each repeatable node with its entry count', () => {
    st().loadFromText(projectJson({ findingsConsolidated: false }), null, 'test.json')
    useStore.setState({ agreementOpen: true })
    render(<AgreementDialog />)
    expect(screen.getByRole('heading', { name: 'Per entry' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Findings' })).toBeInTheDocument()
  })
})

describe('AgreementDialog: selected fields', () => {
  it('shows a selected-fields value that follows the per-field checkboxes', () => {
    const j = JSON.parse(projectJson({ findingsConsolidated: true }))
    j.config.schema = [
      { name: 'A', type: 'string' },
      { name: 'B', type: 'string' },
    ]
    j.papers[0].annotations = {}
    j.papers[0].reviews = {
      '1': { A: [{ value: 'x' }], B: [{ value: 'x' }] },
      '2': { A: [{ value: 'x' }], B: [{ value: 'y' }] },
    }
    st().loadFromText(JSON.stringify(j), null, 'test.json')
    useStore.setState({ agreementOpen: true })
    render(<AgreementDialog />)
    expect(screen.getAllByText(/Selected fields \(2\/2\)/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByLabelText('Include B in the selected-fields agreement'))
    expect(screen.getAllByText(/Selected fields \(1\/2\)/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByLabelText('Include A in the selected-fields agreement'))
    expect(screen.getAllByText('No field selected.').length).toBeGreaterThan(0)
  })
})
