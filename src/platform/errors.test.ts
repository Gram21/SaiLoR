import { describe, it, expect } from 'vitest'
import { errorMessage, stripIpcError } from './errors'

describe('platform/errors', () => {
  it('extracts Error.message or stringifies non-Error values', () => {
    expect(errorMessage(new Error('disk full'))).toBe('disk full')
    expect(errorMessage('plain text')).toBe('plain text')
    expect(errorMessage(42)).toBe('42')
  })

  it('strips IPC remote method wrappers while leaving ordinary errors intact', () => {
    expect(
      stripIpcError(new Error("Error invoking remote method 'local:start': Error: No llama.cpp runtime is installed.")),
    ).toBe('No llama.cpp runtime is installed.')
    expect(
      stripIpcError(new Error("Error invoking remote method 'project:split': Permission denied")),
    ).toBe('Permission denied')
    expect(stripIpcError(new Error('ordinary error'))).toBe('ordinary error')
  })
})
