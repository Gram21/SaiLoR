import type { ResolvedDef, ScreeningConfig } from './schema'
import type { AnnotationValueTree } from './annotations'
import type { PdfMark } from './pdfMarks'
import type { StoredAlignment } from './alignment'
import type { StrictConfig } from './strict'
import type { MetadataEditMode, SeatMetadata } from './metadata'
import type { PromptOverrides } from './promptOverrides'
import type { SchemaHistoryEntry } from './schemaVersion'

/**
 * One AI-assisted-annotation pass applied to a paper. A permanent disclosure
 * record (unlike the session-only `aiMarks` in the store) meant to survive
 * into the saved file so any reviewer can see AI was used. Append-only.
 */
export interface AiUsageRecord {
  /** The provider id at the time of use, e.g. "openai" — not the display label. */
  provider: string
  /** The model name exactly as configured, e.g. "gpt-5.5". */
  model: string
  /** ISO 8601 timestamp of the Apply click. */
  appliedAt: string
  // [impl->req~llm-550~1]
  // [impl->req~llm-630~1]
  /** "prompt" for a single suggest-and-apply pass, "agent" for the
   *  tool-using agent with a judge review loop, "classify" for a System One
   *  decision-model pass, "screening" for an include/exclude proposal pass.
   *  Absent for a record predating this distinction. */
  mode?: 'prompt' | 'agent' | 'classify' | 'screening'
  /** The judge model that reviewed the agent's answers, agent mode only. */
  judge?: { provider: string; model: string }
  /** How many agent rounds ran. Agent mode only. */
  rounds?: number
  /** The judge's verdicts on the values that were actually applied — not
   *  every value the agent proposed. */
  verdicts?: { accept: number; revise: number; reject: number }
  /** How many example papers were shown as few-shot context. */
  fewShot?: number
  // [impl->req~llm-240~1]
  // [impl->req~llm-580~1]
  /** How many of the applied rows the reviewer edited before applying, out of
   *  however many this record covers. The field still counts as AI-assisted
   *  regardless — editing a proposal doesn't erase that it started as one. */
  edited?: number
  // [impl->req~llm-660~1]
  /** How many already-answered fields the AI re-check replaced (each was an
   *  explicit reviewer tick — see REQ-LLM-660). */
  rechecked?: number
  // [impl->req~llm-670~1]
  /** Provider web searches the agent ran, when web search was on. */
  webSearches?: number
  // [impl->req~llm-770~1]
  /** How many applied values carried a quote the offline check could not
   *  confirm: not found in the paper text, or not on the page named. */
  unverifiedQuotes?: number
  // [impl->req~llm-780~1]
  /** The versions of the prompt templates that produced the values, joined
   *  by "+", e.g. "agent-1+judge-1". Absent for a record predating versions. */
  promptVersion?: string
  /** The seat the values were written into ("1".."N" or "consolidation"). */
  reviewer?: string
}

/** ISO times of the locking save and of the last reopen by the Manager. */
export interface SeatLock {
  finishedAt?: string
  reopenedAt?: string
}

// [impl->req~dat-240~1]
export interface Paper {
  id: string
  title: string
  authors: string[]
  doi?: string
  /**
   * `undefined` means "unknown", including "in press"/"to appear" — those are a
   * publication *status*, not a year, so they belong in `venue` free text
   * instead (e.g. `"To appear in ICSE 2026"`), not encoded into this number.
   */
  year?: number
  /**
   * One free-text field, not separate journal/proceedings/publisher fields: no
   * source format reliably distinguishes them, and a screener just needs to
   * read "TSE" or "ICSE 2024".
   */
  venue?: string
  /** Screening is normally decided on title + abstract, so this is the
   *  reading surface when there is no PDF. */
  abstract?: string
  /**
   * True when `abstract` came from the PDF-text heuristic (`extractPdfMeta` in
   * `pdfMeta.ts`) rather than being typed or imported. A durable disclosure
   * like `aiUsage`, so every later reviewer sees "unverified". Cleared once a
   * human or reference-file import provides a real abstract (`fillFromRef` in
   * `editorStore.ts`).
   */
  abstractFromPdf?: boolean
  pdf: string
  /** The single/consolidated result — what `validateProject`, `hasAnnotations`,
   *  and export read, and what a single-reviewer project uses exclusively. */
  annotations: AnnotationValueTree
  /** Each independent reviewer's own annotations, keyed "1".."N". Absent/empty
   *  in a single-reviewer project — `annotations` alone carries the data. */
  reviews: Record<string, AnnotationValueTree>
  /** AI-assisted annotation passes, oldest first. Empty when AI has never
   *  been used on this paper. */
  aiUsage: AiUsageRecord[]
  /**
   * Canonical field paths where the consolidator has declared the reviewers'
   * differing answers to mean the same thing (e.g. "RCT" vs. "randomized
   * controlled trial"). One boolean per field, not per reviewer pair — exact
   * for two reviewers, but with three+ it can't express "these two agree but
   * that one doesn't"; see `disagreements.ts`.
   */
  equal: string[]
  /** Which of each reviewer's repeated entries are the same entry, per
   *  Consolidation's matcher. Empty until the Consolidation seat runs; see
   *  `model/alignment.ts` for why this is recorded rather than derived. */
  alignment: StoredAlignment
  /**
   * `reviewsFingerprint` of the reviews as of the last time Consolidation's
   * automatic steps ran on this paper. Undefined means they never have, or
   * the paper predates this field.
   *
   * Persisted so re-opening the project does not re-run them: those steps are
   * only safe to repeat while the reviewers' work is unchanged, and one of
   * them (adopting unanimous answers) would otherwise put back a value the
   * consolidator deliberately cleared. See `consolidate/readiness.ts`.
   */
  consolidationSync?: string
  /** PDF highlights/comments for the single/consolidated tree. Same
   *  single-tree-vs-per-reviewer split as `annotations`/`reviews`. */
  marks: PdfMark[]
  /** Each independent reviewer's own marks, keyed "1".."N" like `reviews`.
   *  Absent/empty in a single-reviewer project. */
  reviewMarks: Record<string, PdfMark[]>
  /**
   * The "I am done with this paper" checkbox — turns the paper list's dot
   * green (see `paperIsFinished` in `PaperList.tsx`). Deliberately *not*
   * derived from the data: a full tree just means the form is full, not that
   * a human judged the extraction correct. Not re-derived on load either, so
   * a later edit emptying a field leaves this flag standing (the dot still
   * requires both) — nothing silently un-declares what was declared.
   */
  finished: boolean
  /** Each numbered reviewer's own finished flag, keyed "1".."N" like `reviews`.
   *  Absent/empty in a single-reviewer project. */
  reviewsFinished: Record<string, boolean>
  /** Each numbered seat's metadata overrides and ignored proposals, keyed
   *  "1".."N". Absent when no seat has any. See `model/metadata.ts`. */
  reviewMetadata?: Record<string, SeatMetadata>
  /** Each numbered seat's strict-mode edit lock, keyed "1".."N". Absent when no seat has one. */
  reviewsLock?: Record<string, SeatLock>
  /** Any additional fields present in the source file are preserved on save. */
  extra: Record<string, unknown>
  /** Files of this paper written under a schema version the project's
   *  history does not know, and so left as they were: `consolidated`,
   *  `review-<n>`, `marks-consolidated`, `marks-<n>`. Absent when none. */
  unknownSchemaFiles?: string[]
}

/**
 * The review's own protocol (research questions, search, criteria), recorded
 * *inside* the project file so it travels with the data it produced. A
 * first-class field, not a `config` key: `config` is rebuilt from scratch on
 * every save (see `serializeProject`), so anything hand-added under it would
 * be silently dropped on the next save.
 */
export interface ProjectProtocol {
  /** The review's research questions, one per entry. */
  researchQuestions?: string[]
  /** The queries run against the databases below — often one per database, or
   *  per facet of the query. */
  searchStrings?: string[]
  /** The sources searched, e.g. "Scopus", "IEEE Xplore", "ACM DL". */
  databases?: string[]
  /** When the search was run. Free text, not an ISO instant: a search is
   *  usually a range or a month ("2024-03", "March–April 2024"), and pinning
   *  it to one timestamp would misrepresent that. */
  searchDate?: string
  /** Inclusion/exclusion criteria, and any other protocol notes, as free text. */
  notes?: string
}

/**
 * Where a project's papers came from when built by importing from another
 * project, so a shared git-committed file can answer "where did this come
 * from" (for a PRISMA flow diagram) without either source file reachable.
 */
export interface ProjectProvenance {
  /** Only one origin exists today; a discriminant keeps a second one additive. */
  kind: 'screening-import'
  source: {
    /** The source project's `title`, when it had one. */
    title?: string
    /** File name only, never a path — these files are committed to git and
     *  shared, and a path leaks the author's filesystem layout. */
    file: string
  }
  /** ISO 8601, the moment of import. */
  importedAt: string
  /** The source's census at import time. A snapshot, not derivable later since
   *  papers get added/removed afterward. `carried` is what PRISMA's flow
   *  diagram wants. */
  counts: { included: number; undecided: number; excluded: number; carried: number }
}

// [impl->req~dat-285~1]
export interface Project {
  version: number
  /** Display name for the review; empty when the file doesn't set one. */
  title?: string
  /** Set when this project's papers were imported from another project; null
   *  otherwise. Required, not optional, so `mergeProjects` can't silently
   *  drop it via an unhandled `undefined`. */
  provenance: ProjectProvenance | null
  /** The review's authored protocol, or null when the file records none.
   *  Required for the same reason `provenance` is. */
  protocol: ProjectProtocol | null
  /** Free-text "about this schema" note shown via an info button in the
   *  annotation panel, auto-opened once on load. Required for the same reason
   *  `protocol` is. */
  schemaInfo: string | null
  schema: ResolvedDef[]
  /** Id of this schema version (see `model/schemaVersion.ts`); null for a
   *  project whose schema has not been edited since versions existed. */
  schemaVersion: string | null
  /** Every schema version so far, oldest first, with its renames and moves. */
  schemaHistory: SchemaHistoryEntry[]
  /** The project's annotations folder, one folder directly inside the project
   *  file's directory; null means the default `annotations`. See
   *  `model/annotationsDir.ts`. */
  annotationsDir: string | null
  /** A folder name the file gave that is not allowed, and so was ignored in
   *  favour of the default. Not written back. */
  refusedAnnotationsDir?: string
  /** Whether AI-assisted annotation is available. Defaults to false; opt in
   *  with `config.ai: true`. */
  aiEnabled: boolean
  /**
   * Whether a paper must be signed off by hand ("Annotation finished"
   * checkbox). Defaults to true; opt out with `config.finishCheckbox: false`.
   *
   * With it **off**, a paper counts as finished exactly when its schema is
   * fulfilled, so `Paper.finished`/`reviewsFinished` are never read and the
   * "finished but a required field is empty" state is unreachable.
   *
   * A *project* setting, not per-reviewer: whether "done" means "a human said
   * so" or "the form is full" decides what every green dot means, so two
   * reviewers can't disagree about that within one review.
   *
   * Ticks recorded while on are kept untouched, so turning it back on
   * restores them rather than starting over.
   */
  finishCheckbox: boolean
  /**
   * Number of independent reviewers. 1 (default) means single-reviewer: one
   * `annotations` tree per paper. More than 1 means reviewers 1..N annotate
   * independently into `Paper.reviews[N]`, reconciled by a Consolidation role
   * into `Paper.annotations`.
   */
  reviewers: number
  /**
   * Whether one reviewer seat is dedicated to the AI, so its answers are
   * compared against the human reviewers' like any other seat. Defaults to
   * false; opt in with `config.aiSeat: true`. Only *effective* when
   * `aiEnabled && reviewers >= 2` — see `aiSeatId`. Stored as
   * authored even when ineffective (e.g. AI turned off, or reviewers dropped
   * below 2), so re-enabling either restores it rather than losing the choice.
   */
  aiSeat: boolean
  papers: Paper[]
  /**
   * The screening configuration when this is a screening project, else null.
   * A screening project's `schema` is *derived* from this (see
   * `src/screening/schema.ts`); `config.schema` in the file is ignored, so the
   * two can never drift.
   */
  screening: ScreeningConfig | null
  /** Additional top-level fields preserved verbatim on save. */
  extra: Record<string, unknown>
  /** Strict mode settings; absent when the file has none. See `model/strict.ts`. */
  strict?: StrictConfig
  /** Who may correct paper metadata, and where it is stored. Absent means `off`. */
  metadataEdit?: MetadataEditMode
  pdfFolder?: string
  crossrefLookup?: boolean
  // [impl->req~llm-790~1]
  promptOverrides?: PromptOverrides
}

export class ProjectLoadError extends Error {
  details: string[]
  constructor(message: string, details: string[] = []) {
    super(message)
    this.details = details
  }
}

/**
 * On-disk layout: `project.json` holds only paper metadata; `annotations`,
 * `reviews`, `aiUsage`, `equal` live under a sibling `annotations/<paperId>/`
 * folder, one file per reviewer plus one consolidated file — so two reviewers
 * (or the same paper's different slots) never touch the same file and cause
 * merge conflicts.
 *
 * A screening project uses `screening-<n>.json`/`screening-consolidated.json`
 * instead of `reviewer-<n>.json`/`consolidated.json` — same layout, prefix
 * only so the two kinds of decision are distinguishable in the folder.
 *
 * `aiUsage`/`equal` always ride in the consolidated file even in a
 * multi-reviewer project — both are paper-wide, low-conflict-risk records,
 * not per-reviewer trees.
 * ponytail: if AI usage ever needs attribution to a specific reviewer's edit,
 * give `Paper.aiUsage` entries a `reviewer` field first — this placement can
 * stay as-is either way.
 */
export interface ProjectFileEntry {
  /** Relative to the project's `annotations/` folder, e.g.
   *  `"p1/reviewer-2.json"` or `"p1/consolidated.json"` (`"p1/screening-2.json"` /
   *  `"p1/screening-consolidated.json"` for a screening project). */
  relPath: string
  /** `null` means "this file should not exist" (the tree/records it would
   *  hold are all empty) — the caller deletes it if present on disk. */
  text: string | null
}
