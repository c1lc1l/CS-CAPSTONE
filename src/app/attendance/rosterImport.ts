import { parseCsv } from "../lib/csv.ts";

export interface RosterCandidate {
  studentEmail: string;
  studentNo: string;
  fullName: string;
}

export interface RosterImportResult {
  valid: RosterCandidate[];
  /** Human-readable problems, one per skipped row (1-based line numbers incl. header). */
  issues: string[];
  /** Set when the file cannot be used at all (e.g. no email column). */
  fatal: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const HEADER_ALIASES: Record<keyof RosterCandidate, string[]> = {
  studentEmail: ["student_email", "email", "studentemail", "e-mail"],
  studentNo: ["student_no", "student_number", "studentno", "id", "student_id"],
  fullName: ["full_name", "name", "fullname", "student_name"],
};

function norm(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, "_");
}

function colIndex(headers: string[], field: keyof RosterCandidate): number {
  return headers.findIndex((h) => HEADER_ALIASES[field].includes(h));
}

/**
 * Turn registrar CSV text into roster rows. Requires an email column;
 * student number and name are optional. Invalid and duplicate emails are
 * skipped and reported rather than failing the whole import.
 */
export function parseRosterCsv(text: string): RosterImportResult {
  const rows = parseCsv(text);
  if (rows.length === 0) return { valid: [], issues: [], fatal: "The file is empty." };

  const headers = rows[0].map(norm);
  const emailCol = colIndex(headers, "studentEmail");
  if (emailCol === -1) {
    return {
      valid: [],
      issues: [],
      fatal: 'No email column found. Expected a header named "student_email" or "email".',
    };
  }
  const noCol = colIndex(headers, "studentNo");
  const nameCol = colIndex(headers, "fullName");

  const valid: RosterCandidate[] = [];
  const issues: string[] = [];
  const seen = new Set<string>();

  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const email = (r[emailCol] ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      issues.push(`Line ${line}: invalid email "${r[emailCol] ?? ""}" — skipped.`);
      return;
    }
    if (seen.has(email)) {
      issues.push(`Line ${line}: duplicate email ${email} — skipped.`);
      return;
    }
    seen.add(email);
    valid.push({
      studentEmail: email,
      studentNo: noCol >= 0 ? (r[noCol] ?? "").trim() : "",
      fullName: nameCol >= 0 ? (r[nameCol] ?? "").trim() : "",
    });
  });

  if (valid.length === 0) {
    return { valid, issues, fatal: "No valid student rows found." };
  }
  if (valid.length > 500) {
    return { valid: [], issues, fatal: "Roster is larger than the 500-row limit." };
  }
  return { valid, issues, fatal: null };
}
