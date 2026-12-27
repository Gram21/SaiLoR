import type { Project, ProjectFileEntry } from './projectTypes'
import { loadProject } from './projectParse'
import { comparePapers, hasContent, paperHead, projectHead, serializedTree } from './projectSerialize'

// [impl->req~edt-110~1]
/**
 * Split a `Project` into the meta-only `project.json` body and the set of
 * per-paper annotation files it should reconcile on disk. Pure and
 * side-effect-free — `src-tauri/src/project.rs` does the actual fs writes/deletes, so
 * this stays unit-testable without touching a filesystem.
 */
export function splitProjectFiles(project: Project): { meta: unknown; files: ProjectFileEntry[] } {
  const files: ProjectFileEntry[] = []
  // Each file says which schema version its answers are written against.
  const stamp = project.schemaVersion ? { schemaVersion: project.schemaVersion } : {}
  const reviewerName = project.screening ? 'screening' : 'reviewer'
  const consolidatedName = project.screening ? 'screening-consolidated' : 'consolidated'
  const metaPapers = [...project.papers].sort(comparePapers).map((p) => {
    const paper = paperHead(p)

    // Configured range plus any reviewer number already kept despite falling
    // outside it — lowering `config.reviewers` must not be what deletes that
    // reviewer's tree (same promise `normalizeReviews` makes in memory).
    const reviewerSlots = new Set<number>()
    if (project.reviewers > 1) {
      for (let k = 1; k <= project.reviewers; k++) reviewerSlots.add(k)
    }
    for (const key of Object.keys(p.reviews)) reviewerSlots.add(Number(key))
    for (const key of Object.keys(p.reviewMarks)) reviewerSlots.add(Number(key))
    for (const key of Object.keys(p.reviewsFinished)) reviewerSlots.add(Number(key))
    for (const key of Object.keys(p.reviewMetadata ?? {})) reviewerSlots.add(Number(key))
    for (const key of Object.keys(p.reviewsLock ?? {})) reviewerSlots.add(Number(key))
    if (reviewerSlots.size > 0) {
      for (const k of [...reviewerSlots].sort((a, b) => a - b)) {
        const tree = p.reviews[String(k)]
        const has = tree !== undefined && hasContent(project.schema, tree)
        // Rides in the same per-reviewer file as that reviewer's tree, so it
        // never collides with another reviewer's save; it can also keep the
        // file alive alone — ticking the box then clearing a field still said
        // something, and dropping the file would un-say it.
        const finished = p.reviewsFinished[String(k)] === true
        const metadata = p.reviewMetadata?.[String(k)]
        const lock = p.reviewsLock?.[String(k)]
        files.push({
          relPath: `${p.id}/${reviewerName}-${k}.json`,
          text:
            has || finished || metadata || lock
              ? JSON.stringify(
                  {
                    ...stamp,
                    ...(has ? { annotations: serializedTree(project.schema, tree!) } : {}),
                    ...(finished ? { finished: true } : {}),
                    ...(metadata?.overrides ? { metadataOverrides: metadata.overrides } : {}),
                    ...(metadata?.ignored ? { metadataIgnored: metadata.ignored } : {}),
                    ...(lock?.finishedAt ? { finishedAt: lock.finishedAt } : {}),
                    ...(lock?.reopenedAt ? { reopenedAt: lock.reopenedAt } : {}),
                  },
                  null,
                  2,
                )
              : null,
        })
        const marks = p.reviewMarks[String(k)] ?? []
        files.push({
          relPath: `${p.id}/${marksFileName(project.screening !== null, String(k))}`,
          text: marks.length > 0 ? JSON.stringify({ ...stamp, marks }, null, 2) : null,
        })
      }
    }

    const consolidated: Record<string, unknown> = {}
    // [impl->req~plt-50~1]
    const hasConsolidatedAnnotations = hasContent(project.schema, p.annotations)
    if (hasConsolidatedAnnotations) consolidated.annotations = serializedTree(project.schema, p.annotations)
    if (p.aiUsage.length > 0) consolidated.aiUsage = p.aiUsage
    if (p.equal.length > 0) consolidated.equal = p.equal
    // Consolidation's own bookkeeping about all reviewers' entries — belongs
    // in the consolidated file since it can't be split into per-reviewer pieces.
    if (Object.keys(p.alignment).length > 0) consolidated.alignment = p.alignment
    // Same reason: it describes every reviewer's work at once.
    if (p.consolidationSync) consolidated.consolidationSync = p.consolidationSync
    if (p.finished) consolidated.finished = true
    files.push({
      relPath: `${p.id}/${consolidatedName}.json`,
      text: Object.keys(consolidated).length > 0 ? JSON.stringify({ ...stamp, ...consolidated }, null, 2) : null,
    })
    // Marks are reading notes, not screening/reviewer decisions, so they get
    // their own file family regardless of screening vs. annotation mode.
    files.push({
      relPath: `${p.id}/${marksFileName(project.screening !== null, 'consolidated')}`,
      text: p.marks.length > 0 ? JSON.stringify({ ...stamp, marks: p.marks }, null, 2) : null,
    })

    return { ...paper, ...p.extra }
  })

  const meta = {
    ...projectHead(project),
    papers: metaPapers,
    ...project.extra,
  }
  return { meta, files }
}

// [impl->req~plt-61~1]
/**
 * May the file currently holding `text` be deleted when the project no longer
 * needs that slot? Yes for empty/parseable JSON; no otherwise — an
 * unparseable file (e.g. mid git-conflict-markers) must survive, since the
 * loader treats it as absent and a save would otherwise unlink the only copy
 * of that reviewer's work.
 */
export function isDeletableAnnotationText(text: string): boolean {
  if (text.trim() === '') return true
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/**
 * Does this parsed `project.json` use the old single-file shape (papers carry
 * `annotations`/`reviews` inline) rather than the new meta-only shape? Used to
 * decide whether a project needs migrating to the split layout on open.
 */
export function isLegacyProjectShape(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null) return false
  const papers = (raw as { papers?: unknown }).papers
  if (!Array.isArray(papers)) return false
  return papers.some(
    (p) => typeof p === 'object' && p !== null && ('annotations' in p || 'reviews' in p),
  )
}

const REVIEWER_FILE = /^(?:reviewer|screening)-(\d+)\.json$/

// [impl->req~dat-172~1]
/**
 * A PDF-highlight file's name. Screening projects have their own
 * (`screening-marks-*`), like their decision files: a screening project and an
 * annotation project over the same papers can then share a folder without
 * ever writing the same file. `seat` is a reviewer number or `consolidated`.
 */
export function marksFileName(screening: boolean, seat: string): string {
  return `${screening ? 'screening-marks' : 'marks'}-${seat}.json`
}

// [impl->req~dat-172~1]
/**
 * The seat a highlight file holds for a project of this kind, or `null` when
 * it is not one. A screening project's highlight file from before they had
 * their own name (`marks-*`) is recognised as `legacy`: whether it really is
 * the screening project's is the caller's decision.
 */
export function parseMarksFileName(name: string, screening: boolean): { seat: string; legacy: boolean } | null {
  const own = (screening ? /^screening-marks-(\d+|consolidated)\.json$/ : /^marks-(\d+|consolidated)\.json$/).exec(name)
  if (own) return { seat: own[1], legacy: false }
  const old = screening ? /^marks-(\d+|consolidated)\.json$/.exec(name) : null
  return old ? { seat: old[1], legacy: true } : null
}

/**
 * The reverse of `splitProjectFiles`: `meta` plus the files it wrote
 * (`annotations/`-relative path and text), parsed the way opening the project
 * from disk would parse them.
 */
export function projectFromFiles(meta: unknown, files: Iterable<[string, string]>): Project {
  const papers = new Map<
    string,
    { consolidated?: unknown; reviewers: Map<string, unknown>; marksConsolidated?: unknown; reviewMarks: Map<string, unknown> }
  >()
  const screening = Boolean((meta as { config?: { screening?: unknown } } | null)?.config?.screening)
  const named = [...files].map(([relPath, text]) => {
    const slash = relPath.lastIndexOf('/')
    const name = relPath.slice(slash + 1)
    return { id: relPath.slice(0, slash), name, text, marks: parseMarksFileName(name, screening) }
  })
  // Old-style highlight files first, so a file under the kind's own name wins.
  named.sort((a, b) => Number(!a.marks?.legacy) - Number(!b.marks?.legacy))
  for (const { id, name, text, marks } of named) {
    let entry = papers.get(id)
    if (!entry) {
      entry = { reviewers: new Map(), reviewMarks: new Map() }
      papers.set(id, entry)
    }
    const value: unknown = JSON.parse(text)
    const reviewer = REVIEWER_FILE.exec(name)
    if (marks) {
      if (marks.seat === 'consolidated') entry.marksConsolidated = value
      else entry.reviewMarks.set(marks.seat, value)
    } else if (reviewer) entry.reviewers.set(reviewer[1], value)
    else entry.consolidated = value
  }
  return loadProject(assembleLegacyProjectJson(meta, papers))
}

/**
 * Reassemble a meta-only `project.json` plus its per-paper annotation files
 * into the legacy whole-project shape `loadProject` already parses — so the
 * read path reuses `loadProject`'s validation rather than duplicating it.
 * `paperFiles` holds each raw per-paper file, already `JSON.parse`d; a paper
 * with none on disk yet gets an empty entry.
 */
export function assembleLegacyProjectJson(
  meta: unknown,
  paperFiles: Map<
    string,
    {
      consolidated?: unknown
      reviewers: Map<string, unknown>
      marksConsolidated?: unknown
      reviewMarks: Map<string, unknown>
    }
  >,
): unknown {
  const m = meta as { papers?: unknown[] }
  const papers = Array.isArray(m.papers) ? m.papers : []
  return {
    ...(meta as object),
    papers: papers.map((p) => {
      if (typeof p !== 'object' || p === null || typeof (p as { id?: unknown }).id !== 'string') return p
      const id = (p as { id: string }).id
      const entry = paperFiles.get(id)
      const consolidated = (entry?.consolidated ?? {}) as {
        annotations?: unknown
        aiUsage?: unknown
        equal?: unknown
        alignment?: unknown
        consolidationSync?: unknown
        finished?: unknown
      }
      // Which schema version each file was written under, so the loader can
      // carry its answers across renames made since.
      const versionOf = (file: unknown) => (file as { schemaVersion?: unknown } | undefined)?.schemaVersion ?? null
      const schemaVersions: Record<string, unknown> = {}
      if (entry?.consolidated !== undefined) schemaVersions.consolidated = versionOf(entry.consolidated)
      if (entry?.marksConsolidated !== undefined) schemaVersions['marks-consolidated'] = versionOf(entry.marksConsolidated)
      for (const [k, v] of entry?.reviewers ?? []) schemaVersions[`review-${k}`] = versionOf(v)
      for (const [k, v] of entry?.reviewMarks ?? []) schemaVersions[`marks-${k}`] = versionOf(v)
      const reviews: Record<string, unknown> = {}
      const reviewsFinished: Record<string, unknown> = {}
      const reviewMetadata: Record<string, unknown> = {}
      const reviewsLock: Record<string, unknown> = {}
      for (const [k, v] of entry?.reviewers ?? []) {
        reviews[k] = (v as { annotations?: unknown })?.annotations ?? {}
        // Only lifted when actually declared — `loadProject` rejects anything
        // but literal `true` anyway.
        if ((v as { finished?: unknown })?.finished === true) reviewsFinished[k] = true
        const { metadataOverrides, metadataIgnored } = (v ?? {}) as { metadataOverrides?: unknown; metadataIgnored?: unknown }
        if (metadataOverrides !== undefined || metadataIgnored !== undefined) {
          reviewMetadata[k] = { overrides: metadataOverrides, ignored: metadataIgnored }
        }
        const { finishedAt, reopenedAt } = (v ?? {}) as { finishedAt?: unknown; reopenedAt?: unknown }
        if (finishedAt !== undefined || reopenedAt !== undefined) reviewsLock[k] = { finishedAt, reopenedAt }
      }
      const marksConsolidated = (entry?.marksConsolidated ?? {}) as { marks?: unknown }
      const reviewMarks: Record<string, unknown> = {}
      for (const [k, v] of entry?.reviewMarks ?? []) {
        reviewMarks[k] = (v as { marks?: unknown })?.marks ?? []
      }
      return {
        ...p,
        annotations: consolidated.annotations ?? {},
        ...(Object.keys(reviews).length > 0 ? { reviews } : {}),
        ...(consolidated.aiUsage !== undefined ? { aiUsage: consolidated.aiUsage } : {}),
        ...(consolidated.equal !== undefined ? { equal: consolidated.equal } : {}),
        ...(consolidated.alignment !== undefined ? { alignment: consolidated.alignment } : {}),
        ...(consolidated.consolidationSync !== undefined
          ? { consolidationSync: consolidated.consolidationSync }
          : {}),
        ...(marksConsolidated.marks !== undefined ? { marks: marksConsolidated.marks } : {}),
        ...(Object.keys(reviewMarks).length > 0 ? { reviewMarks } : {}),
        ...(consolidated.finished !== undefined ? { finished: consolidated.finished } : {}),
        ...(Object.keys(reviewsFinished).length > 0 ? { reviewsFinished } : {}),
        ...(Object.keys(reviewMetadata).length > 0 ? { reviewMetadata } : {}),
        ...(Object.keys(reviewsLock).length > 0 ? { reviewsLock } : {}),
        ...(Object.keys(schemaVersions).length > 0 ? { schemaVersions } : {}),
      }
    }),
  }
}
