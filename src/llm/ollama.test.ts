// [utest->req~llm-720~1]
// [utest->req~llm-721~1]
// [utest->req~llm-722~1]
// [utest->req~llm-723~1]
import { describe, it, expect } from 'vitest'
import {
  OLLAMA_SHORTLIST,
  computeNumCtx,
  gpuStatus,
  inputWasTruncated,
  numCtxOfBody,
  ollamaNumCtx,
  parseTags,
} from './ollama'

const TAGS = {
  models: [
    {
      name: 'qwen3.5:9b',
      model: 'qwen3.5:9b',
      size: 6_600_000_000,
      digest: 'abc',
      details: { parameter_size: '9B', quantization_level: 'Q4_K_M', family: 'qwen3' },
    },
    { name: 'tiny:latest', size: 1 },
    { nope: true },
  ],
}

describe('ollama helpers', () => {
  it('parses /api/tags and skips malformed entries', () => {
    const models = parseTags(TAGS)
    expect(models.map((m) => m.name)).toEqual(['qwen3.5:9b', 'tiny:latest'])
    expect(models[0]).toMatchObject({ sizeBytes: 6_600_000_000, parameterSize: '9B', quantization: 'Q4_K_M', family: 'qwen3' })
    expect(parseTags('x')).toEqual([])
  })

  it('classifies GPU use', () => {
    expect(
      [
        { sizeBytes: 100, sizeVram: 100 },
        { sizeBytes: 100, sizeVram: 40 },
        { sizeBytes: 100, sizeVram: 0 },
      ].map(gpuStatus),
    ).toEqual([
      { kind: 'gpu', pct: 100 },
      { kind: 'split', pct: 40 },
      { kind: 'cpu', pct: 0 },
    ])
  })
})

describe('computeNumCtx', () => {
  it('rounds prompt + reserves up to 1024', () => {
    expect(computeNumCtx({ promptTokens: 5000, outputReserve: 2000 })).toBe(7168)
    expect(computeNumCtx({ promptTokens: 1024, outputReserve: 0 })).toBe(1024)
    expect(computeNumCtx({ promptTokens: 1025, outputReserve: 0, thinkReserve: 100 })).toBe(2048)
  })
  it('clamps to the model maximum and never returns below one step', () => {
    expect(computeNumCtx({ promptTokens: 100_000, outputReserve: 8192, modelMax: 32768 })).toBe(32768)
    expect(computeNumCtx({ promptTokens: 0, outputReserve: 0 })).toBe(1024)
    expect(computeNumCtx({ promptTokens: -5, outputReserve: -5 })).toBe(1024)
  })
  it('ollamaNumCtx: configured window wins, else sized from the request but at least 8192', () => {
    expect(ollamaNumCtx({ contextTokens: 16384 }, 1e6, 8192)).toBe(16384)
    expect(ollamaNumCtx({}, 30, 100)).toBe(8192)
    expect(ollamaNumCtx({}, 3 * 20_000, 8192)).toBe(28672)
  })
})

describe('input truncation', () => {
  it('flags a prompt that filled the window (within the margin)', () => {
    expect(inputWasTruncated({ prompt_eval_count: 4096 }, 4096)).toBe(true)
    expect(inputWasTruncated({ prompt_eval_count: 4040 }, 4096)).toBe(true)
    expect(inputWasTruncated({ prompt_eval_count: 4000 }, 4096)).toBe(false)
    expect(inputWasTruncated({}, 4096)).toBe(false)
    expect(inputWasTruncated({ prompt_eval_count: 9999 }, undefined)).toBe(false)
  })
  it('reads num_ctx back out of a request body', () => {
    expect(numCtxOfBody(JSON.stringify({ options: { num_ctx: 8192 } }))).toBe(8192)
    expect(numCtxOfBody('nope')).toBeUndefined()
    expect(numCtxOfBody(undefined)).toBeUndefined()
  })
})

describe('OLLAMA_SHORTLIST', () => {
  const tagRe = /^[a-z0-9._/-]+(:[a-z0-9._-]+)?$/

  it('has valid, unique tags and sane numbers', () => {
    const tags = OLLAMA_SHORTLIST.map((m) => m.tag)
    expect(new Set(tags).size).toBe(tags.length)
    for (const m of OLLAMA_SHORTLIST) {
      expect(tagRe.test(m.tag)).toBe(true)
      expect(m.approxBytes).toBeGreaterThan(1e9)
      expect(m.contextTokens).toBeGreaterThanOrEqual(32_000)
      expect(m.minRamGB).toBeGreaterThan(0)
      expect(m.verifiedAt).toBe('2026-10-02')
    }
    expect(tags).not.toContain('phi4')
  })
})
