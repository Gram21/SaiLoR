import { describe, it, expect } from 'vitest'
import { resolveSchema } from '../model/schema'
import { buildJudgeSystemPrompt, buildJudgeUserMessage, parseJudgeReply } from './judge'
import { unansweredFields } from './fields'

const schema = resolveSchema([
  { name: 'Study Type', type: 'string', options: ['RCT', 'Observational'] },
  { name: 'Year', type: 'number' },
])
const targets = unansweredFields(schema, undefined)

describe('buildJudgeSystemPrompt / buildJudgeUserMessage', () => {
  it('embeds valid schema JSON, target fields, and verdict contract, with delivery-specific caution', () => {
    const textSys = buildJudgeSystemPrompt(schema, targets, 'text')
    const pdfSys = buildJudgeSystemPrompt(schema, targets, 'pdf')
    const block = /```json\n([\s\S]*?)\n```/.exec(textSys)
    expect(block).not.toBeNull()
    expect((JSON.parse(block![1]) as Array<{ name: string }>).map((n) => n.name)).toEqual(['Study Type', 'Year'])
    expect(textSys).toContain('- Study Type (')
    expect(textSys).toContain('- Year (')
    expect(textSys).toContain('"verdicts"')
    expect(textSys).toContain('"missed"')
    expect(textSys).not.toBe(pdfSys)
    expect(textSys.length).toBeGreaterThan(pdfSys.length)
  })

  it('lists each proposal with its value, source and evidence', () => {
    const msg = buildJudgeUserMessage([
      { path: 'Year', value: 2021, evidence: 'in 2021', source: 'paper' },
      { path: 'Study Type', value: 'RCT', evidence: 'a page excerpt', source: 'https://x.test', webExcerpt: 'the fetched page said RCT' },
    ])
    expect(msg).toContain('Year')
    expect(msg).toContain('2021')
    expect(msg).toContain('https://x.test')
    expect(msg).toContain('the fetched page said RCT')
  })

  it('directs the judge to missed fields without a proposals list when there are no proposals', () => {
    const msg = buildJudgeUserMessage([])
    expect(msg.length).toBeGreaterThan(0)
    expect(msg).not.toContain('## Proposals')
    expect(msg).toContain('missed')
  })
})

describe('parseJudgeReply', () => {
  it('parses a clean reply', () => {
    const raw = JSON.stringify({
      verdicts: [
        { path: 'Year', verdict: 'accept', feedback: '' },
        { path: 'Study Type', verdict: 'revise', feedback: 'quote does not say RCT' },
      ],
      missed: [{ path: 'Venue', feedback: 'the paper states the venue in the header' }],
    })
    const reply = parseJudgeReply(raw)
    expect(reply.verdicts).toEqual([
      { path: 'Year', verdict: 'accept', feedback: '' },
      { path: 'Study Type', verdict: 'revise', feedback: 'quote does not say RCT' },
    ])
    expect(reply.missed).toEqual([{ path: 'Venue', feedback: 'the paper states the venue in the header' }])
  })

  it('strips a code fence and stray prose', () => {
    const raw = 'Here is my review:\n```json\n' + JSON.stringify({ verdicts: [], missed: [] }) + '\n```'
    expect(parseJudgeReply(raw)).toEqual({ verdicts: [], missed: [] })
  })

  it('drops entries with an invalid verdict rather than throwing', () => {
    const raw = JSON.stringify({
      verdicts: [{ path: 'Year', verdict: 'maybe', feedback: '' }, { path: 'Study Type', verdict: 'reject', feedback: 'no' }],
      missed: [],
    })
    expect(parseJudgeReply(raw).verdicts).toEqual([{ path: 'Study Type', verdict: 'reject', feedback: 'no' }])
  })

  it('never throws on garbage input', () => {
    expect(parseJudgeReply('not json at all')).toEqual({ verdicts: [], missed: [] })
    expect(parseJudgeReply('')).toEqual({ verdicts: [], missed: [] })
  })
})
