import { DEMO_MODE } from '../demo/mode'
// [impl->req~plt-340~1]
// [impl->req~ui-40~1]
// [impl->req~ui-90~1]
// [impl->req~plt-170~1]

/**
 * App appearance settings (theme + font scaling), persisted to localStorage and
 * applied to the document root. These affect the app chrome only — the PDF is
 * rendered on its own white "paper" background regardless of theme.
 */

export type Theme = 'light' | 'dark'

const THEME_KEY = 'slr.theme'
const FONT_KEY = 'slr.fontScale'
const AUTOSAVE_KEY = 'slr.autosave'

export const FONT_MIN = 0.7
export const FONT_MAX = 2.0
export const FONT_STEP = 0.1

// Resizable pane widths (px).
const LEFT_KEY = 'slr.pane.left'
const RIGHT_KEY = 'slr.pane.right'
export const PANE_LEFT_DEFAULT = 260
export const PANE_RIGHT_DEFAULT = 380
export const PANE_LEFT_MIN = 160
export const PANE_LEFT_MAX = 520
export const PANE_RIGHT_MIN = 260
export const PANE_RIGHT_MAX = 680

interface PaneWidths {
  left: number
  right: number
}

export function loadPaneWidths(): PaneWidths {
  return {
    left: readBoundedNum(LEFT_KEY, PANE_LEFT_DEFAULT, PANE_LEFT_MIN, PANE_LEFT_MAX, { clamp: true }),
    right: readBoundedNum(RIGHT_KEY, PANE_RIGHT_DEFAULT, PANE_RIGHT_MIN, PANE_RIGHT_MAX, { clamp: true }),
  }
}

export function savePaneWidths(w: PaneWidths): void {
  safeSet(LEFT_KEY, String(Math.round(w.left)))
  safeSet(RIGHT_KEY, String(Math.round(w.right)))
}

/** Resolve the initial theme: stored choice, else the OS preference, else light. */
export function loadTheme(): Theme {
  const stored = safeGet(THEME_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

/** Resolve the initial font scale (clamped), defaulting to 1 (= 14px base). */
export function loadFontScale(): number {
  const raw = safeGet(FONT_KEY)
  // Note: Number(null) === 0, so an absent value must be handled explicitly,
  // otherwise it would clamp to FONT_MIN instead of the intended default of 1.
  if (raw === null || raw.trim() === '') return 1
  const stored = Number(raw)
  if (Number.isFinite(stored) && stored > 0) return clampFont(stored)
  return 1
}

/** Apply the theme to <html data-theme> and persist it. */
export function applyTheme(theme: Theme): void {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme
  safeSet(THEME_KEY, theme)
}

/** Apply the font scale via a CSS variable on <html> and persist it. */
export function applyFontScale(scale: number): void {
  const s = clampFont(scale)
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--app-font-scale', String(s))
  }
  safeSet(FONT_KEY, String(s))
}

/** Clamp to [FONT_MIN, FONT_MAX], rounded to one decimal. */
export function clampFont(scale: number): number {
  const clamped = Math.min(FONT_MAX, Math.max(FONT_MIN, scale))
  return Math.round(clamped * 10) / 10
}

/** Off by default: unprompted background writes are a real behavior change,
 *  not a safe default, so this only turns on when the reviewer opts in. */
export function loadAutosaveEnabled(): boolean {
  return safeGet(AUTOSAVE_KEY) === '1'
}

export function saveAutosaveEnabled(enabled: boolean): void {
  safeSet(AUTOSAVE_KEY, enabled ? '1' : '0')
}

const LANGUAGE_KEY = 'slr.language'
export const LANGUAGES = ['en', 'de', 'zh', 'fa', 'es', 'fr', 'it', 'pt', 'ja'] as const
export type Language = (typeof LANGUAGES)[number]

function isLanguage(value: unknown): value is Language {
  return (LANGUAGES as readonly unknown[]).includes(value)
}

// [impl->req~ui-110~1]
export function loadLanguage(): Language {
  const stored = safeGet(LANGUAGE_KEY)
  if (isLanguage(stored)) return stored
  // [impl->req~plt-450~1]
  if (DEMO_MODE) return 'en'
  const browser = typeof navigator !== 'undefined' ? navigator.language?.split('-')[0]?.toLowerCase() : undefined
  return isLanguage(browser) ? browser : 'en'
}

// [impl->req~ui-110~1]
export function saveLanguage(lang: Language): void {
  safeSet(LANGUAGE_KEY, lang)
}

/** Exported so other stores that persist small bits of session state (e.g.
 *  the reviewer selection in `store.ts`) don't each reimplement the same
 *  try/catch — private browsing / disabled storage must never throw. */
export function safeGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

export function safeSet(key: string, value: string): void {
  try {
    localStorage?.setItem(key, value)
  } catch {
    /* ignore (private mode / disabled storage) */
  }
}

export function safeRemove(key: string): void {
  try {
    localStorage?.removeItem(key)
  } catch {
    /* ignore (private mode / disabled storage) */
  }
}

/** Parse JSON safely, returning null on empty or malformed input. */
export function safeJson(raw: string | null | undefined): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/** Read a finite numeric setting in [min, max]; optionally clamps out-of-range
 *  values or rejects non-integers instead of falling back. */
export function readBoundedNum(
  key: string,
  fallback: number,
  min: number,
  max: number,
  opts?: { clamp?: boolean; integer?: boolean },
): number {
  const raw = safeGet(key)
  if (raw === null || raw.trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  if (opts?.clamp) return Math.min(max, Math.max(min, n))
  if (opts?.integer && !Number.isInteger(n)) return fallback
  return n >= min && n <= max ? n : fallback
}

/** Store a non-empty string or clear the key when null/empty. */
export function writeOptionalString(key: string, value: string | null): void {
  if (value) safeSet(key, value)
  else safeRemove(key)
}
