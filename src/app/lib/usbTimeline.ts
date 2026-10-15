/**
 * The admin Monitoring view's USB timeline for student PCs in one lab, built from audit rows:
 *   perception  - the PC's removable-drive scan (usb_auto_scan_complete / usb_auto_scan_threat)
 *   reasoning   - what the scan found
 *   action      - the quarantine request sent to IT, and its result on the PC (drive ejected or not)
 *
 * Audit rows carry `workstationId` as "<hostname>@<comlab>". Pure, so it is tested without the UI.
 * No imports so node can run usbTimeline.test.mjs directly.
 */

export interface UsbAuditRow {
  createdAt: number;
  eventType: string;
  actorUserId: string;
  detail?: string;
  workstationId?: string;
}

export interface StudentUsbTimeline {
  hostname: string;
  pcLabel: string;
  student: string;
  scannedAt: number;
  roots: string[];
  threats: number;
  proposal: { at: number; approvalId: string | null } | null;
  outcome: { at: number; ok: boolean; message: string } | null;
}

function parse(detail: string | undefined): Record<string, unknown> {
  if (!detail) return {};
  try {
    const v = JSON.parse(detail);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function inLab(row: { workstationId?: string }, comlabId: string): boolean {
  return typeof row.workstationId === "string" && row.workstationId.endsWith(`@${comlabId}`);
}

/**
 * The most recent student-PC USB event in this lab within `withinMs` of `now`, with what followed it on
 * the same PC. `rows` may be in any order. Null when there is none.
 */
export function latestStudentUsb(
  rows: ReadonlyArray<UsbAuditRow>,
  comlabId: string,
  labelForHost: (hostname: string) => string | undefined,
  now: number,
  withinMs = 30 * 60_000,
): StudentUsbTimeline | null {
  const scans = rows
    .filter((r) => (r.eventType === "usb_auto_scan_threat" || r.eventType === "usb_auto_scan_complete") && inLab(r, comlabId) && now - r.createdAt <= withinMs)
    .sort((a, b) => b.createdAt - a.createdAt);
  const scan = scans[0];
  if (!scan) return null;
  const hostname = String(scan.workstationId).split("@")[0];
  const d = parse(scan.detail);
  const roots = Array.isArray(d.roots) ? d.roots.map(String) : [];
  const threats = Array.isArray(d.threats) ? d.threats.length : 0;
  const samePcAfter = (r: UsbAuditRow) => r.workstationId === scan.workstationId && r.createdAt >= scan.createdAt;
  const ofType = (r: UsbAuditRow) => parse(r.detail).actionType === "quarantine_usb";

  const proposed = rows
    .filter((r) => r.eventType === "action_proposed" && samePcAfter(r) && ofType(r))
    .sort((a, b) => a.createdAt - b.createdAt)[0];
  const done = rows
    .filter((r) => (r.eventType === "action_executed" || r.eventType === "action_hard_failed") && samePcAfter(r) && ofType(r))
    .sort((a, b) => b.createdAt - a.createdAt)[0];

  return {
    hostname,
    pcLabel: labelForHost(hostname) ?? hostname,
    student: scan.actorUserId,
    scannedAt: scan.createdAt,
    roots,
    threats,
    proposal: proposed ? { at: proposed.createdAt, approvalId: (parse(proposed.detail).approvalId as string) ?? null } : null,
    outcome: done ? { at: done.createdAt, ok: done.eventType === "action_executed", message: String(parse(done.detail).message ?? "") } : null,
  };
}
