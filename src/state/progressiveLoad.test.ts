// [utest->req~plt-440~1]
// [utest->req~plt-459~1]
// [utest->req~plt-442~1]
// [utest->req~plt-443~1]
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { loadProject } from '../model/project'
import { createMockPlatform } from '../test/factories/platform'

/**
 * A split project opens from its head (every paper, no answers) and the store
 * then reads the papers in batches. Until the last batch lands only the papers
 * read so far are in the project, so saving waits, and so does anything that
 * would read papers that are not there yet.
 */
let gate: (() => void)[] = []
let fail = false
let papersData: { id: string; title: string; authors: never[]; pdf: string; annotations: { Relevant: { value: boolean }[] }; finished: boolean }[] = []
const config = { schema: [{ name: 'Relevant', type: 'boolean' }] }
const only = (ids: string[]) => {
  const wanted = new Set(ids)
  return JSON.stringify({ version: 1, config, papers: papersData.filter((p) => wanted.has(p.id)) })
}

let B = 0
const readPapers = vi.fn(async (ids: string[]) => {
  await new Promise<void>((resolve) => gate.push(resolve))
  if (fail) throw new Error('disk gone')
  return { papers: loadProject(only(ids)).papers, corruptFiles: ids[0] === `p${B}` ? [`p${B}/consolidated.json`] : [] }
})

let head = ''
const opened = (path: string) => ({
  text: head,
  handle: { kind: 'electron' as const, path },
  name: 'project.json',
  corruptFiles: ['head.json'],
  readPapers,
})

const saveProject = vi.fn(async (_text: string, handle: { kind: 'electron'; path?: string }) => handle)
const mockPlatform = createMockPlatform({
  openProject: vi.fn(async () => opened('/big/project.json')),
  openRecent: vi.fn(async (id: string) => opened(id)),
  saveProject,
})

vi.mock('../platform', () => ({ getPlatform: () => mockPlatform }))

const { useStore, PAPER_BATCH } = await import('./store')
B = PAPER_BATCH
const N = B * 2 + Math.floor(B / 2)
papersData = Array.from({ length: N }, (_, i) => ({
  id: `p${i}`,
  title: `Paper ${i}`,
  authors: [],
  pdf: `p${i}.pdf`,
  annotations: { Relevant: [{ value: true }] },
  // The first unfinished paper is in the second batch.
  finished: i !== B + Math.floor(B / 3),
}))
head = JSON.stringify({ version: 1, config, papers: papersData.map((p) => ({ ...p, annotations: {}, finished: undefined })) })

const st = () => useStore.getState()

/** Lets the batch the store is waiting for arrive. */
async function release() {
  await vi.waitFor(() => expect(gate.length).toBe(1))
  gate.shift()!()
}

beforeEach(() => {
  st().closeProject()
  gate = []
  fail = false
  readPapers.mockClear()
  saveProject.mockClear()
})

describe('progressive project loading', () => {
  it('fills the paper list batch by batch, then reports every corrupt file', async () => {
    const done = st().openRecent('/big/project.json')
    await vi.waitFor(() => expect(gate.length).toBe(1))
    expect(st().loadState).toBe('loading')
    expect(st().loadProgress).toEqual({ loaded: 0, total: N })
    expect(st().project!.papers).toHaveLength(0)

    await release()
    await vi.waitFor(() => expect(st().loadProgress?.loaded).toBe(B))
    expect(st().project!.papers).toHaveLength(B)
    expect(st().project!.papers[0].annotations.Relevant).toEqual([{ value: true }])
    expect(st().currentPaperId).toBeNull()

    await release()
    await vi.waitFor(() => expect(st().loadProgress?.loaded).toBe(2 * B))
    expect(st().currentPaperId).toBe(`p${B + Math.floor(B / 3)}`)
    await release()
    await done
    expect(st().currentPaperId).toBe(`p${B + Math.floor(B / 3)}`)
    expect(readPapers.mock.calls.map((c) => c[0].length)).toEqual([B, B, N - 2 * B])
    expect(st().loadState).toBe('ready')
    expect(st().loadProgress).toBeNull()
    expect(st().project!.papers.map((p) => p.id)).toEqual(papersData.map((p) => p.id))
    expect(st().corruptFiles).toEqual(['head.json', `p${B}/consolidated.json`])
  })

  it('refuses to save until every paper has loaded, then saves the whole project', async () => {
    const done = st().openProject()
    await release()
    await vi.waitFor(() => expect(st().loadProgress?.loaded).toBe(B))

    expect(await st().save()).toBe(false)
    expect(await st().saveAs()).toBe(false)
    expect(st().loadError?.message).toMatch(/still loading/)
    expect(saveProject).not.toHaveBeenCalled()

    await release()
    await release()
    await done
    st().setFieldValue([], 'Relevant', 0, false)
    expect(await st().save()).toBe(true)
    const [text] = saveProject.mock.calls[0] as unknown as [string]
    expect(JSON.parse(text).papers).toHaveLength(N)
  })

  it('keeps per-paper edits made while loading, and undo keeps the later batches', async () => {
    const done = st().openRecent('/big/project.json')
    await release()
    await vi.waitFor(() => expect(st().loadProgress?.loaded).toBe(B))
    st().selectPaper('p0')
    st().setFieldValue([], 'Relevant', 0, false)

    await release()
    await release()
    await done
    expect(st().currentPaperId).toBe('p0')
    expect(st().project!.papers[0].annotations.Relevant).toEqual([{ value: false }])
    st().undo()
    expect(st().project!.papers).toHaveLength(N)
    expect(st().project!.papers[0].annotations.Relevant).toEqual([{ value: true }])
  })

  it('stops reading once the project is closed', async () => {
    const done = st().openRecent('/big/project.json')
    await release()
    await vi.waitFor(() => expect(gate.length).toBe(1))
    st().closeProject()
    gate.shift()!()
    await done
    expect(st().project).toBeNull()
    expect(st().loadState).toBe('idle')
    expect(readPapers).toHaveBeenCalledTimes(2)
  })

  it('keeps a project whose batch cannot be read open, with its edits, and reads the batch again on retry', async () => {
    const done = st().openRecent('/big/project.json')
    await release()
    await vi.waitFor(() => expect(st().loadProgress?.loaded).toBe(B))
    st().selectPaper('p0')
    st().setFieldValue([], 'Relevant', 0, false)
    fail = true
    await release()
    await vi.waitFor(() => expect(st().loadFailed).toContain('disk gone'))
    expect(st().loadError?.details.join()).toContain('disk gone')
    expect(st().loadState).toBe('loading')
    expect(st().project!.papers).toHaveLength(B)
    expect(await st().save()).toBe(false)
    expect(saveProject).not.toHaveBeenCalled()

    fail = false
    st().retryLoad()
    expect(st().loadFailed).toBeNull()
    await release()
    await release()
    await done
    expect(readPapers.mock.calls.map((c) => c[0][0])).toEqual(['p0', `p${B}`, `p${B}`, `p${2 * B}`])
    expect(st().loadState).toBe('ready')
    expect(st().project!.papers).toHaveLength(N)
    expect(st().project!.papers[0].annotations.Relevant).toEqual([{ value: false }])
  })

  it.each([
    ['validation', config, () => st().runValidation()],
    ['adopt all (annotations)', { ...config, reviewers: 2 }, () => st().adoptAllUnanimousAnnotations()],
    ['adopt all (screening)', { reviewers: 2, screening: { reasons: ['Duplicate'] } }, () => st().adoptAllUnanimousScreening()],
  ])('refuses %s while loading, and says why', async (_, cfg, run) => {
    const two = papersData.slice(0, 2).map((p) => ({ ...p, annotations: {} }))
    st().loadFromText(JSON.stringify({ version: 1, config: cfg, papers: two }), null, 'p.json')
    expect(st().loadError).toBeNull()
    useStore.setState({ loadState: 'loading', loadProgress: { loaded: 2, total: N } })
    const before = st().project
    await run()
    expect(st().loadError?.message).toMatch(/still loading. Try again/)
    expect(st().validation).toBeNull()
    expect(st().unanimousRun).toBeNull()
    expect(st().project).toBe(before)
  })

  it('stops a load waiting on a failed batch once the project is closed', async () => {
    const done = st().openRecent('/big/project.json')
    await release()
    fail = true
    await release()
    await vi.waitFor(() => expect(st().loadFailed).not.toBeNull())
    st().closeProject()
    await done
    expect(st().project).toBeNull()
    expect(st().loadFailed).toBeNull()
    expect(readPapers).toHaveBeenCalledTimes(2)
  })
})
