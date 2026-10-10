/**
 *   node --no-warnings src/app/constants/migrations.test.mjs
 */

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MIGRATIONS, summarizeMigrations, missingMigrations } from "./migrations.ts";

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

console.log("migrations list");

test("matches the migration files exactly, in order", () => {
  const dir = fileURLToPath(new URL("../../../aws/supabase/migrations/", import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  assert.deepEqual(MIGRATIONS.map((m) => m.file), files);
  assert.deepEqual(MIGRATIONS.map((m) => m.number), files.map((_, i) => i + 1));
});

test("every migration says what breaks without it", () => {
  for (const m of MIGRATIONS) assert.ok(m.purpose.length > 10, m.file);
});

const ok = (migration, table) => ({ migration, table, ok: true, detail: "" });
const bad = (migration, table, detail) => ({ migration, table, ok: false, detail });
const rls = { migration: 10, table: "(row level security)", ok: null, detail: "Cannot be checked remotely." };

test("a migration with all probes passing is ok; one failing probe makes it missing", () => {
  const s = summarizeMigrations([ok(1, "audit_log"), ok(5, "classes"), bad(5, "class_roster", "table is missing"), ok(7, "stations")]);
  const by = Object.fromEntries(s.map((m) => [m.number, m]));
  assert.equal(by[1].state, "ok");
  assert.equal(by[5].state, "missing");
  assert.match(by[5].problems[0], /class_roster: table is missing/);
  assert.equal(by[7].state, "ok");
});

test("migrations with no probes, or only unverifiable ones, are 'unchecked', never 'ok'", () => {
  const s = summarizeMigrations([ok(1, "audit_log"), rls]);
  const by = Object.fromEntries(s.map((m) => [m.number, m]));
  assert.equal(by[10].state, "unchecked");
  assert.equal(by[2].state, "unchecked");
});

test("missingMigrations lists only definite failures", () => {
  assert.deepEqual(missingMigrations([ok(1, "a"), bad(6, "exam_mode", "table is missing"), bad(7, "stations", "x"), rls]), [6, 7]);
  assert.deepEqual(missingMigrations([]), []);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
