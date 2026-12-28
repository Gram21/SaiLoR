import { describe, it, expect } from 'vitest'
import { annotatedFileName } from './pdfExport'

describe('annotatedFileName', () => {
  it('inserts -annotated before .pdf', () => {
    expect(annotatedFileName('paper.pdf')).toBe('paper-annotated.pdf')
  })

  it('is case-insensitive about the .pdf extension', () => {
    expect(annotatedFileName('paper.PDF')).toBe('paper-annotated.pdf')
  })

  it('appends .pdf when the original has no extension', () => {
    expect(annotatedFileName('paper')).toBe('paper-annotated.pdf')
  })

  it('does not double-suffix a name already ending in -annotated', () => {
    expect(annotatedFileName('paper-annotated.pdf')).toBe('paper-annotated.pdf')
  })

  it('handles a name with dots in the middle', () => {
    expect(annotatedFileName('my.paper.v2.pdf')).toBe('my.paper.v2-annotated.pdf')
  })

  it('only treats .pdf and -annotated at the very end as such', () => {
    expect(annotatedFileName('notes.pdf.txt')).toBe('notes.pdf.txt-annotated.pdf')
    expect(annotatedFileName('paper-annotated-v2.pdf')).toBe('paper-annotated-v2-annotated.pdf')
  })
})
