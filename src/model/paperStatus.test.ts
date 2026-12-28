import { describe, it, expect } from 'vitest'
import {
  paperCompleteness,
  paperAnnotationState,
  paperIsFinished,
  paperIsMarkedDone,
  paperMetadataHaystack,
} from './paperStatus'
import { resolveSchema, type AnnotationDef } from './schema'
import { normalizeTree, type AnnotationValueTree } from './annotations'
import { annotationState, matchesFilter, annotationFiltersFor } from './annotationState'
import {
  loadProject,
  serializeProject,
  splitProjectFiles,
  assembleLegacyProjectJson,
  type Paper,
  type Project,
} from './project'

/**
 * `paperIsMarkedDone` decides the paper-list status dot. Its one nontrivial
 * case is Consolidation: `adoptUnanimousValues` (see store.ts) fills
 * `paper.annotations` just from opening the paper, so "does `paper.annotations`
 * have anything in it" is no longer a signal the consolidator produced — the
 * dot has to mean "every numbered reviewer has answered" instead, read
 * straight from `paper.reviews`, independent of what auto-adoption wrote.
 */

const basicSchema = resolveSchema([
  { name: 'Study Type', type: 'string' },
  { name: 'Relevant', type: 'boolean' },
])

function emptyTree(): AnnotationValueTree {
  return normalizeTree(basicSchema, undefined)
}

function filledTree(): AnnotationValueTree {
  const tree = normalizeTree(basicSchema, undefined)
  tree['Study Type'][0].value = 'RCT'
  return tree
}

function makeProject(reviewers: number): Project {
  return {
    version: 1,
    provenance: null,
    protocol: null,
    schemaInfo: null,
    schemaVersion: null,
    schemaHistory: [],
    annotationsDir: null,
    schema: basicSchema,
    aiEnabled: true,
    aiSeat: false,
    finishCheckbox: true,
    reviewers,
    papers: [],
    screening: null,
    extra: {},
  }
}

function makePaper(opts: {
  annotations?: AnnotationValueTree
  reviews?: Record<string, AnnotationValueTree>
}): Paper {
  return {
    id: 'p1',
    title: 'A Paper',
    authors: [],
    pdf: 'a.pdf',
    annotations: opts.annotations ?? emptyTree(),
    reviews: opts.reviews ?? {},
    aiUsage: [],
    equal: [],
    alignment: {},
    marks: [],
    reviewMarks: {},
    finished: false,
    reviewsFinished: {},
    extra: {},
  }
}

describe('paperIsMarkedDone', () => {
  describe('single-reviewer project', () => {
    const project = makeProject(1)

    it('is false with no annotations, unchanged from plain hasAnnotations', () => {
      const paper = makePaper({ annotations: emptyTree() })
      expect(paperIsMarkedDone(project, paper, null)).toBe(false)
    })

    it('is true once paper.annotations has a value, unchanged from plain hasAnnotations', () => {
      const paper = makePaper({ annotations: filledTree() })
      expect(paperIsMarkedDone(project, paper, null)).toBe(true)
    })
  })

  describe('a numbered reviewer', () => {
    const project = makeProject(3)

    it('reflects that reviewer’s own tree', () => {
      const paper = makePaper({ reviews: { '1': filledTree() } })
      expect(paperIsMarkedDone(project, paper, '1')).toBe(true)
    })

    it('is false for a reviewer with no tree of their own, even if paper.annotations is full', () => {
      const paper = makePaper({ annotations: filledTree(), reviews: { '1': filledTree() } })
      expect(paperIsMarkedDone(project, paper, '2')).toBe(false)
    })
  })

  describe('multi-reviewer, nobody picked yet', () => {
    it('is false — there is nothing to read until a reviewer is selected', () => {
      const project = makeProject(2)
      const paper = makePaper({ annotations: filledTree() })
      expect(paperIsMarkedDone(project, paper, null)).toBe(false)
    })
  })

  describe('Consolidation', () => {
    const project = makeProject(3)

    it('is false when only some reviewers have annotated', () => {
      const paper = makePaper({
        reviews: { '1': filledTree(), '2': filledTree() }, // reviewer 3 never opened it
      })
      expect(paperIsMarkedDone(project, paper, 'consolidation')).toBe(false)
    })

    it('is true once every numbered reviewer has annotated', () => {
      const paper = makePaper({
        reviews: { '1': filledTree(), '2': filledTree(), '3': filledTree() },
      })
      expect(paperIsMarkedDone(project, paper, 'consolidation')).toBe(true)
    })

    it('is false even when paper.annotations is full, if a reviewer has not annotated — the regression', () => {
      // This is exactly what `adoptUnanimousValues` produces: it fills
      // `paper.annotations` from whichever reviewers agree, which can happen
      // well before every reviewer has actually opened the paper. The dot
      // must not read this tree at all in this seat.
      const paper = makePaper({
        annotations: filledTree(),
        reviews: { '1': filledTree(), '2': emptyTree() }, // reviewer 3 has no tree at all
      })
      expect(paperIsMarkedDone(project, paper, 'consolidation')).toBe(false)
    })
  })
})

/**
 * `paperMetadataHaystack` locks in that a paper's PDF path and id are
 * searchable metadata, not just title/authors/DOI/abstract — a reviewer
 * recalling a file name or an id should be able to find the paper. Built
 * through the real `loadProject` (not hand-assembled `Paper` objects) so the
 * fixture goes through the same normalization the app does.
 */
describe('paperMetadataHaystack', () => {
  function loadOnePaper(paper: Record<string, unknown>): Paper {
    const project = loadProject({
      version: 1,
      config: { schema: [{ name: 'Relevant', type: 'boolean' }] },
      papers: [paper],
    })
    return project.papers[0]
  }

  it('matches a query word found only in the PDF file name', () => {
    const paper = loadOnePaper({
      id: 'p1',
      title: 'A Paper',
      authors: ['A. Author'],
      pdf: 'pdfs/zzq-marker-2021.pdf',
      annotations: {},
    })
    const haystack = paperMetadataHaystack(paper)
    expect(haystack).toContain('zzq-marker-2021.pdf')
    // Mirrors how the filter actually queries: split on whitespace, then a
    // substring test — the token need not be the whole file name.
    expect(haystack.includes('zzq-marker')).toBe(true)
  })

  it('matches a query word found only in the id', () => {
    const paper = loadOnePaper({
      id: 'qxq-unique-id-77',
      title: 'A Paper',
      authors: ['A. Author'],
      pdf: 'a.pdf',
      annotations: {},
    })
    expect(paperMetadataHaystack(paper)).toContain('qxq-unique-id-77')
  })

  it('lowercases the whole haystack, including the PDF path', () => {
    const paper = loadOnePaper({
      id: 'p1',
      title: 'A Paper',
      authors: ['A. Author'],
      pdf: 'Papers/MixedCase.PDF',
      annotations: {},
    })
    expect(paperMetadataHaystack(paper)).toContain('papers/mixedcase.pdf')
  })

  it('does not match a token absent from every field', () => {
    const paper = loadOnePaper({
      id: 'p1',
      title: 'A Paper',
      authors: ['A. Author'],
      pdf: 'a.pdf',
      annotations: {},
    })
    expect(paperMetadataHaystack(paper)).not.toContain('nonexistent-token-xyz')
  })
})

const COMPLETENESS_SCHEMA: AnnotationDef[] = [
  { name: 'Study Type', type: 'string', required: true },
  { name: 'Notes', type: 'string' },
]

function completenessProject(opts: {
  reviewers?: number
  screening?: { reasons: string[] }
  annotations?: Record<string, unknown>
  reviews?: Record<string, unknown>
}): Project {
  const config: Record<string, unknown> = opts.screening
    ? { screening: opts.screening }
    : { schema: COMPLETENESS_SCHEMA }
  if (opts.reviewers !== undefined) config.reviewers = opts.reviewers
  return loadProject({
    version: 1,
    config,
    papers: [
      {
        id: 'p1',
        title: 'Paper 1',
        authors: [],
        pdf: 'p1.pdf',
        annotations: opts.annotations ?? {},
        ...(opts.reviews ? { reviews: opts.reviews } : {}),
      },
    ],
  })
}

describe('paperCompleteness', () => {
  it('is null for a screening project, regardless of seat', () => {
    const p = completenessProject({ screening: { reasons: ['Wrong topic'] } })
    expect(paperCompleteness(p, p.papers[0], null)).toBeNull()
  })

  it('is null for a screening project even in a numbered reviewer seat', () => {
    const p = completenessProject({ screening: { reasons: ['Wrong topic'] }, reviewers: 2 })
    expect(paperCompleteness(p, p.papers[0], '1')).toBeNull()
  })

  it('is null for a screening project in its Consolidation seat too', () => {
    const p = completenessProject({ screening: { reasons: ['Wrong topic'] }, reviewers: 2 })
    expect(paperCompleteness(p, p.papers[0], 'consolidation')).toBeNull()
  })

  it('is computed in the Consolidation seat, from the consolidated tree', () => {
    const p = completenessProject({ reviewers: 3, annotations: { 'Study Type': [{ value: 'RCT' }] } })
    expect(paperCompleteness(p, p.papers[0], 'consolidation')).toEqual({ filled: 1, total: 1 })
  })

  it('does not credit the Consolidation seat with a reviewer’s answers', () => {
    const p = completenessProject({ reviewers: 2, reviews: { '1': { 'Study Type': [{ value: 'RCT' }] } } })
    expect(paperCompleteness(p, p.papers[0], 'consolidation')).toEqual({ filled: 0, total: 1 })
  })

  it('is computed normally for a single-reviewer project', () => {
    const p = completenessProject({ annotations: { 'Study Type': [{ value: 'RCT' }] } })
    expect(paperCompleteness(p, p.papers[0], null)).toEqual({ filled: 1, total: 1 })
  })

  it('is computed normally for a numbered reviewer, from that reviewer’s own tree', () => {
    const p = completenessProject({
      reviewers: 2,
      reviews: { '1': { 'Study Type': [{ value: 'RCT' }] } },
    })
    expect(paperCompleteness(p, p.papers[0], '1')).toEqual({ filled: 1, total: 1 })
    expect(paperCompleteness(p, p.papers[0], '2')).toEqual({ filled: 0, total: 1 })
  })

  it('"consolidation" is not special-cased for a single-reviewer project — reviewers <= 1 never triggers the Consolidation gate', () => {
    const p = completenessProject({ annotations: { 'Study Type': [{ value: 'RCT' }] } })
    expect(paperCompleteness(p, p.papers[0], 'consolidation')).toEqual({ filled: 1, total: 1 })
  })
})

/**
 * The reviewer's explicit "Annotation finished" declaration — the checkbox in
 * the annotation panel — and the states the paper list's dot derives from it
 * (`paperAnnotationState`).
 */

const FINISHED_SCHEMA: AnnotationDef[] = [
  { name: 'Study Type', type: 'string', required: true },
  { name: 'Notes', type: 'string', required: true },
]

const FULL = { 'Study Type': [{ value: 'RCT' }], Notes: [{ value: 'n/a' }] }
const PARTIAL = { 'Study Type': [{ value: 'RCT' }] }

function finishedProject(opts: {
  reviewers?: number
  screening?: { reasons: string[] }
  paper?: Record<string, unknown>
}): Project {
  const config: Record<string, unknown> = opts.screening
    ? { screening: opts.screening }
    : { schema: FINISHED_SCHEMA }
  if (opts.reviewers !== undefined) config.reviewers = opts.reviewers
  return loadProject({
    version: 1,
    config,
    papers: [{ id: 'p1', title: 'Paper 1', authors: [], pdf: 'p1.pdf', ...(opts.paper ?? {}) }],
  })
}

const state = (p: Project) => paperAnnotationState(p, p.papers[0], null)

describe('paperAnnotationState — what the dot’s color says', () => {
  it('untouched → partial → complete as fields are filled, without any tick', () => {
    expect(state(finishedProject({}))).toBe('untouched')
    expect(state(finishedProject({ paper: { annotations: PARTIAL } }))).toBe('partial')
    expect(state(finishedProject({ paper: { annotations: FULL } }))).toBe('complete')
  })

  it('is finished only when the tick and a fulfilled schema agree', () => {
    expect(state(finishedProject({ paper: { annotations: FULL, finished: true } }))).toBe('finished')
  })

  it('is flagged when the box is ticked while a required field is empty', () => {
    expect(state(finishedProject({ paper: { finished: true } }))).toBe('flagged')
    expect(state(finishedProject({ paper: { annotations: PARTIAL, finished: true } }))).toBe('flagged')
  })

  it('never flags a schema that requires nothing — no field there *had* to be filled', () => {
    const optional = (paper: Record<string, unknown>) =>
      loadProject({
        version: 1,
        config: { schema: [{ name: 'Study Type', type: 'string' }, { name: 'Notes', type: 'string' }] },
        papers: [{ id: 'p1', title: 'P', authors: [], pdf: 'p.pdf', ...paper }],
      })
    expect(state(optional({ finished: true }))).toBe('finished')
    expect(state(optional({ annotations: PARTIAL, finished: true }))).toBe('finished')
    expect(state(optional({ annotations: PARTIAL }))).toBe('partial')
    expect(state(optional({ annotations: FULL }))).toBe('complete')
  })

  it('a Yes/No answer is never a hole, even when the field is required', () => {
    const withBool = (value: boolean) =>
      loadProject({
        version: 1,
        config: {
          schema: [
            { name: 'Study Type', type: 'string', required: true },
            { name: 'Relevant', type: 'boolean', required: true },
          ],
        },
        papers: [
          {
            id: 'p1',
            title: 'P',
            authors: [],
            pdf: 'p.pdf',
            annotations: { 'Study Type': [{ value: 'RCT' }], Relevant: [{ value }] },
            finished: true,
          },
        ],
      })
    expect(state(withBool(true))).toBe('finished')
    expect(state(withBool(false))).toBe('finished')
  })

  it('re-evaluates the mark when a required field is emptied, without touching the declaration', () => {
    const p = finishedProject({ paper: { annotations: FULL, finished: true } })
    expect(state(p)).toBe('finished')
    p.papers[0].annotations['Notes'][0].value = ''
    expect(state(p)).toBe('flagged')
    expect(p.papers[0].finished).toBe(true)
    p.papers[0].annotations['Notes'][0].value = 'n/a'
    expect(state(p)).toBe('finished')
  })

  it('is per reviewer seat — one reviewer’s sign-off is not another’s', () => {
    const p = finishedProject({
      reviewers: 2,
      paper: { reviews: { '1': FULL, '2': FULL }, reviewsFinished: { '1': true } },
    })
    expect(paperAnnotationState(p, p.papers[0], '1')).toBe('finished')
    expect(paperAnnotationState(p, p.papers[0], '2')).toBe('complete')
  })

  it('does not read the consolidated flag from a numbered reviewer’s seat', () => {
    const p = finishedProject({ reviewers: 2, paper: { annotations: FULL, finished: true, reviews: { '1': FULL } } })
    expect(paperAnnotationState(p, p.papers[0], '1')).toBe('complete')
  })

  it('is null for a screening project, the one place completeness does not apply', () => {
    const screening = finishedProject({ screening: { reasons: ['Wrong topic'] }, paper: { finished: true } })
    expect(paperAnnotationState(screening, screening.papers[0], null)).toBeNull()
    const screeningMulti = finishedProject({
      screening: { reasons: ['Wrong topic'] },
      reviewers: 2,
      paper: { finished: true },
    })
    expect(paperAnnotationState(screeningMulti, screeningMulti.papers[0], 'consolidation')).toBeNull()
  })

  describe('the Consolidation seat', () => {
    const consolidated = (paper: Record<string, unknown>) => {
      const p = finishedProject({ reviewers: 3, paper })
      return paperAnnotationState(p, p.papers[0], 'consolidation')
    }

    it('runs the same states over the consolidated tree and tick', () => {
      expect(consolidated({})).toBe('untouched')
      expect(consolidated({ annotations: PARTIAL })).toBe('partial')
      expect(consolidated({ annotations: FULL })).toBe('complete')
      expect(consolidated({ annotations: FULL, finished: true })).toBe('finished')
      expect(consolidated({ annotations: PARTIAL, finished: true })).toBe('flagged')
    })

    it('does not read a numbered reviewer’s tick as its own', () => {
      expect(consolidated({ annotations: FULL, reviewsFinished: { '1': true } })).toBe('complete')
    })

    it('is not affected by how much the reviewers filled in', () => {
      expect(consolidated({ reviews: { '1': FULL, '2': FULL, '3': FULL } })).toBe('untouched')
    })

    it('is green in that seat once ticked', () => {
      const p = finishedProject({ reviewers: 3, paper: { annotations: FULL, finished: true } })
      expect(paperIsFinished(p, p.papers[0], 'consolidation')).toBe(true)
    })
  })

  it('never claims a paper is finished before a seat is picked', () => {
    const p = finishedProject({ reviewers: 2, paper: { annotations: FULL, finished: true } })
    expect(paperIsFinished(p, p.papers[0], null)).toBe(false)
  })

  it('a boolean-only schema is finishable but never flagged — it has nothing to leave empty', () => {
    const bool = (paper: Record<string, unknown>) =>
      loadProject({
        version: 1,
        config: { schema: [{ name: 'Relevant', type: 'boolean' }] },
        papers: [{ id: 'p1', title: 'P', authors: [], pdf: 'p.pdf', ...paper }],
      })
    expect(state(bool({}))).toBe('untouched')
    expect(state(bool({ annotations: { Relevant: [{ value: true }] } }))).toBe('partial')
    expect(state(bool({ finished: true }))).toBe('finished')
  })
})

// [utest->req~dat-250~1]
describe('config.finishCheckbox: false — a fulfilled schema is finished', () => {
  const noTick = (paper: Record<string, unknown>, schema: unknown[] = FINISHED_SCHEMA) =>
    loadProject({
      version: 1,
      config: { schema, finishCheckbox: false },
      papers: [{ id: 'p1', title: 'P', authors: [], pdf: 'p.pdf', ...paper }],
    })

  it('defaults to enabled, and only an explicit false opts out', () => {
    expect(finishedProject({}).finishCheckbox).toBe(true)
    expect(noTick({}).finishCheckbox).toBe(false)
  })

  it('is finished as soon as every required field is filled, with nothing ticked', () => {
    const p = noTick({ annotations: FULL })
    expect(p.papers[0].finished).toBe(false)
    expect(state(p)).toBe('finished')
  })

  it('still distinguishes untouched from part-filled', () => {
    expect(state(noTick({}))).toBe('untouched')
    expect(state(noTick({ annotations: PARTIAL }))).toBe('partial')
  })

  it('never reaches "complete" or "flagged" — neither can exist without a tick', () => {
    for (const paper of [{}, { annotations: PARTIAL }, { annotations: FULL }]) {
      expect(state(noTick(paper))).not.toBe('complete')
      expect(state(noTick(paper))).not.toBe('flagged')
    }
  })

  it('ignores a tick left over from before the option was turned off', () => {
    const stale = noTick({ finished: true })
    expect(state(stale)).toBe('untouched')
    expect(stale.papers[0].finished).toBe(true)
    expect(state(noTick({ annotations: PARTIAL, finished: true }))).toBe('partial')
  })

  it('round-trips through both save formats, and stays out of a default file', () => {
    const off = JSON.parse(serializeProject(noTick({ annotations: FULL })))
    expect(off.config.finishCheckbox).toBe(false)
    expect(loadProject(off).finishCheckbox).toBe(false)
    expect(splitProjectFiles(noTick({})).meta).toMatchObject({ config: { finishCheckbox: false } })
    expect(JSON.parse(serializeProject(finishedProject({}))).config).not.toHaveProperty('finishCheckbox')
  })

  it('drops the "with issues" option from the filter dropdown', () => {
    expect(annotationFiltersFor(true)).toContain('issues')
    expect(annotationFiltersFor(false)).toEqual(['all', 'open', 'in-progress', 'finished'])
  })
})

describe('matchesFilter — the buckets the dropdown offers', () => {
  it('puts every paper whose box is not ticked under "open"', () => {
    for (const s of ['untouched', 'partial', 'complete'] as const) {
      expect(matchesFilter(s, 'open')).toBe(true)
      expect(matchesFilter(s, 'finished')).toBe(false)
      expect(matchesFilter(s, 'issues')).toBe(false)
    }
  })

  it('keeps the two ticked states out of "open" — they are what "done" means', () => {
    expect(matchesFilter('finished', 'open')).toBe(false)
    expect(matchesFilter('flagged', 'open')).toBe(false)
    expect(matchesFilter('finished', 'finished')).toBe(true)
    expect(matchesFilter('flagged', 'issues')).toBe(true)
  })

  it('narrows "in progress" to the started papers — "open" minus the untouched', () => {
    for (const s of ['untouched', 'partial', 'complete'] as const) {
      expect(matchesFilter(s, 'in-progress', true)).toBe(true)
      expect(matchesFilter(s, 'in-progress', false)).toBe(false)
    }
    expect(matchesFilter('finished', 'in-progress', true)).toBe(false)
    expect(matchesFilter('flagged', 'in-progress', true)).toBe(false)
  })

  it('reads "in progress" from touched, not from the dot — a Yes/No-only paper counts', () => {
    expect(matchesFilter('untouched', 'in-progress', true)).toBe(true)
    expect(matchesFilter('untouched', 'open')).toBe(true)
  })

  it('defaults touched to false — omitting it only ever empties "in progress"', () => {
    expect(matchesFilter('partial', 'in-progress')).toBe(false)
    expect(matchesFilter('partial', 'open')).toBe(true)
    expect(matchesFilter('finished', 'finished')).toBe(true)
  })

  it('returns an undone annotation to "open", however it was undone', () => {
    expect(matchesFilter(state(finishedProject({ paper: { annotations: FULL, finished: true } })), 'open')).toBe(false)
    expect(matchesFilter(state(finishedProject({ paper: { annotations: FULL } })), 'open')).toBe(true)
    expect(matchesFilter(state(finishedProject({})), 'open')).toBe(true)
  })

  it('passes everything under "all", including seats with no state at all', () => {
    expect(matchesFilter(null, 'all')).toBe(true)
    expect(matchesFilter('flagged', 'all')).toBe(true)
  })

  it('puts a seat with no state in no other bucket', () => {
    expect(matchesFilter(null, 'open')).toBe(false)
    expect(matchesFilter(null, 'in-progress', true)).toBe(false)
  })

  it('covers every state exactly once across the "open"/finished/issues partition', () => {
    for (const s of ['untouched', 'partial', 'complete', 'finished', 'flagged'] as const) {
      const hits = (['open', 'finished', 'issues'] as const).filter((f) => matchesFilter(s, f))
      expect(hits).toHaveLength(1)
    }
  })
})

describe('annotationState — the vocabulary itself', () => {
  it('is null wherever completeness is', () => {
    expect(annotationState(null, true, true, true)).toBeNull()
  })

  it('separates "form is full" from "reviewer said so" in both directions', () => {
    expect(annotationState({ filled: 3, total: 3 }, false, true, true)).toBe('complete')
    expect(annotationState({ filled: 0, total: 3 }, true, false, true)).toBe('flagged')
  })

  it('only flags when the schema requires something', () => {
    expect(annotationState({ filled: 0, total: 3 }, true, false, false)).toBe('finished')
  })

  // [utest->req~dat-250~1]
  it('without a tick, finishes a boolean-only schema once touched', () => {
    expect(annotationState({ filled: 0, total: 0 }, false, true, false, false)).toBe('finished')
    expect(annotationState({ filled: 0, total: 0 }, true, false, false, false)).toBe('untouched')
  })
})

describe('the finished flag on disk', () => {
  it('is dropped unless it is literally true — the file is hand-editable', () => {
    const p = finishedProject({ paper: { annotations: FULL, finished: 'yes', reviewsFinished: { '1': 'yes', x: true } } })
    expect(p.papers[0].finished).toBe(false)
    expect(p.papers[0].reviewsFinished).toEqual({})
  })

  it('is omitted from a saved file when nobody has declared anything', () => {
    const p = finishedProject({ paper: { annotations: FULL } })
    const written = JSON.parse(serializeProject(p)) as { papers: Record<string, unknown>[] }
    expect(written.papers[0]).not.toHaveProperty('finished')
    expect(written.papers[0]).not.toHaveProperty('reviewsFinished')
  })

  it('round-trips through the single-file shape', () => {
    const p = finishedProject({
      reviewers: 2,
      paper: { annotations: FULL, finished: true, reviews: { '1': FULL }, reviewsFinished: { '1': true } },
    })
    const back = loadProject(JSON.parse(serializeProject(p)))
    expect(back.papers[0].finished).toBe(true)
    expect(back.papers[0].reviewsFinished).toEqual({ '1': true })
  })

  it('round-trips through the split per-paper files, each seat in its own file', () => {
    const p = finishedProject({
      reviewers: 2,
      paper: { annotations: FULL, finished: true, reviews: { '1': FULL }, reviewsFinished: { '1': true } },
    })
    const { meta, files } = splitProjectFiles(p)
    const byPath = new Map(files.map((f) => [f.relPath, f.text]))
    expect(JSON.parse(byPath.get('p1/consolidated.json')!).finished).toBe(true)
    expect(JSON.parse(byPath.get('p1/reviewer-1.json')!).finished).toBe(true)
    expect(JSON.parse(byPath.get('p1/reviewer-2.json') ?? 'null')).toBeNull()

    const back = loadProject(
      assembleLegacyProjectJson(
        meta,
        new Map([
          [
            'p1',
            {
              consolidated: JSON.parse(byPath.get('p1/consolidated.json')!),
              reviewers: new Map([['1', JSON.parse(byPath.get('p1/reviewer-1.json')!)]]),
              reviewMarks: new Map(),
            },
          ],
        ]),
      ),
    )
    expect(back.papers[0].finished).toBe(true)
    expect(back.papers[0].reviewsFinished).toEqual({ '1': true })
  })

  it('keeps a reviewer file alive that holds only a declaration', () => {
    const p = finishedProject({ reviewers: 2, paper: { reviewsFinished: { '1': true } } })
    const files = new Map(splitProjectFiles(p).files.map((f) => [f.relPath, f.text]))
    expect(JSON.parse(files.get('p1/reviewer-1.json')!)).toEqual({ finished: true })
  })
})
