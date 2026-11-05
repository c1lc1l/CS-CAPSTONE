/**
 * labStatus.ts
 *
 * Builds the monitoring view of a lab from what actually exists: the stations an admin has
 * assigned, who is checked in on each, whether that student's machine is still reporting, and
 * the behavioural model's band for them. Nothing here is seeded or random.
 *
 * Imports are type-only and use no enums, so node can run labStatus.test.mjs directly.
 */

export type PcStatus = "active" | "idle" | "alert" | "offline";
export type RiskBand = "benign" | "suspicious" | "malicious";

/** How recently a machine must have checked in with the cloud to count as powered on. */
export const STATION_ONLINE_MS = 5 * 60_000;

export interface StationInfo {
  hostname: string;
  comlabId: string;
  workstationLabel: string;
  /** epoch ms; 0 when the machine was registered but never assigned */
  assignedAt: number;
  lastSeenAt: number;
  /** True when this PC has reported the blocklist version the cloud holds now. */
  policyCurrent?: boolean;
}

/**
 * Where a proposed block has got to. Each stage is reported only from what proves it: the request's own
 * status, the cloud's blocklist, and what PCs have reported receiving. A received policy is applied by
 * reading browser history after a visit; it does not stop a page from loading.
 */
export function blockProposalState(
  request: { status: string; action: { payload?: Record<string, unknown> } },
  blocked: ReadonlyArray<string>,
  stations: ReadonlyArray<Pick<StationInfo, "assignedAt" | "policyCurrent">>,
): string {
  if (request.status === "pending") return "Awaiting approval";
  if (request.status === "rejected") return "Rejected";
  if (request.status === "info_requested") return "More information requested";
  if (!blocked.includes(String(request.action.payload?.domain ?? ""))) return "Approved, but not on the blocklist (not saved, or removed since)";
  const assigned = stations.filter((s) => s.assignedAt > 0);
  return `Saved to the cloud; received by ${assigned.filter((s) => s.policyCurrent).length} of ${assigned.length} assigned PCs`;
}

export type StationConnectivity = "online" | "offline" | "pending_sync";

/**
 * Connectivity from the cloud row, kept apart from assignment. A PC that has not checked in since its
 * latest assignment has not confirmed it yet ("pending_sync"). Older Lambdas stamp last_seen_at when
 * assigning, so this stays correct whichever version is deployed (pilot audit, issue C).
 */
export function stationConnectivity(s: Pick<StationInfo, "assignedAt" | "lastSeenAt">, now: number): StationConnectivity {
  if (s.assignedAt > 0 && s.lastSeenAt <= s.assignedAt) return "pending_sync";
  return now - s.lastSeenAt < STATION_ONLINE_MS ? "online" : "offline";
}

export interface PcTile {
  /** PC label, e.g. PC-05 */
  id: string;
  hostname: string;
  status: PcStatus;
  /** Student checked in on this PC, if any */
  student: string | null;
  band: RiskBand | null;
  probability: number | null;
  /** The same account is live on another PC too (shared credentials, or a session left open). */
  multiPc: boolean;
}

/**
 * Emails with a live check-in on two or more PCs. `sessions` are open check-ins; one that has not
 * reported recently is a forgotten sign-out, not a second PC, and is ignored.
 */
export function findMultiPcAccounts(
  sessions: ReadonlyArray<{ email: string; label: string; lastSeenAt: number | null }>,
  now: number,
  liveWindowMs: number,
): Set<string> {
  const labels = new Map<string, Set<string>>();
  for (const s of sessions) {
    if (s.lastSeenAt === null || now - s.lastSeenAt > liveWindowMs) continue;
    const key = s.email.toLowerCase();
    labels.set(key, (labels.get(key) ?? new Set()).add(s.label.trim().toUpperCase()));
  }
  return new Set(Array.from(labels).filter(([, set]) => set.size > 1).map(([email]) => email));
}

export interface LabInputs {
  stations: ReadonlyArray<StationInfo>;
  comlabId: string;
  /** email -> PC label of each open check-in in this lab */
  openSessions: ReadonlyMap<string, string>;
  /** emails (any case) with a recent heartbeat */
  liveEmails: ReadonlySet<string>;
  /** model output by email (any case) */
  risk: Readonly<Record<string, { band: RiskBand; probability: number }>>;
  /** emails (any case) with a recent policy-violation event, shown as an alert without implying a model band */
  flaggedEmails?: ReadonlySet<string>;
  /** emails (any case) live on more than one PC; see findMultiPcAccounts */
  multiPcEmails?: ReadonlySet<string>;
  now: number;
}

function lowerKeys<T>(rec: Readonly<Record<string, T>>): Map<string, T> {
  return new Map(Object.entries(rec).map(([k, v]) => [k.toLowerCase(), v]));
}

export function buildLabTiles(input: LabInputs): PcTile[] {
  const risk = lowerKeys(input.risk);
  const live = new Set(Array.from(input.liveEmails, (e) => e.toLowerCase()));
  const flagged = new Set(Array.from(input.flaggedEmails ?? [], (e) => e.toLowerCase()));
  const multi = new Set(Array.from(input.multiPcEmails ?? [], (e) => e.toLowerCase()));

  // PC label -> students checked in on it. If more than one (a stale row beside a new sign-in),
  // prefer the one whose machine is actually reporting.
  const byLabel = new Map<string, string[]>();
  for (const [email, label] of input.openSessions) {
    const key = label.trim().toUpperCase();
    byLabel.set(key, [...(byLabel.get(key) ?? []), email]);
  }

  return input.stations
    .filter((s) => s.comlabId === input.comlabId && s.assignedAt > 0)
    .sort((a, b) => a.workstationLabel.localeCompare(b.workstationLabel))
    .map((s): PcTile => {
      const candidates = byLabel.get(s.workstationLabel.trim().toUpperCase()) ?? [];
      const student = candidates.find((e) => live.has(e.toLowerCase())) ?? candidates[0] ?? null;
      const online = stationConnectivity(s, input.now) === "online";

      let status: PcStatus;
      let band: RiskBand | null = null;
      let probability: number | null = null;
      if (student) {
        const r = risk.get(student.toLowerCase());
        band = r?.band ?? null;
        probability = r?.probability ?? null;
        if (band === "malicious" || flagged.has(student.toLowerCase()) || multi.has(student.toLowerCase())) status = "alert";
        else status = live.has(student.toLowerCase()) ? "active" : "idle";
      } else {
        status = online ? "idle" : "offline";
      }
      return {
        id: s.workstationLabel,
        hostname: s.hostname,
        status,
        student,
        band,
        probability,
        multiPc: !!student && multi.has(student.toLowerCase()),
      };
    });
}

export interface LabSummary {
  /** PCs assigned to the lab */
  capacity: number;
  /** PCs with a student whose machine is reporting */
  occupied: number;
  /** PCs powered on (reporting to the cloud) */
  online: number;
  alerts: number;
  /** Students checked in somewhere in the lab but not on an assigned PC (unassigned or unlabeled machine) */
  unplaced: number;
}

export function summarizeLab(tiles: ReadonlyArray<PcTile>, openSessions: ReadonlyMap<string, string>): LabSummary {
  const placed = new Set(tiles.map((t) => t.student?.toLowerCase()).filter((x): x is string => !!x));
  const unplaced = Array.from(openSessions.keys()).filter((e) => !placed.has(e.toLowerCase())).length;
  return {
    capacity: tiles.length,
    occupied: tiles.filter((t) => t.status === "active" || t.status === "alert").length,
    online: tiles.filter((t) => t.status !== "offline").length,
    alerts: tiles.filter((t) => t.status === "alert").length,
    unplaced,
  };
}
