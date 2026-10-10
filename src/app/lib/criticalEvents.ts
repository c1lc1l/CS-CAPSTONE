/**
 * Which audit events count as "critical" on the admin dashboards.
 *
 * One definition, used by the command center and the lab monitor. It is an explicit list plus
 * the threat level the writer gave the row, rather than a substring match on the event name: a
 * match on "blocked" counted every exam copy-paste attempt as a security incident and missed
 * `browser_policy_enforcement`, which is a real policy hit.
 */

/** Events that are always worth an admin's attention. */
export const CRITICAL_EVENT_TYPES: ReadonlySet<string> = new Set([
  "url_blocked",
  "url_flagged",
  "browser_policy_enforcement",
  "usb_quarantined",
  "containment_requested",
  "force_signout_requested",
  "action_hard_failed",
  "threat_detected",
]);

/** Expected, high-volume events that never count, even if a writer marked them high. */
const NOISE_EVENT_TYPES: ReadonlySet<string> = new Set([
  "presence_heartbeat",
  "exam_clipboard_blocked",
  "login_failed",
  "feature_usage",
]);

export interface EventLike {
  eventType: string;
  threatLevel?: string;
}

export function isCriticalEvent(row: EventLike): boolean {
  if (NOISE_EVENT_TYPES.has(row.eventType)) return false;
  if (CRITICAL_EVENT_TYPES.has(row.eventType)) return true;
  if (row.eventType.includes("hard_failed")) return true;
  return row.threatLevel === "high" || row.threatLevel === "critical";
}
