// [utest->req~plt-470~1]
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = resolve('scripts/check-dependency-update.mjs')
let dir: string

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, stdio: 'ignore' })
const check = () => spawnSync('node', [script], { cwd: dir, encoding: 'utf8' })
const edit = (file: string, change: (text: string) => string) =>
  writeFileSync(join(dir, file), change(readFileSync(join(dir, file), 'utf8')))

describe('dependency update check', () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'dep-update-'))
    mkdirSync(join(dir, 'src-tauri'))
    for (const f of ['package.json', 'package-lock.json', 'src-tauri/Cargo.lock']) copyFileSync(f, join(dir, f))
    git('init', '-q')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('accepts the files of the repository', () => {
    expect(check().status).toBe(0)
  })

  it('accepts a version bump in package.json', () => {
    edit('package.json', (t) => t.replace(/"zustand": "\^[\d.]+"/, '"zustand": "^99.0.0"'))
    expect(check().status).toBe(0)
  })

  it('refuses a git dependency in package.json', () => {
    edit('package.json', (t) => t.replace(/"zustand": "\^[\d.]+"/, '"zustand": "github:evil/zustand"'))
    expect(check().status).toBe(1)
  })

  it('refuses a package.json change beyond versions', () => {
    edit('package.json', (t) => t.replace('"scripts": {', '"scripts": {\n    "postinstall": "evil",'))
    expect(check().status).toBe(1)
  })

  it('refuses a crate that does not come from crates.io', () => {
    edit('src-tauri/Cargo.lock', (t) =>
      t.replace('registry+https://github.com/rust-lang/crates.io-index', 'git+https://evil.example/x'),
    )
    expect(check().status).toBe(1)
  })

  it('starts the full CI on the pull request branch', () => {
    expect(readFileSync('.github/workflows/update-dependencies.yml', 'utf8')).toContain(
      'gh workflow run ci.yml --ref dependency-update',
    )
  })
})
