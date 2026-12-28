import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { useStore } from '../state/store'
import { AnnotationPanel } from './AnnotationPanel'

const st = () => useStore.getState()

function projectJson() {
  return JSON.stringify({
    version: 1,
    title: 'My Review',
    config: {
      schema: [
        {
          name: 'Design',
          type: 'string',
          required: true,
          description: 'See https://example.com/protocol for details.',
        },
        {
          name: 'MultiLink',
          type: 'string',
          description: 'See https://a.com and https://b.com for details.',
        },
        {
          name: 'NoLink',
          type: 'string',
          description: 'Plain text description without a URL.',
        },
        { name: 'Plain', type: 'string' },
      ],
    },
    papers: [{ id: 'p1', title: 'A Paper', authors: [], pdf: 'a.pdf', annotations: {} }],
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('NodeName: required-field marker', () => {
  it('marks a required field, and leaves a non-required one unmarked', () => {
    st().loadFromText(projectJson(), null, 'test.json')
    st().selectPaper('p1')
    render(<AnnotationPanel />)

    expect(within(screen.getByText('Design')).getByTitle(/Required/)).toBeInTheDocument()
    expect(within(screen.getByText('Plain')).queryByTitle(/Required/)).toBeNull()
  })
})

describe('NodeName: field descriptions with links', () => {
  it('right-click opens a popover rendering the description with a real link', () => {
    st().loadFromText(projectJson(), null, 'test.json')
    st().selectPaper('p1')
    render(<AnnotationPanel />)

    fireEvent.contextMenu(screen.getByText('Design'))

    const popover = screen.getByRole('dialog', { name: 'Design description' })
    const link = within(popover).getByRole('link')
    expect(link).toHaveAttribute('href', 'https://example.com/protocol')
  })

  it('Ctrl/Cmd-click opens the URL only when the description contains exactly one link', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    st().loadFromText(projectJson(), null, 'test.json')
    st().selectPaper('p1')
    render(<AnnotationPanel />)

    fireEvent.click(screen.getByText('NoLink'), { ctrlKey: true })
    expect(openSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('MultiLink'), { ctrlKey: true })
    expect(openSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Design'), { ctrlKey: true })
    expect(openSpy).toHaveBeenCalledWith('https://example.com/protocol', '_blank', 'noopener,noreferrer')
  })
})
