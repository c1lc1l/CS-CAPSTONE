/**
 * Startup diagnostics for slow lab PCs (pilot audit, issue D): one local line per stage, first time
 * only, as "<ISO time> <stage> +<ms since the Electron process started> [note]". It holds no user data
 * (no names, emails, hostnames or URLs) and never leaves the PC.
 *
 * The portable exe unpacks itself before this process exists, so that time is not in the log: compare
 * the first line's clock time with the moment the exe was double-clicked.
 *
 * Pure, so it is tested without Electron (startupTimings.test.mjs).
 */
export function createStartupTimer(
  processStartMs: number,
  write: (line: string) => void,
  now: () => number = Date.now,
): (stage: string, note?: string) => void {
  const seen = new Set<string>();
  return (stage, note = "") => {
    if (seen.has(stage)) return;
    seen.add(stage);
    const t = now();
    try {
      write(`${new Date(t).toISOString()} ${stage} +${t - processStartMs}ms${note ? ` ${note}` : ""}\n`);
    } catch {
      // Diagnostics must never break startup.
    }
  };
}
