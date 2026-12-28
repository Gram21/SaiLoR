import '@testing-library/jest-dom/vitest'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DemoBanner } from './DemoBanner'

afterEach(() => {
  vi.doUnmock('../demo/schemaMode')
  vi.resetModules()
})

// [utest->req~plt-448~1]
// [utest->req~plt-455~1]
describe('DemoBanner', () => {
  it('shows a non-saving demo notice and links to the releases page', () => {
    render(<DemoBanner />)
    expect(screen.getByRole('status')).toHaveTextContent(/nothing is saved/i)
    expect(screen.getByRole('link', { name: /Download the app/i })).toHaveAttribute(
      'href',
      'https://github.com/Gram21/SaiLoR/releases',
    )
  })

  it('folds into a chip when hidden, and the chip brings the notice back', async () => {
    const user = userEvent.setup()
    render(<DemoBanner />)
    await user.click(screen.getByRole('button', { name: 'Hide the demo notice' }))
    expect(screen.queryByRole('status')).toBeNull()
    const chip = screen.getByRole('button', { name: 'Demo' })
    await user.click(chip)
    expect(screen.getByRole('status')).toBeInTheDocument()
  })

  it('links back to the project page from the notice and while the notice is folded', async () => {
    const user = userEvent.setup()
    render(<DemoBanner />)
    expect(screen.getByRole('link', { name: /Back to project page/i })).toHaveAttribute('href', '../')
    await user.click(screen.getByRole('button', { name: 'Hide the demo notice' }))
    expect(screen.getByRole('link', { name: /Back to project page/i })).toHaveAttribute('href', '../')
    expect(screen.getByRole('button', { name: 'Demo' })).toBeInTheDocument()
  })
})

// [utest->req~plt-456~1]
describe('DemoBanner in the schema editor demo', () => {
  it('notes that saving downloads project.json and keeps the link back', async () => {
    vi.resetModules()
    vi.doMock('../demo/schemaMode', () => ({ DEMO_SCHEMA_MODE: true }))
    const { DemoBanner: SchemaDemoBanner } = await import('./DemoBanner')
    render(<SchemaDemoBanner />)
    expect(screen.getByRole('status')).toHaveTextContent(/project\.json/i)
    expect(screen.getByRole('link', { name: /Back to project page/i })).toHaveAttribute('href', '../')
  })
})
