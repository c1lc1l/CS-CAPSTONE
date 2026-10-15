/**
 * Where an approved action runs. An approval is decided on the admin's machine, but most
 * approved actions belong on a student's: a lock must hit the intended PC, not the
 * administrator's own. Pure, so the routing rules can be tested without Electron.
 */

export type DispatchTarget =
  | { kind: "user"; userId: string }
  | { kind: "lab"; comlabId: string }
  | { kind: "station"; hostname: string; label: string };

/** Actions that reach out to other machines rather than running where they were approved. */
export const CONTAINMENT_ACTIONS: ReadonlySet<string> = new Set([
  "lock_cluster",
  "terminate_session",
  "force_logout",
  "wipe_terminal",
]);

/**
 * Actions that run on another machine only when they name it (a student or a PC). Unaddressed, they
 * run where they were approved. A USB quarantine raised by a student PC names that PC, so the drive is
 * ejected there; one raised for the administrator's own USB port runs on the administrator's machine.
 */
export const TARGETED_ONLY_ACTIONS: ReadonlySet<string> = new Set(["quarantine_usb"]);

export interface DispatchableRequest {
  requesterId: string;
  requesterRole: string;
  action: { type: string; payload?: Record<string, unknown> };
}

/**
 * The most specific target wins: a named student, then a named PC, then the whole lab.
 * Returns null for actions that simply run where they were approved.
 */
export function dispatchTargetFor(req: DispatchableRequest): DispatchTarget | null {
  const { type, payload } = req.action;
  if (type.startsWith("runa_") && req.requesterRole === "student") {
    return { kind: "user", userId: req.requesterId };
  }
  const targetedOnly = TARGETED_ONLY_ACTIONS.has(type);
  if (!CONTAINMENT_ACTIONS.has(type) && !targetedOnly) return null;

  const targetUserId = typeof payload?.targetUserId === "string" ? payload.targetUserId.trim() : "";
  if (targetUserId) return { kind: "user", userId: targetUserId };

  const targetHostname = typeof payload?.targetHostname === "string" ? payload.targetHostname.trim() : "";
  if (targetHostname) {
    const label = typeof payload?.targetPc === "string" && payload.targetPc.trim() ? payload.targetPc.trim() : targetHostname;
    return { kind: "station", hostname: targetHostname, label };
  }

  if (targetedOnly) return null;
  const labId = String(payload?.labId ?? "08").trim() || "08";
  return { kind: "lab", comlabId: labId };
}

export interface MachineIdentity {
  userId: string;
  hostname: string;
  comlabId: string;
}

/** Is this dispatched action addressed to the machine (and signed-in student) asking? */
export function isTargetMine(target: DispatchTarget, me: MachineIdentity): boolean {
  switch (target.kind) {
    case "user":
      return target.userId.toLowerCase() === me.userId.toLowerCase();
    case "station":
      return target.hostname.toLowerCase() === me.hostname.toLowerCase();
    case "lab":
      return target.comlabId === me.comlabId;
  }
}

export function describeDispatchTarget(target: DispatchTarget): string {
  if (target.kind === "user") return `${target.userId}'s workstation`;
  if (target.kind === "station") return `${target.label} (${target.hostname})`;
  return `student workstations in COMLAB ${target.comlabId}`;
}
