/**
 * Who may read locally held records. Lab PCs are shared and their store outlives each session, so a
 * listing must never fall back to "everything on this PC": it holds earlier people's rows, and possibly
 * an administrator's cached queue. The viewer always comes from the stored session, never from arguments
 * the renderer sends.
 *
 * Pure, so it is tested without Electron (recordAccess.test.mjs).
 */
import { isExpired } from "./auth/sessionPolicy";

export const SIGN_IN_REQUIRED = "Sign in to view these records.";
export const NOT_PERMITTED = "You do not have permission to view these records.";

export type RecordRole = "student" | "professor" | "admin";

export interface RecordViewer {
  userId: string;
  role: RecordRole;
}

const same = (a: unknown, b: string) => String(a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** The signed-in person, or null if the session is missing, malformed or expired. */
export function recordViewer(session: unknown, now: number): RecordViewer | null {
  const s = session as { userId?: unknown; role?: unknown; expiresAt?: unknown } | null | undefined;
  if (!s || typeof s.userId !== "string" || !s.userId.trim()) return null;
  if (s.role !== "student" && s.role !== "professor" && s.role !== "admin") return null;
  if (typeof s.expiresAt !== "number" || isExpired({ expiresAt: s.expiresAt }, now)) return null;
  return { userId: s.userId, role: s.role };
}

/** Audit rows: all for an administrator, a student's own, none for faculty (their view is risk bands). */
export function visibleAuditRows<T extends { actorUserId?: unknown }>(viewer: RecordViewer, rows: T[]): T[] {
  if (viewer.role === "admin") return rows;
  if (viewer.role === "student") return rows.filter((r) => same(r.actorUserId, viewer.userId));
  return [];
}

/** Approval requests: all for an administrator, otherwise only the person's own. */
export function visibleQueueRows<T extends { requesterId?: unknown }>(viewer: RecordViewer, rows: T[]): T[] {
  return viewer.role === "admin" ? rows : rows.filter((r) => same(r.requesterId, viewer.userId));
}

/**
 * May this PC's own attendance rows be merged into the answer? Always for an administrator. A professor's
 * ownership of the class can only be proven by the cloud, so only after it answered.
 */
export function mayMergeLocalAttendance(viewer: RecordViewer, cloudAnswered: boolean): boolean {
  return viewer.role === "admin" || (viewer.role === "professor" && cloudAnswered);
}

/** Classes cached on this PC, which may hold an administrator's whole listing: only what the cloud would show this person. */
export function visibleCachedClasses<T extends { professorEmail?: unknown; comlabId?: unknown }>(viewer: RecordViewer, rows: T[], stationLab: string): T[] {
  if (viewer.role === "admin") return rows;
  if (viewer.role === "professor") return rows.filter((r) => same(r.professorEmail, viewer.userId));
  return rows.filter((r) => r.comlabId === stationLab);
}
