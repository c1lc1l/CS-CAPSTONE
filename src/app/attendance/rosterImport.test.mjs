/**
 *   node src/app/attendance/rosterImport.test.mjs
 */

import assert from "node:assert/strict";
import { parseCsv } from "../lib/csv.ts";
import { parseRosterCsv } from "./rosterImport.ts";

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

console.log("csv + rosterImport");

test("parseCsv handles quotes, embedded commas, escaped quotes, CRLF", () => {
  const rows = parseCsv('a,b\r\n"x, y","he said ""hi"""\r\n');
  assert.deepEqual(rows, [["a", "b"], ["x, y", 'he said "hi"']]);
});

test("parseCsv keeps newlines inside quoted cells and skips blank lines", () => {
  const rows = parseCsv('a,b\n\n"l1\nl2",z\n');
  assert.deepEqual(rows, [["a", "b"], ["l1\nl2", "z"]]);
});

test("parseCsv strips BOM and handles a missing trailing newline", () => {
  assert.deepEqual(parseCsv("\uFEFFa,b\n1,2"), [["a", "b"], ["1", "2"]]);
});

test("roster import reads standard headers", () => {
  const r = parseRosterCsv("student_email,student_no,full_name\nA@X.ph,2021001,\"Cruz, Lian\"\nb@x.ph,2021002,Torres\n");
  assert.equal(r.fatal, null);
  assert.deepEqual(r.valid, [
    { studentEmail: "a@x.ph", studentNo: "2021001", fullName: "Cruz, Lian" },
    { studentEmail: "b@x.ph", studentNo: "2021002", fullName: "Torres" },
  ]);
});

test("roster import accepts header aliases and an email-only file", () => {
  const r = parseRosterCsv("Email\na@x.ph\n");
  assert.equal(r.fatal, null);
  assert.equal(r.valid[0].studentNo, "");
});

test("roster import reports invalid and duplicate emails but keeps the rest", () => {
  const r = parseRosterCsv("email,name\na@x.ph,A\nnot-an-email,B\nA@X.PH,A again\nc@x.ph,C\n");
  assert.equal(r.valid.length, 2);
  assert.equal(r.issues.length, 2);
  assert.match(r.issues[0], /Line 3/);
  assert.match(r.issues[1], /Line 4.*duplicate/);
});

test("roster import is fatal without an email column", () => {
  const r = parseRosterCsv("name,id\nA,1\n");
  assert.ok(r.fatal);
});

test("roster import is fatal for empty or all-invalid files", () => {
  assert.ok(parseRosterCsv("").fatal);
  assert.ok(parseRosterCsv("email\nnope\n").fatal);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
