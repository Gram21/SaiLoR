/** Human-readable message from an unknown thrown value. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Strips IPC remote-method error wrapping from a thrown error message. */
export function stripIpcError(err: unknown): string {
  return errorMessage(err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
}
