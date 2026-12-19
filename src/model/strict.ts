import type { Paper, Project } from './project'
import type { ValidationIssue } from './validate'
import { paperById } from './paperIndex'
import { t } from '../i18n'

export interface Person {
  id: string
  name: string
}

export interface Assignment {
  person: string
  seat: number
}

/**
 * Strict mode limits each person to the papers and seats assigned to them.
 * A workflow aid only: anyone can pick another person or edit the files.
 */
export interface StrictConfig {
  enabled: boolean
  persons: Person[]
  /** Keyed by paper id; entries sorted by seat. */
  assignments: Record<string, Assignment[]>
  /** Persons each paper should get; absent means every reviewer seat (not the AI seat). */
  personsPerPaper?: number
}

type StrictProject = Pick<Project, 'strict' | 'reviewers' | 'screening'>

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

// [impl->req~edt-110~1]
// [impl->req~edt-120~1]
/**
 * Read `config.strict`, `config.persons` and `config.assignments`. Returns no
 * config when none of the keys is present, so an older project stays as it was.
 */
export function parseStrictConfig(
  config: unknown,
  paperIds: ReadonlySet<string>,
): { strict?: StrictConfig; problems: string[] } {
  const problems: string[] = []
  const c = isRecord(config) ? config : {}
  if (!('strict' in c) && !('persons' in c) && !('assignments' in c) && !('personsPerPaper' in c)) return { problems }

  if ('strict' in c && typeof c.strict !== 'boolean') problems.push(t('editor.strictProblem.strictType'))
  if (
    'personsPerPaper' in c &&
    (typeof c.personsPerPaper !== 'number' || !Number.isInteger(c.personsPerPaper) || c.personsPerPaper < 1)
  )
    problems.push(t('editor.strictProblem.personsPerPaper'))

  const persons: Person[] = []
  if ('persons' in c && !Array.isArray(c.persons)) problems.push(t('editor.strictProblem.personsType'))
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const [i, raw] of (Array.isArray(c.persons) ? c.persons : []).entries()) {
    const id = isRecord(raw) && typeof raw.id === 'string' ? raw.id.trim() : ''
    const name = isRecord(raw) && typeof raw.name === 'string' ? raw.name.trim() : ''
    if (!id || !name) {
      problems.push(t('editor.strictProblem.personEntry', { i }))
      continue
    }
    if (ids.has(id)) problems.push(t('editor.strictProblem.personIdTwice', { id }))
    if (names.has(name.toLowerCase())) problems.push(t('editor.strictProblem.personNameTwice', { name }))
    ids.add(id)
    names.add(name.toLowerCase())
    persons.push({ id, name })
  }

  const assignments: Record<string, Assignment[]> = {}
  if ('assignments' in c && !isRecord(c.assignments)) problems.push(t('editor.strictProblem.assignmentsType'))
  for (const [paperId, list] of Object.entries(isRecord(c.assignments) ? c.assignments : {})) {
    if (!Array.isArray(list)) {
      problems.push(t('editor.strictProblem.assignmentsList', { paperId }))
      continue
    }
    const entries: Assignment[] = []
    for (const raw of list) {
      const person = isRecord(raw) && typeof raw.person === 'string' ? raw.person : ''
      const seat = isRecord(raw) ? raw.seat : undefined
      if (!ids.has(person)) {
        problems.push(t('editor.strictProblem.unknownPerson', { paperId, person }))
        continue
      }
      if (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 1) {
        problems.push(t('editor.strictProblem.seatInvalid', { paperId }))
        continue
      }
      if (entries.some((e) => e.seat === seat)) problems.push(t('editor.strictProblem.seatTwice', { paperId, seat }))
      else if (entries.some((e) => e.person === person))
        problems.push(t('editor.strictProblem.personTwice', { paperId, person }))
      else entries.push({ person, seat })
    }
    if (paperIds.has(paperId) && entries.length > 0) assignments[paperId] = entries.sort((a, b) => a.seat - b.seat)
  }

  if (problems.length > 0) return { problems }
  const personsPerPaper = typeof c.personsPerPaper === 'number' ? c.personsPerPaper : undefined
  return { strict: { enabled: c.strict === true, persons, assignments, personsPerPaper }, problems }
}

// [impl->req~edt-110~1]
/** The config keys for `strict`; each key only when it holds a value. */
export function strictConfigJson(strict: StrictConfig | undefined): Record<string, unknown> {
  if (!strict) return {}
  const papers = Object.keys(strict.assignments)
    .filter((id) => strict.assignments[id].length > 0)
    .sort()
  return {
    ...(strict.enabled ? { strict: true } : {}),
    ...(strict.persons.length > 0 ? { persons: strict.persons.map(({ id, name }) => ({ id, name })) } : {}),
    ...(strict.personsPerPaper !== undefined ? { personsPerPaper: strict.personsPerPaper } : {}),
    ...(papers.length > 0
      ? {
          assignments: Object.fromEntries(
            papers.map((id) => [
              id,
              [...strict.assignments[id]].sort((a, b) => a.seat - b.seat).map(({ person, seat }) => ({ person, seat })),
            ]),
          ),
        }
      : {}),
  }
}

/** Strict mode applies only to annotation projects with more than one reviewer. */
export function strictActive(project: StrictProject | null | undefined): project is StrictProject & { strict: StrictConfig } {
  return !!project?.strict?.enabled && project.reviewers > 1 && !project.screening && project.strict.persons.length > 0
}

/** A paper's assignments to seats that exist under the current reviewer count. */
export function liveAssignments(project: StrictProject, paperId: string): Assignment[] {
  return (project.strict?.assignments[paperId] ?? []).filter((a) => a.seat <= project.reviewers)
}

// [impl->req~con-470~1]
export function assignedSeat(project: StrictProject, paperId: string, personId: string): string | null {
  const a = liveAssignments(project, paperId).find((x) => x.person === personId)
  return a ? String(a.seat) : null
}

// [impl->req~con-460~1]
/** The ids of the papers assigned to a person, in project order. */
export function personPapers(project: StrictProject & Pick<Project, 'papers'>, personId: string): string[] {
  return project.papers.filter((p) => assignedSeat(project, p.id, personId) !== null).map((p) => p.id)
}

// [impl->req~con-500~1]
/** The assigned persons who have not finished their seat on this paper. */
export function missingFinishers(project: StrictProject, paper: Pick<Paper, 'id' | 'reviewsFinished'>): Person[] {
  const persons = project.strict?.persons ?? []
  return liveAssignments(project, paper.id)
    .filter((a) => paper.reviewsFinished[String(a.seat)] !== true)
    .map((a) => persons.find((p) => p.id === a.person))
    .filter((p): p is Person => p !== undefined)
}

// [impl->req~con-540~1]
// [impl->req~con-560~1]
/** True when strict mode is on and the locking save wrote `finishedAt` for this seat. */
export function seatLocked(
  project: (StrictProject & Pick<Project, 'papers'>) | null | undefined,
  paperId: string | null | undefined,
  seat: string | null | undefined,
): boolean {
  if (!strictActive(project) || !paperId || !seat) return false
  return !!paperById(project.papers, paperId)?.reviewsLock?.[seat]?.finishedAt
}

// [impl->req~edt-160~1]
export function personCounts(
  strict: StrictConfig,
  reviewers: number,
  isFinished: (paperKey: string, seat: number) => boolean,
): Record<string, { assigned: number; finished: number }> {
  const counts = Object.fromEntries(strict.persons.map((p) => [p.id, { assigned: 0, finished: 0 }]))
  for (const [key, list] of Object.entries(strict.assignments)) {
    for (const a of list) {
      if (a.seat > reviewers || !counts[a.person]) continue
      counts[a.person].assigned++
      if (isFinished(key, a.seat)) counts[a.person].finished++
    }
  }
  return counts
}

// [impl->req~edt-150~1]
/**
 * Top up every paper to `perPaper` persons on the given seats. Each paper gets
 * the persons with the fewest assignments that are not yet on it, filling its
 * free seats in order. Existing assignments are kept as they are.
 */
export function bulkAssign(
  persons: Person[],
  paperKeys: string[],
  existing: Record<string, Assignment[]>,
  perPaper: number,
  seats: number[],
): Record<string, Assignment[]> {
  const n = Math.min(perPaper, persons.length, seats.length)
  const out = { ...existing }
  if (n < 1) return out
  const load = new Map(persons.map((p) => [p.id, 0]))
  for (const list of Object.values(existing)) {
    for (const a of list) if (load.has(a.person)) load.set(a.person, load.get(a.person)! + 1)
  }
  for (const key of paperKeys) {
    const list = out[key] ?? []
    const onSeats = list.filter((a) => seats.includes(a.seat))
    const need = n - onSeats.length
    if (need < 1) continue
    const free = seats.filter((seat) => !onSeats.some((a) => a.seat === seat))
    const onPaper = new Set(list.map((a) => a.person))
    const candidates = persons
      .filter((p) => !onPaper.has(p.id))
      .sort((a, b) => load.get(a.id)! - load.get(b.id)!)
      .slice(0, Math.min(need, free.length))
    const added = candidates.map((p, i) => {
      load.set(p.id, load.get(p.id)! + 1)
      return { person: p.id, seat: free[i] }
    })
    out[key] = [...list, ...added].sort((a, b) => a.seat - b.seat)
  }
  return out
}

/** The reviewer seats a person can take: 1 to `reviewers`, without the AI seat. */
function humanSeats(reviewers: number, aiSeat: string | null): number[] {
  return Array.from({ length: reviewers }, (_, i) => i + 1).filter((seat) => String(seat) !== aiSeat)
}

// [impl->req~edt-175~1]
/** The persons each paper should get: the stored target, capped at the reviewer seats. */
export function personsTarget(strict: StrictConfig, reviewers: number, aiSeat: string | null): number {
  const seats = humanSeats(reviewers, aiSeat).length
  return Math.min(strict.personsPerPaper ?? seats, seats)
}

// [impl->req~edt-175~1]
/**
 * The seats that each short paper still needs: its lowest free reviewer seats,
 * one per missing person. A paper is short when it has fewer persons on
 * reviewer seats than the persons target. Papers that reach the target are left out.
 */
export function missingSeats(
  strict: StrictConfig,
  paperKeys: string[],
  reviewers: number,
  aiSeat: string | null,
): Record<string, number[]> {
  const seats = humanSeats(reviewers, aiSeat)
  const target = personsTarget(strict, reviewers, aiSeat)
  const out: Record<string, number[]> = {}
  for (const key of paperKeys) {
    const held = (strict.assignments[key] ?? []).filter((a) => seats.includes(a.seat))
    const short = target - held.length
    if (short < 1) continue
    out[key] = seats.filter((seat) => !held.some((a) => a.seat === seat)).slice(0, short)
  }
  return out
}

// [impl->req~edt-210~1]
/** One validation issue per paper that is short of persons, while strict mode is active. */
export function missingSeatIssues(project: StrictProject & Pick<Project, 'papers'>, aiSeat: string | null): ValidationIssue[] {
  if (!strictActive(project)) return []
  const missing = missingSeats(project.strict, project.papers.map((p) => p.id), project.reviewers, aiSeat)
  const target = personsTarget(project.strict, project.reviewers, aiSeat)
  return project.papers
    .filter((p) => missing[p.id])
    .map((p) => ({
      paperId: p.id,
      paperTitle: p.title,
      path: '',
      canonicalPath: '',
      kind: 'strict',
      message: t('validation.strict.missingSeats', {
        n: target,
        seats: missing[p.id].map((n) => t('editor.strict.seatHeader', { n })).join(', '),
      }),
    }))
}
