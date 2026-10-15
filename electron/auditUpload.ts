/**
 * Audit rows the cloud did not receive (the network was down, or the cloud was unreachable) are kept
 * on the PC and uploaded later. Each queued row remembers the session token that was in force when it
 * was written, because by the time the network is back a different person may be signed in, or nobody.
 *
 *  - a row written with no session is the machine's own row: uploaded with the shared key alone;
 *  - a row whose session is still valid: uploaded with that session's token;
 *  - a row whose session has ended: uploaded with `insert_late`, where the cloud checks that the
 *    token was genuine and valid at the row's own time (aws/lambda/runa_audit_handler.py).
 *
 * Pure, so it is tested without Electron.
 */

export interface PendingUpload {
  /** Local audit row id */
  id: number;
  /** Token of the session that wrote the row; null for rows written with nobody signed in. */
  token: string | null;
  /** That token's expiry, epoch ms (0 when there is no token) */
  exp: number;
}

export type UploadPlan =
  | { op: "insert"; token: string | null }
  | { op: "insert_late"; token: string };

/** Margin so a token is not used in the last seconds of its life, when the request might arrive after it expires. */
export const TOKEN_MARGIN_MS = 30_000;
/** How many rows may wait on one PC; the oldest are dropped first (they also remain in the local log). */
export const PENDING_LIMIT = 5000;

export function uploadPlan(entry: PendingUpload, now: number): UploadPlan {
  if (!entry.token) return { op: "insert", token: null };
  if (now < entry.exp - TOKEN_MARGIN_MS) return { op: "insert", token: entry.token };
  return { op: "insert_late", token: entry.token };
}

/**
 * Errors that will never succeed on retry (the cloud refused the row itself). Anything else (no
 * network, a timeout, a server error) is worth trying again later.
 */
export function isPermanentRefusal(message: string): boolean {
  return /^(forbidden|invalid_request|unsupported_op|row must be an object)$/.test(message.trim());
}

export function enqueue(list: ReadonlyArray<PendingUpload>, entry: PendingUpload, limit = PENDING_LIMIT): PendingUpload[] {
  const next = [...list.filter((e) => e.id !== entry.id), entry];
  return next.length > limit ? next.slice(next.length - limit) : next;
}
