// [utest->req~git-430~1]
import { describe, it, expect } from 'vitest'
import { describeStash, stashBranchName, BRANCH_SWITCH_STASH_MESSAGE } from './stash'

describe('describeStash', () => {
  const base = { sha: 's', ref: 'stash@{0}', date: '2026-09-23', branch: 'main' }

  it('explains a stash left behind by a branch switch', () => {
    expect(describeStash({ ...base, message: BRANCH_SWITCH_STASH_MESSAGE, origin: 'branch-switch' })).toMatch(/switching branches/)
  })

  it('shows the reviewer their own note without the prefix', () => {
    expect(describeStash({ ...base, message: 'sailor stash: half-done p12', origin: 'sailor' })).toBe('half-done p12')
  })

  it("passes a terminal stash's message through", () => {
    expect(describeStash({ ...base, message: 'WIP thing', origin: 'other' })).toBe('WIP thing')
  })
})

describe('stashBranchName', () => {
  const entry = { sha: 's', ref: 'stash@{0}', date: '2026-09-23T10:00:00Z', branch: 'main', message: 'm', origin: 'other' as const }

  it('names the branch after the day the stash was made', () => {
    expect(stashBranchName(entry, ['main'])).toBe('restored-stash-2026-09-23')
  })

  it('never collides with a branch that already exists', () => {
    expect(stashBranchName(entry, ['restored-stash-2026-09-23', 'restored-stash-2026-09-23-2'])).toBe(
      'restored-stash-2026-09-23-3',
    )
  })
})
