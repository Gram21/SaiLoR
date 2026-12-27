// [impl->req~llm-470~1]
import type { ResolvedDef, ScreeningConfig } from '../../model/schema'
import {
  deepEqualJson,
  type Project,
  type ProjectProvenance,
  type ProjectProtocol,
} from '../../model/project'
import { t } from '../../i18n'
import type { MetadataEditMode } from '../../model/metadata'
import { ignoredPdfsOf } from '../../model/pdfFolder'
import { cleanPromptOverrides, type PromptOverrides } from '../../model/promptOverrides'
import { mergeHistories } from '../../model/schemaVersion'
import {
  PROTOCOL_KEYS,
  PROTOCOL_LABELS,
  conflictId,
  extraChoice,
  merge3,
  sOrNull,
  treeLabel,
  type FieldConflict,
  type MergeNote,
  type MergeNoteKind,
  type MergeOutcome,
  type MergeTree,
  type Resolutions,
} from './types'
import { mergeEqual, mergePapers, metadataEditField } from './paper'
import {
  atHistory,
  mergeSchemaDefs,
  mergedSchemaVersion,
  renameClashes,
  schemaCanonical,
  schemaRemovalNote,
  withMoves,
  withPathIds,
} from './schema'
import { applyResolutions, mergeResultProblem } from './resolve'

export {
  merge3,
  conflictId,
  treeLabel,
  applyResolutions,
  mergeResultProblem,
  type MergeTree,
  type FieldConflict,
  type MergeNoteKind,
  type MergeNote,
  type MergeOutcome,
  type Resolutions,
}

/**
 * Field-level three-way merge for git support. Takes a parsed `Project` at the
 * merge base (`null` if added independently on both branches) plus the two
 * divergent copies, and returns a merged project with conflicts for the
 * resolution dialog, or a refusal naming what couldn't be reconciled.
 *
 * The one rule, at every granularity down to a single field: a side that did
 * not change a value away from the base does not get a vote on it. See `merge3`.
 */

function refusalDetail(key: string): string {
  // A stranded repeatable-node edit names specifics a generic message would
  // garble, so it pushes its finished sentence instead of a key.
  if (key.startsWith('verbatim:')) return key.slice('verbatim:'.length)
  if (key === 'version') return t('git.merge.versionChanged')
  return t('git.merge.keyChanged', { key })
}

function refused(refusals: string[]): MergeOutcome {
  return {
    kind: 'refused',
    reason: t('git.merge.refusedReason'),
    details: refusals.map(refusalDetail),
  }
}

/** True when `side` differs from `base` — used only to decide whether a note
 *  is worth showing ("the remote changed X"), never to decide a value. */
function changedFromBase(base: unknown, side: unknown): boolean {
  return !deepEqualJson(base, side)
}

const eqStrict = <T,>(a: T, b: T) => a === b

function mergeProtocol(
  base: Project | null,
  ours: Project,
  theirs: Project,
  projectRow: (canonical: string, label: string, row: Pick<FieldConflict, 'type' | 'base' | 'ours' | 'theirs'>) => void,
): ProjectProtocol | null {
  const protocol: ProjectProtocol = {}
  for (const key of PROTOCOL_KEYS) {
    const pick = (p: ProjectProtocol | null | undefined) => p?.[key]
    const m = merge3<unknown>(pick(base?.protocol), pick(ours.protocol), pick(theirs.protocol), deepEqualJson)
    const text = (v: unknown) => (Array.isArray(v) ? v.join('\n') : typeof v === 'string' ? v : '')
    const value = m ? m.value : pick(ours.protocol)
    if (value !== undefined) (protocol as Record<string, unknown>)[key] = value
    if (!m) {
      projectRow(`protocol.${key}`, t(PROTOCOL_LABELS[key]), {
        type: 'string',
        base: text(pick(base?.protocol)),
        ours: text(pick(ours.protocol)),
        theirs: text(pick(theirs.protocol)),
      })
    }
  }
  return Object.keys(protocol).length > 0 ? protocol : null
}

function mergeRootExtra(
  base: Project | null,
  ours: Project,
  theirs: Project,
  conflicts: FieldConflict[],
): Record<string, unknown> {
  const keys = new Set([...Object.keys(base?.extra ?? {}), ...Object.keys(ours.extra), ...Object.keys(theirs.extra)])
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    // [impl->req~git-600~1]
    if (k === 'ignoredPdfs') {
      const ignored = mergeEqual(base ? ignoredPdfsOf(base) : undefined, ignoredPdfsOf(ours), ignoredPdfsOf(theirs))
      if (ignored.length > 0) out[k] = ignored
      continue
    }
    // [impl->req~git-256~1]
    const m = merge3<unknown>(base?.extra[k], ours.extra[k], theirs.extra[k], deepEqualJson)
    if (!m) conflicts.push(extraChoice('', '', { kind: 'project' }, k, ours.extra[k], theirs.extra[k]))
    // [impl->req~git-256~1]
    const value = m ? m.value : ours.extra[k]
    if (value !== undefined) out[k] = value
  }
  return out
}

function mergePromptOverrides(
  base: Project | null,
  ours: Project,
  theirs: Project,
  projectRow: (canonical: string, label: string, row: Pick<FieldConflict, 'type' | 'base' | 'ours' | 'theirs'>) => void,
): PromptOverrides | undefined {
  // [impl->req~llm-795~1]
  const out: PromptOverrides = {}
  const promptRow = (
    canonical: string,
    label: string,
    pick: (o: PromptOverrides | undefined) => string | undefined,
    put: (v: string) => void,
  ) => {
    const m = merge3<string | undefined>(pick(base?.promptOverrides), pick(ours.promptOverrides), pick(theirs.promptOverrides), eqStrict)
    const value = m ? m.value : pick(ours.promptOverrides)
    if (value !== undefined) put(value)
    if (!m) {
      projectRow(canonical, label, {
        type: 'string',
        base: sOrNull(pick(base?.promptOverrides)),
        ours: sOrNull(pick(ours.promptOverrides)),
        theirs: sOrNull(pick(theirs.promptOverrides)),
      })
    }
  }
  promptRow('promptOverrides.role', t('git.merge.row.promptRole'), (o) => o?.role, (v) => { out.role = v })
  promptRow('promptOverrides.examples', t('git.merge.row.promptExamples'), (o) => o?.examples, (v) => { out.examples = v })
  const helpPaths = new Set([base, ours, theirs].flatMap((p) => Object.keys(p?.promptOverrides?.fieldHelp ?? {})))
  for (const path of [...helpPaths].sort()) {
    promptRow(`promptOverrides.fieldHelp.${path}`, t('git.merge.row.promptFieldHelp', { path }), (o) => o?.fieldHelp?.[path], (v) => {
      out.fieldHelp = { ...out.fieldHelp, [path]: v }
    })
  }
  return cleanPromptOverrides(out)
}

/**
 * The whole merge. `base === null` means the project file didn't exist at the
 * merge base (added on both branches independently); every base value then
 * reads as absent/empty.
 */
export function mergeProjects(base: Project | null, oursIn: Project, theirsIn: Project): MergeOutcome {
  // One history for all three, and every side brought up to it: a field one
  // side renamed and the other edited is then the same field on both sides.
  const history = mergeHistories(
    mergeHistories(oursIn.schemaHistory, theirsIn.schemaHistory),
    base?.schemaHistory ?? [],
  )
  // A field both sides renamed differently starts out under our name, with
  // the other side's answers brought to it, so its answers merge field by
  // field; the reviewer then decides which name it keeps.
  const clashes = renameClashes(history, base, oursIn, theirsIn)
  const toOurs = clashes.map((c) => ({ from: c.theirs, to: c.ours }))
  const ours = atHistory(oursIn, history)
  const theirs = withMoves(atHistory(theirsIn, history), toOurs)
  base = base && withMoves(atHistory(base, history), toOurs)
  const version = mergedSchemaVersion(history, ours.schemaVersion, theirs.schemaVersion)
  // Recorded in the merge's own version, so a file arriving later from the
  // other branch lands under the same name.
  const mergeEntry = version.history.find((e) => e.id === version.id && e.parents.length === 2)
  if (mergeEntry && toOurs.length > 0) {
    version.history = version.history.map((e) => (e === mergeEntry ? { ...e, moves: [...e.moves, ...toOurs] } : e))
  }

  const conflicts: FieldConflict[] = []
  const notes: MergeNote[] = []
  for (const c of clashes) {
    const canonical = schemaCanonical(c.ours, 'rename')
    conflicts.push({
      id: conflictId('', { kind: 'schema' }, canonical),
      paperId: '',
      paperTitle: '',
      tree: { kind: 'schema' },
      canonical,
      label: `${c.base.join(' › ')} — ${t('git.merge.schema.renamed')}`,
      type: 'choice',
      base: null,
      ours: 'ours',
      theirs: 'theirs',
      oursText: t('git.merge.schema.callIt', { name: c.ours.join(' › ') }),
      theirsText: t('git.merge.schema.callIt', { name: c.theirs.join(' › ') }),
      payload: { ours: null, theirs: { from: c.ours, to: c.theirs } },
    })
  }

  // The one thing with no answer at all: the file format itself.
  const versionM = merge3<number | undefined>(base?.version, ours.version, theirs.version, eqStrict)
  if (!versionM) return refused(['version'])

  const projectRow = (canonical: string, label: string, row: Pick<FieldConflict, 'type' | 'base' | 'ours' | 'theirs'>) =>
    conflicts.push({
      id: conflictId('', { kind: 'project' }, canonical),
      paperId: '',
      paperTitle: '',
      tree: { kind: 'project' },
      canonical,
      label,
      ...row,
    })
  // [impl->req~git-300~1]
  const projectChoice = <T,>(canonical: string, label: string, ov: T, tv: T, describe: (v: T) => string) =>
    conflicts.push({
      id: conflictId('', { kind: 'project' }, canonical),
      paperId: '',
      paperTitle: '',
      tree: { kind: 'project' },
      canonical,
      label,
      type: 'choice',
      base: null,
      ours: 'ours',
      theirs: 'theirs',
      oursText: describe(ov),
      theirsText: describe(tv),
      payload: { ours: ov, theirs: tv },
    })

  const mergeChoice = <T,>(
    canonical: string,
    label: string,
    bv: T,
    ov: T,
    tv: T,
    eq: (a: T, b: T) => boolean,
    describe: (v: T) => string,
  ): T => {
    const m = merge3(bv, ov, tv, eq)
    if (!m) projectChoice(canonical, label, ov, tv, describe)
    return m ? m.value : ov
  }

  // [impl->req~dat-285~1]
  const aiM = merge3<boolean | undefined>(base?.aiEnabled, ours.aiEnabled, theirs.aiEnabled, eqStrict)
  if (!aiM) projectRow('aiEnabled', t('git.merge.row.aiEnabled'), { type: 'boolean', base: base?.aiEnabled ?? null, ours: ours.aiEnabled, theirs: theirs.aiEnabled })

  // [impl->req~dat-285~1]
  const aiSeatM = merge3<boolean | undefined>(base?.aiSeat, ours.aiSeat, theirs.aiSeat, eqStrict)
  if (!aiSeatM) {
    projectRow('aiSeat', t('git.merge.row.aiSeat'), {
      type: 'boolean',
      base: base?.aiSeat ?? null,
      ours: ours.aiSeat,
      theirs: theirs.aiSeat,
    })
  }

  const finishM = merge3<boolean | undefined>(base?.finishCheckbox, ours.finishCheckbox, theirs.finishCheckbox, eqStrict)
  if (!finishM) {
    projectRow('finishCheckbox', t('git.merge.row.finishCheckbox'), {
      type: 'boolean',
      base: base?.finishCheckbox ?? null,
      ours: ours.finishCheckbox,
      theirs: theirs.finishCheckbox,
    })
  }

  const reviewersM = merge3<number | undefined>(base?.reviewers, ours.reviewers, theirs.reviewers, eqStrict)
  if (!reviewersM) {
    projectRow('reviewers', t('git.merge.row.reviewers'), { type: 'number', base: base?.reviewers ?? null, ours: ours.reviewers, theirs: theirs.reviewers })
  }

  // A screening project's schema is derived from its reasons, so the two are
  // one decision; a node-by-node merge would only restate the reasons list.
  const screening = ours.screening !== null || theirs.screening !== null || (base?.screening ?? null) !== null
  let screeningValue: ScreeningConfig | null = ours.screening
  let schema: ResolvedDef[]
  if (screening) {
    const screeningM = merge3<ScreeningConfig | null>(base?.screening ?? null, ours.screening, theirs.screening, deepEqualJson)
    const describe = (v: { screening: ScreeningConfig | null }) =>
      v.screening
        ? t('git.merge.screeningReasons', { reasons: v.screening.reasons.join(', ') })
        : t('git.merge.notScreening')
    if (screeningM) {
      screeningValue = screeningM.value
      schema = deepEqualJson(screeningM.value, ours.screening) ? ours.schema : theirs.schema
    } else {
      projectChoice(
        'screening',
        t('git.merge.row.screening'),
        { screening: ours.screening, schema: ours.schema },
        { screening: theirs.screening, schema: theirs.schema },
        describe,
      )
      schema = ours.schema
    }
  } else {
    schema = mergeSchemaDefs(base?.schema, ours.schema, theirs.schema, [], conflicts)
  }

  const annotationsDirValue = mergeChoice<string | null>(
    'annotationsDir',
    t('git.merge.row.annotationsDir'),
    base?.annotationsDir ?? null,
    ours.annotationsDir,
    theirs.annotationsDir,
    eqStrict,
    (v) => `${v ?? 'annotations'}/`,
  )

  const provenanceValue = mergeChoice<ProjectProvenance | null>(
    'provenance',
    t('git.merge.row.provenance'),
    base?.provenance ?? null,
    ours.provenance,
    theirs.provenance,
    deepEqualJson,
    (v) =>
      v
        ? t('git.merge.provenance', { source: v.source.title ?? v.source.file, date: v.importedAt.slice(0, 10) })
        : t('git.merge.notRecorded'),
  )

  const protocol = mergeProtocol(base, ours, theirs, projectRow)
  const mergedRootExtra = mergeRootExtra(base, ours, theirs, conflicts)
  const strictM = merge3(base?.strict, ours.strict, theirs.strict, deepEqualJson)
  const strict = strictM ? strictM.value : ours.strict

  // [impl->req~git-580~1]
  const metadataEditValue = mergeChoice<MetadataEditMode>(
    'metadataEdit',
    t('editor.project.metadataEdit'),
    base?.metadataEdit ?? 'off',
    ours.metadataEdit ?? 'off',
    theirs.metadataEdit ?? 'off',
    eqStrict,
    (v) => (v === 'annotation' ? t('editor.project.metadataEditAnnotation') : t('editor.project.metadataEditOff')),
  )

  const pdfFolder = mergeChoice<string | undefined>(
    'pdfFolder',
    t('editor.project.pdfFolder'),
    base?.pdfFolder,
    ours.pdfFolder,
    theirs.pdfFolder,
    eqStrict,
    (v) => (v ? `${v}/` : t('editor.project.notSet')),
  )

  const crossrefM = merge3<boolean>(base?.crossrefLookup === true, ours.crossrefLookup === true, theirs.crossrefLookup === true, eqStrict)

  const removalNote = schemaRemovalNote(base, schema, ours, theirs)
  if (removalNote) notes.push(removalNote)
  if (!changedFromBase(base?.schema, ours.schema) && changedFromBase(base?.schema, theirs.schema)) {
    notes.push({ kind: 'schema-remote', message: t('git.merge.schemaRemote') })
  }
  if (reviewersM && !changedFromBase(base?.reviewers, ours.reviewers) && changedFromBase(base?.reviewers, theirs.reviewers)) {
    notes.push({ kind: 'reviewers-remote', message: t('git.merge.reviewersRemote') })
  }
  if (screening && !changedFromBase(base?.screening, ours.screening) && changedFromBase(base?.screening, theirs.screening)) {
    notes.push({ kind: 'screening-remote', message: t('git.merge.screeningRemote') })
  }

  const titleM = merge3<string | undefined>(base?.title, ours.title, theirs.title, eqStrict)
  const title = titleM ? titleM.value : ours.title
  if (!titleM) {
    projectRow('title', t('git.merge.row.title'), { type: 'string', base: sOrNull(base?.title), ours: sOrNull(ours.title), theirs: sOrNull(theirs.title) })
  }

  const schemaInfoM = merge3<string | null>(base?.schemaInfo ?? null, ours.schemaInfo, theirs.schemaInfo, eqStrict)
  const schemaInfo = schemaInfoM ? schemaInfoM.value : ours.schemaInfo
  if (!schemaInfoM) {
    projectRow('schemaInfo', t('git.merge.row.schemaInfo'), {
      type: 'string',
      base: sOrNull(base?.schemaInfo ?? undefined),
      ours: sOrNull(ours.schemaInfo ?? undefined),
      theirs: sOrNull(theirs.schemaInfo ?? undefined),
    })
  }

  const mergedOverrides = mergePromptOverrides(base, ours, theirs, projectRow)

  const paperRefusals: string[] = []
  const papers = mergePapers(schema, base, ours, theirs, conflicts, notes, paperRefusals)
  if (paperRefusals.length > 0) return refused(paperRefusals)

  return {
    kind: 'merged',
    merged: {
      version: versionM.value!,
      title,
      schema: withPathIds(schema),
      schemaVersion: version.id,
      schemaHistory: version.history,
      annotationsDir: annotationsDirValue,
      aiEnabled: aiM ? aiM.value! : ours.aiEnabled,
      aiSeat: aiSeatM ? aiSeatM.value! : ours.aiSeat,
      finishCheckbox: finishM ? finishM.value! : ours.finishCheckbox,
      ...metadataEditField(metadataEditValue),
      ...(pdfFolder ? { pdfFolder } : {}),
      ...(crossrefM?.value ? { crossrefLookup: true } : {}),
      ...(mergedOverrides ? { promptOverrides: mergedOverrides } : {}),
      reviewers: reviewersM ? reviewersM.value! : ours.reviewers,
      screening: screeningValue,
      ...(strict ? { strict } : {}),
      provenance: provenanceValue,
      protocol,
      schemaInfo,
      papers,
      extra: mergedRootExtra,
    },
    conflicts,
    notes,
  }
}
