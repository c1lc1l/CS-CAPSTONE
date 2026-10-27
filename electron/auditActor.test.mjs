/**
 * Regression tests for the local audit attribution guard (sprint task T-13).
 *
 * The renderer's audit:log call used to write whatever actor it was given into this PC's hash-chained
 * log. The guard applies the audit Lambda's own rule on the PC. The contract test runs the same cases
 * through the Lambda's `_may_write_audit_row`, so the two cannot drift apart.
 *
 *   npm run build:electron && node --no-warnings electron/auditActor.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { mayWriteAuditRow } = require("../dist-electron/electron/auditActor.js");
const root = fileURLToPath(new URL("../", import.meta.url));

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

const student = { userId: "juan.delacruz@pcu.edu.ph", role: "student" };
const professor = { userId: "prof.santos@pcu.edu.ph", role: "professor" };
const admin = { userId: "it.admin@pcu.edu.ph", role: "admin" };

// [description, row, session, expected]
const CASES = [
  ["a student writes a row about themselves", { actorUserId: student.userId, actorRole: "student" }, student, true],
  ["a student's own row matches in any letter case", { actorUserId: "Juan.DelaCruz@PCU.edu.ph", actorRole: "student" }, student, true],
  ["a student cannot write a row as an administrator", { actorUserId: admin.userId, actorRole: "admin" }, student, false],
  ["a student cannot claim the admin role for their own id", { actorUserId: student.userId, actorRole: "admin" }, student, false],
  ["a student cannot write a row as another student", { actorUserId: "maria@pcu.edu.ph", actorRole: "student" }, student, false],
  ["a student may write machine rows", { actorUserId: "system", actorRole: "system" }, student, true],
  ["a student may write assistant rows", { actorUserId: "agent", actorRole: "agent" }, student, true],
  ["a missing actor counts as unknown and is allowed in the writer's role", { actorRole: "student" }, student, true],
  ["an assistant row cannot name another person", { actorUserId: "maria@pcu.edu.ph", actorRole: "agent" }, student, false],
  ["a professor writes rows about themselves", { actorUserId: professor.userId, actorRole: "professor" }, professor, true],
  ["a professor cannot write student rows", { actorUserId: professor.userId, actorRole: "student" }, professor, false],
  ["an administrator may write any row", { actorUserId: student.userId, actorRole: "student" }, admin, true],
  ["with nobody signed in, machine rows are allowed", { actorUserId: "system", actorRole: "system" }, null, true],
  ["with nobody signed in, a missing role defaults to the machine", { actorUserId: "system" }, null, true],
  ["with nobody signed in, student rows are refused", { actorUserId: student.userId, actorRole: "student" }, null, false],
];

console.log("audit attribution");

for (const [name, row, session, expected] of CASES) {
  test(name, () => assert.equal(mayWriteAuditRow(row, session), expected));
}

test("the desktop rule gives the same answer as the audit Lambda on every case", () => {
  const script = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("m", r"${root}aws/lambda/runa_audit_handler.py")
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
out = []
for row, session in json.loads(sys.argv[1]):
    ctx = {"role": "system", "user": "", "name": ""} if session is None else {"role": session["role"], "user": session["userId"].strip().lower(), "name": ""}
    out.append(bool(m._may_write_audit_row(row, ctx)))
print(json.dumps(out))
`;
  const r = spawnSync("python", ["-c", script, JSON.stringify(CASES.map(([, row, session]) => [row, session]))], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const cloud = JSON.parse(r.stdout);
  const desktop = CASES.map(([, row, session]) => mayWriteAuditRow(row, session));
  assert.deepEqual(desktop, cloud);
});

test("audit:log applies the rule before anything is logged", () => {
  const main = readFileSync(new URL("./main.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = main.indexOf('"audit:log",');
  assert.ok(start > 0, "audit:log handler not found");
  const body = main.slice(start, main.indexOf("ipcMain.handle(", start));
  const guard = body.indexOf('mayWriteAuditRow(args, store.get("session"))');
  assert.ok(guard > 0, "guard missing");
  assert.ok(guard < body.indexOf("logEvent("), "guard must run before logEvent");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
