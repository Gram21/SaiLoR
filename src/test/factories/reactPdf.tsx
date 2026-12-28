import { useEffect, type ReactNode } from 'react'

export class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

export interface ReactPdfMockState {
  numPages: number
  pageRenders: number
  /** Optional per-page text generator; defaults to `Page ${n} sample text`. */
  pageText?: (pageNumber: number) => ReactNode
}

export function createReactPdfMockState(numPages = 3): ReactPdfMockState {
  return { numPages, pageRenders: 0 }
}

/** Factory for `vi.mock('react-pdf', () => createReactPdfMock(pdfState))` in jsdom tests. */
export function createReactPdfMock(state: ReactPdfMockState) {
  return {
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
        else onLoadSuccess?.({ numPages: state.numPages })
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
      state.pageRenders++
      useEffect(() => onRenderTextLayerSuccess?.(), [])
      return (
        <div
          data-testid={`pdf-page-${pageNumber}`}
          data-render-mode={renderMode}
          ref={inputRef}
          className={`react-pdf__Page ${className ?? ''}`}
        >
          <div className="react-pdf__Page__textContent">
            {state.pageText ? state.pageText(pageNumber) : <span>Page {pageNumber} sample text</span>}
          </div>
          {children}
        </div>
      )
    },
  }
}
