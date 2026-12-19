import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useStore } from '../state/store'
import { DisagreementOverview } from './DisagreementOverview'

const st = () => useStore.getState()

function projectJson(reviewerTwo: string) {
  return JSON.stringify({
    version: 1,
    title: 'My Review',
    config: { reviewers: 2, schema: [{ name: 'Finding', type: 'string' }] },
    papers: [
      {
        id: 'a',
        title: 'Paper A',
        authors: [],
        pdf: 'a.pdf',
        annotations: {},
        reviews: { 1: { Finding: [{ value: 'yes' }] }, 2: { Finding: [{ value: reviewerTwo }] } },
      },
    ],
  })
}

beforeEach(() => {
  st().loadFromText(projectJson('no'), null, 'test.json')
  useStore.setState({ currentPaperId: 'a', disagreementsOpen: true, consolidationOverviewOpen: false })
})

describe('DisagreementOverview', () => {
  it('lists each field the reviewers answered differently, with every answer', () => {
    render(<DisagreementOverview />)

    expect(screen.getByText(/Disagreements for Paper A/)).toBeInTheDocument()
    expect(screen.getByText('1 to resolve')).toBeInTheDocument()
    expect(screen.getByText('R1')).toBeInTheDocument()
    expect(screen.getByText('yes')).toBeInTheDocument()
    expect(screen.getByText('R2')).toBeInTheDocument()
    expect(screen.getByText('no')).toBeInTheDocument()
  })

  it('says there is nothing to resolve when the reviewers agree', () => {
    st().loadFromText(projectJson('yes'), null, 'agree.json')
    useStore.setState({ currentPaperId: 'a', disagreementsOpen: true })
    render(<DisagreementOverview />)

    expect(screen.getByText('None')).toBeInTheDocument()
    expect(screen.getByText(/there is nothing to reconcile/)).toBeInTheDocument()
  })

  it('opens the field in Consolidation when its row is clicked', async () => {
    const user = userEvent.setup()
    render(<DisagreementOverview />)

    await user.click(screen.getByRole('button', { name: /Finding/ }))

    expect(st().consolidationTarget).toMatchObject({ name: 'Finding' })
    expect(st().returnToDisagreements).toBe(true)
    expect(st().disagreementsOpen).toBe(false)
  })

  it('switches to the consolidation overview from its button', async () => {
    const user = userEvent.setup()
    render(<DisagreementOverview />)

    await user.click(screen.getByRole('button', { name: 'Overview' }))

    expect(st().consolidationOverviewOpen).toBe(true)
    expect(st().disagreementsOpen).toBe(false)
  })

  it('closes on the close button and on Escape', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<DisagreementOverview />)

    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(st().disagreementsOpen).toBe(false)
    unmount()

    useStore.setState({ disagreementsOpen: true })
    render(<DisagreementOverview />)
    await user.keyboard('{Escape}')
    expect(st().disagreementsOpen).toBe(false)
  })

  it('renders nothing while closed', () => {
    useStore.setState({ disagreementsOpen: false })
    const { container } = render(<DisagreementOverview />)

    expect(container).toBeEmptyDOMElement()
  })
})
