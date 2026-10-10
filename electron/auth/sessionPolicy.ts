/**
 * Rules for how long a Runa session lasts on a shared lab PC.
 *
 * Students sign in to Windows automatically, so the Windows account tells Runa nothing about who
 * is at the keyboard. The Runa session is the only identity, which makes two rules essential:
 * a session ends when its token expires, and a student's session ends when they walk away.
 *
 * Pure, so it is tested without Electron.
 */

export interface SessionLike {
  userId: string;
  role: "student" | "admin" | "professor";
  token: string;
  /** epoch ms; the cloud's token expiry */
  expiresAt: number;
}

export function isExpired(session: Pick<SessionLike, "expiresAt"> | null | undefined, now: number): boolean {
  return !!session && now >= session.expiresAt;
}

/** A student idle this long is signed out so the next person cannot inherit their identity. */
export const STUDENT_IDLE_LIMIT_SEC = 30 * 60;
/** Warn this long before the sign-out so a student who is reading is not caught out. */
export const IDLE_WARNING_SEC = 5 * 60;

export type IdleDecision = "ok" | "warn" | "logout";

export function idleDecision(args: {
  role: SessionLike["role"];
  /** seconds since the last keyboard or mouse input anywhere in Windows */
  idleSec: number;
  /** An exam is running on this PC: sitting still to read is expected, so no idle sign-out. */
  examActive: boolean;
  limitSec?: number;
  warnSec?: number;
}): IdleDecision {
  // Staff dashboards are left open on purpose (a monitoring wall), so only students are timed out.
  if (args.role !== "student" || args.examActive) return "ok";
  const limit = args.limitSec ?? STUDENT_IDLE_LIMIT_SEC;
  const warn = args.warnSec ?? IDLE_WARNING_SEC;
  if (args.idleSec >= limit) return "logout";
  if (args.idleSec >= limit - warn) return "warn";
  return "ok";
}

export type GateState = "locked" | "open" | "fail_open";

/** How long the cloud can be unreachable before a locked PC lets people in rather than strand them. */
export const GATE_FAIL_OPEN_MS = 3 * 60_000;

/**
 * Whether the full-screen sign-in gate should be up. The gate keeps a lab PC unusable until someone
 * signs in to Runa, which is what makes monitoring cover the whole session. But sign-in needs the
 * internet, so if the cloud has been unreachable for a few minutes the gate opens (and the app says
 * why) instead of stranding a class at a locked screen.
 */
export function gateState(args: {
  lockUntilSignIn: boolean;
  signedIn: boolean;
  cloudUnreachableMs: number;
  failOpenMs?: number;
}): GateState {
  if (!args.lockUntilSignIn || args.signedIn) return "open";
  return args.cloudUnreachableMs >= (args.failOpenMs ?? GATE_FAIL_OPEN_MS) ? "fail_open" : "locked";
}
