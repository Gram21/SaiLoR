import '@testing-library/jest-dom/vitest'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { useGitStore } from '../state/gitStore'
import { useStore } from '../state/store'
import { GitDialog, mixedDiscardConfirmMessage, isProjectOwnPath } from './GitDialog'

// [utest->req~git-160~1]
describe('mixedDiscardConfirmMessage (warn before a commit silently reverts or deletes a Discard row)', () => {
  it('warns when a Discard row is mixed in among Use rows (field-only)', () => {
    const msg = mixedDiscardConfirmMessage(false, true, 2, 0, 'review.json')
    expect(msg).not.toBeNull()
    expect(msg).toMatch(/2 fields/)
    expect(msg).toContain('review.json')
  })

  it('uses singular count for exactly one discarded field', () => {
    const msg = mixedDiscardConfirmMessage(false, true, 1, 0, 'review.json')
    expect(msg).toMatch(/\b1 field\b/)
    expect(msg).not.toContain('1 fields')
  })

  it('does not warn when there is no Discard row at all', () => {
    expect(mixedDiscardConfirmMessage(false, false, 0, 0, 'review.json')).toBeNull()
  })

  it('does not warn in discard-only mode — that path has its own separate confirm', () => {
    expect(mixedDiscardConfirmMessage(true, true, 3, 0, 'review.json')).toBeNull()
  })

  // A `PaperChange` marked Discard deletes the paper and its annotation files,
  // so it must be reported as a paper deletion rather than a reverted field.
  it('paper-only: names the paper explicitly, not as a field', () => {
    const msg = mixedDiscardConfirmMessage(false, true, 0, 1, 'review.json')
    expect(msg).not.toBeNull()
    expect(msg).toMatch(/\b1 paper\b/)
    expect(msg).not.toMatch(/\bfield\b/)
    expect(msg).toMatch(/deleted/i)
  })

  it('paper-only: uses plural count for more than one paper', () => {
    const msg = mixedDiscardConfirmMessage(false, true, 0, 2, 'review.json')
    expect(msg).toMatch(/2 papers/)
    expect(msg).not.toMatch(/2 paper\b/)
  })

  it('mixed: names both the paper(s) and the field(s)', () => {
    const msg = mixedDiscardConfirmMessage(false, true, 2, 1, 'review.json')
    expect(msg).toMatch(/\b1 paper\b/)
    expect(msg).toMatch(/deleted/i)
    expect(msg).toMatch(/2 fields/)
    expect(msg).toContain('review.json')
  })
})

describe("isProjectOwnPath (withholds the per-file ↺ from the project's own files)", () => {
  it("is true for the project's own tracked file", () => {
    expect(isProjectOwnPath('review.json', 'review.json')).toBe(true)
  })

  it("is true for the project's own annotations directory and everything under it", () => {
    expect(isProjectOwnPath('annotations', 'review.json')).toBe(true)
    expect(isProjectOwnPath('annotations/p1/consolidated.json', 'review.json')).toBe(true)
    expect(isProjectOwnPath('annotations/p1/reviewer-1.json', 'review.json')).toBe(true)
  })

  it('respects a project file nested in a subfolder', () => {
    expect(isProjectOwnPath('reviews/review.json', 'reviews/review.json')).toBe(true)
    expect(isProjectOwnPath('reviews/annotations/p1/marks-1.json', 'reviews/review.json')).toBe(true)
  })

  it('is false for an unrelated file, even one that merely starts with the same prefix', () => {
    expect(isProjectOwnPath('notes.txt', 'review.json')).toBe(false)
    expect(isProjectOwnPath('annotations-backup/p1/consolidated.json', 'review.json')).toBe(false)
  })
})

// REQ-GIT-190: protect project files from whole-file discard.
describe("GitDialog: withholds per-file discard from the project's own file", () => {
  beforeEach(() => {
    useStore.setState({ dirty: false })
    useGitStore.setState({
      repo: { root: '/repo', relPath: 'review.json', branch: 'main', upstream: null, hasHead: true, behind: null, annotationsDir: 'annotations' },
      panel: {
        phase: 'idle',
        status: {
          changes: [
            { path: 'review.json', code: 'M ', unmerged: false },
            { path: 'notes.txt', code: 'M ', unmerged: false },
          ],
          diff: '',
          diffTruncated: false,
        },
        message: '',
        amend: false,
        selected: {},
        fieldReview: null,
        error: null,
        notice: null,
        merge: null,
        branchSwitchPrompt: null,
        newBranchPrompt: null,
        mergeBranchPrompt: null,
        deleteBranchPrompt: null,
        history: null,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
      branches: [],
    })
  })

  it('disables discard for the project file but keeps it enabled for another changed file', () => {
    render(<GitDialog />)

    const ownDiscard = screen.getByRole('button', { name: 'Cannot discard review.json here' })
    expect(ownDiscard).toBeDisabled()

    const otherDiscard = screen.getByRole('button', { name: 'Discard changes to notes.txt' })
    expect(otherDiscard).toBeEnabled()
  })
})
