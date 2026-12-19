import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useStore } from '../state/store'
import { CONSOLIDATION_SEAT } from '../git/seatOwner'
import { ReviewerPrompt } from './ReviewerPrompt'

const st = () => useStore.getState()

function projectJson(reviewers: number, papers: object[]) {
  return JSON.stringify({
    version: 1,
    title: 'My Review',
    config: { reviewers, schema: [{ name: 'Finding', type: 'string' }] },
    papers,
  })
}

const paper = (id: string) => ({ id, title: `Paper ${id}`, authors: [], pdf: `${id}.pdf`, annotations: {} })

beforeEach(() => {
  st().loadFromText(projectJson(2, [paper('a'), paper('b')]), null, 'test.json')
  useStore.setState({ currentReviewer: null, helpOpen: false })
})

describe('ReviewerPrompt', () => {
  it('offers one seat per reviewer and the consolidation seat, with no paper ready yet', () => {
    render(<ReviewerPrompt />)

    expect(screen.getByText('This review has 2 reviewers')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reviewer 1/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reviewer 2/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Consolidation/ })).toHaveTextContent('no papers ready yet')
  })

  it('selects the reviewer seat that was clicked', async () => {
    const user = userEvent.setup()
    render(<ReviewerPrompt />)

    await user.click(screen.getByRole('button', { name: /Reviewer 2/ }))

    expect(st().currentReviewer).toBe('2')
  })

  it('selects the consolidation seat when consolidation is clicked', async () => {
    const user = userEvent.setup()
    render(<ReviewerPrompt />)

    await user.click(screen.getByRole('button', { name: /Consolidation/ }))

    expect(st().currentReviewer).toBe(CONSOLIDATION_SEAT)
  })

  it('says there are no papers yet when the project has none', () => {
    st().loadFromText(projectJson(2, []), null, 'empty.json')
    useStore.setState({ currentReviewer: null })
    render(<ReviewerPrompt />)

    expect(screen.getByRole('button', { name: /Consolidation/ })).toHaveTextContent('no papers yet')
  })

  it('renders nothing when the project has a single reviewer', () => {
    st().loadFromText(projectJson(1, [paper('a')]), null, 'single.json')
    useStore.setState({ currentReviewer: null })
    const { container } = render(<ReviewerPrompt />)

    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing once a seat is already chosen', () => {
    useStore.setState({ currentReviewer: '1' })
    const { container } = render(<ReviewerPrompt />)

    expect(container).toBeEmptyDOMElement()
  })

  it('yields to the Help overlay', () => {
    useStore.setState({ helpOpen: true })
    const { container } = render(<ReviewerPrompt />)

    expect(container).toBeEmptyDOMElement()
  })
})
