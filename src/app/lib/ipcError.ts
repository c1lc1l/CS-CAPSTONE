/**
 * The main process's own message, without Electron's "Error invoking remote method ..." prefix.
 * Type-only, so node can run ipcError.test.mjs directly.
 */
export function errorText(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : "";
  return msg.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "") || fallback;
}
