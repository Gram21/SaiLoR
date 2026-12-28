// [utest->req~git-510~1]
import { describe, it, expect } from 'vitest'
import { CONSOLIDATION_SEAT, ownerLabel, seatTakenByOther } from './seatOwner'

const ANNA = { name: 'Anna Schmidt', email: 'anna@example.org' }
const AXEL = { name: 'Axel Braun', email: 'axel@example.org' }

describe('ownerLabel', () => {
  it('prefers display name and falls back to email', () => {
    expect(ownerLabel(ANNA)).toBe('Anna Schmidt')
    expect(ownerLabel({ name: '  ', email: 'anna@example.org' })).toBe('anna@example.org')
  })
})

describe('seatTakenByOther', () => {
  const authors = {
    me: ANNA,
    files: {
      'p1/reviewer-1.json': AXEL,
      'p2/reviewer-1.json': { name: 'anna', email: 'Anna@Example.org' },
      'p1/consolidated.json': AXEL,
      'p1/screening-1.json': AXEL,
      'p1/screening-consolidated.json': AXEL,
    },
  }

  it('names the other person who already read this paper in this seat', () => {
    expect(seatTakenByOther(authors, 'p1', '1', false)).toEqual(AXEL)
    expect(seatTakenByOther(authors, 'p1', CONSOLIDATION_SEAT, false)).toEqual(AXEL)
    expect(seatTakenByOther(authors, 'p1', '1', true)).toEqual(AXEL)
    expect(seatTakenByOther(authors, 'p1', CONSOLIDATION_SEAT, true)).toEqual(AXEL)
  })

  it('matches on email regardless of display-name spelling or email case', () => {
    expect(seatTakenByOther(authors, 'p2', '1', false)).toBeNull()
  })

  it('separates two people sharing a display name with different emails, and falls back to name when emails are absent', () => {
    const sameName = {
      me: { name: 'A. S.', email: 'anna@example.org' },
      files: { 'p1/reviewer-1.json': { name: 'A. S.', email: 'axel@example.org' } },
    }
    expect(seatTakenByOther(sameName, 'p1', '1', false)).toEqual({ name: 'A. S.', email: 'axel@example.org' })

    const noEmail = {
      me: { name: 'Anna', email: '' },
      files: {
        'p1/reviewer-1.json': { name: 'Anna', email: '' },
        'p2/reviewer-1.json': { name: 'Axel', email: '' },
      },
    }
    expect(seatTakenByOther(noEmail, 'p1', '1', false)).toBeNull()
    expect(seatTakenByOther(noEmail, 'p2', '1', false)).toEqual({ name: 'Axel', email: '' })
  })

  it('says nothing about the other seat on a contested paper', () => {
    // The whole point: a seat is not a person. Axel holding seat 1 on p1 must
    // not warn anyone off seat 2 there, nor off seat 1 anywhere else.
    expect(seatTakenByOther(authors, 'p1', '2', false)).toBeNull()
    expect(seatTakenByOther(authors, 'p3', '1', false)).toBeNull()
  })

  it('says nothing outside a git repository', () => {
    expect(seatTakenByOther(null, 'p1', '1', false)).toBeNull()
  })

  it('says nothing when this machine has no identity configured', () => {
    // Everyone would otherwise look like somebody else.
    expect(seatTakenByOther({ me: null, files: authors.files }, 'p1', '1', false)).toBeNull()
  })
})
