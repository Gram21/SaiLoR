import { getPlatform } from '../platform'
import type { t as Translator } from '../i18n'

export type ExportResult = { ok: boolean; text: string }

type Translate = typeof Translator
type ExportContent = string | Uint8Array | (() => string | Uint8Array | Promise<string | Uint8Array>)

/**
 * Prompts the user for an export destination via `pickTextExportPath`, writes text
 * or binary content, and returns a localized status message (`null` if cancelled).
 */
export async function saveExportFile(
  defaultName: string,
  ext: string,
  content: ExportContent,
  t: Translate,
): Promise<ExportResult | null> {
  try {
    const platform = getPlatform()
    const path = await platform.pickTextExportPath(defaultName, ext)
    if (!path) return null
    const data = typeof content === 'function' ? await content() : content
    const res =
      typeof data === 'string'
        ? await platform.writeTextFile(path, data)
        : await platform.writeBinaryFile(path, data)
    return res.ok
      ? { ok: true, text: t('app.export.saved', { path: res.path }) }
      : { ok: false, text: t('app.export.saveFailed', { error: res.error }) }
  } catch (err) {
    return { ok: false, text: t('app.export.saveFailed', { error: String(err) }) }
  }
}
