/**
 * Station designation: which comlab and PC label a lab machine is assigned to.
 *
 * Admins assign it centrally; the machine adopts the assignment and students
 * can no longer edit it. A mislabelled PC corrupts attendance (wrong lab),
 * the monitoring grid, and the workstation id on every audit row, so the rules
 * here are strict. Free of Electron imports so it runs under plain node tests.
 */

export const COMLAB_STATION_IDS = ["08", "09", "10", "11", "12"] as const;

/** PC-01 … PC-99. Two digits keeps labels sortable and matches the monitoring grid. */
const PC_LABEL_RE = /^PC-(0[1-9]|[1-9]\d)$/;

export interface StationProfile {
  comlabId: string;
  workstationLabel: string;
}

export interface StationRecord extends StationProfile {
  hostname: string;
  assignedBy: string;
  /** epoch ms, 0 if never assigned (registered only) */
  assignedAt: number;
  /** epoch ms of the last time the machine checked in */
  lastSeenAt: number;
}

export type DesignationResult =
  | { ok: true; profile: StationProfile }
  | { ok: false; error: string };

export function normalizePcLabel(raw: string): string {
  return String(raw ?? "").trim().toUpperCase();
}

export function validateDesignation(input: { comlabId?: unknown; workstationLabel?: unknown }): DesignationResult {
  const comlabId = String(input.comlabId ?? "").trim();
  if (!(COMLAB_STATION_IDS as readonly string[]).includes(comlabId)) {
    return { ok: false, error: `Comlab must be one of ${COMLAB_STATION_IDS.join(", ")}.` };
  }
  const workstationLabel = normalizePcLabel(String(input.workstationLabel ?? ""));
  if (!PC_LABEL_RE.test(workstationLabel)) {
    return { ok: false, error: "PC label must look like PC-01 (PC- followed by two digits, 01–99)." };
  }
  return { ok: true, profile: { comlabId, workstationLabel } };
}

/** The first record (other than `hostname` itself) already holding this comlab + label, if any. */
export function findLabelConflict(
  records: StationRecord[],
  hostname: string,
  profile: StationProfile,
): StationRecord | null {
  return (
    records.find(
      (r) =>
        r.hostname.toLowerCase() !== hostname.toLowerCase() &&
        r.assignedAt > 0 &&
        r.comlabId === profile.comlabId &&
        r.workstationLabel === profile.workstationLabel,
    ) ?? null
  );
}

/**
 * The profile this machine should run with. A valid central assignment always
 * wins over whatever is stored locally; otherwise the local profile stands.
 */
export function resolveProfile(
  local: StationProfile,
  assigned: StationRecord | null | undefined,
): { profile: StationProfile; managed: boolean } {
  if (assigned && assigned.assignedAt > 0) {
    const v = validateDesignation(assigned);
    if (v.ok) return { profile: v.profile, managed: true };
  }
  return { profile: local, managed: false };
}

/** Machines that have registered but were never assigned, and duplicate labels, for the admin to fix. */
export function stationProblems(records: StationRecord[]): { unassigned: StationRecord[]; duplicates: StationRecord[][] } {
  const unassigned = records.filter((r) => r.assignedAt === 0);
  const groups = new Map<string, StationRecord[]>();
  for (const r of records) {
    if (r.assignedAt === 0) continue;
    const key = `${r.comlabId}|${r.workstationLabel}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return { unassigned, duplicates: Array.from(groups.values()).filter((g) => g.length > 1) };
}
