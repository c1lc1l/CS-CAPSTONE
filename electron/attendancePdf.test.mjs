/**
 * The read-only attendance export: request checks, the printed HTML, the title stamp and verification.
 *
 *   node --no-warnings electron/attendancePdf.test.mjs
 */

import assert from "node:assert/strict";
import { findPdfExport, parsePdfRequest, pdfTitle, PDF_EXPORT_EVENT, readPdfStamp, reportHtml } from "./attendancePdf.ts";

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}

const header = ["professor", "course", "section", "subject", "date", "name", "status"];
const rows = [
  header,
  ["Prof. A", "CS101", "A", "Data", "2026-10-05", "Amy", "present"],
  ["Prof. A", "CS101", "A", "Data", "2026-10-12", "Amy", "late"],
  ["Prof. B", "IT200", "A", "<script>alert(1)</script>", "2026-10-05", "Peña & Co", "absent"],
];
const ID = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
const AT = Date.parse("2026-11-09T04:00:00.000Z");

test("a valid request passes and cells become text", () => {
  const r = parsePdfRequest({ rows: [header, header.map((_, i) => (i === 0 ? 7 : "x"))], groupBy: "class", filters: ["a"] });
  assert.equal(r.rows[1][0], "7");
  assert.equal(r.groupBy, "class");
});

test("malformed requests are refused", () => {
  for (const bad of [
    null,
    { rows: [header], groupBy: "class" }, // header only
    { rows: [header, ["short"]], groupBy: "class" }, // ragged
    { rows: [header, header], groupBy: "teacher" }, // unknown grouping
    { rows: "x", groupBy: "date" },
    { rows: [Array(21).fill("h"), Array(21).fill("c")], groupBy: "date" }, // too wide
  ]) {
    assert.throws(() => parsePdfRequest(bad), /invalid_request/);
  }
});

test("the printed HTML escapes every cell and carries the stamp in its title", () => {
  const html = reportHtml(parsePdfRequest({ rows, groupBy: "professor", filters: ["Dates: <all>"] }), { exportId: ID, exportedAt: AT, exportedBy: "admin.one@pcu.edu.ph" });
  assert.ok(!html.includes("<script>"), "no raw markup from the data");
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("Peña &amp; Co"));
  assert.ok(html.includes("Dates: &lt;all&gt;"));
  assert.ok(html.includes(`<title>${pdfTitle(ID, AT)}</title>`));
  assert.ok(html.includes("admin.one@pcu.edu.ph"));
});

test("a group heading row starts each professor, class or day", () => {
  const req = (groupBy) => parsePdfRequest({ rows, groupBy, filters: [] });
  const stamp = { exportId: ID, exportedAt: AT, exportedBy: "a" };
  const headings = (html) => [...html.matchAll(/<tr class="g"><td colspan="7">([^<]*)<\/td><\/tr>/g)].map((m) => m[1]);
  assert.deepEqual(headings(reportHtml(req("professor"), stamp)), ["Prof. A", "Prof. B"]);
  assert.deepEqual(headings(reportHtml(req("class"), stamp)), ["CS101 A — Data", "IT200 A — &lt;script&gt;alert(1)&lt;/script&gt;"]);
  assert.deepEqual(headings(reportHtml(req("date"), stamp)), ["2026-10-05", "2026-10-12", "2026-10-05"]);
});

// What Chromium writes at the top of a printed PDF (checked against a real printToPDF).
const pdfOf = (title, body = "stream...") => Buffer.from(`%PDF-1.4\n%\n1 0 obj\n<</Title (${title})\n/Creator (Chromium)\n/Producer (Skia/PDF m152)>>\nendobj\n${body}`, "latin1");

test("the stamp is read back from the PDF title", () => {
  assert.deepEqual(readPdfStamp(new Uint8Array(pdfOf(pdfTitle(ID, AT)))), { exportId: ID, exportedAt: AT });
});

test("a PDF this app did not make has no stamp", () => {
  assert.equal(readPdfStamp(new Uint8Array(pdfOf("Quarterly report"))), null);
  assert.equal(readPdfStamp(new Uint8Array(Buffer.from("not a pdf"))), null);
});

test("verification needs an admin export row with this exact ID and hash", () => {
  const row = (over) => ({ eventType: PDF_EXPORT_EVENT, actorRole: "admin", actorUserId: "admin.one@pcu.edu.ph", createdAt: AT, detail: JSON.stringify({ exportId: ID, sha256: "abc", rows: 3 }), ...over });
  assert.equal(findPdfExport([row()], ID, "abc")?.actorUserId, "admin.one@pcu.edu.ph");
  assert.equal(findPdfExport([row()], ID, "abd"), null, "a changed file has another hash");
  assert.equal(findPdfExport([row()], "other-id", "abc"), null);
  assert.equal(findPdfExport([row({ actorRole: "student" })], ID, "abc"), null, "only an administrator's row counts");
  assert.equal(findPdfExport([row({ eventType: "assistant_query" })], ID, "abc"), null);
  assert.equal(findPdfExport([row({ detail: "not json" })], ID, "abc"), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
