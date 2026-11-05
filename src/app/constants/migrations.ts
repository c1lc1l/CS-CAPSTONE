/**
 * The database migrations, in the order they must be applied, for the admin SETUP tab.
 * Kept free of imports so node can load it in migrations.test.mjs, which checks this
 * list against aws/supabase/migrations/*.sql so the two cannot drift.
 */

export interface MigrationInfo {
  number: number;
  file: string;
  /** What breaks in the app when it is missing. */
  purpose: string;
}

export const MIGRATIONS: ReadonlyArray<MigrationInfo> = [
  { number: 1, file: "001_baseline.sql", purpose: "Audit log, approvals queue and blocklist tables" },
  { number: 2, file: "002_audit_envelope_columns.sql", purpose: "Event description and threat level on audit rows" },
  { number: 3, file: "003_runa_knowledge_chunks.sql", purpose: "Assistant knowledge base" },
  { number: 4, file: "004_lab_attendance_sessions.sql", purpose: "Check-in and check-out records" },
  { number: 5, file: "005_classes_roster.sql", purpose: "Classes, rosters and class-linked attendance" },
  { number: 6, file: "006_exam_mode_workstation.sql", purpose: "Exam mode and the workstation id on audit rows" },
  { number: 7, file: "007_stations.sql", purpose: "Admin-assigned PC designation" },
  { number: 8, file: "008_policy_adoption.sql", purpose: "Recording which policies the institution has adopted" },
  { number: 9, file: "009_identity_and_flows.sql", purpose: "Accounts and roles, per-person consent, visitor codes, attendance corrections, class calendar, remote PC settings" },
  { number: 10, file: "010_security_rls.sql", purpose: "Locks every table so only the Lambdas can reach it" },
  { number: 11, file: "011_class_codes.sql", purpose: "Per-class sign-in codes and failed sign-in tracking" },
  { number: 12, file: "012_attendance_idempotency_station_truth.sql", purpose: "Retry-safe attendance and audit writes; station rows that show only what a PC reported" },
];

export const BUNDLE_FILE = "aws/supabase/ALL_MIGRATIONS.sql";

export interface SchemaCheckLike {
  migration: number;
  table: string;
  ok: boolean | null;
  detail: string;
}

export interface MigrationStatus extends MigrationInfo {
  state: "ok" | "missing" | "unchecked";
  problems: string[];
}

/**
 * Folds the per-table probes into one status per migration. A migration is "missing" if any
 * of its probes failed, "unchecked" if it has only probes that cannot run remotely, else "ok".
 */
export function summarizeMigrations(checks: ReadonlyArray<SchemaCheckLike>): MigrationStatus[] {
  return MIGRATIONS.map((m) => {
    const mine = checks.filter((c) => c.migration === m.number);
    const failed = mine.filter((c) => c.ok === false);
    if (failed.length > 0) {
      return { ...m, state: "missing", problems: failed.map((c) => `${c.table}: ${c.detail}`) };
    }
    const verifiable = mine.filter((c) => c.ok === true);
    if (verifiable.length === 0) {
      return { ...m, state: "unchecked", problems: mine.map((c) => c.detail).filter(Boolean) };
    }
    return { ...m, state: "ok", problems: [] };
  });
}

/** Numbers of migrations that definitely need applying. */
export function missingMigrations(checks: ReadonlyArray<SchemaCheckLike>): number[] {
  return summarizeMigrations(checks)
    .filter((m) => m.state === "missing")
    .map((m) => m.number);
}
