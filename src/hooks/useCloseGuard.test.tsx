import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useCloseGuard } from './useCloseGuard'
import { useStore } from '../state/store'
import { setBridge, type SlrBridge } from '../platform/bridge'

const tauriWindow = window as unknown as { __TAURI_INTERNALS__?: object }

afterEach(() => {
  setBridge(null)
  delete tauriWindow.__TAURI_INTERNALS__
})

function makeBridge(overrides: Record<string, unknown> = {}): SlrBridge {
  return {
    setDirty: vi.fn(),
    onRequestSave: vi.fn(),
    saveComplete: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onNativeUpdateProgress: vi.fn(),
    onNativeUpdateDownloaded: vi.fn(),
    onNativeUpdateError: vi.fn(),
    onCloseProject: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  } as unknown as SlrBridge
}

describe('useCloseGuard', () => {
  // [utest->req~plt-370~1]
  it('routes File > Close project through the store close request', () => {
    const original = useStore.getState().requestCloseProject
    const requestCloseProject = vi.fn()
    useStore.setState({ requestCloseProject })
    let onClose: () => void = () => {}
    tauriWindow.__TAURI_INTERNALS__ = {}
    setBridge(
      makeBridge({
        onCloseProject: vi.fn((cb: () => void) => {
          onClose = cb
        }),
      }),
    )

    renderHook(() => useCloseGuard())
    onClose()

    expect(requestCloseProject).toHaveBeenCalledOnce()
    useStore.setState({ requestCloseProject: original })
  })

  it('opens Settings from the menu bar (REQ-UI-100)', () => {
    useStore.setState({ userSettingsOpen: false })
    let onSettings: () => void = () => {}
    tauriWindow.__TAURI_INTERNALS__ = {}
    setBridge(
      makeBridge({
        onOpenSettings: vi.fn((cb: () => void) => {
          onSettings = cb
        }),
      }),
    )

    renderHook(() => useCloseGuard())
    onSettings()

    expect(useStore.getState().userSettingsOpen).toBe(true)
  })
})
