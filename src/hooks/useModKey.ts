import { getPlatform } from '../platform'

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
}

/** True when desktop macOS command shortcuts (`⌘`) apply instead of `Ctrl`. */
export function usesCmdKey(): boolean {
  return getPlatform().kind !== 'browser' && isMacPlatform()
}

/** Display label for the primary shortcut modifier (`⌘` on macOS desktop, `Ctrl+` otherwise). */
export function modKeyLabel(): string {
  return usesCmdKey() ? '⌘' : 'Ctrl+'
}
