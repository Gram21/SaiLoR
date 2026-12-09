import { describe, it, expect } from 'vitest'
import { loadProject, serializeProject, splitProjectFiles, assembleLegacyProjectJson, ProjectLoadError } from './project'
import {
  parseStrictConfig,
  strictConfigJson,
  strictActive,
  assignedSeat,
  personPapers,
  missingFinishers,
  liveAssignments,
  personCounts,
  bulkAssign,
  missingSeats,
  missingSeatIssues,
  personsTarget,
  seatLocked,
  type StrictConfig,
} from './strict'

const schema = [{ name: 'Relevant', type: 'boolean' }]
const papers = [
  { id: 'a', title: 'A', authors: [], pdf: 'a.pdf' },
  { id: 'b', title: 'B', authors: [], pdf: 'b.pdf' },
  { id: 'c', title: 'C', authors: [], pdf: 'c.pdf' },
]
const persons = [
  { id: 'p1', name: 'Ann' },
  { id: 'p2', name: 'Bob' },
  { id: 'p3', name: 'Cid' },
]

function file(config: Record<string, unknown>) {
  return JSON.stringify({ version: 1, config: { schema, reviewers: 2, ...config }, papers })
}

function loadError(config: Record<string, unknown>): string[] {
  try {
    loadProject(file(config))
  } catch (err) {
    expect(err).toBeInstanceOf(ProjectLoadError)
    return (err as ProjectLoadError).details
  }
  throw new Error('expected a load error')
}

describe('strict config on load', () => {
  it('leaves a project without strict keys unchanged', () => {
    const text = serializeProject(loadProject(file({})))
    const p = loadProject(text)
    expect(p.strict).toBeUndefined()
    expect(JSON.parse(text).config).toEqual({ schema: expect.any(Array), reviewers: 2 })
  })

  it('round-trips persons and assignments through both file formats', () => {
    const config = {
      strict: true,
      persons,
      assignments: { b: [{ person: 'p2', seat: 2 }, { person: 'p1', seat: 1 }] },
    }
    const p = loadProject(file(config))
    expect(p.strict).toEqual({
      enabled: true,
      persons,
      assignments: { b: [{ person: 'p1', seat: 1 }, { person: 'p2', seat: 2 }] },
    })
    const written = JSON.parse(serializeProject(p)).config
    expect(written.strict).toBe(true)
    expect(written.persons).toEqual(persons)
    expect(written.assignments).toEqual({ b: [{ person: 'p1', seat: 1 }, { person: 'p2', seat: 2 }] })
    const meta = splitProjectFiles(p).meta as { config: Record<string, unknown> }
    expect(meta.config.assignments).toEqual(written.assignments)
  })

  it('lists every problem in the strict keys', () => {
    expect(loadError({ strict: 'yes' })).toContain('config.strict must be true or false.')
    expect(loadError({ persons: {} })).toContain('config.persons must be a list.')
    expect(loadError({ persons: [{ id: '', name: 'X' }] })[0]).toMatch(/non-empty/)
    expect(loadError({ persons: [persons[0], { id: 'p1', name: 'Other' }] })).toContain(
      'Person id "p1" appears more than once.',
    )
    expect(loadError({ persons: [persons[0], { id: 'p9', name: ' ann ' }] })).toContain(
      'Person name "ann" appears more than once.',
    )
    expect(loadError({ persons, assignments: { a: [{ person: 'zz', seat: 1 }] } })[0]).toMatch(/unknown person/)
    expect(loadError({ persons, assignments: { a: [{ person: 'p1', seat: 0 }] } })[0]).toMatch(/positive whole/)
    expect(
      loadError({ persons, assignments: { a: [{ person: 'p1', seat: 1 }, { person: 'p2', seat: 1 }] } }),
    ).toContain('Paper "a" assigns seat 1 twice.')
    expect(
      loadError({ persons, assignments: { a: [{ person: 'p1', seat: 1 }, { person: 'p1', seat: 2 }] } }),
    ).toContain('Paper "a" assigns person "p1" twice.')
  })

  it('drops assignments for unknown papers and keeps seats above the reviewer count', () => {
    const { strict, problems } = parseStrictConfig(
      { persons, assignments: { gone: [{ person: 'p1', seat: 1 }], a: [{ person: 'p1', seat: 3 }] } },
      new Set(['a']),
    )
    expect(problems).toEqual([])
    expect(strict?.assignments).toEqual({ a: [{ person: 'p1', seat: 3 }] })
    expect(strict?.enabled).toBe(false)
  })

  it('writes only the keys that hold a value', () => {
    expect(strictConfigJson(undefined)).toEqual({})
    expect(strictConfigJson({ enabled: false, persons: [], assignments: { a: [] } })).toEqual({})
  })

  it('names the entry, paper and person in each problem and returns no config', () => {
    const parse = (config: unknown) => parseStrictConfig(config, new Set(['a']))
    expect(parse({ persons: {} })).toEqual({ problems: ['config.persons must be a list.'] })
    expect(parse({ persons: [persons[0], { id: '', name: 'X' }] }).problems).toEqual([
      'config.persons[1] needs a non-empty "id" and "name".',
    ])
    for (const bad of ['x', { id: 5, name: 'X' }, { id: 'p9', name: 5 }]) {
      expect(parse({ persons: [bad] }).problems).toEqual(['config.persons[0] needs a non-empty "id" and "name".'])
    }
    expect(parse({ persons, assignments: [] }).problems).toEqual(['config.assignments must be an object.'])
    expect(parse({ persons, assignments: { a: 'x' } }).problems).toEqual(['config.assignments["a"] must be a list.'])
    expect(parse({ persons, assignments: { a: [{ person: 'zz', seat: 1 }] } }).problems).toEqual([
      'Paper "a" is assigned to unknown person "zz".',
    ])
    for (const bad of [{ person: 5, seat: 1 }, { seat: 1 }]) {
      expect(parse({ persons, assignments: { a: [bad] } }).problems).toEqual(['Paper "a" is assigned to unknown person "".'])
    }
    for (const seat of ['1', 1.5, 0]) {
      expect(parse({ persons, assignments: { a: [{ person: 'p1', seat }] } })).toEqual({
        problems: ['Paper "a" has an assignment whose seat is not a positive whole number.'],
      })
    }
  })

  it('reads persons alone, trims them, and ignores a config that is not an object', () => {
    expect(parseStrictConfig('x', new Set())).toEqual({ problems: [] })
    expect(parseStrictConfig(null, new Set())).toEqual({ problems: [] })
    expect(parseStrictConfig({ assignments: { a: [{ person: 'p1', seat: 1 }] } }, new Set(['a'])).problems).toEqual([
      'Paper "a" is assigned to unknown person "p1".',
    ])
    expect(parseStrictConfig({ persons: [{ id: ' p1 ', name: ' Ann ' }] }, new Set(['a']))).toEqual({
      strict: { enabled: false, persons: [{ id: 'p1', name: 'Ann' }], assignments: {} },
      problems: [],
    })
    expect(parseStrictConfig({ persons, assignments: { a: [] } }, new Set(['a'])).strict?.assignments).toEqual({})
  })

  it('writes papers in id order and their assignments in seat order', () => {
    const out = strictConfigJson({
      enabled: false,
      persons: [],
      assignments: {
        b: [{ person: 'p1', seat: 1 }],
        a: [
          { person: 'p3', seat: 3 },
          { person: 'p1', seat: 1 },
          { person: 'p2', seat: 2 },
        ],
      },
    }) as { assignments: Record<string, unknown> }
    expect(Object.keys(out.assignments)).toEqual(['a', 'b'])
    expect(out.assignments.a).toEqual([
      { person: 'p1', seat: 1 },
      { person: 'p2', seat: 2 },
      { person: 'p3', seat: 3 },
    ])
  })
})

describe('strict helpers', () => {
  const strict: StrictConfig = {
    enabled: true,
    persons,
    assignments: {
      a: [{ person: 'p1', seat: 1 }, { person: 'p2', seat: 2 }],
      b: [{ person: 'p1', seat: 2 }, { person: 'p3', seat: 3 }],
    },
  }
  const project = {
    strict,
    reviewers: 2,
    screening: null,
    papers: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as never,
  }

  it('is active only for multi-reviewer annotation projects with persons', () => {
    expect(strictActive(project)).toBe(true)
    expect(strictActive({ ...project, reviewers: 1 })).toBe(false)
    expect(strictActive({ ...project, screening: { reasons: [] } as never })).toBe(false)
    expect(strictActive({ ...project, strict: { ...strict, enabled: false } })).toBe(false)
    expect(strictActive({ ...project, strict: { ...strict, persons: [] } })).toBe(false)
  })

  it('finds the seat and the visible papers of a person', () => {
    expect(assignedSeat(project, 'b', 'p1')).toBe('2')
    expect(assignedSeat(project, 'c', 'p1')).toBeNull()
    expect(personPapers(project, 'p1')).toEqual(['a', 'b'])
    expect(personPapers(project, 'p3')).toEqual([])
  })

  it('lists the persons who have not finished a paper', () => {
    expect(missingFinishers(project, { id: 'a', reviewsFinished: { '1': true } }).map((p) => p.name)).toEqual([
      'Bob',
    ])
    expect(missingFinishers(project, { id: 'a', reviewsFinished: { '1': true, '2': true } })).toEqual([])
    expect(missingFinishers(project, { id: 'c', reviewsFinished: {} })).toEqual([])
  })

  it('skips unknown persons and copes with a project without strict config', () => {
    const stray = { ...project, strict: { ...strict, assignments: { a: [{ person: 'zz', seat: 1 }] } } }
    expect(missingFinishers(stray, { id: 'a', reviewsFinished: {} })).toEqual([])
    const plain = { ...project, strict: undefined }
    expect(missingFinishers(plain, { id: 'a', reviewsFinished: {} })).toEqual([])
    expect(liveAssignments(plain, 'a')).toEqual([])
  })

  it('counts assigned and finished papers per person', () => {
    const counts = personCounts(strict, 2, (key, seat) => key === 'a' && seat === 1)
    expect(counts).toEqual({ p1: { assigned: 2, finished: 1 }, p2: { assigned: 1, finished: 0 }, p3: { assigned: 0, finished: 0 } })
  })

  // [utest->req~edt-150~1]
  it('tops up partly assigned papers and balances the load over the persons', () => {
    const out = bulkAssign(persons, ['a', 'b', 'c', 'd'], { b: [{ person: 'p3', seat: 1 }] }, 2, [1, 2])
    expect(out).toEqual({
      a: [{ person: 'p1', seat: 1 }, { person: 'p2', seat: 2 }],
      b: [{ person: 'p3', seat: 1 }, { person: 'p1', seat: 2 }],
      c: [{ person: 'p2', seat: 1 }, { person: 'p3', seat: 2 }],
      d: [{ person: 'p1', seat: 1 }, { person: 'p2', seat: 2 }],
    })
  })

  it('keeps full papers and assignments on seats outside the given seats', () => {
    const existing = {
      a: [{ person: 'p3', seat: 1 }, { person: 'p2', seat: 2 }],
      b: [{ person: 'p1', seat: 3 }],
    }
    expect(bulkAssign(persons, ['a', 'b'], existing, 2, [1, 2])).toEqual({
      a: existing.a,
      b: [{ person: 'p2', seat: 1 }, { person: 'p3', seat: 2 }, { person: 'p1', seat: 3 }],
    })
    expect(bulkAssign(persons, ['a'], { a: [{ person: 'p1', seat: 1 }, { person: 'p2', seat: 2 }] }, 3, [1, 2, 3])).toEqual({
      a: [{ person: 'p1', seat: 1 }, { person: 'p2', seat: 2 }, { person: 'p3', seat: 3 }],
    })
    expect(bulkAssign(persons, ['a'], {}, 5, [1])).toEqual({ a: [{ person: 'p1', seat: 1 }] })
    expect(bulkAssign([persons[0]], ['a'], {}, 2, [1, 2])).toEqual({ a: [{ person: 'p1', seat: 1 }] })
    expect(bulkAssign([], ['a'], {}, 2, [1, 2])).toEqual({})
  })
})

// [utest->req~edt-175~1]
describe('missingSeats', () => {
  const trio: StrictConfig = {
    enabled: true,
    persons,
    assignments: {
      a: [{ person: 'p1', seat: 1 }],
      b: [{ person: 'p1', seat: 3 }],
      c: [
        { person: 'p1', seat: 1 },
        { person: 'p2', seat: 2 },
        { person: 'p3', seat: 3 },
      ],
    },
  }

  it('measures a paper against every reviewer seat when no target is stored', () => {
    expect(personsTarget(trio, 3, null)).toBe(3)
    expect(missingSeats(trio, ['a', 'b', 'c', 'd'], 3, null)).toEqual({ a: [2, 3], b: [1, 2], d: [1, 2, 3] })
  })

  it('measures a paper against the stored persons target', () => {
    const strict = { ...trio, personsPerPaper: 2 }
    expect(missingSeats(strict, ['a', 'b', 'c', 'd'], 3, null)).toEqual({ a: [2], b: [1], d: [1, 2] })
  })

  it('skips the AI seat and counts only persons on reviewer seats', () => {
    const strict = { ...trio, personsPerPaper: 2 }
    expect(personsTarget(strict, 3, '3')).toBe(2)
    expect(missingSeats(strict, ['a', 'b', 'c', 'd'], 3, '3')).toEqual({ a: [2], b: [1, 2], d: [1, 2] })
  })

  it('caps the target at the reviewer seats', () => {
    expect(personsTarget({ ...trio, personsPerPaper: 5 }, 2, null)).toBe(2)
    expect(missingSeats({ ...trio, personsPerPaper: 5 }, ['a'], 2, null)).toEqual({ a: [2] })
  })
})

// [utest->req~edt-110~1]
describe('persons per paper', () => {
  it('reads the target and writes it only when set', () => {
    const { strict, problems } = parseStrictConfig({ strict: true, persons, personsPerPaper: 3 }, new Set())
    expect(problems).toEqual([])
    expect(strict?.personsPerPaper).toBe(3)
    expect(strictConfigJson(strict)).toMatchObject({ personsPerPaper: 3 })
    expect(strictConfigJson(parseStrictConfig({ strict: true, persons }, new Set()).strict)).not.toHaveProperty(
      'personsPerPaper',
    )
  })

  // [utest->req~edt-120~1]
  it('refuses a target that is not a whole number of at least 1', () => {
    for (const bad of [0, 1.5, '2', null]) {
      expect(parseStrictConfig({ personsPerPaper: bad }, new Set()).problems).toHaveLength(1)
    }
  })
})

// [utest->req~edt-210~1]
describe('missingSeatIssues', () => {
  it('reports each short paper while strict mode is active', () => {
    const project = loadProject(
      file({ strict: true, reviewers: 3, personsPerPaper: 2, persons, assignments: { a: [{ person: 'p1', seat: 1 }] } }),
    )
    expect(missingSeatIssues(project, null).map((i) => [i.paperId, i.kind, i.message])).toEqual([
      ['a', 'strict', 'Fewer than 2 persons are assigned. Missing seats: Reviewer 2.'],
      ['b', 'strict', 'Fewer than 2 persons are assigned. Missing seats: Reviewer 1, Reviewer 2.'],
      ['c', 'strict', 'Fewer than 2 persons are assigned. Missing seats: Reviewer 1, Reviewer 2.'],
    ])
    const off = loadProject(file({ strict: false, reviewers: 3, persons, assignments: {} }))
    expect(missingSeatIssues(off, null)).toEqual([])
  })
})

// [utest->req~con-540~1]
describe('edit lock record', () => {
  const lockedFile = (strict: boolean) =>
    JSON.stringify({
      version: 1,
      config: { schema, reviewers: 2, strict, persons, assignments: { a: [{ person: 'p1', seat: 1 }] } },
      papers: [
        {
          ...papers[0],
          reviewsFinished: { '1': true },
          reviewsLock: { '1': { finishedAt: '2026-11-05T10:00:00Z', reopenedAt: '2026-11-04T10:00:00Z' }, '2': {} },
        },
        papers[1],
      ],
    })

  it('round-trips finishedAt and reopenedAt through both file formats', () => {
    const p = loadProject(lockedFile(true))
    const lock = { '1': { finishedAt: '2026-11-05T10:00:00Z', reopenedAt: '2026-11-04T10:00:00Z' } }
    expect(p.papers[0].reviewsLock).toEqual(lock)
    expect(p.papers[1].reviewsLock).toBeUndefined()
    expect(JSON.parse(serializeProject(p)).papers[0].reviewsLock).toEqual(lock)

    const { meta, files } = splitProjectFiles(p)
    const seatFile = files.find((f) => f.relPath === 'a/reviewer-1.json')
    expect(JSON.parse(seatFile!.text!)).toMatchObject({ finished: true, ...lock['1'] })
    const reviewers = new Map<string, unknown>()
    for (const f of files) {
      const m = /^a\/reviewer-(\d+)\.json$/.exec(f.relPath)
      if (m && f.text !== null) reviewers.set(m[1], JSON.parse(f.text))
    }
    const again = loadProject(assembleLegacyProjectJson(meta, new Map([['a', { reviewers, reviewMarks: new Map() }]])))
    expect(again.papers[0].reviewsLock).toEqual(lock)
  })

  it('locks a seat only in strict mode and only with finishedAt', () => {
    const on = loadProject(lockedFile(true))
    expect(seatLocked(on, 'a', '1')).toBe(true)
    expect(seatLocked(on, 'a', '2')).toBe(false)
    expect(seatLocked(on, 'b', '1')).toBe(false)
    expect(seatLocked(on, 'zz', '1')).toBe(false)
    expect(seatLocked(on, null, '1')).toBe(false)
    expect(seatLocked(loadProject(lockedFile(false)), 'a', '1')).toBe(false)
    expect(serializeProject(loadProject(file({})))).not.toContain('reviewsLock')
  })
})
