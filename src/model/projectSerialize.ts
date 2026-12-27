import { compactVisibleIf, type ResolvedDef } from './schema'
import { hasAnnotations, pruneTree, treeHoldsOrphans, type AnnotationValueTree } from './annotations'
import { strictConfigJson } from './strict'
import type { MetadataEditMode, SeatMetadata } from './metadata'
import { cleanPromptOverrides, type PromptOverrides } from './promptOverrides'
import type { Paper, Project, SeatLock } from './projectTypes'

// [impl->req~dat-530~1]
// [impl->req~dat-560~1]
export function pdfFolderFields(
  pdfFolder: string | undefined,
  crossrefLookup: boolean | undefined,
): { pdfFolder?: string; crossrefLookup?: boolean } {
  return { ...(pdfFolder ? { pdfFolder } : {}), ...(crossrefLookup ? { crossrefLookup: true } : {}) }
}

export function reviewMetadataField(
  m: Record<string, SeatMetadata> | undefined,
): { reviewMetadata?: Record<string, SeatMetadata> } {
  return m && Object.keys(m).length > 0 ? { reviewMetadata: m } : {}
}

export function reviewsLockField(
  m: Record<string, SeatLock> | undefined,
): { reviewsLock?: Record<string, SeatLock> } {
  return m && Object.keys(m).length > 0 ? { reviewsLock: m } : {}
}

export function metadataEditField(
  mode: MetadataEditMode | undefined,
): { metadataEdit?: MetadataEditMode } {
  return mode && mode !== 'off' ? { metadataEdit: mode } : {}
}

/** The root keys naming the schema version, written once there is one. */
function schemaVersionKeys(project: Project): Record<string, unknown> {
  return {
    ...(project.annotationsDir ? { annotationsDir: project.annotationsDir } : {}),
    ...(project.schemaVersion ? { schemaVersion: project.schemaVersion } : {}),
    ...(project.schemaHistory.length > 0 ? { schemaHistory: project.schemaHistory } : {}),
  }
}

// [impl->req~edt-110~1]
function promptOverridesField(o: PromptOverrides | undefined): { promptOverrides?: PromptOverrides } {
  const clean = cleanPromptOverrides(o)
  return clean ? { promptOverrides: clean } : {}
}

/** The project fields up to and including `config`, shared by the single-file and split writers. */
export function projectHead(project: Project): Record<string, unknown> {
  return {
    version: project.version,
    ...(project.title ? { title: project.title } : {}),
    // Only written when this project was actually imported from another —
    // an ordinary project stays exactly as clean as before this field existed.
    ...(project.provenance ? { provenance: project.provenance } : {}),
    // Likewise only written when a protocol was actually authored.
    ...(project.protocol ? { protocol: project.protocol } : {}),
    // Likewise only written when a schema comment was actually authored.
    ...(project.schemaInfo ? { schemaInfo: project.schemaInfo } : {}),
    ...schemaVersionKeys(project),
    // `ai`/`reviewers` are only written when they differ from the default, so
    // an ordinary or single-reviewer file stays exactly as clean as before.
    config: {
      // Derived projection of `config.screening.reasons` for a screening
      // project (see `Project.screening`), written so the file stays
      // self-describing.
      schema: dehydrateSchema(project.schema),
      ...(project.aiEnabled ? { ai: true } : {}),
      ...(project.finishCheckbox ? {} : { finishCheckbox: false }),
      ...(project.reviewers > 1 ? { reviewers: project.reviewers } : {}),
      ...(project.aiSeat ? { aiSeat: true } : {}),
      ...(project.screening ? { screening: { reasons: project.screening.reasons } } : {}),
      ...strictConfigJson(project.strict),
      ...metadataEditField(project.metadataEdit),
      ...pdfFolderFields(project.pdfFolder, project.crossrefLookup),
      ...promptOverridesField(project.promptOverrides),
    },
  }
}

/** The citation fields of a paper, in file order, shared by the single-file and split writers. */
export function paperHead(p: Paper): Record<string, unknown> {
  const paper: Record<string, unknown> = {
    id: p.id,
    title: p.title,
    authors: p.authors,
  }
  // Placed after authors, before doi, so a hand-read file reads like a
  // citation: who, when, where, then the identifiers.
  if (p.year !== undefined) paper.year = p.year
  if (p.venue) paper.venue = p.venue
  if (p.doi !== undefined) paper.doi = p.doi
  if (p.abstract !== undefined && p.abstract !== '') paper.abstract = p.abstract
  // Only written alongside a real abstract and only when true, so a typed
  // or imported abstract stays as clean as before this field existed.
  if (p.abstractFromPdf && p.abstract) paper.abstractFromPdf = true
  paper.pdf = p.pdf
  return paper
}

/** Plain string comparison on `id` — deterministic and independent of
 *  locale/collation settings, unlike title ordering (which also drifts if a
 *  reviewer ever edits a title after the file was first sorted). */
export function comparePapers(a: Paper, b: Paper): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Empty normalized trees exist in memory to bind the form to the schema, but
 * do not belong in a project file until a reviewer has recorded an answer. */
export function serializedTree(schema: ResolvedDef[], tree: AnnotationValueTree): AnnotationValueTree {
  // Orphans survive even when nothing in the current schema is answered —
  // otherwise removing the one field a reviewer had filled in would still be
  // what deletes their work. See `orphanedNodes`.
  return hasContent(schema, tree) ? pruneTree(schema, tree) : {}
}

/** Does this tree hold anything worth a file on disk — a real answer, or
 *  answers orphaned by a schema edit at any depth? `hasAnnotations` alone
 *  would drop the file, and with it the orphans. */
export function hasContent(schema: ResolvedDef[], tree: AnnotationValueTree): boolean {
  return hasAnnotations(schema, tree) || treeHoldsOrphans(schema, tree)
}

/**
 * Serialize a Project back to the on-disk JSON shape. `config` is written from
 * the resolved schema, annotations are pruned of trailing empties, and any
 * preserved `extra` fields are re-emitted.
 */
export function serializeProject(project: Project): string {
  const out: Record<string, unknown> = {
    ...projectHead(project),
    papers: [...project.papers].sort(comparePapers).map((p) => {
      const paper = paperHead(p)
      paper.annotations = serializedTree(project.schema, p.annotations)
      // Single-reviewer papers have no reviewer trees, so `reviews` stays empty
      // and is omitted below; `normalizeReviews` gives multi-reviewer papers a
      // skeleton for every reviewer, so this is never empty for them.
      // [impl->req~dat-170~1]
      // [impl->req~plt-40~1]
      const reviewKeys = Object.keys(p.reviews)
      if (reviewKeys.length > 0) {
        paper.reviews = Object.fromEntries(
          reviewKeys.sort((a, b) => Number(a) - Number(b)).map((k) => [k, serializedTree(project.schema, p.reviews[k])]),
        )
      }
      // Only written when non-empty, so a paper AI has never touched stays clean.
      if (p.aiUsage.length > 0) paper.aiUsage = p.aiUsage
      // Only written when non-empty, so a paper with no equality marks stays clean.
      if (p.equal.length > 0) paper.equal = p.equal
      // Same rule: an unmatched paper stays exactly as clean as before this
      // field existed.
      if (Object.keys(p.alignment).length > 0) paper.alignment = p.alignment
      // Same rule again: a paper Consolidation has never run on stays clean.
      if (p.consolidationSync) paper.consolidationSync = p.consolidationSync
      // Only written when non-empty, so a paper nobody has highlighted stays clean.
      if (p.marks.length > 0) paper.marks = p.marks
      const reviewMarkKeys = Object.keys(p.reviewMarks).filter((k) => p.reviewMarks[k].length > 0)
      if (reviewMarkKeys.length > 0) {
        paper.reviewMarks = Object.fromEntries(
          reviewMarkKeys.sort((a, b) => Number(a) - Number(b)).map((k) => [k, p.reviewMarks[k]]),
        )
      }
      // Only written when declared, so an unfinished paper stays as clean as
      // before this field existed — same rule as `aiUsage`/`equal`/`marks`.
      if (p.finished) paper.finished = true
      const finishedKeys = Object.keys(p.reviewsFinished).filter((k) => p.reviewsFinished[k])
      if (finishedKeys.length > 0) {
        paper.reviewsFinished = Object.fromEntries(
          finishedKeys.sort((a, b) => Number(a) - Number(b)).map((k) => [k, true]),
        )
      }
      Object.assign(paper, reviewMetadataField(p.reviewMetadata))
      Object.assign(paper, reviewsLockField(p.reviewsLock))
      // Every tree held here is at the project's version — it was carried
      // there on load — so reading this text back must not move it again.
      if (project.schemaVersion) {
        const v = project.schemaVersion
        paper.schemaVersions = {
          consolidated: v,
          'marks-consolidated': v,
          ...Object.fromEntries(Object.keys(p.reviews).map((k) => [`review-${k}`, v])),
          ...Object.fromEntries(Object.keys(p.reviewMarks).map((k) => [`marks-${k}`, v])),
        }
      }
      return { ...paper, ...p.extra }
    }),
    ...project.extra,
  }
  return JSON.stringify(out, null, 2)
}

// [impl->req~dat-400~1]
/** Convert ResolvedDef back to the compact on-disk AnnotationDef shape. */
export function dehydrateSchema(defs: ResolvedDef[]): unknown[] {
  return defs.map((d) => {
    const out: Record<string, unknown> = { name: d.name }
    if (d.type !== undefined) out.type = d.type
    if (d.min !== 1) out.min = d.min
    if (d.max !== 1) out.max = d.max
    if (d.description !== undefined) out.description = d.description
    if (d.options !== undefined) out.options = d.options
    if (d.required) out.required = true
    if (d.visibleIf !== undefined) out.visibleIf = compactVisibleIf(d.visibleIf)
    if (d.unique) out.unique = true
    if (d.uniqueBy !== undefined) out.uniqueBy = d.uniqueBy
    if (d.children.length > 0) out.children = dehydrateSchema(d.children)
    return out
  })
}
