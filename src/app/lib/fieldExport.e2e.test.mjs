/**
 * End to end: the dashboard's real exporter -> a reviewer's labels -> the Python evaluator.
 * Guards against the CSV the app writes drifting away from the CSV the evaluator reads.
 *
 *   node --no-warnings src/app/lib/fieldExport.e2e.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFieldSessions, fieldSessionsToRows } from "./fieldData.ts";
import { buildCsv, parseCsv } from "./csv.ts";

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}

const root = fileURLToPath(new URL("../../../", import.meta.url));
const T0 = 1_760_000_000_000;
const min = (n) => T0 + n * 60_000;
const ev = (user, n, eventType) => ({
  createdAt: min(n), eventType, actorUserId: user, actorRole: "student", workstationId: "PC@08",
});

console.log("field export -> evaluator");

await test("the exporter's CSV is accepted by the evaluator and the numbers come out right", async () => {
  // Four students: two will be flagged by the "model", two will not.
  const audit = [];
  for (const u of ["a@x.ph", "b@x.ph", "c@x.ph", "d@x.ph"]) {
    audit.push(ev(u, 0, "login"), ev(u, 10, "presence_heartbeat"));
  }
  const sessions = buildFieldSessions(audit, []);
  assert.equal(sessions.length, 4);

  const prob = { "a@x.ph": 0.92, "b@x.ph": 0.8, "c@x.ph": 0.2, "d@x.ph": 0.1 };
  const scores = new Map(
    sessions.map((s) => [
      `${s.userId}|${s.startedAt}`,
      {
        probability: prob[s.userId],
        band: prob[s.userId] >= 0.7 ? "malicious" : "benign",
        topFeatures: [{ feature: "blocked_url_count", importance: 0.5, value: 1 }],
      },
    ]),
  );
  const rows = await fieldSessionsToRows(sessions, scores, { includeEmail: true, salt: "s" });

  // The reviewer labels: a = real risky_url (TP), b = ordinary (FP), c = real usb (FN), d = ordinary (TN).
  const label = { "a@x.ph": "risky_url", "b@x.ph": "0", "c@x.ph": "usb_insertion", "d@x.ph": "0" };
  const header = rows[0];
  const emailCol = header.indexOf("student_email");
  const truthCol = header.indexOf("ground_truth");
  for (const r of rows.slice(1)) r[truthCol] = label[r[emailCol]];

  const dir = mkdtempSync(path.join(tmpdir(), "runa-e2e-"));
  const csvPath = path.join(dir, "export.csv");
  const jsonPath = path.join(dir, "out.json");
  writeFileSync(csvPath, buildCsv(rows), "utf8");

  // Sanity: what we wrote parses back to the same shape (BOM, quoting).
  assert.equal(parseCsv(readFileSync(csvPath, "utf8")).length, 5);

  const py = spawnSync("python", [path.join(root, "ml/behavioral/evaluate_field.py"), csvPath, "--json", jsonPath], {
    encoding: "utf8",
  });
  assert.equal(py.status, 0, py.stderr || py.stdout);

  const res = JSON.parse(readFileSync(jsonPath, "utf8"));
  const m = res.main;
  assert.deepEqual([m.tp, m.fp, m.fn, m.tn], [1, 1, 1, 1]);
  assert.equal(res.sessions_evaluated, 4);
  assert.equal(res.per_behavior.risky_url.detected.successes, 1);
  assert.equal(res.per_behavior.usb_insertion.detected.successes, 0);
  assert.match(py.stdout, /Confusion matrix/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
