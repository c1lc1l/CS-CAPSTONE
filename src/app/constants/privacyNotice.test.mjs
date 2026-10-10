/**
 * The privacy notice must describe what Runa actually does. These checks tie the wording to the code
 * so a change to the collection (or to who sees it) cannot silently leave the notice out of date.
 *
 *   node --no-warnings src/app/constants/privacyNotice.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRIVACY_NOTICE_VERSION, PRIVACY_NOTICE, privacyNoticeText } from "./privacyNotice.ts";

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

const read = (rel) => readFileSync(new URL(`../../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const text = privacyNoticeText();

console.log("privacyNotice");

test("it has a version, and covers collection, exclusions, access, retention and rights", () => {
  assert.match(PRIVACY_NOTICE_VERSION, /^\d{4}-\d{2}-v\d+$/);
  const headings = PRIVACY_NOTICE.map((s) => s.heading.toLowerCase()).join(" | ");
  for (const need of ["records", "does not record", "who can see", "rights"]) assert.ok(headings.includes(need), need);
  for (const s of PRIVACY_NOTICE) assert.ok(s.items.length >= 1, s.heading);
});

test("it names the Data Privacy Act and where to complain", () => {
  assert.match(text, /RA 10173/);
  assert.match(text, /National Privacy Commission/);
});

test("what it says Runa does not record is true: no keystroke, screen or clipboard capture in the app", () => {
  assert.match(text, /keystrokes/);
  const main = read("electron/main.ts");
  assert.ok(!/globalShortcut|desktopCapturer|keylog/i.test(main), "main.ts captures input or the screen");
  // The exam audit row records a count and kinds, not contents.
  const exam = read("electron/enforcement/examMode.ts");
  assert.match(exam, /never read into the audit trail|contents are never/i);
  assert.ok(!/readText\(|readImage\(|readHTML\(/.test(exam), "exam mode reads clipboard contents");
});

test("what it says is recorded is recorded: heartbeats, idle time, exam counts, blocked sites, USB", () => {
  const app = read("src/app/App.tsx");
  assert.match(text, /idle|without keyboard or mouse/i);
  assert.ok(/idleSec/.test(app), "heartbeat no longer carries idle time");
  assert.ok(/presence_heartbeat/.test(app));
  const exam = read("electron/enforcement/examMode.ts");
  assert.ok(/exam_clipboard_blocked/.test(exam));
  const enforcement = read("electron/enforcement/studentRuntimeEnforcement.ts");
  assert.ok(/browser_policy_enforcement/.test(enforcement) && /usb_auto_scan/.test(enforcement));
});

test("what it says about who sees what matches the cloud's rules", () => {
  assert.match(text, /professor sees attendance/i);
  assert.match(text, /do not see your websites/i);
  const audit = read("aws/lambda/runa_audit_handler.py");
  // professors may not read raw audit rows, only rostered students' rows through the risk path
  assert.ok(/"list": \("admin", "student"\)/.test(audit), "professors are no longer excluded from raw audit reads");
  assert.ok(/def _op_audit_for_users/.test(audit));
});

test("the data-export promise has a working feature behind it", () => {
  assert.match(text, /Download my data/);
  const main = read("electron/main.ts");
  assert.ok(main.includes('"privacy:export"'));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
