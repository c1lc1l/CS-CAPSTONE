/**
 * Windows clipboard history (Win+V) keeps copied items even after the clipboard
 * is cleared, so during exam mode it would hand back anything a student copied.
 * Exam mode therefore switches the per-user setting off and restores exactly
 * what was there before.
 *
 * The prior value is persisted by the caller (ClipboardHistoryBackup) so that if
 * Runa crashes mid-exam the setting is restored on next start rather than left
 * disabled. `reg.exe` is injected so this runs under plain node tests.
 *
 * Limit: if the lab enforces the setting by Group Policy
 * (AllowClipboardHistory), that policy wins over this per-user value. The field
 * test protocol checks Win+V on a lab PC for exactly that reason.
 */

export const KEY = "HKCU\\Software\\Microsoft\\Clipboard";
export const VALUE = "EnableClipboardHistory";

/** What the registry held before exam mode touched it. */
export interface ClipboardHistoryBackup {
  /** False when the value did not exist (Windows then uses its default). */
  hadValue: boolean;
  /** 0 or 1, meaningful only when hadValue. */
  value: number;
}

export type RegExec = (args: string[]) => Promise<{ ok: boolean; stdout: string }>;

export interface ClipboardHistoryResult {
  ok: boolean;
  detail: string;
}

/** Parses `reg query` output for the DWORD, or null when the value is absent. */
export function parseRegQuery(stdout: string): number | null {
  const m = stdout.match(/EnableClipboardHistory\s+REG_DWORD\s+0x([0-9a-fA-F]+)/);
  return m ? parseInt(m[1], 16) : null;
}

export async function readBackup(exec: RegExec): Promise<ClipboardHistoryBackup> {
  const res = await exec(["query", KEY, "/v", VALUE]);
  const value = res.ok ? parseRegQuery(res.stdout) : null;
  return value === null ? { hadValue: false, value: 1 } : { hadValue: true, value };
}

/** Turns clipboard history off. Returns the backup to restore from. */
export async function disableClipboardHistory(
  exec: RegExec,
): Promise<{ backup: ClipboardHistoryBackup; result: ClipboardHistoryResult }> {
  const backup = await readBackup(exec);
  const res = await exec(["add", KEY, "/v", VALUE, "/t", "REG_DWORD", "/d", "0", "/f"]);
  return {
    backup,
    result: res.ok
      ? { ok: true, detail: "Clipboard history disabled for this user." }
      : { ok: false, detail: "Could not change the clipboard history setting (Win+V may still work)." },
  };
}

/** Puts the setting back exactly as it was. */
export async function restoreClipboardHistory(
  exec: RegExec,
  backup: ClipboardHistoryBackup,
): Promise<ClipboardHistoryResult> {
  const res = backup.hadValue
    ? await exec(["add", KEY, "/v", VALUE, "/t", "REG_DWORD", "/d", String(backup.value), "/f"])
    : await exec(["delete", KEY, "/v", VALUE, "/f"]);
  return res.ok
    ? { ok: true, detail: "Clipboard history setting restored." }
    : { ok: false, detail: "Could not restore the clipboard history setting." };
}
