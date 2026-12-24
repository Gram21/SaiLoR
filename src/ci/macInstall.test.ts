// [utest->req~plt-480~1]
// [utest->req~plt-490~1]
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const caskScript = resolve('scripts/ci/homebrew-cask.sh')
const installScript = resolve('scripts/install-macos.sh')
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mac-install-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('Homebrew cask generator', () => {
  const sums = (lines: string[]) => {
    const file = join(dir, 'SHA256SUMS.txt')
    writeFileSync(file, lines.join('\n') + '\n')
    return file
  }
  const arm = 'a'.repeat(64)
  const intel = 'b'.repeat(64)

  it('writes the version and the checksum of each dmg', () => {
    const file = sums([
      `${arm}  SaiLoR_2.3.4_aarch64.dmg`,
      `${'c'.repeat(64)}  SaiLoR_2.3.4_aarch64.app.tar.gz`,
      `${intel}  SaiLoR_2.3.4_x64.dmg`,
    ])
    const cask = execFileSync('sh', [caskScript, '2.3.4', file], { encoding: 'utf8' })
    expect(cask).toContain('cask "sailor" do')
    expect(cask).toContain('version "2.3.4"')
    expect(cask).toContain(`sha256 arm:   "${arm}",`)
    expect(cask).toContain(`intel: "${intel}"`)
    expect(cask).toContain('app "SaiLoR.app"')
    expect(cask).toContain('"com.apple.quarantine", "{{appdir}}/SaiLoR.app"')
  })

  it('fails if a dmg is missing from SHA256SUMS.txt', () => {
    const file = sums([`${arm}  SaiLoR_2.3.4_aarch64.dmg`])
    const result = spawnSync('sh', [caskScript, '2.3.4', file], { encoding: 'utf8' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('SaiLoR_2.3.4_x64.dmg is not listed')
  })

  it('refuses a version that is not a plain version string', () => {
    const file = sums([`${arm}  SaiLoR_2.3.4_aarch64.dmg`, `${intel}  SaiLoR_2.3.4_x64.dmg`])
    const result = spawnSync('sh', [caskScript, '2.3.4"#{x}', file], { encoding: 'utf8' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('invalid version')
  })
})

describe('macOS install script', () => {
  it('runs nothing until the whole script is downloaded', () => {
    const text = readFileSync(installScript, 'utf8').trimEnd()
    expect(text.endsWith('main "$@"')).toBe(true)
    expect(spawnSync('sh', ['-n', installScript]).status).toBe(0)
  })

  // Builds a small dmg with a fake SaiLoR.app, so it needs hdiutil.
  describe.runIf(process.platform === 'darwin')('with a local release', { timeout: 60_000 }, () => {
    const version = '9.8.7'
    let shared: string
    let release: string
    let dest: string

    // hdiutil takes a few seconds, so all tests share one dmg.
    beforeAll(() => {
      shared = mkdtempSync(join(tmpdir(), 'mac-install-dmg-'))
      release = join(shared, 'release')
      const src = join(shared, 'src')
      mkdirSync(join(src, 'SaiLoR.app', 'Contents'), { recursive: true })
      writeFileSync(join(src, 'SaiLoR.app', 'Contents', 'Info.plist'), 'fake')
      mkdirSync(release)
      const arch = execFileSync('sysctl', ['-n', 'hw.optional.arm64'], { encoding: 'utf8' }).trim() === '1'
        ? 'aarch64'
        : 'x64'
      const dmg = `SaiLoR_${version}_${arch}.dmg`
      execFileSync('hdiutil', ['create', '-quiet', '-fs', 'HFS+', '-srcfolder', src, '-volname', 'SaiLoR',
        join(release, dmg)])
      const sha = createHash('sha256').update(readFileSync(join(release, dmg))).digest('hex')
      writeFileSync(join(release, 'SHA256SUMS.txt'), `${sha}  ${dmg}\n`)
    }, 60_000)
    afterAll(() => rmSync(shared, { recursive: true, force: true }))
    beforeEach(() => {
      dest = join(dir, 'Applications')
    })

    const install = (from = release) =>
      spawnSync('sh', [installScript], {
        encoding: 'utf8',
        env: {
          ...process.env,
          SAILOR_VERSION: version,
          SAILOR_INSTALL_DIR: dest,
          SAILOR_DOWNLOAD_URL: pathToFileURL(from).href,
        },
      })

    it('installs the app from the dmg', () => {
      const result = install()
      expect(result.stderr).not.toContain('Error')
      expect(result.status).toBe(0)
      expect(readFileSync(join(dest, 'SaiLoR.app', 'Contents', 'Info.plist'), 'utf8')).toBe('fake')
    })

    it('replaces an installed app', () => {
      mkdirSync(join(dest, 'SaiLoR.app', 'Contents'), { recursive: true })
      writeFileSync(join(dest, 'SaiLoR.app', 'old'), 'old')
      expect(install().status).toBe(0)
      expect(existsSync(join(dest, 'SaiLoR.app', 'old'))).toBe(false)
      expect(existsSync(join(dest, 'SaiLoR.app', 'Contents', 'Info.plist'))).toBe(true)
    })

    it('refuses a dmg with a wrong checksum and installs nothing', () => {
      const bad = join(dir, 'release')
      cpSync(release, bad, { recursive: true })
      const sums = join(bad, 'SHA256SUMS.txt')
      writeFileSync(sums, readFileSync(sums, 'utf8').replace(/^\w+/, '0'.repeat(64)))
      const result = install(bad)
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('checksum mismatch')
      expect(existsSync(join(dest, 'SaiLoR.app'))).toBe(false)
    })

    it('refuses while the installed app runs and keeps it', () => {
      const bin = join(dest, 'SaiLoR.app', 'Contents', 'MacOS')
      mkdirSync(bin, { recursive: true })
      cpSync('/bin/sleep', join(bin, 'sailor'))
      const app = spawn(join(realpathSync(bin), 'sailor'), ['30'], { stdio: 'ignore' })
      try {
        const result = install()
        expect(result.status).not.toBe(0)
        expect(result.stderr).toContain('SaiLoR is running')
        expect(existsSync(join(bin, 'sailor'))).toBe(true)
      } finally {
        app.kill()
      }
    })

    it('ignores a copy left over from an interrupted run', () => {
      mkdirSync(join(dest, '.SaiLoR.app.new'), { recursive: true })
      writeFileSync(join(dest, '.SaiLoR.app.new', 'stale'), 'stale')
      expect(install().status).toBe(0)
      expect(existsSync(join(dest, 'SaiLoR.app', 'stale'))).toBe(false)
      expect(existsSync(join(dest, '.SaiLoR.app.new'))).toBe(false)
    })
  })
})
