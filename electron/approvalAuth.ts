/**
 * Who may propose, approve, reject or comment on an approval request, and in whose name.
 *
 * The renderer only names the request. The person acting is always the one signed in on this PC,
 * read from the stored session. Before this guard the renderer supplied those identities itself, so
 * any script in the renderer could approve a queued action: the cloud ignored the decision, but this
 * PC had already executed the action and logged it as an administrator's.
 *
 * Pure, so the rules are tested without Electron (electron/approvalAuth.test.mjs).
 */

export interface SignedInPerson {
  userId: string;
  role: string;
}

export interface QueuedRequest {
  status: string;
  requesterId: string;
  requesterRole: string;
}

export type Check<T> = { ok: true; value: T } | { ok: false; error: string };

export const NOT_SIGNED_IN = "Sign in to Runa first.";
export const ADMIN_ONLY = "Only an administrator can review approval requests.";
export const NOT_PENDING = "Approval request not found or not pending";
export const SELF_APPROVAL = "Approver must be different from requester for HITL integrity.";

const PROPOSER_ROLES: ReadonlySet<string> = new Set(["student", "professor", "admin"]);

function signedIn(session: SignedInPerson | null | undefined): session is SignedInPerson {
  return !!session && typeof session.userId === "string" && session.userId.trim() !== "";
}

/** The requester of a new proposal is whoever is signed in, whatever the renderer claims. */
export function proposerOf(session: SignedInPerson | null | undefined): Check<SignedInPerson> {
  if (!signedIn(session) || !PROPOSER_ROLES.has(session.role)) return { ok: false, error: NOT_SIGNED_IN };
  return { ok: true, value: { userId: session.userId, role: session.role } };
}

/** Rejecting a request or asking for more information: only a signed-in administrator. */
export function reviewerOf(session: SignedInPerson | null | undefined): Check<string> {
  if (!signedIn(session)) return { ok: false, error: NOT_SIGNED_IN };
  if (session.role !== "admin") return { ok: false, error: ADMIN_ONLY };
  return { ok: true, value: session.userId };
}

/**
 * Approving: a signed-in administrator, on a request that is still pending. A request raised by a
 * student or professor must be approved by someone else; an administrator's own request may be
 * approved by that administrator (unchanged from before).
 */
export function approverOf(
  session: SignedInPerson | null | undefined,
  request: QueuedRequest | null | undefined,
): Check<string> {
  const who = reviewerOf(session);
  if (!who.ok) return who;
  if (!request || request.status !== "pending") return { ok: false, error: NOT_PENDING };
  const self = request.requesterId.trim().toLowerCase() === who.value.trim().toLowerCase();
  if (self && request.requesterRole !== "admin") return { ok: false, error: SELF_APPROVAL };
  return who;
}
