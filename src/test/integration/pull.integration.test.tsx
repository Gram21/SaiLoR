import '@testing-library/jest-dom/vitest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, unlinkSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import type { GitRun, PullStart, GitBranch } from '../../git/types'
import type { SaveHandle } from '../../platform/adapter'
import { createRealGitPlatform, runGit } from '../factories/gitRepo'
import { createMockPlatform } from '../factories/platform'

/**
 * A fifth integration test in the same real-components-real-git style,
 * covering the flow the merge/branch-switch tests don't: a real `git pull`
 * against a real remote (a bare repo standing in for "origin"), diverged by
 * a genuine push from a second clone — same conflict/resolution UI as an
 * explicit merge (`beginPull` reuses `beginMergeInto` internally in
 * src-tauri/src/git.rs, against `@{u}` instead of an explicit ref), driven
 * through `GitDialog`'s real "Pull" button.
 */

let originDir: string
let repoDir: string
let peerDir: string
let projectJsonPath: string
// Whatever `git init`'s default branch actually is on this machine — CI
// runners and local dev can disagree ("main" vs "master" depending on git
// version/config), so this must never be hardcoded.
let mainBranch: string

const git = (args: string[], cwd = repoDir) => runGit(cwd, args)

const fakeGit = createRealGitPlatform(() => repoDir, {
  overrides: {
    // Mirrors src-tauri/src/git.rs's real `git_pull_begin` command: resolve `@{u}`,
    // refuse with `no-upstream` if there is none, else a real `git fetch`
    // followed by base/ours/theirs read + `merge --no-commit --no-ff`.
    beginPull: async (root, relPath): Promise<PullStart> => {
      let ref: string
      try {
        ref = runGit(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).trim()
      } catch {
        const branch = (() => {
          try {
            return runGit(root, ['symbolic-ref', '--short', '-q', 'HEAD']).trim() || null
          } catch {
            return null
          }
        })()
        return { kind: 'no-upstream', branch }
      }
      runGit(root, ['fetch'])
      try {
        runGit(root, ['merge-base', '--is-ancestor', ref, 'HEAD'])
        return { kind: 'up-to-date' }
      } catch {
        // Divergent — proceed.
      }
      const base = runGit(root, ['merge-base', 'HEAD', ref]).trim()
      const show = (rev: string) => {
        try {
          return runGit(root, ['show', `${rev}:${relPath}`])
        } catch {
          return null
        }
      }
      const baseText = show(base)
      const oursText = show('HEAD')
      const theirsText = show(ref)
      try {
        runGit(root, ['merge', '--no-commit', '--no-ff', ref])
      } catch {
        // A real conflict makes `git merge` exit non-zero — expected here.
      }
      if (!existsSync(join(root, '.git', 'MERGE_HEAD'))) return { kind: 'error', message: 'merge did not start' }
      return { kind: 'merge', ref, base: baseText, ours: oursText!, theirs: theirsText! }
    },
    previewMerge: async (_root, relPath) => ({
      kind: 'preview',
      ref: 'origin/main',
      fastForward: false,
      files: [relPath],
      papers: [],
      conflicts: [relPath],
      conflictsElsewhere: [],
    }),
    finishPull: async (root, relPath, working): Promise<GitRun> => {
      writeFileSync(join(root, relPath), working.metaText)
      for (const f of working.files) {
        const target = join(root, 'annotations', f.relPath)
        if (f.text === null) {
          try {
            unlinkSync(target)
          } catch {
            // Nothing to delete — fine.
          }
          continue
        }
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, f.text)
      }
      try {
        runGit(root, ['add', '-A'])
        const stdout = runGit(root, ['commit', '--no-edit'])
        return { ok: true, code: 0, stdout, stderr: '' }
      } catch (err) {
        const e = err as { status?: number; stdout?: Buffer; stderr?: Buffer; message: string }
        return { ok: false, code: e.status ?? null, stdout: e.stdout?.toString() ?? '', stderr: e.stderr?.toString() ?? e.message }
      }
    },
    abortPull: async (root): Promise<GitRun> => {
      try {
        const stdout = runGit(root, ['merge', '--abort'])
        return { ok: true, code: 0, stdout, stderr: '' }
      } catch (err) {
        const e = err as { status?: number; message: string }
        return { ok: false, code: e.status ?? null, stdout: '', stderr: e.message }
      }
    },
    branches: async (root): Promise<GitBranch[]> => {
      const out = runGit(root, ['for-each-ref', '--format=%(refname:short)|%(HEAD)', 'refs/heads', 'refs/remotes'])
      return out
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [name, head] = line.split('|')
          return { name, current: head === '*', remote: name.startsWith('origin/') }
        })
    },
  },
})

const fakePlatform = createMockPlatform({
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
const { GitMergeDialog } = await import('../../components/GitMergeDialog')

const SCHEMA = [{ name: 'Study Type', type: 'string' as const }]

function baseProjectJson() {
  return JSON.stringify({
    version: 1,
    config: { schema: SCHEMA },
    papers: [{ id: 'p1', title: 'Fixture Paper', authors: [], pdf: 'p1.pdf', annotations: {} }],
  })
}

function loadFromDisk() {
  useStore.getState().loadFromText(readFileSync(projectJsonPath, 'utf-8'), { kind: 'electron', path: projectJsonPath }, 'project.json')
  useStore.getState().selectPaper('p1')
}

beforeAll(() => {
  originDir = mkdtempSync(join(tmpdir(), 'sailor-integration-pull-origin-'))
  runGit(originDir, ['init', '--bare'])

  repoDir = mkdtempSync(join(tmpdir(), 'sailor-integration-pull-local-'))
  projectJsonPath = join(repoDir, 'project.json')
  git(['init'])
  git(['config', 'user.email', 'test@example.com'])
  git(['config', 'user.name', 'SaiLoR Integration Test'])
  writeFileSync(projectJsonPath, baseProjectJson())
  git(['add', '-A'])
  git(['commit', '-m', 'Initial commit'])
  mainBranch = git(['branch', '--show-current']).trim()
  git(['remote', 'add', 'origin', originDir])
  git(['push', '-u', 'origin', mainBranch])

  // A second clone that pushes a diverging answer to the same field — the
  // "theirs" side of the pull's conflict.
  peerDir = mkdtempSync(join(tmpdir(), 'sailor-integration-pull-peer-'))
  runGit(peerDir, ['clone', originDir, peerDir])
  runGit(peerDir, ['config', 'user.email', 'peer@example.com'])
  runGit(peerDir, ['config', 'user.name', 'Peer Reviewer'])
  const peerProjectPath = join(peerDir, 'project.json')
  writeFileSync(
    peerProjectPath,
    JSON.stringify({
      version: 1,
      config: { schema: SCHEMA },
      papers: [{ id: 'p1', title: 'Fixture Paper', authors: [], pdf: 'p1.pdf', annotations: { 'Study Type': [{ value: 'Cohort (pushed by peer)' }] } }],
    }),
  )
  runGit(peerDir, ['add', '-A'])
  runGit(peerDir, ['commit', '-m', 'Peer: Cohort'])
  runGit(peerDir, ['push', 'origin', mainBranch])

  // Back in the local repo (never fetched since cloning/pushing the base
  // commit), commit a different answer to the same field — real divergence
  // from what's now on origin.
  loadFromDisk()
  useStore.getState().selectReviewer(null) // single-reviewer; no-op, kept for clarity
  useStore.getState().setFieldValue([], 'Study Type', 0, 'RCT (committed locally)')
})

afterAll(() => {
  rmSync(originDir, { recursive: true, force: true })
  rmSync(repoDir, { recursive: true, force: true })
  rmSync(peerDir, { recursive: true, force: true })
})

describe('pull against a real remote resolves a real conflict', () => {
  it('fetches, conflicts on the same field, resolves through the real merge dialog, and commits locally', async () => {
    const user = userEvent.setup()

    render(<AnnotationPanel />)
    // (state was seeded directly in beforeAll — this render just proves the
    // seeded value actually reads back through the real component.)
    expect(screen.getByRole('textbox', { name: 'Study Type' })).toHaveValue('RCT (committed locally)')
    cleanup()

    await useStore.getState().save()
    git(['add', '-A'])
    git(['commit', '-m', 'Local: confirm RCT'])

    await useGitStore.getState().refreshRepo({ kind: 'electron', path: projectJsonPath })
    await useGitStore.getState().openPanel()
    expect(useGitStore.getState().repo?.upstream).toBe(`origin/${mainBranch}`)

    render(
      <>
        <GitDialog />
        <GitMergeDialog />
      </>,
    )

    const pullBtn = screen.getByRole('button', { name: 'Pull' })
    expect(pullBtn).toBeEnabled()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(pullBtn)
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Git expects conflicts in'))
    confirmSpy.mockRestore()

    await screen.findByText('Resolve merge conflicts')
    await user.click(screen.getByTitle('Use your value')) // keep "RCT (committed locally)"
    const finishBtn = screen.getByRole('button', { name: 'Finish merge' })
    expect(finishBtn).toBeEnabled()
    await user.click(finishBtn)

    await screen.findByText(/Push when you are ready/)

    // Verify independently: a real two-parent merge commit against the
    // fetched remote branch, not yet pushed back.
    const parents = git(['log', '-1', '--format=%P']).trim().split(' ')
    expect(parents).toHaveLength(2)
    const ahead = git(['rev-list', '--count', `origin/${mainBranch}..HEAD`]).trim()
    expect(Number(ahead)).toBeGreaterThan(0) // local is ahead — nothing auto-pushed
    const committedFiles = git(['ls-tree', '-r', '--name-only', 'HEAD']).trim().split('\n')
    const committedText = committedFiles.map((f) => git(['show', `HEAD:${f}`])).join('\n')
    expect(committedText).toContain('RCT (committed locally)')
    expect(committedText).not.toContain('Cohort (pushed by peer)')
  })
})
