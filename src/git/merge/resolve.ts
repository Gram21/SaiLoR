import { produce } from 'immer'
import type { ResolvedDef, ScreeningConfig } from '../../model/schema'
import type { FieldValue } from '../../model/annotations'
import {
  loadProject,
  serializeProject,
  type Project,
  type ProjectProvenance,
  type ProjectProtocol,
} from '../../model/project'
import type { MetadataEditMode } from '../../model/metadata'
import { cleanPromptOverrides, type PromptOverrides } from '../../model/promptOverrides'
import { errorMessage } from '../../platform/errors'
import { valueToString, writeAnnotationValue, writePaperMeta } from '../treeHelpers'
import { PROTOCOL_KEYS, type FieldConflict, type Resolutions } from './types'
import { applySchemaRow, parseSchemaCanonical, withPathIds } from './schema'

/** `config.reviewers`' own limit (see `projectSchema`). */
const MAX_REVIEWERS = 10

/**
 * Why a resolved merge could not be saved, or `null`. A schema combined node
 * by node can come out as something neither side had and the loader refuses —
 * a group left with no children, fixed choices on a number — and saving that
 * would leave a project nobody can open. Checked by the same round trip a
 * save and reopen would make.
 */
export function mergeResultProblem(project: Project): string | null {
  try {
    loadProject(serializeProject(project))
    return null
  } catch (err) {
    return errorMessage(err)
  }
}

type ProjectApplier = (draft: Project, value: FieldValue, chosen: unknown) => void

const PROJECT_FIELD_APPLIERS: Record<string, ProjectApplier> = {
  title: (draft, value) => {
    const s = valueToString(value).trim()
    draft.title = s || undefined
  },
  schemaInfo: (draft, value) => {
    const s = valueToString(value).trim()
    draft.schemaInfo = s || null
  },
  aiEnabled: (draft, value) => {
    draft.aiEnabled = value === true
  },
  aiSeat: (draft, value) => {
    draft.aiSeat = value === true
  },
  finishCheckbox: (draft, value) => {
    draft.finishCheckbox = value === true
  },
  reviewers: (draft, value) => {
    if (typeof value === 'number') draft.reviewers = Math.min(MAX_REVIEWERS, Math.max(1, Math.round(value)))
  },
  screening: (draft, _value, chosen) => {
    const side = chosen as { screening: ScreeningConfig | null; schema: ResolvedDef[] }
    draft.screening = side.screening
    draft.schema = side.schema
  },
  annotationsDir: (draft, _value, chosen) => {
    draft.annotationsDir = (chosen as string | null) ?? null
  },
  provenance: (draft, _value, chosen) => {
    draft.provenance = (chosen as ProjectProvenance | null) ?? null
  },
  metadataEdit: (draft, _value, chosen) => {
    if (chosen === 'off') delete draft.metadataEdit
    else draft.metadataEdit = chosen as MetadataEditMode
  },
  pdfFolder: (draft, _value, chosen) => {
    if (chosen) draft.pdfFolder = chosen as string
    else delete draft.pdfFolder
  },
}

function applyProjectConflict(draft: Project, canonical: string, value: FieldValue, chosen: unknown): void {
  const applier = PROJECT_FIELD_APPLIERS[canonical]
  if (applier) {
    applier(draft, value, chosen)
    return
  }
  if (canonical.startsWith('protocol.')) {
    const key = canonical.slice('protocol.'.length) as (typeof PROTOCOL_KEYS)[number]
    const text = valueToString(value)
    const next: ProjectProtocol = { ...(draft.protocol ?? {}) }
    if (key === 'searchDate' || key === 'notes') {
      const s = text.trim()
      if (s) next[key] = s
      else delete next[key]
    } else {
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
      if (lines.length > 0) next[key] = lines
      else delete next[key]
    }
    draft.protocol = Object.keys(next).length > 0 ? next : null
  } else if (canonical.startsWith('promptOverrides.')) {
    // [impl->req~llm-795~1]
    const key = canonical.slice('promptOverrides.'.length)
    const text = valueToString(value)
    const next: PromptOverrides = { ...draft.promptOverrides, fieldHelp: { ...draft.promptOverrides?.fieldHelp } }
    if (key === 'role' || key === 'examples') next[key] = text
    else if (key.startsWith('fieldHelp.')) next.fieldHelp![key.slice('fieldHelp.'.length)] = text
    const clean = cleanPromptOverrides(next)
    if (clean) draft.promptOverrides = clean
    else delete draft.promptOverrides
  } else if (canonical.startsWith('extra.')) {
    const key = canonical.slice('extra.'.length)
    if (chosen === undefined) delete draft.extra[key]
    else draft.extra[key] = chosen
  }
}

function applyOne(draft: Project, conflict: FieldConflict, value: FieldValue): void {
  // A choice row's value names a side; what that side had is in `payload`.
  const chosen = conflict.payload ? conflict.payload[value === 'theirs' ? 'theirs' : 'ours'] : undefined
  if (conflict.tree.kind === 'schema') {
    applySchemaRow(draft, conflict, value, chosen)
    return
  }
  if (conflict.tree.kind === 'project') {
    applyProjectConflict(draft, conflict.canonical, value, chosen)
    return
  }

  const paper = draft.papers.find((p) => p.id === conflict.paperId)
  if (!paper) return

  if (conflict.tree.kind === 'paper') {
    if (conflict.canonical.startsWith('extra.')) {
      const key = conflict.canonical.slice('extra.'.length)
      if (chosen === undefined) delete paper.extra[key]
      else paper.extra[key] = chosen
      return
    }
    writePaperMeta(paper, conflict.canonical, value, { writeAbstractFromPdf: true })
    return
  }

  writeAnnotationValue(draft, conflict.paperId, conflict.tree, conflict.canonical, value)
}

/**
 * Write the reviewer's choices into the merged project. An id with no
 * resolution keeps `mergeProjects`'s value; a resolution for an id not in
 * `conflicts` is ignored (stale merge).
 *
 * Uses immer's `produce` (already a dependency, handles a frozen input like a
 * Zustand store hands over) rather than `structuredClone` or
 * `JSON.parse(JSON.stringify(...))`, which drops `undefined`-valued keys that
 * `deepEqualJson` cares about.
 */
export function applyResolutions(
  merged: Project,
  conflicts: FieldConflict[],
  resolutions: Resolutions,
): Project {
  const byId = new Map(conflicts.map((c) => [c.id, c]))
  // A field's rename last: every other row addresses it by the name it has
  // in `merged`.
  const isRename = (id: string) => {
    const c = byId.get(id)
    return c?.tree.kind === 'schema' && parseSchemaCanonical(c.canonical)?.part === 'rename'
  }
  const ordered = Object.entries(resolutions).sort(([a], [b]) => Number(isRename(a)) - Number(isRename(b)))
  const resolved = produce(merged, (draft) => {
    for (const [id, value] of ordered) {
      const conflict = byId.get(id)
      if (conflict) applyOne(draft as Project, conflict, value)
    }
  })
  return { ...resolved, schema: withPathIds(resolved.schema) }
}
