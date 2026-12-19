import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { paperById } from './paperIndex'
import type { Paper } from './project'

const papers = [{ id: 'a' }, { id: 'b' }, { id: 'a', title: 'second a' }] as unknown as Paper[]

describe('paperById', () => {
  it('returns the first paper with the id, like Array.find', () => {
    expect(paperById(papers, 'a')).toBe(papers[0])
    expect(paperById(papers, 'b')).toBe(papers[1])
    expect(paperById(papers, 'missing')).toBeUndefined()
  })

  it('indexes each array separately, so a replaced array is never served stale', () => {
    const next = [...papers.slice(1)]
    expect(paperById(papers, 'b')).toBe(papers[1])
    expect(paperById(next, 'a')).toBe(next[1])
  })

  it('returns the draft object inside an immer producer, also after the draft grows', () => {
    const state = { papers }
    const after = produce(state, (s) => {
      expect(paperById(s.papers, 'c')).toBeUndefined()
      s.papers.push({ id: 'c' } as Paper)
      const c = paperById(s.papers, 'c')!
      c.title = 'added'
      paperById(s.papers, 'b')!.title = 'edited'
    })
    expect(after.papers[3].title).toBe('added')
    expect(after.papers[1].title).toBe('edited')
  })
})
