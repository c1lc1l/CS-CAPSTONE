/**
 * policyMapping.ts
 *
 * Traces each monitored behavior to the policy it enforces and the industry
 * standards that justify it, so any flag in the UI can answer "what policy is
 * this based on?".
 *
 * `pcuPolicyStatus` is deliberately honest:
 *   - "confirmed"          the institution has this written rule
 *   - "proposed-baseline"  Runa proposes this rule; the institution has not
 *                          confirmed or adopted it yet
 * Change an entry to "confirmed" only once the department has adopted the rule
 * in writing. Every entry starts as a proposed baseline: the adviser described
 * the logbook, PCU-account sign-in and SHS/college account separation as
 * existing rules, but none is documented yet (ask IT for the written policy).
 *
 * Kept free of imports so node can load it directly in policyMapping.test.mjs.
 * The feature names must match FEATURE_NAMES in ml/behavioral/features.py; the
 * test reads that file and fails if the two drift apart.
 */

export type BehaviorId =
  | "usb_insertion"
  | "unattended_session"
  | "risky_url"
  | "credential_sharing"
  | "off_hours_access"
  | "exam_clipboard";

export type PcuPolicyStatus = "confirmed" | "proposed-baseline";

export interface StandardRef {
  framework: string;
  control: string;
  title: string;
}

export interface PolicyBasis {
  id: BehaviorId;
  /** Short name shown in the UI. */
  label: string;
  /** ml/behavioral/simulate.py archetype this behavior is modeled by, if any. */
  archetype: string | null;
  pcuPolicy: string;
  pcuPolicyStatus: PcuPolicyStatus;
  standards: StandardRef[];
  /** One sentence on why the behavior matters, for tooltips. */
  rationale: string;
}

export const POLICY_BASIS: Readonly<Record<BehaviorId, PolicyBasis>> = {
  usb_insertion: {
    id: "usb_insertion",
    label: "USB / removable media",
    archetype: "usb_heavy",
    pcuPolicy: "Removable media in the lab must be scanned before use.",
    pcuPolicyStatus: "proposed-baseline",
    standards: [
      { framework: "ISO/IEC 27001:2022", control: "A.7.10", title: "Storage media" },
      { framework: "CIS Controls v8", control: "10.3", title: "Disable autorun and autoplay for removable media" },
    ],
    rationale: "Removable media is a common route for malware onto shared lab machines.",
  },
  unattended_session: {
    id: "unattended_session",
    label: "Unattended session",
    archetype: "unattended_idle",
    pcuPolicy: "Log out or lock the PC when leaving it.",
    pcuPolicyStatus: "proposed-baseline",
    standards: [
      { framework: "ISO/IEC 27001:2022", control: "A.8.1", title: "User endpoint devices" },
      { framework: "ISO/IEC 27001:2022", control: "A.7.7", title: "Clear desk and clear screen" },
      { framework: "CIS Controls v8", control: "4.3", title: "Configure automatic session locking" },
    ],
    rationale: "A signed-in PC left alone can be used by someone else under the student's account.",
  },
  risky_url: {
    id: "risky_url",
    label: "Blocked or risky websites",
    archetype: "policy_probing",
    pcuPolicy: "Acceptable-use rule: lab PCs may not visit sites on the institution's blocklist.",
    pcuPolicyStatus: "proposed-baseline",
    standards: [
      { framework: "ISO/IEC 27001:2022", control: "A.8.23", title: "Web filtering" },
      { framework: "CIS Controls v8", control: "9.3", title: "Maintain and enforce network-based URL filters" },
    ],
    rationale: "Repeated attempts at blocked sites suggest probing of the lab's web policy.",
  },
  credential_sharing: {
    id: "credential_sharing",
    label: "Shared credentials",
    archetype: "credential_sharing",
    pcuPolicy: "Sign in with your own PCU account; accounts are personal and not to be shared.",
    pcuPolicyStatus: "proposed-baseline",
    standards: [
      { framework: "ISO/IEC 27001:2022", control: "A.5.17", title: "Authentication information" },
      { framework: "CIS Controls v8", control: "5.2", title: "Use unique passwords" },
    ],
    rationale: "One account active on several workstations suggests the credentials are being shared.",
  },
  off_hours_access: {
    id: "off_hours_access",
    label: "Off-hours lab use",
    archetype: "off_hours",
    pcuPolicy: "Lab access follows the class schedule and the logbook (email recorded); No ID, No Entry.",
    pcuPolicyStatus: "proposed-baseline",
    standards: [
      { framework: "ISO/IEC 27001:2022", control: "A.7.2", title: "Physical entry" },
      { framework: "ISO/IEC 27001:2022", control: "A.8.15", title: "Logging" },
      { framework: "CIS Controls v8", control: "8.2", title: "Collect audit logs" },
    ],
    rationale: "Sessions outside scheduled hours do not match the attendance and logbook record.",
  },
  exam_clipboard: {
    id: "exam_clipboard",
    label: "Exam copy-paste",
    archetype: null,
    pcuPolicy: "No copying or pasting during an examination.",
    pcuPolicyStatus: "proposed-baseline",
    standards: [
      { framework: "ISO/IEC 27001:2022", control: "A.5.10", title: "Acceptable use of information and other associated assets" },
    ],
    rationale: "Exam mode clears the clipboard so answers and materials cannot be pasted in.",
  },
};

export const BEHAVIOR_IDS = Object.keys(POLICY_BASIS) as BehaviorId[];

/**
 * Model feature -> the behavior it evidences. Features absent here are
 * context rather than evidence of one policy (e.g. is_guest_account is a
 * deliberate no-signal control) and map to null.
 */
export const FEATURE_BEHAVIOR: Readonly<Record<string, BehaviorId | null>> = {
  session_duration_min: "unattended_session",
  heartbeat_count: "unattended_session",
  heartbeat_gap_mean_min: "unattended_session",
  heartbeat_gap_max_min: "unattended_session",
  actions_per_active_min: "unattended_session",
  start_hour: "off_hours_access",
  day_of_week: "off_hours_access",
  distinct_domains: "risky_url",
  blocked_url_count: "risky_url",
  blocked_url_rate_hr: "risky_url",
  usb_insert_count: "usb_insertion",
  distinct_workstations: "credential_sharing",
  app_launch_count: null,
  chat_request_count: null,
  tool_invoke_count: null,
  file_op_count: null,
  is_guest_account: null,
};

/** Audit event type -> behavior, for tagging feed rows. */
export function behaviorForEvent(eventType: string): BehaviorId | null {
  const e = eventType.toLowerCase();
  if (e.startsWith("exam_clipboard")) return "exam_clipboard";
  if (e.includes("url_blocked") || e === "browser_policy_enforcement" || e === "enforce_blocklist") return "risky_url";
  if (e.includes("usb")) return "usb_insertion";
  if (e.startsWith("attendance") || e === "guest_access_login") return "off_hours_access";
  return null;
}

/** The behavior behind a model flag: the most important mapped feature, or null if none map. */
export function behaviorForFeatures(topFeatures: ReadonlyArray<{ feature: string; importance: number }>): BehaviorId | null {
  const ranked = [...topFeatures].sort((a, b) => b.importance - a.importance);
  for (const f of ranked) {
    const b = FEATURE_BEHAVIOR[f.feature];
    if (b) return b;
  }
  return null;
}

/** One-line summary for tooltips: "Policy basis: <policy> (ISO/IEC 27001:2022 A.7.10; CIS Controls v8 10.3)". */
export function describePolicyBasis(id: BehaviorId, status?: PcuPolicyStatus): string {
  const p = POLICY_BASIS[id];
  const refs = p.standards.map((s) => `${s.framework} ${s.control}`).join("; ");
  // The built-in status is always the proposed baseline; the institution's recorded adoption overrides it.
  const effective = status ?? p.pcuPolicyStatus;
  const note = effective === "confirmed" ? "" : " — proposed baseline, pending institutional adoption";
  return `Policy basis: ${p.pcuPolicy} (${refs})${note}`;
}
