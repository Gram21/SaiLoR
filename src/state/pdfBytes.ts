import { getPlatform, type SaveHandle } from '../platform'

/** Read a PDF's raw bytes via the active platform, always revoking any temporary URL. */
export async function readPdfBytes(relPath: string, handle?: SaveHandle | null): Promise<ArrayBuffer> {
  const src = await getPlatform().getPdfSource(relPath, handle ?? { kind: 'download' })
  try {
    return await (await fetch(src.url)).arrayBuffer()
  } finally {
    src.revoke?.()
  }
}
