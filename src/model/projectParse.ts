import { z } from 'zod'
import {
  annotationDefSchema,
  projectSchema,
  resolveSchema,
  SchemaError,
  type ResolvedDef,
  type ScreeningConfig,
} from './schema'
import { normalizeTree, type AnnotationValueTree } from './annotations'
import { screeningSchemaDefs } from '../screening/schema'
import { t } from '../i18n'
import { isPlainObject } from './json'
import { parseYear } from './year'
import { parseMarks, parseReviewMarks } from './pdfMarks'
import { parseAlignment } from './alignment'
import { annotationsDirProblem } from './annotationsDir'
import { parseStrictConfig } from './strict'
import { parseMetadataEditMode, parseReviewMetadata } from './metadata'
import { parsePdfFolder } from './pdfFolder'
import { parsePromptOverrides } from './promptOverrides'
import {
  moveInMarks,
  moveInTree,
  parseSchemaHistory,
  parseSchemaVersion,
  pendingMoves,
  type SchemaMove,
} from './schemaVersion'
import {
  ProjectLoadError,
  type AiUsageRecord,
  type Paper,
  type Project,
  type ProjectProtocol,
  type ProjectProvenance,
  type SeatLock,
} from './projectTypes'
import { metadataEditField, pdfFolderFields, reviewMetadataField, reviewsLockField } from './projectSerialize'

const KNOWN_PAPER_KEYS = new Set([
  'id',
  'title',
  'authors',
  'doi',
  'year',
  'venue',
  'abstract',
  'abstractFromPdf',
  'pdf',
  'annotations',
  'reviews',
  'aiUsage',
  'equal',
  'alignment',
  'consolidationSync',
  'marks',
  'reviewMarks',
  'finished',
  'reviewsFinished',
  'reviewMetadata',
  'reviewsLock',
  'schemaVersions',
])

// [impl->req~dat-270~1]
// [impl->req~dat-80~1]
// [impl->req~dat-260~1]
/** Exported so `editorStore.ts`'s root-extra split reuses this exact list
 *  rather than a second hand-maintained copy. */
export const KNOWN_ROOT_KEYS = new Set([
  'version',
  'title',
  'provenance',
  'protocol',
  'schemaInfo',
  'schemaVersion',
  'schemaHistory',
  'annotationsDir',
  'config',
  'papers',
])

// [impl->req~dat-270~1]
/**
 * Parse `reviews` defensively: the file is hand-editable, so a malformed entry
 * is dropped, never thrown over. Only keys that look like a reviewer number
 * are kept — anything else is unreachable dead weight.
 */
function parseReviews(raw: unknown, schema: ResolvedDef[]): Record<string, AnnotationValueTree> {
  if (!isPlainObject(raw)) return {}
  // [impl->req~dat-280~1]
  const out: Record<string, AnnotationValueTree> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[1-9]\d*$/.test(key)) continue
    out[key] = normalizeTree(schema, value as AnnotationValueTree | undefined)
  }
  return out
}

/**
 * `parseReviews`, plus a skeleton for every reviewer `1..reviewerCount` with no
 * tree yet — so a reviewer's *first* annotation is a value-on-an-existing-line
 * change for git, not a brand-new field appearing from nowhere.
 *
 * Never removes a key `parseReviews` already kept, including a reviewer number
 * *above* `reviewerCount`: lowering the count must not be what deletes that
 * reviewer's tree.
 *
 * Single-reviewer projects are untouched: `reviews` stays `{}`.
 */
function normalizeReviews(
  raw: unknown,
  schema: ResolvedDef[],
  reviewerCount: number,
): Record<string, AnnotationValueTree> {
  const existing = parseReviews(raw, schema)
  if (reviewerCount <= 1) return existing
  const out: Record<string, AnnotationValueTree> = { ...existing }
  for (let i = 1; i <= reviewerCount; i++) {
    const key = String(i)
    if (!(key in out)) out[key] = normalizeTree(schema, undefined)
  }
  return out
}

/**
 * Parse `reviewsFinished` defensively: drops keys that aren't a reviewer
 * number, and any value that isn't literally `true` (the flag is a
 * declaration; "present but not `true`" must mean "not declared").
 *
 * Unlike `normalizeReviews`, no skeleton is filled in: `false` *is* the absent
 * state here, so a missing key already reads correctly.
 */
function parseReviewsFinished(raw: unknown): Record<string, boolean> {
  if (!isPlainObject(raw)) return {}
  const out: Record<string, boolean> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[1-9]\d*$/.test(key) || value !== true) continue
    out[key] = true
  }
  return out
}

// [impl->req~con-540~1]
/** Parse `reviewsLock`: keeps reviewer-number keys and string times only. */
function parseReviewsLock(raw: unknown): Record<string, SeatLock> {
  if (!isPlainObject(raw)) return {}
  const out: Record<string, SeatLock> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[1-9]\d*$/.test(key) || typeof value !== 'object' || value === null) continue
    const { finishedAt, reopenedAt } = value as Record<string, unknown>
    const lock: SeatLock = {
      ...(typeof finishedAt === 'string' ? { finishedAt } : {}),
      ...(typeof reopenedAt === 'string' ? { reopenedAt } : {}),
    }
    if (Object.keys(lock).length > 0) out[key] = lock
  }
  return out
}

/** Parse the judge sub-record, dropping it (not the whole entry) if malformed. */
function parseAiUsageJudge(raw: unknown): { provider: string; model: string } | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as Record<string, unknown>
  return typeof r.provider === 'string' && typeof r.model === 'string'
    ? { provider: r.provider, model: r.model }
    : undefined
}

/** Parse the verdicts sub-record, same drop-not-discard rule as `parseAiUsageJudge`. */
function parseAiUsageVerdicts(raw: unknown): { accept: number; revise: number; reject: number } | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as Record<string, unknown>
  const keys = ['accept', 'revise', 'reject'] as const
  if (!keys.every((k) => typeof r[k] === 'number' && Number.isFinite(r[k]))) return undefined
  return { accept: r.accept as number, revise: r.revise as number, reject: r.reject as number }
}

// [impl->req~llm-240~1]
/**
 * Parse `aiUsage` defensively: the file is hand-editable, so a malformed entry
 * must be dropped, never thrown over — the same rule `annotations` follows.
 */
function parseAiUsage(raw: unknown): AiUsageRecord[] {
  if (!Array.isArray(raw)) return []
  const out: AiUsageRecord[] = []
  for (const entry of raw) {
    if (
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as Record<string, unknown>).provider === 'string' &&
      typeof (entry as Record<string, unknown>).model === 'string' &&
      typeof (entry as Record<string, unknown>).appliedAt === 'string'
    ) {
      const e = entry as Record<string, unknown>
      const record: AiUsageRecord = {
        provider: e.provider as string,
        model: e.model as string,
        appliedAt: e.appliedAt as string,
      }
      // Each optional field is dropped on its own if malformed — the base
      // record above is never discarded for a bad extra, same rule as the
      // rest of this file's hand-editable sub-records.
      if (e.mode === 'prompt' || e.mode === 'agent' || e.mode === 'classify' || e.mode === 'screening') {
        record.mode = e.mode
      }
      const judge = parseAiUsageJudge(e.judge)
      if (judge) record.judge = judge
      if (typeof e.rounds === 'number' && Number.isFinite(e.rounds)) record.rounds = e.rounds
      const verdicts = parseAiUsageVerdicts(e.verdicts)
      if (verdicts) record.verdicts = verdicts
      if (typeof e.fewShot === 'number' && Number.isFinite(e.fewShot)) record.fewShot = e.fewShot
      if (typeof e.edited === 'number' && Number.isFinite(e.edited)) record.edited = e.edited
      if (typeof e.rechecked === 'number' && Number.isFinite(e.rechecked)) record.rechecked = e.rechecked
      if (typeof e.webSearches === 'number' && Number.isFinite(e.webSearches)) record.webSearches = e.webSearches
      if (typeof e.unverifiedQuotes === 'number' && Number.isFinite(e.unverifiedQuotes)) {
        record.unverifiedQuotes = e.unverifiedQuotes
      }
      if (typeof e.promptVersion === 'string' && e.promptVersion) record.promptVersion = e.promptVersion
      if (typeof e.reviewer === 'string') record.reviewer = e.reviewer
      out.push(record)
    }
  }
  return out
}

/**
 * Parse `equal` defensively, same rule as `reviews`/`aiUsage`: non-strings are
 * dropped, never thrown over. Deduped since the mark is really a set, so a
 * hand-edited duplicate doesn't toggle differently from a clean one.
 */
function parseEqual(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    if (typeof entry !== 'string' || seen.has(entry)) continue
    seen.add(entry)
    out.push(entry)
  }
  return out
}

// [impl->req~scr-40~1]
// [impl->req~scr-50~1]
/**
 * Parse `config.screening` defensively-but-strictly. Unlike `reviews`/`equal`,
 * a broken value here can't be degraded past: the reasons *are* the schema's
 * enum, so an empty result is a load error, not an empty list. Trimmed and
 * deduped since the list is really a set.
 */
function parseScreening(raw: unknown): ScreeningConfig | null {
  if (raw === undefined) return null
  const reasonsRaw = Array.isArray((raw as { reasons?: unknown })?.reasons)
    ? ((raw as { reasons: unknown[] }).reasons)
    : []
  const seen = new Set<string>()
  const reasons: string[] = []
  for (const entry of reasonsRaw) {
    if (typeof entry !== 'string') continue
    // [impl->req~edt-70~1]
    const trimmed = entry.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    reasons.push(trimmed)
  }
  if (reasons.length === 0) {
    throw new ProjectLoadError(t('store.load.screeningInvalid'), [t('store.schema.reasonsRequired')])
  }
  return { reasons }
}

function parseStringList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const list = raw.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
  return list.length > 0 ? list : undefined
}

/**
 * Parse `protocol` defensively, same degrade-not-throw rule as
 * `parseProvenance`, but field-by-field rather than all-or-nothing: a single
 * malformed key (e.g. `databases` as a string) shouldn't discard the rest of
 * the authored protocol. Degrades to `null` once every field is dropped, so
 * an empty `{}` never round-trips as a stray key.
 *
 * Exported so `editorStore.ts` shares this exact parse.
 */
export function parseProtocol(raw: unknown): ProjectProtocol | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const protocol: ProjectProtocol = {}
  const rqs = parseStringList(r.researchQuestions)
  if (rqs) protocol.researchQuestions = rqs
  const searches = parseStringList(r.searchStrings)
  if (searches) protocol.searchStrings = searches
  const dbs = parseStringList(r.databases)
  if (dbs) protocol.databases = dbs
  if (typeof r.searchDate === 'string' && r.searchDate.trim() !== '') protocol.searchDate = r.searchDate
  if (typeof r.notes === 'string' && r.notes.trim() !== '') protocol.notes = r.notes
  return Object.keys(protocol).length > 0 ? protocol : null
}

/**
 * Parse `schemaInfo` defensively — hand-editable, so anything other than a
 * non-blank string degrades to `null` rather than throwing. Exported so
 * `editorStore.ts` shares this exact parse.
 */
export function parseSchemaInfo(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() !== '' ? raw : null
}

/**
 * Parse `provenance` defensively — hand-editable, so a malformed record
 * degrades to "no provenance", never thrown over, unlike `parseScreening`
 * (whose reasons are the schema itself and can't degrade past empty).
 * Rejected all-or-nothing: a half-parsed record (e.g. `counts` missing a
 * field) would be misleading, not just incomplete.
 *
 * Exported so `editorStore.ts`'s `editorStateFromOpened` shares this exact
 * parse rather than a second copy.
 */
export function parseProvenance(raw: unknown): ProjectProvenance | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  if (r.kind !== 'screening-import') return null
  if (typeof r.importedAt !== 'string') return null
  const source = r.source
  if (typeof source !== 'object' || source === null) return null
  const src = source as Record<string, unknown>
  if (typeof src.file !== 'string') return null
  if (src.title !== undefined && typeof src.title !== 'string') return null
  const counts = r.counts
  if (typeof counts !== 'object' || counts === null) return null
  const c = counts as Record<string, unknown>
  // [impl->req~dat-166~1]
  const countKeys = ['included', 'undecided', 'excluded', 'carried'] as const
  if (!countKeys.every((k) => typeof c[k] === 'number' && Number.isFinite(c[k]))) return null
  return {
    kind: 'screening-import',
    source: { file: src.file, ...(src.title !== undefined ? { title: src.title as string } : {}) },
    importedAt: r.importedAt,
    counts: {
      included: c.included as number,
      undecided: c.undecided as number,
      excluded: c.excluded as number,
      carried: c.carried as number,
    },
  }
}

/**
 * Deeper than any real project and far below where any of the app's recursive
 * walkers give out (the shallowest, zod's validation, goes at ~700).
 */
const MAX_JSON_DEPTH = 200

/** Is `value` nested deeper than `limit`? Iterative, so it cannot itself
 *  overflow on the very input it exists to reject. */
function exceedsDepth(value: unknown, limit: number): boolean {
  const stack: Array<{ v: unknown; d: number }> = [{ v: value, d: 0 }]
  while (stack.length > 0) {
    const { v, d } = stack.pop()!
    if (v === null || typeof v !== 'object') continue
    if (d >= limit) return true
    for (const child of Array.isArray(v) ? v : Object.values(v)) {
      stack.push({ v: child, d: d + 1 })
    }
  }
  return false
}

/** A paper's per-file schema versions (see `assembleLegacyProjectJson`);
 *  `null` for a file that predates versioning. */
function parseFileVersions(raw: unknown): Record<string, string | null> {
  if (!isPlainObject(raw)) return {}
  const out: Record<string, string | null> = {}
  for (const [k, v] of Object.entries(raw)) out[k] = typeof v === 'string' && v !== '' ? v : null
  return out
}

function extractExtra(obj: Record<string, unknown>, known: Set<string>): Record<string, unknown> {
  const extra: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (!known.has(k)) extra[k] = v
  }
  return extra
}

const configSchemaOnly = z.object({
  schema: z.array(annotationDefSchema).optional(),
  screening: z.unknown().optional(),
})

/**
 * Resolve only a project's schema from raw parsed JSON — avoids parsing
 * papers, annotations, reviews, and strict config when only the schema is
 * needed (e.g. `annotationSplit.ts`). Returns `[]` when missing or invalid.
 */
export function resolveProjectSchema(meta: unknown): ResolvedDef[] {
  if (!isPlainObject(meta) || exceedsDepth(meta.config, MAX_JSON_DEPTH)) return []
  const parsed = configSchemaOnly.safeParse(meta.config)
  if (!parsed.success) return []
  try {
    const screening = parseScreening(parsed.data.screening)
    if (screening) return resolveSchema(screeningSchemaDefs(screening))
    if (!parsed.data.schema || parsed.data.schema.length === 0) return []
    return resolveSchema(parsed.data.schema)
  } catch {
    return []
  }
}

// [impl->req~edt-110~1]
/**
 * Parse raw JSON text (or an already-parsed object) into a validated,
 * normalized Project. Throws {@link ProjectLoadError} with friendly details.
 */
export function loadProject(input: string | unknown): Project {
  // [impl->req~dat-20~1]
  let data: unknown
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input)
    } catch (err) {
      throw new ProjectLoadError(t('store.load.notJson'), [String(err)])
    }
  } else {
    data = input
  }

  // Depth check first: nearly every traversal here is recursive (zod,
  // resolveDefs, normalizeTree, deepEqualJson, serializeProject) and overflows
  // the stack at a few hundred levels — a real file nested 704 deep threw a raw
  // RangeError that escaped this function's ProjectLoadError contract. One
  // check here covers all of them, including `extra`'s unbounded key depth.
  if (exceedsDepth(data, MAX_JSON_DEPTH)) {
    throw new ProjectLoadError(t('store.load.tooDeep'), [t('store.load.tooDeepDetail', { max: MAX_JSON_DEPTH })])
  }

  // [impl->req~dat-10~1]
  // [impl->req~llm-80~1]
  let raw
  try {
    raw = projectSchema.parse(data)
  } catch (err) {
    if (err instanceof z.ZodError) {
      throw new ProjectLoadError(
        t('store.load.structure'),
        err.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
      )
    }
    // Belt and braces: depth guard above should make this unreachable, but a
    // stack overflow must never escape as anything but ProjectLoadError.
    if (err instanceof RangeError) {
      throw new ProjectLoadError(t('store.load.tooDeep'), [String(err)])
    }
    throw err
  }

  // A screening project's schema is derived from `config.screening.reasons`
  // every load, never read from the file, so a hand-edited reason list can't
  // disagree with the dropdown shown. `raw.config.schema!` is safe: zod's
  // `superRefine` guarantees it's present whenever `screening` is null.
  const screening = parseScreening((raw.config as { screening?: unknown }).screening)
  // [impl->req~llm-80~1]
  // [impl->req~dat-30~1]
  let schema: ResolvedDef[]
  try {
    schema = resolveSchema(screening ? screeningSchemaDefs(screening) : raw.config.schema!)
  } catch (err) {
    if (err instanceof SchemaError) {
      throw new ProjectLoadError(t('store.load.schemaInvalid'), [err.message])
    }
    throw err
  }

  // Duplicate paper ids would break selection/navigation.
  const ids = new Set<string>()
  for (const p of raw.papers) {
    if (ids.has(p.id)) {
      throw new ProjectLoadError(t('store.load.duplicatePaper'), [t('store.load.duplicatePaperDetail', { id: p.id })])
    }
    ids.add(p.id)
  }

  const strict = parseStrictConfig((data as { config?: unknown }).config, ids)
  if (strict.problems.length > 0) {
    throw new ProjectLoadError(t('store.load.strictInvalid'), strict.problems)
  }
  // [impl->req~llm-791~1]
  const promptOverrides = parsePromptOverrides((data as { config?: { promptOverrides?: unknown } }).config?.promptOverrides)
  if (promptOverrides.problems.length > 0) {
    throw new ProjectLoadError(t('store.load.promptOverridesInvalid'), promptOverrides.problems)
  }

  const schemaVersion = parseSchemaVersion((data as { schemaVersion?: unknown }).schemaVersion)
  const schemaHistory = parseSchemaHistory((data as { schemaHistory?: unknown }).schemaHistory)
  const rawAnnotationsDir = (data as { annotationsDir?: unknown }).annotationsDir
  // [impl->req~dat-165~1]
  const annotationsDir =
    typeof rawAnnotationsDir === 'string' && annotationsDirProblem(rawAnnotationsDir) === null ? rawAnnotationsDir : null

  // [impl->req~dat-165~1]
  const papers: Paper[] = raw.papers.map((p) => {
    // Carry each file's answers across the renames and moves made since it
    // was written — see `model/schemaVersion.ts`. A file with no version
    // predates versioning, so every recorded move is newer than it.
    const versions = parseFileVersions((p as { schemaVersions?: unknown }).schemaVersions)
    const unknownSchemaFiles: string[] = []
    const migrate = <T,>(key: string, value: T, apply: (v: T, m: SchemaMove) => T): T => {
      // [impl->req~dat-50~1]
      const pending = pendingMoves(schemaHistory, versions[key] ?? null, schemaVersion)
      if (pending === 'unknown') {
        unknownSchemaFiles.push(key)
        return value
      }
      return pending.reduce(apply, value)
    }
    const tree = (key: string, v: unknown) =>
      migrate(key, v as AnnotationValueTree | undefined, moveInTree)
    // [impl->req~dat-50~1]
    const rawReviews = (p as { reviews?: unknown }).reviews
    const reviews = isPlainObject(rawReviews)
      ? Object.fromEntries(Object.entries(rawReviews).map(([k, v]) => [k, tree(`review-${k}`, v)]))
      : rawReviews
    // [impl->req~dat-100~1]
    // [impl->req~dat-290~1]
    const reviewMarks = Object.fromEntries(
      Object.entries(parseReviewMarks((p as { reviewMarks?: unknown }).reviewMarks)).map(([k, v]) => [
        k,
        migrate(`marks-${k}`, v, moveInMarks),
      ]),
    )
    return {
      id: p.id,
      title: p.title,
      authors: p.authors ?? [],
      doi: p.doi,
      year: parseYear(p.year),
      venue: p.venue?.trim() || undefined,
      abstract: p.abstract,
      // Defensive against a hand-edited or stale file: the flag means nothing
      // without an abstract for it to describe, so it is dropped rather than
      // trusted whenever `abstract` itself is empty.
      abstractFromPdf: p.abstract && p.abstractFromPdf === true ? true : undefined,
      pdf: p.pdf,
      annotations: normalizeTree(schema, tree('consolidated', p.annotations)),
      reviews: normalizeReviews(reviews, schema, raw.config.reviewers ?? 1),
      aiUsage: parseAiUsage(p.aiUsage),
      equal: parseEqual(p.equal),
      alignment: parseAlignment((p as { alignment?: unknown }).alignment),
      consolidationSync:
        typeof (p as { consolidationSync?: unknown }).consolidationSync === 'string'
          ? ((p as { consolidationSync?: string }).consolidationSync as string)
          : undefined,
      marks: migrate('marks-consolidated', parseMarks((p as { marks?: unknown }).marks), moveInMarks),
      reviewMarks,
      // Only a literal `true` declares anything — see `parseReviewsFinished`.
      finished: (p as { finished?: unknown }).finished === true,
      reviewsFinished: parseReviewsFinished((p as { reviewsFinished?: unknown }).reviewsFinished),
      ...reviewMetadataField(parseReviewMetadata((p as { reviewMetadata?: unknown }).reviewMetadata)),
      ...reviewsLockField(parseReviewsLock((p as { reviewsLock?: unknown }).reviewsLock)),
      extra: extractExtra(p, KNOWN_PAPER_KEYS),
      ...(unknownSchemaFiles.length > 0 ? { unknownSchemaFiles } : {}),
    }
  })

  return {
    version: raw.version ?? 1,
    title: raw.title,
    provenance: parseProvenance(raw.provenance),
    protocol: parseProtocol(raw.protocol),
    schemaInfo: parseSchemaInfo(raw.schemaInfo),
    schema,
    schemaVersion,
    schemaHistory,
    annotationsDir,
    ...(rawAnnotationsDir !== undefined && annotationsDir === null
      ? { refusedAnnotationsDir: String(rawAnnotationsDir) }
      : {}),
    // Absent means disabled; only an explicit `true` allows AI.
    aiEnabled: raw.config.ai === true,
    // Absent means enabled; only an explicit `false`
    // opts out, so a file predating this option behaves exactly as before.
    finishCheckbox: (raw.config as { finishCheckbox?: unknown }).finishCheckbox !== false,
    // Absent or 1 means single-reviewer; zod already bounds a present value to [1, 10].
    reviewers: raw.config.reviewers ?? 1,
    // Absent means no AI seat; only an explicit `true` opts in.
    aiSeat: (raw.config as { aiSeat?: unknown }).aiSeat === true,
    papers,
    screening,
    extra: extractExtra(raw, KNOWN_ROOT_KEYS),
    ...(strict.strict ? { strict: strict.strict } : {}),
    ...metadataEditField(parseMetadataEditMode(((data as { config?: { metadataEdit?: unknown } }).config ?? {}).metadataEdit)),
    ...pdfFolderFields(
      parsePdfFolder((data as { config?: { pdfFolder?: unknown } }).config?.pdfFolder),
      (data as { config?: { crossrefLookup?: unknown } }).config?.crossrefLookup === true,
    ),
    ...(promptOverrides.overrides ? { promptOverrides: promptOverrides.overrides } : {}),
  }
}
