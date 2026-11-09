/**
 * Runs every test suite in the repository and prints one summary.
 *
 *   npm test
 *
 * A suite is a command; any non-zero exit fails the run, but all suites still execute so one
 * failure does not hide another. Each suite is listed once here, so adding a test file means
 * adding a line, and a forgotten file is visible in review.
 */

import { spawnSync } from "node:child_process";

const node = (file) => ["node", ["--no-warnings", file]];

const SUITES = [
  ["audit hash chain", ...node("electron/auditChain.test.mjs")],
  ["exam mode", ...node("electron/examMode.test.mjs")],
  ["clipboard history", ...node("electron/clipboardHistory.test.mjs")],
  ["station designation", ...node("electron/stationDesignation.test.mjs")],
  ["dispatch targets", ...node("electron/dispatchTarget.test.mjs")],
  ["google sign-in", ...node("electron/googleSignIn.test.mjs")],
  ["session policy", ...node("electron/sessionPolicy.test.mjs")],
  ["cloud auth contract", ...node("electron/cloudAuth.test.mjs")],
  ["packaged config", ...node("electron/packagedConfig.test.mjs")],
  ["secrets on the PC", ...node("electron/secretsOnPc.test.mjs")],
  ["offline audit uploads", ...node("electron/auditUpload.test.mjs")],
  ["read-only attendance PDF", ...node("electron/attendancePdf.test.mjs")],
  ["audit paging", ...node("electron/auditPaging.test.mjs")],
  ["integrity guards", ...node("electron/integrity.test.mjs")],
  ["approval authorization", ...node("electron/approvalAuth.test.mjs")],
  ["approval decisions (offline, duplicates)", ...node("electron/approvalDecision.test.mjs")],
  ["audit attribution", ...node("electron/auditActor.test.mjs")],
  ["audit data minimization", ...node("electron/auditPrivacy.test.mjs")],
  ["blocklist persisted before success", ...node("electron/blocklistPersist.test.mjs")],
  ["startup timing log", ...node("electron/startupTimings.test.mjs")],
  ["history enforcement bounded to the session", ...node("electron/historyBound.test.mjs")],
  ["record access rules", ...node("electron/recordAccess.test.mjs")],
  ["launch guard", ...node("electron/launchGuard.test.mjs")],
  ["cloud traffic scheduler", ...node("electron/cloudScheduler.test.mjs")],
  ["polling without overlap", ...node("src/app/lib/visibility.test.mjs")],
  ["integration: second launch and lifecycle", ...node("electron/integration/lifecycle.test.mjs")],
  ["integration: record listings on a shared PC", ...node("electron/integration/records.test.mjs")],
  ["integration: audit chain through the real handler", ...node("electron/integration/audit.test.mjs")],
  ["integration: admin attendance export through the real handlers", ...node("electron/integration/attendanceExport.test.mjs")],
  ["integration: gate, blocklist, settings, messages, startup, history", ...node("electron/integration/behaviour.test.mjs")],
  ["release manifest", ...node("scripts/release_manifest.test.mjs")],
  ["per-person file area", ...node("electron/runaFiles.test.mjs")],
  ["login messages", ...node("src/app/auth/loginMessages.test.mjs")],
  ["privacy notice", ...node("src/app/constants/privacyNotice.test.mjs")],
  ["attendance status", ...node("src/app/attendance/attendanceStatus.test.mjs")],
  ["attendance export", ...node("src/app/attendance/attendanceExport.test.mjs")],
  ["csv escaping", ...node("src/app/lib/csv.test.mjs")],
  ["roster import", ...node("src/app/attendance/rosterImport.test.mjs")],
  ["policy mapping", ...node("src/app/constants/policyMapping.test.mjs")],
  ["migrations list", ...node("src/app/constants/migrations.test.mjs")],
  ["session features", ...node("src/app/agentic/sessionFeatures.test.mjs")],
  ["lab status", ...node("src/app/lib/labStatus.test.mjs")],
  ["security service badge", ...node("src/app/lib/sidecarHealth.test.mjs")],
  ["error messages without the IPC prefix", ...node("src/app/lib/ipcError.test.mjs")],
  ["critical events", ...node("src/app/lib/criticalEvents.test.mjs")],
  ["USB timeline", ...node("src/app/lib/usbTimeline.test.mjs")],
  ["field data", ...node("src/app/lib/fieldData.test.mjs")],
  ["field export to evaluator", ...node("src/app/lib/fieldExport.e2e.test.mjs")],
  ["sql migrations (real Postgres)", ...node("aws/supabase/migrations.test.mjs")],
  ["evidence report parser", ...node("scripts/evidence_report.test.mjs")],
  ["live readiness assessment", ...node("scripts/check_live_readiness.test.mjs")],
  ["sql bundle is current", "python", ["scripts/build_sql_bundle.py", "--check"]],
  ["lambda handlers", "python", ["aws/lambda/test_lambdas.py"]],
  ["pilot workflows through the real handlers", "python", ["aws/lambda/test_workflows.py"]],
  ["sidecar local token", "python", ["python-service/test_local_token.py"]],
  ["browser history probe", "python", ["python-service/test_browser_history.py"]],
  ["sidecar release gate", "python", ["python-service/test_verify_sidecar.py"]],
  ["field evaluation", "python", ["ml/behavioral/test_evaluate_field.py"]],
];

const failed = [];
const started = Date.now();
for (const [name, cmd, args] of SUITES) {
  process.stdout.write(`\n=== ${name} ===\n`);
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) failed.push(name);
}

const secs = ((Date.now() - started) / 1000).toFixed(1);
console.log(`\n${"=".repeat(60)}`);
if (failed.length === 0) {
  console.log(`All ${SUITES.length} suites passed in ${secs}s.`);
} else {
  console.log(`${failed.length} of ${SUITES.length} suites FAILED in ${secs}s:`);
  for (const f of failed) console.log(`  - ${f}`);
}
process.exit(failed.length === 0 ? 0 : 1);
