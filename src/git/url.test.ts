// [utest->req~git-60~1]
import { describe, it, expect } from 'vitest'
import { repoNameFromUrl } from './url'

describe('repoNameFromUrl', () => {
  it.each([
    ['https://github.com/Gram21/SaiLoR.git', 'SaiLoR'],
    ['http://example.com/repo.git', 'repo'],
    ['ssh://git@host:2222/a/b.git', 'b'],
    ['git://example.com/repo.git', 'repo'],
    ['file:///abs/repo', 'repo'],
    ['git@github.com:Gram21/SaiLoR.git', 'SaiLoR'],
    ['/abs/local/repo', 'repo'],
    ['C:\\repos\\x', 'x'],
    ['https://host/a/b.git?x=1#y', 'b'],
  ])('derives %s -> %s', (url, expected) => {
    expect(repoNameFromUrl(url)).toBe(expected)
  })

  it('returns null for a URL with no path segment', () => {
    expect(repoNameFromUrl('https://host/')).toBeNull()
  })

  it('returns null when the last segment is ".."', () => {
    expect(repoNameFromUrl('https://host/..')).toBeNull()
  })

  it('returns null when the last segment is "."', () => {
    expect(repoNameFromUrl('https://host/a/.')).toBeNull()
  })

  it('returns null for an empty string', () => {
    expect(repoNameFromUrl('')).toBeNull()
  })
})
