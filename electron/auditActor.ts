/**
 * Which audit rows a person may write from the renderer, and as whom.
 *
 * The same rule as the audit Lambda's `_may_write_audit_row` (aws/lambda/runa_audit_handler.py),
 * applied on the PC as well, so the local hash-chained log cannot hold rows the cloud would refuse.
 * Before this, a script in a student's renderer could put rows into the local chain in the name of
 * an administrator or another student. An administrator may write any row; anyone else only rows
 * about themselves (or the machine, or the assistant), in their own role; a PC with nobody signed in
 * only machine rows.
 *
 * Pure, so it is tested without Electron, against the Lambda's own function (auditActor.test.mjs).
 */

export interface AuditActorClaim {
  actorUserId?: string;
  actorRole?: string;
}

export interface AuditWriter {
  userId: string;
  role: string;
}

export function mayWriteAuditRow(row: AuditActorClaim, session: AuditWriter | null | undefined): boolean {
  const role = String(row.actorRole || "system");
  const actor = String(row.actorUserId || "unknown").trim().toLowerCase();
  if (!session) return role === "system";
  if (session.role === "admin") return true;
  const me = String(session.userId).trim().toLowerCase();
  return [session.role, "system", "agent"].includes(role) && [me, "system", "unknown", "agent"].includes(actor);
}
