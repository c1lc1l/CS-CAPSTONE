/**
 * fieldData.ts
 *
 * Turns real audit + attendance rows into one record per lab session, for the
 * Chapter 4 field evaluation. Each record carries the exact feature vector the
 * behavioural model sees, the model's verdict, the policy the flagged behavior
 * maps to, and an empty ground_truth column for a human to fill in after
 * reviewing the session. That column is what turns this into real precision
 * and recall instead of separability on the synthetic reference dataset.
 *
 * Privacy: students are pseudonymised with a salted SHA-256 whose salt is
 * generated per export and never written out. That is pseudonymisation, not
 * anonymisation: whoever holds the original rows can still re-identify.
 *
 * Imports use explicit .ts extensions so node can run the tests directly.
 */

import { buildSessionRecord, type SessionRecord } from "../agentic/sessionFeatures.ts";
import {
  POLICY_BASIS,
  behaviorForFeatures,
  type BehaviorId,
} from "../constants/policyMapping.ts";

export interface FieldAuditRow {
  createdAt: number;
  eventType: string;
  actorUserId: string;
  actorRole?: string;
  detail?: string;
  workstationId?: string;
}

export interface FieldAttendanceRow {
  studentEmail: string;
  comlabId: string;
  workstationLabel: string;
  classId?: number | null;
  /** epoch ms */
  timeIn: number;
  timeOut: number | null;
}

export interface FieldScore {
  probability: number;
  band: "benign" | "suspicious" | "malicious";
  topFeatures: Array<{ feature: string; importance: number; value: unknown }>;
}

export interface FieldSession {
  userId: string;
  startedAt: number;
  endedAt: number;
  /** True when the session's login row is outside the audit window. */
  partial: boolean;
  record: SessionRecord;
  comlabId: string;
  workstation: string;
  classId: number | null;
  /**
   * Longest stretch without keyboard or mouse input seen in a heartbeat, in minutes; null when no
   * heartbeat reported it. Shown to the reviewer as evidence for ground_truth. The model does not
   * use it: there is no real data yet to train or validate an idle feature on.
   */
  maxIdleMin: number | null;
}

const SESSION_START_EVENTS = new Set(["login", "guest_access_login"]);
/** A session needs at least this many rows to be worth reviewing. */
const MIN_ROWS = 2;
/** A check-in can precede the first audit row of its session by a little. */
const CHECKIN_SLACK_MS = 10 * 60_000;

function maxIdleMinutes(rows: FieldAuditRow[]): number | null {
  let max: number | null = null;
  for (const r of rows) {
    if (r.eventType !== "presence_heartbeat" || !r.detail) continue;
    try {
      const idle = (JSON.parse(r.detail) as { idleSec?: unknown }).idleSec;
      if (typeof idle === "number" && Number.isFinite(idle) && idle >= 0) max = Math.max(max ?? 0, idle / 60);
    } catch {
      /* not JSON: no idle reading */
    }
  }
  return max;
}

/** Splits each student's audit rows into sessions at login events. */
export function buildFieldSessions(audit: FieldAuditRow[], attendance: FieldAttendanceRow[]): FieldSession[] {
  const byUser = new Map<string, FieldAuditRow[]>();
  for (const r of audit) {
    if (r.actorRole !== "student" || typeof r.createdAt !== "number" || !r.actorUserId) continue;
    const list = byUser.get(r.actorUserId) ?? [];
    list.push(r);
    byUser.set(r.actorUserId, list);
  }

  const out: FieldSession[] = [];
  for (const [userId, rows] of byUser) {
    rows.sort((a, b) => a.createdAt - b.createdAt);

    const chunks: FieldAuditRow[][] = [];
    let current: FieldAuditRow[] = [];
    for (const r of rows) {
      if (SESSION_START_EVENTS.has(r.eventType) && current.length > 0) {
        chunks.push(current);
        current = [];
      }
      current.push(r);
    }
    if (current.length > 0) chunks.push(current);

    for (const chunk of chunks) {
      if (chunk.length < MIN_ROWS) continue;
      const startedAt = chunk[0].createdAt;
      const endedAt = chunk[chunk.length - 1].createdAt;
      const record = buildSessionRecord(chunk, userId, endedAt);
      if (!record) continue;

      const checkIn = attendance
        .filter(
          (a) =>
            a.studentEmail.toLowerCase() === userId.toLowerCase() &&
            a.timeIn >= startedAt - CHECKIN_SLACK_MS &&
            a.timeIn <= endedAt,
        )
        .sort((a, b) => a.timeIn - b.timeIn)[0];

      out.push({
        userId,
        startedAt,
        endedAt,
        partial: !SESSION_START_EVENTS.has(chunk[0].eventType),
        record,
        comlabId: checkIn?.comlabId ?? "",
        workstation: checkIn?.workstationLabel ?? "",
        classId: checkIn?.classId ?? null,
        maxIdleMin: maxIdleMinutes(chunk),
      });
    }
  }
  return out.sort((a, b) => a.startedAt - b.startedAt);
}

export function newExportSalt(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function pseudonym(salt: string, value: string, prefix: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}|${value.toLowerCase()}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}-${hex.slice(0, 10)}`;
}

const FEATURE_COLUMNS: Array<keyof SessionRecord> = [
  "session_duration_min",
  "heartbeat_count",
  "heartbeat_gap_mean_min",
  "heartbeat_gap_max_min",
  "start_hour",
  "day_of_week",
  "distinct_domains",
  "blocked_url_count",
  "usb_insert_count",
  "app_launch_count",
  "chat_request_count",
  "tool_invoke_count",
  "file_op_count",
  "distinct_workstations",
  "is_guest_account",
];

export const FIELD_CSV_HEADERS = [
  "session_ref",
  "student_ref",
  "student_email",
  "started_at",
  "ended_at",
  "partial_session",
  "comlab",
  "workstation",
  "class_id",
  "max_idle_min",
  ...FEATURE_COLUMNS,
  "model_probability",
  "model_band",
  "top_features",
  "behavior",
  "policy_basis",
  "ground_truth",
  "reviewer_notes",
];

function round(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

export interface FieldCsvOptions {
  includeEmail: boolean;
  salt: string;
}

/**
 * CSV cells (header row first) for the sessions. `scores` is keyed by
 * `${userId}|${startedAt}`; unscored sessions leave the model columns blank.
 */
export async function fieldSessionsToRows(
  sessions: FieldSession[],
  scores: Map<string, FieldScore>,
  opts: FieldCsvOptions,
): Promise<string[][]> {
  const rows: string[][] = [FIELD_CSV_HEADERS];
  for (const s of sessions) {
    const score = scores.get(`${s.userId}|${s.startedAt}`);
    const behavior: BehaviorId | null =
      score && score.band !== "benign" ? behaviorForFeatures(score.topFeatures) : null;
    rows.push([
      await pseudonym(opts.salt, `${s.userId}|${s.startedAt}`, "S"),
      await pseudonym(opts.salt, s.userId, "U"),
      opts.includeEmail ? s.userId : "",
      new Date(s.startedAt).toISOString(),
      new Date(s.endedAt).toISOString(),
      s.partial ? "yes" : "no",
      s.comlabId,
      s.workstation,
      s.classId === null ? "" : String(s.classId),
      s.maxIdleMin === null ? "" : round(s.maxIdleMin),
      ...FEATURE_COLUMNS.map((k) => {
        const v = s.record[k];
        return typeof v === "boolean" ? (v ? "1" : "0") : round(v as number);
      }),
      score ? round(score.probability) : "",
      score ? score.band : "",
      score ? score.topFeatures.map((f) => f.feature).join("|") : "",
      behavior ?? "",
      behavior ? POLICY_BASIS[behavior].standards.map((x) => `${x.framework} ${x.control}`).join("; ") : "",
      "",
      "",
    ]);
  }
  return rows;
}
