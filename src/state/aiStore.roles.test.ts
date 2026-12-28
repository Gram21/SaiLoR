// [utest->req~llm-540~1]
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { LlmConfig } from '../llm/types'
import { createMockPlatform } from '../test/factories/platform'
import { makeLlmConfig } from '../test/factories/fixtures'

/**
 * Goal A: role assignment (annotator/judge/cross-check) is remembered per
 * project, falling back to the last global choice when this project has
 * never set one — and a System One model never shows up where a chat model
 * belongs, or vice versa.
 */

const mockPlatform = createMockPlatform({
  saveLlmConfig: async (config: LlmConfig) => [{ ...config, hasKey: true }],
  callLlm: vi.fn(),
})

vi.mock('../platform', () => ({ getPlatform: () => mockPlatform }))

const { useStore } = await import('./store')
const { useAiStore } = await import('./aiStore')

function projectJson(title: string, paperId: string) {
  return JSON.stringify({
    version: 1,
    title,
    config: { ai: true, schema: [{ name: 'Summary', type: 'string' }] },
    papers: [{ id: paperId, title: 'Paper', authors: [], pdf: `${paperId}.pdf`, annotations: {} }],
  })
}

const chatCfg = (id: string) => makeLlmConfig({ id, name: id, baseUrl: '', model: 'claude-x', attach: 'text' })
const s1Cfg = (id: string) => makeLlmConfig({ id, name: id, provider: 'systemone', baseUrl: '', model: 'jev-latest', attach: 'text' })

const st = () => useStore.getState()
const ai = () => useAiStore.getState()

beforeEach(() => {
  localStorage.clear()
  useAiStore.setState({
    configs: [],
    selectedId: null,
    judgeSelectedId: null,
    crossCheckId: null,
    mode: 'prompt',
  })
})

describe('role persistence: per project, falling back to the last global choice', () => {
  it('writes both the global key and a per-project record when a role is assigned', () => {
    st().loadFromText(projectJson('Proj A', 'p1'), null, 'a.json')
    st().selectPaper('p1')
    ai().selectConfig('cfgA')
    ai().selectJudge('judgeA')
    ai().selectCrossCheck('s1A')

    expect(localStorage.getItem('slr.llm.selected')).toBe('cfgA')
    expect(localStorage.getItem('slr.llm.judge')).toBe('judgeA')
    expect(localStorage.getItem('slr.llm.crosscheck')).toBe('s1A')
    const stored = JSON.parse(localStorage.getItem('slr.llm.roles.Proj A')!)
    expect(stored).toEqual({ annotatorId: 'cfgA', judgeId: 'judgeA', crossCheckId: 's1A' })
  })

  it('opening a different project prefers its own remembered role over the other project\'s', async () => {
    const cfgA = chatCfg('cfgA')
    const cfgB = chatCfg('cfgB')
    mockPlatform.listLlmConfigs = async () => [cfgA, cfgB]

    st().loadFromText(projectJson('Proj A', 'p1'), null, 'a.json')
    st().selectPaper('p1')
    await ai().openDialog()
    ai().selectConfig('cfgA')

    st().loadFromText(projectJson('Proj B', 'p2'), null, 'b.json')
    st().selectPaper('p2')
    await ai().openDialog()
    ai().selectConfig('cfgB')
    expect(ai().selectedId).toBe('cfgB')

    // Reopening project A must not have been clobbered by project B's choice.
    st().loadFromText(projectJson('Proj A', 'p1'), null, 'a.json')
    st().selectPaper('p1')
    await ai().openDialog()
    expect(ai().selectedId).toBe('cfgA')
  })

  it('falls back to the last global choice for a project that never picked one itself', async () => {
    const cfgA = chatCfg('cfgA')
    mockPlatform.listLlmConfigs = async () => [cfgA]

    st().loadFromText(projectJson('Proj A', 'p1'), null, 'a.json')
    st().selectPaper('p1')
    ai().selectConfig('cfgA') // sets the global fallback too

    // A brand-new project, never opened before — its own per-project record
    // is empty, so the global fallback (already in `selectedId`/localStorage)
    // is what `refreshConfigs`/init already carries forward.
    st().loadFromText(projectJson('Fresh Project', 'p9'), null, 'fresh.json')
    st().selectPaper('p9')
    await ai().openDialog()
    expect(ai().selectedId).toBe('cfgA')
  })

  it('ignores a per-project role whose model no longer exists among configured models', async () => {
    const cfgA = chatCfg('cfgA')
    mockPlatform.listLlmConfigs = async () => [cfgA]
    st().loadFromText(projectJson('Proj A', 'p1'), null, 'a.json')
    st().selectPaper('p1')
    await ai().openDialog()
    ai().selectConfig('deleted-model')

    mockPlatform.listLlmConfigs = async () => [cfgA] // the "deleted-model" id is gone
    await ai().openDialog()
    expect(ai().selectedId).not.toBe('deleted-model')
  })
})

describe('System One / chat model separation', () => {
  it('switching to classify mode drops a chat-model annotator selection', () => {
    const chat = chatCfg('chat1')
    useAiStore.setState({ configs: [chat], selectedId: chat.id, mode: 'prompt' })
    ai().setMode('classify')
    expect(ai().selectedId).not.toBe(chat.id)
  })

  it('switching away from classify mode drops a System One annotator selection', () => {
    const s1 = s1Cfg('s1-1')
    const chat = chatCfg('chat1')
    useAiStore.setState({ configs: [s1, chat], selectedId: s1.id, mode: 'classify' })
    ai().setMode('prompt')
    expect(ai().selectedId).toBe(chat.id)
  })

  it('drops a stale cross-check selection on refresh, same as judge', async () => {
    mockPlatform.listLlmConfigs = async () => []
    useAiStore.setState({ crossCheckId: 'gone' })
    await ai().refreshConfigs()
    expect(ai().crossCheckId).toBeNull()
  })
})
