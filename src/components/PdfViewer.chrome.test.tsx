import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, type ReactNode } from 'react'

/**
 * `PdfViewer` renders through `react-pdf`, which drives a real pdf.js worker
 * and canvas — neither exists in jsdom. This mock replaces just enough of
 * `react-pdf`'s public surface to exercise `PdfViewer`'s own chrome (zoom,
 * page navigation, jump history, search) without ever touching pdf.js: a
 * fake `Document` calls `onLoadSuccess({ numPages })` once mounted, and a
 * fake `Page` renders its `pageNumber` and `children` (the mark overlays and
 * text layer PdfViewer itself owns) into a plain div, plus a couple of fake
 * "text" spans so search/selection tests elsewhere have something to select.
 * This is the shared harness other `PdfViewer.*.test.tsx` files reuse.
 */
let mockNumPages = 3
let mockPageRenders = 0

vi.mock('react-pdf', () => ({
  Document: ({
    children,
    onLoadSuccess,
    onLoadError,
    file,
  }: {
    children: ReactNode
    onLoadSuccess?: (doc: { numPages: number }) => void
    onLoadError?: (err: Error) => void
    file: string | null
  }) => {
    useEffect(() => {
      if (file === 'error.pdf') onLoadError?.(new Error('broken pdf'))
      else onLoadSuccess?.({ numPages: mockNumPages })
    }, [file])
    if (file === 'error.pdf') return null
    return <div data-testid="pdf-document">{children}</div>
  },
  Page: ({
    pageNumber,
    children,
    inputRef,
    className,
    renderMode,
    onRenderTextLayerSuccess,
  }: {
    pageNumber: number
    className?: string
    renderMode?: string
    children?: ReactNode
    inputRef?: (el: HTMLDivElement | null) => void
    onRenderTextLayerSuccess?: () => void
  }) => {
    mockPageRenders++
    useEffect(() => onRenderTextLayerSuccess?.(), [])
    return (
      <div
        data-testid={`pdf-page-${pageNumber}`}
        data-render-mode={renderMode}
        ref={inputRef}
        className={`react-pdf__Page ${className ?? ''}`}
      >
        <div className="react-pdf__Page__textContent">
          <span>Page {pageNumber} sample text</span>
        </div>
        {children}
      </div>
    )
  },
}))

vi.mock('../platform/pdfjs', () => ({}))

// jsdom has no ResizeObserver; PdfViewer only reads the container's width
// from it, which stays 0 in jsdom either way.
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', MockResizeObserver)

const mockPlatform = {
  kind: 'browser' as const,
  getRecents: () => [],
  rememberProject: () => {},
  forgetRecent: () => [],
  checkRecents: async (e: unknown[]) => e,
  getOsInfo: () => null,
  needsPdfFolderGrant: () => false,
  getPdfSource: async () => ({ url: 'blob:fake-pdf-url' }),
}
vi.mock('../platform', () => ({ getPlatform: () => mockPlatform }))

const { useStore, PDF_ZOOM_MIN, PDF_ZOOM_MAX } = await import('../state/store')
const { safeSet } = await import('../state/settings')
const { PdfViewer } = await import('./PdfViewer')

const st = () => useStore.getState()

function projectJson() {
  return JSON.stringify({
    version: 1,
    title: 'My Review',
    config: { schema: [{ name: 'Relevant', type: 'boolean' }] },
    papers: [{ id: 'p1', title: 'A Paper', authors: ['Jane Doe'], pdf: 'a.pdf', annotations: {} }],
  })
}

beforeEach(() => {
  mockNumPages = 3
  safeSet('slr.pdf.singlePage', '0')
  st().loadFromText(projectJson(), null, 'test.json')
  st().selectPaper('p1')
})

describe('PdfViewer: renders the PDF (REQ-PDF-10)', () => {
  it('resolves the source and mounts one Page per document page', async () => {
    render(<PdfViewer />)
    expect(await screen.findByTestId('pdf-document')).toBeInTheDocument()
    expect(screen.getByTestId('pdf-page-1')).toBeInTheDocument()
    expect(screen.getByTestId('pdf-page-3')).toBeInTheDocument()
  })

  it('surfaces a load error instead of silently showing nothing', async () => {
    st().loadFromText(
      JSON.stringify({
        version: 1,
        config: { schema: [{ name: 'Relevant', type: 'boolean' }] },
        papers: [{ id: 'p2', title: 'Bad', authors: [], pdf: 'a.pdf', annotations: {} }],
      }),
      null,
      'test2.json',
    )
    st().selectPaper('p2')
    mockPlatform.getPdfSource = async () => ({ url: 'error.pdf' })
    render(<PdfViewer />)
    expect(await screen.findByText(/Could not load PDF: broken pdf/)).toBeInTheDocument()
    mockPlatform.getPdfSource = async () => ({ url: 'blob:fake-pdf-url' })
  })
})

describe('PdfViewer: zoom controls (REQ-PDF-20)', () => {
  it('zoom in/out/reset move the store\'s pdfZoom within its clamped range', async () => {
    render(<PdfViewer />)
    await screen.findByTestId('pdf-document')
    expect(st().pdfZoom).toBe(1)

    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(st().pdfZoom).toBeGreaterThan(1)

    await userEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
    expect(st().pdfZoom).toBe(1)

    for (let i = 0; i < 20; i++) await userEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(st().pdfZoom).toBe(PDF_ZOOM_MIN)

    act(() => st().resetPdfZoom())
    for (let i = 0; i < 20; i++) await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(st().pdfZoom).toBe(PDF_ZOOM_MAX)
  })
})

describe('PdfViewer: page navigation (REQ-PDF-30)', () => {
  it('typing a page number and pressing Enter scrolls the requested page into view', async () => {
    render(<PdfViewer />)
    await screen.findByTestId('pdf-document')
    const scrollIntoView = vi.fn()
    for (const p of [1, 2, 3]) {
      const el = screen.getByTestId(`pdf-page-${p}`)
      Object.defineProperty(el, 'scrollIntoView', { value: scrollIntoView, configurable: true })
    }

    const pageInput = screen.getByRole('textbox', { name: 'Current page' })
    await userEvent.clear(pageInput)
    await userEvent.type(pageInput, '2{Enter}')

    expect(scrollIntoView).toHaveBeenCalled()
  })

  it('Previous/Next page buttons step by one page, clamped to the document bounds', async () => {
    render(<PdfViewer />)
    await screen.findByTestId('pdf-document')
    for (const p of [1, 2, 3]) {
      Object.defineProperty(screen.getByTestId(`pdf-page-${p}`), 'scrollIntoView', {
        value: vi.fn(),
        configurable: true,
      })
    }
    const pageInput = screen.getByRole('textbox', { name: 'Current page' }) as HTMLInputElement

    await userEvent.click(screen.getByRole('button', { name: 'Previous page' }))
    await waitFor(() => expect(pageInput.value).toBe('1')) // already at page 1, does not go below it

    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() => expect(pageInput.value).toBe('2'))
  })
})

describe('PdfViewer: page memo', () => {
  it('changing the current page in continuous view does not re-render the pages', async () => {
    Element.prototype.scrollIntoView = vi.fn()
    render(<PdfViewer />)
    await screen.findByTestId('pdf-document')
    const pageInput = screen.getByRole('textbox', { name: 'Current page' }) as HTMLInputElement
    const before = mockPageRenders
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() => expect(pageInput.value).toBe('2'))
    expect(mockPageRenders).toBe(before)
  })
})

describe('PdfViewer: canvas window', () => {
  const mode = (n: number) => screen.getByTestId(`pdf-page-${n}`).dataset.renderMode

  it('draws canvases only near the current page but keeps every text layer', async () => {
    mockNumPages = 20
    Element.prototype.scrollIntoView = vi.fn()
    render(<PdfViewer />)
    await screen.findByTestId('pdf-document')
    expect(mode(1)).toBe('canvas')
    expect(mode(20)).toBe('none')
    expect(screen.getByText('Page 20 sample text')).toBeInTheDocument()
    const pageInput = screen.getByRole('textbox', { name: 'Current page' })
    await userEvent.clear(pageInput)
    await userEvent.type(pageInput, '15{Enter}')
    await waitFor(() => expect(mode(15)).toBe('canvas'))
    expect(mode(13)).toBe('canvas')
    expect(mode(12)).toBe('none')
    expect(mode(1)).toBe('none')
  })

  it('draws only the shown page in single-page view', async () => {
    mockNumPages = 5
    Element.prototype.scrollIntoView = vi.fn()
    render(<PdfViewer />)
    await screen.findByTestId('pdf-document')
    await userEvent.click(screen.getByRole('button', { name: 'Single-page view' }))
    expect(mode(1)).toBe('canvas')
    expect(mode(2)).toBe('none')
  })
})

describe('PdfViewer: single-page view (REQ-PDF-190)', () => {
  // [utest->req~pdf-190~1]
  it('shows one page and flips with the wheel only at the edge of the page', async () => {
    Element.prototype.scrollIntoView = vi.fn()
    render(<PdfViewer />)
    await screen.findByTestId('pdf-document')
    await userEvent.click(screen.getByRole('button', { name: 'Single-page view' }))
    expect(screen.getByTestId('pdf-page-1').className).not.toContain('pdf-page-hidden')
    expect(screen.getByTestId('pdf-page-2').className).toContain('pdf-page-hidden')
    const scroll = document.querySelector('.pdf-scroll') as HTMLElement
    const metrics = { scrollTop: 0, clientHeight: 100, scrollHeight: 300 }
    for (const [k, v] of Object.entries(metrics)) Object.defineProperty(scroll, k, { value: v, writable: true, configurable: true })
    act(() => void scroll.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true })))
    expect(screen.getByTestId('pdf-page-1').className).not.toContain('pdf-page-hidden')
    scroll.scrollTop = 200
    act(() => void scroll.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true })))
    expect(screen.getByTestId('pdf-page-2').className).not.toContain('pdf-page-hidden')
    expect(screen.getByTestId('pdf-page-1').className).toContain('pdf-page-hidden')
    expect(scroll.scrollTop).toBe(0)
  })
})
