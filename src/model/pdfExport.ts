// [impl->req~pdf-160~1]
/**
 * Derive an export file name from the original: `paper.pdf` →
 * `paper-annotated.pdf`. A name with no `.pdf` extension still gets one
 * (the export is always a PDF, regardless of what the source was named). A
 * name already ending in `-annotated` is left alone rather than
 * double-suffixed, so re-exporting an already-annotated export doesn't
 * produce `paper-annotated-annotated.pdf`.
 */
export function annotatedFileName(originalName: string): string {
  const m = /^(.*)\.pdf$/i.exec(originalName)
  const base = m ? m[1] : originalName
  if (/-annotated$/i.test(base)) return `${base}.pdf`
  return `${base}-annotated.pdf`
}
