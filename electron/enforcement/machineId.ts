/**
 * Windows MachineGuid, read with `reg query`. Reported with the hostname so the Stations panel can
 * tell when the same hostname is suddenly a different physical machine (hardware swapped, or a
 * cloned image). Pure parsing; the caller runs reg.exe.
 */

export const MACHINE_GUID_KEY = "HKLM\\SOFTWARE\\Microsoft\\Cryptography";

/** Pulls the GUID out of `reg query ... /v MachineGuid`, or "" if it is not there or malformed. */
export function parseMachineGuid(stdout: string): string {
  const m = stdout.match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{8,64})/);
  return m ? m[1].toLowerCase() : "";
}
