/**
 * CSV escaping, including the guard against cells Excel would run as formulas.
 *
 *   node --no-warnings src/app/lib/csv.test.mjs
 */

import assert from "node:assert/strict";
import { buildCsv, escapeCsvCell, parseCsv } from "./csv.ts";

assert.equal(escapeCsvCell("=HYPERLINK(\"http://x\")"), `"'=HYPERLINK(""http://x"")"`);
assert.equal(escapeCsvCell("+1+cmd"), "'+1+cmd");
assert.equal(escapeCsvCell("-2+3"), "'-2+3");
assert.equal(escapeCsvCell("@SUM(A1)"), "'@SUM(A1)");
assert.equal(escapeCsvCell("\tx"), "'\tx");
// Plain numbers and ordinary text are left alone.
assert.equal(escapeCsvCell("-5"), "-5");
assert.equal(escapeCsvCell("-0.25"), "-0.25");
assert.equal(escapeCsvCell(-5), "-5");
assert.equal(escapeCsvCell("Data, Structures"), '"Data, Structures"');
assert.equal(escapeCsvCell("08:00"), "08:00");
assert.equal(escapeCsvCell(null), "");

const csv = buildCsv([["a", "b"], ["=1+1", "x"]]);
assert.equal(csv.charCodeAt(0), 0xfeff);
assert.deepEqual(parseCsv(csv), [["a", "b"], ["'=1+1", "x"]]);

console.log("csv: all checks passed");
