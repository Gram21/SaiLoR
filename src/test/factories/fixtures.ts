import type { LlmConfig } from '../../llm/types'
import type { OpenedProject, SaveHandle } from '../../platform/adapter'

/** Build a minimal valid `LlmConfig` for tests, overriding any field. */
export function makeLlmConfig(overrides: Partial<LlmConfig> = {}): LlmConfig {
  return {
    id: 'cfg-1',
    name: 'Test model',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-6',
    attach: 'pdf',
    hasKey: true,
    ...overrides,
  }
}

/** Build a minimal `OpenedProject` fixture for `openProject` / `openRecent` stubs. */
export function makeOpenedProject(
  text: string,
  overrides: Partial<OpenedProject> = {},
): OpenedProject {
  const handle: SaveHandle = overrides.handle ?? { kind: 'electron', path: '/tmp/project.json' }
  return {
    text,
    handle,
    name: 'project.json',
    ...overrides,
  }
}

/** Build a minimal serialized project JSON string for store/component tests. */
export function makeProjectJson(overrides: Record<string, unknown> = {}): string {
  const config = {
    schema: [{ name: 'Note', type: 'string' }],
    ...(typeof overrides.config === 'object' && overrides.config !== null ? overrides.config : {}),
  }
  const papers = overrides.papers ?? [
    { id: 'p1', title: 'Paper One', authors: ['Author A'], year: 2024, pdf: 'p1.pdf', annotations: {} },
  ]
  const rest = { ...overrides }
  delete rest.config
  delete rest.papers
  return JSON.stringify({
    title: 'Test Review',
    ...rest,
    config,
    papers,
  })
}
