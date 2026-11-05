/**
 * auditChain.ts
 *
 * Tamper-evident hash chaining for the audit log.
 *
 * Each row carries the hash of the row before it, so altering or deleting any
 * historical row breaks every hash after it. This does not make the log
 * immutable — a local file can always be edited — but it makes edits
 * *detectable*, which is the property RA 10173 accountability actually needs:
 * an administrator cannot quietly remove evidence of their own access.
 *
 * Scope: the chain covers one workstation's local append-only sequence. A
 * single global chain across the shared cloud table is not well defined when
 * many lab machines append concurrently, so integrity is per-device by design.
 *
 * Kept free of Electron imports so it can be unit-tested directly.
 */

import { createHash } from "crypto";

export const GENESIS_HASH = "0".repeat(64);

/** Minimal shape required for chaining; the full AuditRow is a superset. */
export interface ChainableAuditRow {
  id: number;
  createdAt: number;
  eventType: string;
  eventDescription?: string;
  threatLevel?: string;
  actorUserId: string;
  actorRole: string;
  detail: string;
  approvalId?: string;
  approverUserId?: string;
  riskTier?: string;
  confidenceScore?: number;
  /** Machine that wrote the row (hostname@comlab). Absent on rows written before it existed. */
  workstationId?: string;
  prevHash?: string;
  rowHash?: string;
}

export interface AuditChainReport {
  ok: boolean;
  rowsChecked: number;
  /** Index of the first row whose hash does not verify, if any. */
  brokenAtIndex: number | null;
  brokenRowId: number | null;
  reason: string | null;
}

/** Canonical serialization — field order is fixed so hashes are reproducible. */
export function canonicalAuditPayload(row: ChainableAuditRow, prevHash: string): string {
  // workstationId joins the payload only when present, so rows written before
  // it existed keep the exact serialization (and hash) they were sealed with.
  const workstation = row.workstationId ? [row.workstationId] : [];
  return JSON.stringify([
    row.id,
    row.createdAt,
    row.eventType,
    row.eventDescription ?? "",
    row.threatLevel ?? "",
    row.actorUserId,
    row.actorRole,
    row.detail,
    row.approvalId ?? "",
    row.approverUserId ?? "",
    row.riskTier ?? "",
    row.confidenceScore ?? "",
    ...workstation,
    prevHash,
  ]);
}

export function computeRowHash(row: ChainableAuditRow, prevHash: string): string {
  return createHash("sha256").update(canonicalAuditPayload(row, prevHash)).digest("hex");
}

/** Seals a row against the current chain tail. Mutates and returns the row. */
export function sealRow<T extends ChainableAuditRow>(row: T, tail: ChainableAuditRow | undefined): T {
  row.prevHash = tail?.rowHash ?? GENESIS_HASH;
  row.rowHash = computeRowHash(row, row.prevHash);
  return row;
}

const HASH_RE = /^[0-9a-f]{64}$/;

const broken = (i: number, row: Partial<ChainableAuditRow> | null | undefined, reason: string): AuditChainReport => ({
  ok: false,
  rowsChecked: i,
  brokenAtIndex: i,
  brokenRowId: typeof row?.id === "number" ? row.id : null,
  reason,
});

/**
 * Recomputes every hash in sequence and reports the first divergence.
 *
 * Every row in this log is sealed when written: logs from before chaining are moved aside to
 * auditLogLegacy at upgrade, so a row without a valid hash is a break, never a place to start again.
 *
 * The local log is capped, so the oldest entries are eventually dropped and verification anchors on the
 * first retained row rather than requiring genesis. Trimming happens only past `retentionLimit`, so a
 * shorter log that does not begin at genesis lost its oldest rows some other way.
 *
 * What this cannot detect: the chain is unkeyed and has no anchor outside this file, so someone who can
 * edit the file can recompute every hash, or cut rows from the end, and it will still verify. Catching
 * that needs a keyed or externally anchored design.
 */
export function verifyAuditChain(rows: ChainableAuditRow[], opts: { retentionLimit?: number } = {}): AuditChainReport {
  let prev: string | null = null;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];

    if (!row || typeof row !== "object") {
      return broken(i, null, "this row is not a valid audit record");
    }
    if (typeof row.rowHash !== "string" || !HASH_RE.test(row.rowHash)) {
      return broken(i, row, "this row has no valid hash — its hash was removed or altered");
    }
    if (typeof row.prevHash !== "string" || !HASH_RE.test(row.prevHash)) {
      return broken(i, row, "this row has no valid link to the row before it — the link was removed or altered");
    }

    if (prev === null) {
      // Anchor: accept the first row's stated predecessor, then verify forward.
      const isGenesis = row.prevHash === GENESIS_HASH;
      if (!isGenesis && opts.retentionLimit !== undefined && rows.length < opts.retentionLimit) {
        return broken(i, row, "the oldest rows are missing, and the log is too short for retention to have removed them");
      }
      prev = row.prevHash;
    }

    if (row.prevHash !== prev) {
      return broken(i, row, "prevHash does not match the preceding row — a row was altered, removed, or reordered");
    }

    if (computeRowHash(row, prev) !== row.rowHash) {
      return broken(i, row, "row content does not match its recorded hash — this row was modified after it was written");
    }

    prev = row.rowHash;
  }

  return {
    ok: true,
    rowsChecked: rows.length,
    brokenAtIndex: null,
    brokenRowId: null,
    reason: null,
  };
}
