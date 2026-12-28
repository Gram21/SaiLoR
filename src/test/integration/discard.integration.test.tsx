import '@testing-library/jest-dom/vitest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GitRun } from '../../git/types'
import type { SaveHandle } from '../../platform/adapter'
import { createRealGitPlatform, runGit } from '../factories/gitRepo'
import { createMockPlatform } from '../factories/platform'

/**
 * A sixth integration test, same real-components-real-git style as the
 * others — covers the one GitDialog action none of the merge/pull/branch-
 * switch tests exercise: discarding an uncommitted field-level change back
 * to its last-committed value, via the real field review's "Discard"
 * disposition + "Discard all" button. Unlike a commit, this never touches
 * git history at all — `runDiscard` calls `writeWorking`, not `commit` — so
 * this is also the first test where `headContent`/`workingContent` are
 * implemented for real (`realFieldContent: true`) rather than stubbed to
 * `null`.
 */

let repoDir: string
let projectJsonPath: string

const git = (args: string[]) => runGit(repoDir, args)

const fakeGit = createRealGitPlatform(() => repoDir, {
  realFieldContent: true,
  overrides: {
    // Reverts the working file to the composed (discarded) content without
    // staging or committing, reassembling the split shape back into this
    // test's legacy single-file convention.
    writeWorking: async (root, relPath, working): Promise<GitRun> => {
      try {
        const { assembleLegacyProjectJson } = await import('../../model/project')
        const meta = JSON.parse(working.metaText) as unknown
        const paperFiles = new Map<string, { consolidated?: unknown; reviewers: Map<string, unknown>; reviewMarks: Map<string, unknown> }>()
        for (const f of working.files) {
          const [paperId, fileName] = f.relPath.split('/')
          if (fileName !== 'consolidated.json' || f.text === null) continue
          paperFiles.set(paperId, { consolidated: JSON.parse(f.text), reviewers: new Map(), reviewMarks: new Map() })
        }
        const legacy = assembleLegacyProjectJson(meta, paperFiles)
        writeFileSync(join(root, relPath), JSON.stringify(legacy, null, 2))
        return { ok: true, code: 0, stdout: '', stderr: '' }
      } catch (err) {
        return { ok: false, code: null, stdout: '', stderr: String(err) }
      }
    },
  },
})

const fakePlatform = createMockPlatform({
  // `resyncProjectFromDisk` (store.ts) reads through `openRecent(handle.path)`
  // after a discard rewrites the working file.
  openRecent: async (id: string) => ({
    text: readFileSync(id, 'utf-8'),
    handle: { kind: 'electron' as const, path: id },
    name: 'project.json',
  }),
  saveProject: async (text: string, handle: SaveHandle) => {
    writeFileSync(handle.path!, text)
    return handle
  },
  getGit: () => fakeGit,
})

vi.mock('../../platform', () => ({ getPlatform: () => fakePlatform }))

const { useStore } = await import('../../state/store')
const { useGitStore } = await import('../../state/gitStore')
const { AnnotationPanel } = await import('../../components/AnnotationPanel')
const { GitDialog } = await import('../../components/GitDialog')

const SCHEMA = [{ name: 'Study Type', type: 'string' as const }]

function projectJson(studyType: string) {
  return JSON.stringify({
    version: 1,
    config: { schema: SCHEMA },
    papers: [{ id: 'p1', title: 'Fixture Paper', authors: [], pdf: 'p1.pdf', annotations: { 'Study Type': [{ value: studyType }] } }],
  })
}

beforeAll(() => {
  repoDir = mkdtempSync(join(tmpdir(), 'sailor-integration-discard-'))
  projectJsonPath = join(repoDir, 'project.json')
  git(['init'])
  git(['config', 'user.email', 'test@example.com'])
  git(['config', 'user.name', 'SaiLoR Integration Test'])
  writeFileSync(projectJsonPath, projectJson('RCT'))
  git(['add', '-A'])
  git(['commit', '-m', 'Initial: RCT'])
})

afterAll(() => {
  rmSync(repoDir, { recursive: true, force: true })
})

describe('discarding a field-level change reverts it without committing', () => {
  it('discards through the real field review, writing the reverted content but no commit', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    useStore.getState().loadFromText(readFileSync(projectJsonPath, 'utf-8'), { kind: 'electron', path: projectJsonPath }, 'project.json')
    useStore.getState().selectPaper('p1')

    render(<AnnotationPanel />)
    const input = screen.getByRole('textbox', { name: 'Study Type' })
    await user.clear(input)
    await user.type(input, 'RCT-updated')
    cleanup()
    await useStore.getState().save()
    expect(readFileSync(projectJsonPath, 'utf-8')).toContain('RCT-updated')

    await useGitStore.getState().refreshRepo({ kind: 'electron', path: projectJsonPath })
    await useGitStore.getState().openPanel()
    // Real `headContent`/`workingContent` (unlike the other integration
    // tests) let `refreshFieldReview` actually detect the change and
    // populate field review — proving the fake wiring, not assuming it.
    expect(useGitStore.getState().panel?.fieldReview?.changes.fields).toHaveLength(1)
    expect(useGitStore.getState().panel?.fieldReview?.changes.fields[0]).toMatchObject({
      headValue: 'RCT',
      workingValue: 'RCT-updated',
    })

    render(<GitDialog />)
    await user.click(screen.getByRole('button', { name: 'Discard' }))

    // Two buttons share this text: the bulk-disposition "Discard all" (sets
    // every row to Discard) and the primary action button, which adopts
    // this same label once every row already is (`discardOnlyMode`) — the
    // primary one is the one with `.danger`, and the one this test means.
    const discardAllBtn = screen.getAllByRole('button', { name: 'Discard all' }).find((b) => b.className.includes('danger'))!
    expect(discardAllBtn).toBeInTheDocument()
    await user.click(discardAllBtn)

    await screen.findByText('Reverted the discarded changes. Nothing was committed.')

    // Verify independently: the working file reverted to "RCT" and nothing
    // was committed. Parsed, not a raw string match — `writeWorking`
    // reassembles the split shape `composeContents` produced back into this
    // test's single-file convention, which need not be byte-identical to
    // the original save's formatting to be the same *value*.
    const onDisk = JSON.parse(readFileSync(projectJsonPath, 'utf-8')) as {
      papers: Array<{ annotations: Record<string, Array<{ value: string }>> }>
    }
    expect(onDisk.papers[0].annotations['Study Type'][0].value).toBe('RCT')
    expect(git(['log', '-1', '--format=%s']).trim()).toBe('Initial: RCT') // no new commit

    // The in-memory project resynced from disk too, not just the file.
    const paper = useStore.getState().project?.papers.find((p) => p.id === 'p1')
    expect(paper?.annotations['Study Type']?.[0]?.value).toBe('RCT')
  })
})
