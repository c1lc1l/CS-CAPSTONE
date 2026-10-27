/**
 * Audit data minimization (sprint task T-02).
 *
 * Audit rows say what kind of thing happened, who, when and the outcome. They must not carry the text
 * a person typed, a full URL (path and query can hold personal data) or the contents of a file. These
 * tests pin the evidence filter, check every place that wrote such content before the fix, and check
 * that the behavioural model still gets its domain counts from the minimized rows.
 *
 *   npm run build:electron && node --no-warnings electron/auditPrivacy.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { evidenceForAudit } = require("../dist-electron/electron/auditPrivacy.js");
const { buildSessionRecord } = require("../dist-electron/src/app/agentic/sessionFeatures.js");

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

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const main = read("./main.ts");
const enforcement = read("./enforcement/studentRuntimeEnforcement.ts");
const assistant = read("../src/app/components/agentic/ProductivityAssistant.tsx");
const dashboard = read("../src/app/components/StudentDashboard.tsx");

/** The object literal passed to the logAudit/audit.log call that writes `eventType`. */
const auditCall = (src, eventType) => {
  const at = src.indexOf(`eventType: "${eventType}"`);
  assert.ok(at > 0, `${eventType} not found`);
  return src.slice(at, src.indexOf("});", at));
};

console.log("audit data minimization");

test("a file read through the assistant keeps its path and size in the audit row, not its text", () => {
  const evidence = { relativePath: "sessions/juan/notes.txt", content: "my private notes", byteLength: 16 };
  assert.deepEqual(evidenceForAudit(evidence), { relativePath: "sessions/juan/notes.txt", byteLength: 16, contentOmitted: true });
  assert.equal(evidence.content, "my private notes", "the caller's evidence (shown to the student) is not changed");
});

test("evidence without file text is logged unchanged; no evidence logs null", () => {
  assert.deepEqual(evidenceForAudit({ domain: "example.com" }), { domain: "example.com" });
  assert.equal(evidenceForAudit(null), null);
  assert.equal(evidenceForAudit(undefined), null);
});

test("every audit row that records an action's evidence passes it through the filter", () => {
  assert.ok(!/evidence:\s*result\.evidence/.test(main), "raw evidence still logged");
  assert.equal((main.match(/evidence: evidenceForAudit\(result\.evidence\)/g) ?? []).length, 3);
});

test("the main process does not print action payloads (a payload can hold a file's text)", () => {
  assert.ok(!/console\.log\("\[main\] executeAction"[^\n]*payload/.test(main));
});

test("a blocked-site row names the browser and host, not the full URL", () => {
  const block = enforcement.slice(enforcement.indexOf('eventType: "browser_policy_enforcement"'));
  const detail = block.slice(block.indexOf("detail: JSON.stringify({"), block.indexOf("}),"));
  assert.match(detail, /host: v\.host/);
  assert.ok(!/url:/.test(detail), "full URL still logged");
});

test("a chat request row records its length, not what was typed", () => {
  const call = auditCall(assistant, "chat_request");
  assert.match(call, /chars: text\.length/);
  assert.ok(!/prompt/.test(call), "prompt still logged");
});

test("a reminder row records the delay, not the reminder text", () => {
  const call = auditCall(assistant, "student_reminder_fired");
  assert.ok(!/\bwhat\b/.test(call), "reminder text still logged");
});

test("a flagged-URL row from the site check records the domain, not the URL", () => {
  const call = auditCall(dashboard, "url_flagged");
  assert.match(call, /domain: policy\.domain/);
  assert.ok(!/url: raw/.test(call), "full URL still logged");
});

test("approval requests carry the request text only when staff must act on it (escalations)", () => {
  assert.ok(!/prompt: prompt\.slice/.test(assistant), "vault tool proposals still carry the prompt");
  assert.match(assistant, /\.\.\.\(isStudentEscalation \? \{ prompt: text\.slice\(0, 500\) \} : \{\}\)/);
  assert.ok(!/reasoning: `[^`]*(text|prompt)\.slice/.test(assistant), "reasoning still quotes the request");
});

test("the behavioural model still counts distinct domains from the minimized rows", () => {
  const T0 = 1_760_000_000_000;
  const rows = [
    { createdAt: T0, eventType: "login", actorUserId: "a@x.ph", detail: "{}" },
    { createdAt: T0 + 60_000, eventType: "url_flagged", actorUserId: "a@x.ph", detail: JSON.stringify({ domain: "phish.example", source: "student_site_check", score: 0.91 }) },
    { createdAt: T0 + 120_000, eventType: "browser_policy_enforcement", actorUserId: "a@x.ph", detail: JSON.stringify({ browser: "chrome", host: "games.example", matchedBlocked: "games.example" }) },
    { createdAt: T0 + 180_000, eventType: "url_blocked", actorUserId: "a@x.ph", detail: JSON.stringify({ domain: "games.example" }) },
    { createdAt: T0 + 240_000, eventType: "chat_request", actorUserId: "a@x.ph", detail: JSON.stringify({ chars: 42, role: "student" }) },
  ];
  const record = buildSessionRecord(rows, "a@x.ph", T0 + 300_000);
  assert.equal(record.distinct_domains, 2);
  assert.equal(record.blocked_url_count, 2);
  assert.equal(record.chat_request_count, 1);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
