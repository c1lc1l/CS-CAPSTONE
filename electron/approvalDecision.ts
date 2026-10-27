/**
 * Records an approval decision in the cloud and reports it only after the cloud shows it
 * (sprint task T-18, decision D-6: approvals require connectivity).
 *
 * Before this, an administrator could approve while the cloud was unreachable. The decision was
 * saved on that PC only and the action ran there; the next cloud read put the request back to
 * "pending", so it could be approved and run a second time. Now nothing is decided without the cloud:
 *
 *  - the signed-in administrator is checked before anything is read;
 *  - the request is read fresh from the cloud (never from this PC's cache) and must still be pending;
 *  - only that one row is written, so a stale copy of other rows cannot overwrite their decisions;
 *  - the cloud is read again and must show exactly this decision before the caller may act on it;
 *  - the same request cannot be decided twice at once on this PC.
 *
 * Any failure returns an error and changes nothing on this PC, so the caller executes nothing.
 * Pure, so the rules are tested without Electron or a network (approvalDecision.test.mjs).
 */

import type { Check } from "./approvalAuth";

export interface QueueRow {
  id: string;
  status: string;
  requesterId: string;
  requesterRole: string;
  decision?: { decidedAt?: number; decidedByUserId?: string } | null;
  comments?: Array<{ at: number; byUserId: string; text: string }> | null;
}

export interface CloudQueue<T extends QueueRow> {
  /** The queue as the cloud holds it now. Throws when the cloud cannot be reached. */
  read(): Promise<T[]>;
  /** Writes one row. Throws when the cloud cannot be reached or refuses the write. */
  write(row: T): Promise<{ conflicts?: string[] } | void>;
}

export type DecisionFailure =
  | "unauthorized"
  | "busy"
  | "offline"
  | "not_pending"
  | "refused"
  | "not_saved"
  | "conflict"
  | "not_confirmed";

export type DecisionOutcome<T> = { ok: true; request: T } | { ok: false; code: DecisionFailure; error: string };

export const DECISION_MESSAGES = {
  busy: "This request is already being decided on this PC.",
  offline: "The server could not be reached, so nothing was decided. Try again when this PC is online.",
  not_saved: "The decision could not be saved on the server, so nothing was carried out. Try again.",
  conflict: "Another administrator decided this request first. Refresh the queue.",
  not_confirmed:
    "The server did not confirm the decision, so nothing was carried out on this PC. Refresh the queue before trying again.",
} as const;

export interface DecisionRequest<T extends QueueRow> {
  id: string;
  /** Who is deciding (the signed-in administrator), or why not. Checked before anything is read. */
  decider: Check<string>;
  /** Rules that need the stored row (still pending, self-approval). Returns the refusal, or null. */
  allow: (row: T | null, deciderId: string) => string | null;
  /** The row as it should be stored once decided. */
  apply: (row: T, deciderId: string) => T;
  /** Whether the row read back from the cloud carries exactly this decision. */
  confirmed: (stored: T, sent: T) => boolean;
}

export async function decideInCloud<T extends QueueRow>(
  cloud: CloudQueue<T>,
  inFlight: Set<string>,
  req: DecisionRequest<T>,
): Promise<DecisionOutcome<T>> {
  if (!req.decider.ok) return { ok: false, code: "unauthorized", error: req.decider.error };
  if (inFlight.has(req.id)) return { ok: false, code: "busy", error: DECISION_MESSAGES.busy };
  inFlight.add(req.id);
  try {
    let rows: T[];
    try {
      rows = await cloud.read();
    } catch {
      return { ok: false, code: "offline", error: DECISION_MESSAGES.offline };
    }
    const row = rows.find((r) => r.id === req.id) ?? null;
    const refusal = req.allow(row, req.decider.value);
    if (refusal) return { ok: false, code: row && row.status === "pending" ? "refused" : "not_pending", error: refusal };

    const sent = req.apply(row as T, req.decider.value);
    let written: { conflicts?: string[] } | void;
    try {
      written = await cloud.write(sent);
    } catch {
      return { ok: false, code: "not_saved", error: DECISION_MESSAGES.not_saved };
    }
    if (written && Array.isArray(written.conflicts) && written.conflicts.includes(req.id)) {
      return { ok: false, code: "conflict", error: DECISION_MESSAGES.conflict };
    }

    let after: T[];
    try {
      after = await cloud.read();
    } catch {
      return { ok: false, code: "not_confirmed", error: DECISION_MESSAGES.not_confirmed };
    }
    const stored = after.find((r) => r.id === req.id);
    if (!stored || !req.confirmed(stored, sent)) return { ok: false, code: "not_confirmed", error: DECISION_MESSAGES.not_confirmed };
    return { ok: true, request: stored };
  } finally {
    inFlight.delete(req.id);
  }
}

/** The cloud holds this exact decision: same status, decider and decision time. */
export function sameDecision(stored: QueueRow, sent: QueueRow): boolean {
  return (
    stored.status === sent.status &&
    !!stored.decision &&
    !!sent.decision &&
    stored.decision.decidedByUserId === sent.decision.decidedByUserId &&
    stored.decision.decidedAt === sent.decision.decidedAt
  );
}

/** The cloud holds this exact request for information: same status and the same latest comment. */
export function sameLatestComment(stored: QueueRow, sent: QueueRow): boolean {
  const a = stored.comments?.[stored.comments.length - 1];
  const b = sent.comments?.[sent.comments.length - 1];
  return stored.status === sent.status && !!a && !!b && a.at === b.at && a.byUserId === b.byUserId && a.text === b.text;
}
