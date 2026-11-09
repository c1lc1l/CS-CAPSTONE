/**
 * The read-only attendance export: the HTML the main process prints to PDF, the stamp it writes into the
 * PDF's title, and the audit-log lookup that verifies a copy. A PDF is verified when an administrator's
 * export row in the audit log holds the SHA-256 of exactly these bytes, so any change to the file fails.
 */

export const PDF_EXPORT_EVENT = "attendance_export_pdf";
const GROUPS = ["professor", "class", "date"] as const;
export type PdfGroupBy = (typeof GROUPS)[number];

export interface PdfReportRequest {
  filters: string[];
  groupBy: PdfGroupBy;
  /** The export's CSV rows, header first. */
  rows: string[][];
}

const MAX_ROWS = 20_000;
const MAX_COLS = 20;
const MAX_CELL = 1_000;

/** The window's request, checked: it is printed as is, so sizes are bounded and every cell is text. */
export function parsePdfRequest(x: unknown): PdfReportRequest {
  const r = (x ?? {}) as Partial<Record<keyof PdfReportRequest, unknown>>;
  if (!Array.isArray(r.rows) || r.rows.length < 2 || r.rows.length > MAX_ROWS + 1) throw new Error("invalid_request");
  const width = Array.isArray(r.rows[0]) ? r.rows[0].length : 0;
  if (width < 1 || width > MAX_COLS) throw new Error("invalid_request");
  const rows = r.rows.map((row) => {
    if (!Array.isArray(row) || row.length !== width) throw new Error("invalid_request");
    return row.map((c) => String(c ?? "").slice(0, MAX_CELL));
  });
  if (!GROUPS.includes(r.groupBy as PdfGroupBy)) throw new Error("invalid_request");
  const filters = Array.isArray(r.filters) ? r.filters.slice(0, 12).map((f) => String(f).slice(0, 300)) : [];
  return { rows, filters, groupBy: r.groupBy as PdfGroupBy };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** The PDF title: what verification reads back to find the export's audit row. */
export function pdfTitle(exportId: string, exportedAt: number): string {
  return `RUNA attendance export ${exportId} ${new Date(exportedAt).toISOString()}`;
}

/** The export ID and time from a PDF's title, or null for a file this app did not make. */
export function readPdfStamp(pdf: Uint8Array): { exportId: string; exportedAt: number } | null {
  const head = Buffer.from(pdf.buffer, pdf.byteOffset, Math.min(pdf.byteLength, 64 * 1024)).toString("latin1");
  const m = /\/Title \(RUNA attendance export ([0-9a-f-]{36}) (\d{4}-\d\d-\d\dT[\d:.]+Z)\)/.exec(head);
  if (!m) return null;
  const exportedAt = Date.parse(m[2]);
  return Number.isNaN(exportedAt) ? null : { exportId: m[1], exportedAt };
}

const NO_WRAP = new Set(["course", "section", "date", "make_up", "student_no", "email", "status", "time_in", "time_out", "present", "late", "excused", "absent", "left_early", "walk_ins", "roster"]);

/** The text of one group's heading row, so the printed table reads by professor, class or day. */
function groupKey(header: string[], row: string[], groupBy: PdfGroupBy): string {
  const at = (name: string) => row[header.indexOf(name)] ?? "";
  if (groupBy === "professor") return at("professor");
  if (groupBy === "class") return `${at("course")} ${at("section")} — ${at("subject")}`.trim();
  return at("date");
}

export function reportHtml(req: PdfReportRequest, stamp: { exportId: string; exportedAt: number; exportedBy: string }): string {
  const [header, ...body] = req.rows;
  // Short fixed-format cells stay on one line, so the free-text columns take the wrapping.
  const short = header.map((h) => NO_WRAP.has(h));
  const when =new Date(stamp.exportedAt).toLocaleString("en-GB", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });
  const lines: string[] = [];
  let last: string | null = null;
  for (const row of body) {
    const key = groupKey(header, row, req.groupBy);
    if (key !== last) lines.push(`<tr class="g"><td colspan="${header.length}">${esc(key || "—")}</td></tr>`);
    last = key;
    lines.push(`<tr>${row.map((c, i) => `<td${short[i] ? ' class="n"' : ""}>${esc(c)}</td>`).join("")}</tr>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(pdfTitle(stamp.exportId, stamp.exportedAt))}</title><style>
body{font-family:Arial,Helvetica,sans-serif;font-size:8pt;color:#111;margin:0}
h1{font-size:13pt;margin:0 0 4px}
.meta{margin:0 0 8px;color:#333;line-height:1.45}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #bbb;padding:2px 4px;text-align:left;vertical-align:top;overflow-wrap:break-word}
td.n{white-space:nowrap}
th{background:#e8e8e8;text-transform:capitalize}
thead{display:table-header-group}
tr{page-break-inside:avoid}
tr.g td{background:#f3f3f3;font-weight:bold;padding-top:4px}
</style></head><body>
<h1>Attendance export</h1>
<div class="meta">Exported ${esc(when)} (Manila) by ${esc(stamp.exportedBy)}. ${body.length} row${body.length === 1 ? "" : "s"}.<br>
${req.filters.map(esc).join("<br>")}<br>
Export ID ${esc(stamp.exportId)}. Read-only copy: to check it has not been changed, use RUNA → Classes → Export attendance → Verify a PDF.</div>
<table><thead><tr>${header.map((h) => `<th>${esc(h.replace(/_/g, " "))}</th>`).join("")}</tr></thead><tbody>
${lines.join("\n")}
</tbody></table></body></html>`;
}

/** Page numbers and the export ID on every page. */
export function footerHtml(exportId: string): string {
  return `<div style="font-size:7px;width:100%;padding:0 10mm;color:#555;display:flex;justify-content:space-between"><span>RUNA attendance export ${esc(exportId)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
}

interface AuditLike {
  eventType: string;
  actorRole: string;
  actorUserId: string;
  createdAt: number;
  detail?: string;
}

/** The administrator's export row for this exact file, if the log has one. */
export function findPdfExport(rows: AuditLike[], exportId: string, sha256: string): AuditLike | null {
  for (const r of rows) {
    if (r.eventType !== PDF_EXPORT_EVENT || r.actorRole !== "admin") continue;
    try {
      const d = JSON.parse(r.detail ?? "{}");
      if (d.exportId === exportId && d.sha256 === sha256) return r;
    } catch {
      /* not an export row */
    }
  }
  return null;
}
