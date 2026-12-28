import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GitPlatform, GitRun, GitStatus } from '../../git/types'
import { createMockGit } from './platform'

export interface RealGitOptions {
  /** Relative path to project JSON inside the scratch repo (default `'project.json'`). */
  relPath?: string
  /** Annotations directory name reported by `info()` (default `'annotations'`). */
  annotationsDir?: string
  /** Enable real `headContent`/`workingContent` reads (needed for field-level review/discard). */
  realFieldContent?: boolean
  /** Method overrides for specific merge/pull/branch-switch/stash scenarios. */
  overrides?: Partial<GitPlatform>
}

/** Run `git` synchronously in `cwd` and return stdout as UTF-8. */
export function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}

/**
 * Shared real-git `GitPlatform` adapter for scratch-repo integration tests.
 * Uses the real `git` binary for `probe`, `info`, `status`, and `commit`, and
 * lets each test supply only the specialized operations (merge/pull/branch-switch/writeWorking)
 * it exercises.
 */
export function createRealGitPlatform(getRepoDir: () => string, opts: RealGitOptions = {}): GitPlatform {
  const relPath = opts.relPath ?? 'project.json'
  const annotationsDir = opts.annotationsDir ?? 'annotations'

  return createMockGit({
    probe: async () => ({ available: true, version: runGit(getRepoDir(), ['--version']).trim(), error: '' }),
    info: async () => {
      const root = getRepoDir()
      let hasHead = true
      try {
        runGit(root, ['rev-parse', '--verify', 'HEAD'])
      } catch {
        hasHead = false
      }
      let upstream: string | null = null
      try {
        upstream = runGit(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).trim() || null
      } catch {
        upstream = null
      }
      return {
        root,
        relPath,
        branch: runGit(root, ['branch', '--show-current']).trim() || null,
        upstream,
        hasHead,
        behind: null,
        annotationsDir,
      }
    },
    status: async (root): Promise<GitStatus> => {
      const { parsePorcelain, capDiff } = await import('../../git/output')
      const porcelain = runGit(root, ['status', '--porcelain=v1', '-z'])
      let diffRaw = ''
      try {
        diffRaw = runGit(root, ['diff', 'HEAD', '--'])
      } catch {
        diffRaw = ''
      }
      const { text, truncated } = capDiff(diffRaw)
      return { changes: parsePorcelain(porcelain), diff: text, diffTruncated: truncated }
    },
    commit: async (root, paths, message, amend): Promise<GitRun> => {
      try {
        execFileSync('git', ['add', ...(paths.length > 0 ? paths : ['-A'])], { cwd: root })
        const stdout = runGit(root, ['commit', ...(amend ? ['--amend'] : []), '-m', message])
        return { ok: true, code: 0, stdout, stderr: '' }
      } catch (err) {
        const e = err as { status?: number; stdout?: Buffer; stderr?: Buffer; message: string }
        return {
          ok: false,
          code: e.status ?? null,
          stdout: e.stdout?.toString() ?? '',
          stderr: e.stderr?.toString() ?? e.message,
        }
      }
    },
    ...(opts.realFieldContent
      ? {
          headContent: async (root, fileRel) => {
            try {
              return runGit(root, ['show', `HEAD:${fileRel}`])
            } catch {
              return null
            }
          },
          workingContent: async (root, fileRel) => {
            try {
              return readFileSync(join(root, fileRel), 'utf-8')
            } catch {
              return null
            }
          },
        }
      : {}),
    ...opts.overrides,
  })
}
