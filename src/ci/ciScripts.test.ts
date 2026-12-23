// [utest->req~plt-430~1]
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')
const workflow = read('.github/workflows/ci.yml')
const makefile = read('Makefile')

describe('CI scripts', () => {
  it('every workflow job step that builds or tests calls a script that exists', () => {
    const calls = [...workflow.matchAll(/run: (?:\.\/)?(scripts\/[\w./-]+)/g)].map((m) => m[1])
    expect(calls.length).toBeGreaterThanOrEqual(5)
    for (const call of calls) expect(existsSync(call), call).toBe(true)
  })

  it('every Makefile ci target runs a script that exists', () => {
    const calls = [...makefile.matchAll(/^ci[\w-]*:.*\n\t(scripts\/[\w./-]+)/gm)].map((m) => m[1])
    expect(calls.length).toBeGreaterThanOrEqual(5)
    for (const call of calls) expect(existsSync(call), call).toBe(true)
  })

  // [utest->req~plt-431~1]
  it('the Linux dependency install is time-limited, retried and cached', () => {
    const script = read('scripts/ci/linux-deps.sh')
    expect(script).toMatch(/^set -euo pipefail$/m)
    expect(script).toMatch(/timeout .*"\$STEP_TIMEOUT"/)
    expect(script).toMatch(/retry \$SUDO apt-get update/)
    expect(script).toMatch(/retry \$SUDO env DEBIAN_FRONTEND=noninteractive apt-get install/)
    expect(script).toMatch(/Dir::Cache::Archives="\$APT_CACHE_DIR"/)
    const action = read('.github/actions/linux-deps/action.yml')
    expect(action).toMatch(/actions\/cache\/restore@[0-9a-f]{40}/)
    expect(action).toMatch(/actions\/cache\/save@[0-9a-f]{40}/)
    expect(action).toMatch(/scripts\/ci\/linux-deps\.sh/)
    for (const path of ['.github/workflows/ci.yml', '.github/workflows/update-dependencies.yml']) {
      const text = read(path)
      expect(text, path).not.toMatch(/run: scripts\/ci\/linux-deps\.sh/)
      expect(text, path).toMatch(/uses: \.\/\.github\/actions\/linux-deps/)
    }
  })

  // [utest->req~plt-451~1]
  it('every CI script stops on the first error and works from the repository root', () => {
    for (const path of ['scripts/ci.sh', 'scripts/ci/rust.sh', 'scripts/ci/trace.sh', 'scripts/ci/bundle.sh', 'scripts/ci/e2e.sh', 'scripts/ci/pages.sh']) {
      const text = read(path)
      expect(text, path).toMatch(/^set -euo pipefail$/m)
      expect(text, path).toMatch(/cd "\$\(dirname "\$0"\)/)
    }
  })
})
