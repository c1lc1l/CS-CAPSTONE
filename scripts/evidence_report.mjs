/**
 * Writes reproducible Chapter 4 evidence files into docs/evidence/ (sprint task T-07).
 *
 *   node scripts/evidence_report.mjs tests   runs `npm test`; per-suite pass/fail counts and the raw log
 *   node scripts/evidence_report.mjs build   SHA-256 of the packaged exe and sidecar, checked against SHA256SUMS.txt
 *   node scripts/evidence_report.mjs ml      model evaluation tables, read from the committed ml/*\/reports files
 *
 * Every file names the commit, branch, date and environment it came from, and lists any uncommitted
 * changes to tracked files, so a reader can tell whether the numbers belong to that commit. Nothing
 * here is typed in by hand: test counts are parsed from the run, ML figures are read from the JSON
 * reports the training scripts wrote. Results are kept apart by class (offline, simulated, field).
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE = path.join(ROOT, "docs", "evidence");
const shell = process.platform === "win32";

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", shell, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

/**
 * Runs a shell command with stdout and stderr merged into one file, in the order they were written.
 * Capturing the two pipes separately and joining them put every Python unittest result (which goes to
 * stderr) after the last suite header, so counts were credited to the wrong suites. Exported for its test.
 */
export function runMerged(command) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "runa-evidence-"));
  const file = path.join(dir, "out.log");
  try {
    const r = spawnSync(`${command} > "${file}" 2>&1`, { cwd: ROOT, shell: true });
    return { status: r.status, out: existsSync(file) ? readFileSync(file, "utf8") : "" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const firstLine = (cmd, args) => run(cmd, args).out.trim().split(/\r?\n/)[0] ?? "";

function provenance() {
  const sha = firstLine("git", ["rev-parse", "HEAD"]);
  const dirty = run("git", ["status", "--porcelain", "--untracked-files=no"]).out.split(/\r?\n/).filter(Boolean);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return {
    sha,
    short: sha.slice(0, 7),
    branch: firstLine("git", ["rev-parse", "--abbrev-ref", "HEAD"]),
    dirty,
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    stamp: now.toISOString(),
    node: process.version,
    python: firstLine("python", ["--version"]),
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: `${os.cpus()[0]?.model?.trim() ?? "unknown"} x${os.cpus().length}`,
    ramGb: (os.totalmem() / 1024 ** 3).toFixed(1),
  };
}

function header(title, cls, p) {
  const changes = p.dirty.length
    ? `**Uncommitted changes to tracked files (${p.dirty.length}):** ${p.dirty.map((l) => `\`${l.trim()}\``).join(", ")}. Results may not match the commit exactly if these touch tested code.`
    : "**Working tree:** no uncommitted changes to tracked files.";
  return [
    `# ${title}`,
    "",
    `| Field | Value |`,
    `|---|---|`,
    `| Evidence class | ${cls} |`,
    `| Commit | \`${p.sha}\` (branch \`${p.branch}\`) |`,
    `| Generated | ${p.stamp} |`,
    `| Environment | ${p.os}; ${p.cpu}; ${p.ramGb} GB RAM; Node ${p.node}; ${p.python} |`,
    "",
    changes,
    "",
  ].join("\n");
}

function write(dir, name, text) {
  const full = path.join(EVIDENCE, dir);
  mkdirSync(full, { recursive: true });
  writeFileSync(path.join(full, name), text, "utf8");
  console.log(`wrote docs/evidence/${dir}/${name}`);
}

/** Splits `npm test` output into suites and reads each suite's counts. Exported for its test. */
export function parseTestLog(log) {
  const text = log.replace(/\r\n/g, "\n");
  const failedSuites = new Set();
  const summary = text.match(/(\d+) of (\d+) suites FAILED[^\n]*\n((?:\s+- [^\n]+\n?)*)/);
  if (summary) for (const m of summary[3].matchAll(/- (.+)/g)) failedSuites.add(m[1].trim());
  const parts = text.split(/^=== (.+) ===$/m);
  const suites = [];
  for (let i = 1; i < parts.length; i += 2) {
    const name = parts[i].trim();
    const body = parts[i + 1] ?? "";
    const js = [...body.matchAll(/^(\d+) passed, (\d+) failed$/gm)].pop();
    const ran = body.match(/^Ran (\d+) tests? in [\d.]+s$/m);
    let kind = "check";
    let total = null;
    let failed = null;
    if (js) {
      kind = "JavaScript";
      failed = Number(js[2]);
      total = Number(js[1]) + failed;
    } else if (ran) {
      kind = "Python unittest";
      total = Number(ran[1]);
      const f = body.match(/^FAILED \(([^)]*)\)$/m);
      failed = f ? [...f[1].matchAll(/(?:failures|errors)=(\d+)/g)].reduce((s, m) => s + Number(m[1]), 0) : 0;
    }
    const status = failedSuites.has(name) || (failed ?? 0) > 0 ? "FAIL" : "PASS";
    const cases = [
      ...[...body.matchAll(/^\s+(PASS|FAIL)\s{2}(.+)$/gm)].map((m) => ({ group: name, name: m[2].trim(), result: m[1] })),
      // A test that logs while it runs prints its result on the next line, after the log text.
      ...[...body.matchAll(/^(test_\w+) \(([^)]+)\)[^\n]*? \.\.\. (?:[^\n]*\n)?(ok|FAIL|ERROR|skipped[^\n]*)$/gm)].map((m) => ({
        group: m[2].split(".").slice(-2, -1)[0] ?? name,
        name: m[1],
        result: m[3] === "ok" ? "PASS" : m[3].startsWith("skipped") ? "SKIP" : "FAIL",
      })),
    ];
    suites.push({ name, kind, total, failed, status, cases });
  }
  const all = text.match(/All (\d+) suites passed in ([\d.]+)s\./);
  const some = text.match(/(\d+) of (\d+) suites FAILED in ([\d.]+)s/);
  return {
    suites,
    allPassed: !!all && failedSuites.size === 0,
    seconds: all ? Number(all[2]) : some ? Number(some[3]) : null,
    declaredSuites: all ? Number(all[1]) : some ? Number(some[2]) : null,
  };
}

/** Suites, and Lambda test classes, whose cases make up the security and approval safeguards table. */
export const SECURITY_SUITES = [
  "approval authorization", "approval decisions (offline, duplicates)", "audit attribution", "audit data minimization",
  "audit hash chain", "integrity guards", "cloud auth contract", "secrets on the PC", "session policy", "sidecar local token",
];
/** Privacy cases inside the audit Lambda's general test class (export, erasure, retention). */
const PRIVACY_CASE = /privacy|erasure|retention|export/;
export const SECURITY_LAMBDA_CLASSES = [
  "AuthBlockTests", "ApprovalTests", "SignInTests", "ClassCodeSignInTests", "MultiKeyTests", "AiTaskAuthTests",
];

/** Functional area of each suite, for the Chapter 4 functional-testing table. Unlisted suites show as "Other". */
export const FUNCTIONAL_AREAS = {
  "Attendance and classes": ["attendance status", "roster import", "lab status"],
  "Sign-in and sessions": ["google sign-in", "session policy", "cloud auth contract", "login messages", "packaged config", "secrets on the PC"],
  "Exam mode": ["exam mode", "clipboard history"],
  "Stations and dispatch": ["station designation", "dispatch targets"],
  "Approvals (human in the loop)": ["approval authorization", "approval decisions (offline, duplicates)"],
  "Audit trail": ["audit hash chain", "audit attribution", "audit data minimization", "offline audit uploads", "audit paging", "integrity guards", "critical events", "USB timeline"],
  "Assistant file area": ["per-person file area"],
  "Privacy notice": ["privacy notice"],
  "Behavioural features and field evaluation": ["session features", "policy mapping", "field data", "field export to evaluator", "field evaluation"],
  "Cloud back end (Lambdas and database)": ["lambda handlers", "sql migrations (real Postgres)", "sql bundle is current", "migrations list"],
  "Sidecar and enforcement": ["sidecar local token", "browser history probe"],
  "Evidence and operations tooling": ["evidence report parser", "live readiness assessment"],
};

/** Suites grouped by functional area, in FUNCTIONAL_AREAS order. Exported for its test. */
export function functionalAreas(parsed) {
  const areaOf = (name) => Object.keys(FUNCTIONAL_AREAS).find((a) => FUNCTIONAL_AREAS[a].includes(name)) ?? "Other";
  const order = [...Object.keys(FUNCTIONAL_AREAS), "Other"];
  return order
    .map((area) => {
      const suites = parsed.suites.filter((s) => areaOf(s.name) === area);
      return {
        area,
        suites: suites.map((s) => s.name),
        tests: suites.reduce((n, s) => n + (s.total ?? 0), 0),
        failed: suites.reduce((n, s) => n + (s.failed ?? 0), 0),
        status: suites.some((s) => s.status === "FAIL") ? "FAIL" : "PASS",
      };
    })
    .filter((a) => a.suites.length > 0);
}

/** The security test cases of a parsed run, in run order. Exported for its test. */
export function securityCases(parsed) {
  return parsed.suites.flatMap((s) =>
    SECURITY_SUITES.includes(s.name)
      ? s.cases.map((c) => ({ ...c, group: s.name }))
      : s.cases
          .filter((c) => SECURITY_LAMBDA_CLASSES.includes(c.group) || (c.group === "AuditFlowTests" && PRIVACY_CASE.test(c.name)))
          .map((c) => ({ ...c, group: c.group === "AuditFlowTests" ? "lambda: privacy lifecycle" : `lambda: ${c.group}` })),
  );
}

function testsReport() {
  const p = provenance();
  console.log("running npm test ...");
  const started = Date.now();
  const r = runMerged("npm test");
  const parsed = parseTestLog(r.out);
  const sum = (kind, key) => parsed.suites.filter((s) => s.kind === kind).reduce((n, s) => n + (s[key] ?? 0), 0);
  const failedSuites = parsed.suites.filter((s) => s.status === "FAIL");
  const base = `${p.date}_${p.short}_tests`;
  const rows = parsed.suites.map((s, i) => `| ${i + 1} | ${s.name} | ${s.kind} | ${s.total ?? "n/a"} | ${s.failed ?? "n/a"} | ${s.status} |`);
  const verdict = r.status === 0 && parsed.allPassed
    ? `**Result: PASS.** All ${parsed.suites.length} suites passed.`
    : `**Result: FAIL.** ${failedSuites.length} suite(s) failed${r.status !== 0 && failedSuites.length === 0 ? " (or the compile step failed before the suites ran)" : ""}: ${failedSuites.map((s) => s.name).join(", ")}.`;
  write("automated", `${base}.md`, [
    header("Automated test run", "offline (automated tests on a development PC)", p),
    `**Command:** \`npm test\` (compiles the Electron main process, then runs every suite listed in \`scripts/run_tests.mjs\`). Exit code ${r.status}. Wall time ${((Date.now() - started) / 1000).toFixed(1)} s; suites reported ${parsed.seconds ?? "n/a"} s.`,
    "",
    verdict,
    "",
    "| Totals | Tests | Failed |",
    "|---|---|---|",
    `| JavaScript suites (${parsed.suites.filter((s) => s.kind === "JavaScript").length}) | ${sum("JavaScript", "total")} | ${sum("JavaScript", "failed")} |`,
    `| Python unittest suites (${parsed.suites.filter((s) => s.kind === "Python unittest").length}) | ${sum("Python unittest", "total")} | ${sum("Python unittest", "failed")} |`,
    `| Other checks (${parsed.suites.filter((s) => s.kind === "check").length}) | n/a | ${parsed.suites.filter((s) => s.kind === "check" && s.status === "FAIL").length} |`,
    "",
    "## Functional areas",
    "",
    "| Area | Suites | Tests | Failed | Status |",
    "|---|---|---|---|---|",
    ...functionalAreas(parsed).map((a) => `| ${a.area} | ${a.suites.join(", ")} | ${a.tests || "n/a"} | ${a.failed} | ${a.status} |`),
    "",
    "## All suites",
    "",
    "| # | Suite | Kind | Tests | Failed | Status |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
    ...securitySection(parsed),
    `Raw output: [${base}.log](${base}.log)`,
    "",
  ].join("\n"));
  write("automated", `${base}.log`, r.out);
  if (r.status !== 0 || !parsed.allPassed) process.exitCode = 1;
}

function securitySection(parsed) {
  const cases = securityCases(parsed);
  const groups = [...new Set(cases.map((c) => c.group))];
  return [
    "## Security and approval safeguards: test cases",
    "",
    `${cases.length} cases from the authorization, audit, session and secret-handling suites and the Lambda authorization classes: ${cases.filter((c) => c.result === "PASS").length} passed, ${cases.filter((c) => c.result === "FAIL").length} failed, ${cases.filter((c) => c.result === "SKIP").length} skipped. Python suites that do not print case names are counted in the table above but not listed here.`,
    "",
    "| Group | Cases | Passed |",
    "|---|---|---|",
    ...groups.map((g) => `| ${g} | ${cases.filter((c) => c.group === g).length} | ${cases.filter((c) => c.group === g && c.result === "PASS").length} |`),
    "",
    "| Group | Test case | Result |",
    "|---|---|---|",
    ...cases.map((c) => `| ${c.group} | ${c.name.replace(/\|/g, "/")} | ${c.result} |`),
    "",
  ];
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function buildReport() {
  const p = provenance();
  const files = [
    ["release/PCU Lab Portal 1.0.0.exe", "packaged desktop app (portable)"],
    ["python-service/dist/service/service.exe", "security sidecar"],
  ];
  const recorded = existsSync(path.join(ROOT, "release", "SHA256SUMS.txt"))
    ? readFileSync(path.join(ROOT, "release", "SHA256SUMS.txt"), "utf8")
    : "";
  const rows = files.map(([rel, what]) => {
    const full = path.join(ROOT, rel);
    if (!existsSync(full)) return `| ${rel} | ${what} | missing | | | |`;
    const st = statSync(full);
    const hash = sha256(full);
    const match = recorded.includes(hash) ? "matches SHA256SUMS.txt" : recorded ? "not listed in SHA256SUMS.txt" : "no SHA256SUMS.txt";
    return `| ${rel} | ${what} | \`${hash}\` | ${(st.size / 1e6).toFixed(1)} MB | ${st.mtime.toISOString()} | ${match} |`;
  });
  write("build", `${p.date}_${p.short}_build.md`, [
    header("Windows build checksums", "offline (build artifacts on a development PC)", p),
    "The commit above is the checkout at the time of hashing. A build made from an earlier commit keeps that commit's code, so record the build commit when the exe is made (`npm run build:win`).",
    "",
    "| File | What | SHA-256 | Size | Modified | Recorded checksum |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n"));
}

const fmt = (v) => (typeof v === "number" ? v.toFixed(4) : v ?? "n/a");

function mlReport() {
  const p = provenance();
  const read = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));
  const url = read("ml/url/reports/metrics.json");
  const deploy = read("ml/url/reports/deploy_model_comparison.json");
  const selPath = "ml/url/reports/baseline_comparison_deploy.json";
  const sel = existsSync(path.join(ROOT, selPath)) ? read(selPath) : null;
  const urlLines = [
    header("URL threat classifier: offline evaluation", "offline (public PhiUSIIL dataset, UCI id 967; not field data)", p),
    `Source files: \`ml/url/reports/metrics.json\`, \`ml/url/reports/deploy_model_comparison.json\`${sel ? ", `ml/url/reports/baseline_comparison_deploy.json`" : ""}. Figures are copied by this script, not typed.`,
    "",
    `Dataset: ${url.dataset.hosts} unique hosts, ${url.dataset.phishing} phishing (${(url.dataset.phishing_rate * 100).toFixed(1)}%), ${url.dataset.features} host-only lexical features. Split: ${url.dataset.split}.`,
    "",
    "## Deployed (shipped) model on the hold-out",
    "",
    "| Metric | Evaluation model | Deployed model |",
    "|---|---|---|",
    ...["roc_auc", "pr_auc", "precision_at_0.7", "recall_at_0.7", "f1_at_0.7", "size_mb"].map(
      (k) => `| ${k} | ${fmt(deploy.full_model[k])} | ${fmt(deploy.compact_model[k])} |`),
    "",
    "Deployed band composition on the hold-out:",
    "",
    "| Band | Hosts | Share | Phishing rate |",
    "|---|---|---|---|",
    ...deploy.compact_band_composition.map((b) => `| ${b.band} | ${b.n} | ${fmt(b.share)} | ${fmt(b.phishing_rate)} |`),
    "",
  ];
  if (sel) {
    urlLines.push(
      "## Model selection with the forest as shipped",
      "",
      `Protocol A: ${sel.protocol_a.description}.`,
      "",
      "| Model | F1-macro mean | Std | Fold 1 | Fold 2 | Fold 3 |",
      "|---|---|---|---|---|---|",
      ...sel.protocol_a.results.map((r) => `| ${r.model} | ${fmt(r.f1_macro_mean)} | ${fmt(r.f1_macro_std)} | ${fmt(r.fold_1)} | ${fmt(r.fold_2)} | ${fmt(r.fold_3)} |`),
      "",
      `Protocol B: ${sel.protocol_b.description}.`,
      "",
      "| Model | ROC-AUC | PR-AUC | Precision@0.7 | Recall@0.7 | F1@0.7 | Brier |",
      "|---|---|---|---|---|---|---|",
      ...sel.protocol_b.results.map((r) => `| ${r.model} | ${fmt(r.roc_auc)} | ${fmt(r.pr_auc)} | ${fmt(r["precision_at_0.7"])} | ${fmt(r["recall_at_0.7"])} | ${fmt(r["f1_at_0.7"])} | ${fmt(r.brier)} |`),
      "",
      `Shipped forest reproduces the recorded deployment figures: **${sel.shipped_model_reproduces_recorded_metrics ? "yes" : "NO"}**. Environment of that run: Python ${sel.environment.python}, scikit-learn ${sel.environment.scikit_learn}; data SHA-256 \`${sel.data.sha256}\`.`,
      "",
    );
  } else {
    urlLines.push("Model selection with the forest as shipped: **not yet run** (`ml/url/compare_deploy_baselines.py`).", "");
  }
  write("ml-offline", "url_threat_classifier.md", urlLines.join("\n"));

  const beh = read("ml/behavioral/reports/metrics.json");
  write("ml-simulated", "behavioural_anomaly_model.md", [
    header("Behavioural anomaly model: evaluation on the synthetic reference dataset", "simulated (synthetic reference dataset; not real-world detection accuracy)", p),
    "Source file: `ml/behavioral/reports/metrics.json` (written by `ml/behavioral/train_evaluate.py`). These figures measure how separable the modelled behaviours are. They are not field results; field results go in `docs/evidence/field/` after authorized testing.",
    "",
    `Dataset: ${beh.dataset.sessions} sessions, ${beh.dataset.anomalous} anomalous (${(beh.dataset.anomaly_rate * 100).toFixed(2)}%), ${beh.dataset.features} features. Source: ${beh.dataset.source}.`,
    "",
    "| Threshold | Precision | Recall | F1 | Flagged |",
    "|---|---|---|---|---|",
    ...beh.holdout_calibrated_thresholds.map((t) => `| ${t.threshold} | ${fmt(t.precision)} | ${fmt(t.recall)} | ${fmt(t.f1)} | ${t.flagged} |`),
    "",
    `ROC-AUC ${fmt(beh.roc_auc)}; PR-AUC ${fmt(beh.pr_auc)}; OOB ${fmt(beh.oob_score)}; Brier (calibrated) ${fmt(beh.brier_calibrated)}; maximum single-feature AUC ${fmt(beh.max_solo_feature_auc)} (leakage screen ${beh.leakage_screen_passed ? "passed" : "FAILED"}).`,
    "",
    "| Model (5-fold F1-macro on the training split) | Mean | Std |",
    "|---|---|---|",
    ...beh.baseline_comparison.map((r) => `| ${r.model} | ${fmt(r.f1_macro_mean)} | ${fmt(r.f1_macro_std)} |`),
    "",
  ].join("\n"));
}

const mode = process.argv[2];
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (mode === "tests") testsReport();
  else if (mode === "build") buildReport();
  else if (mode === "ml") mlReport();
  else {
    console.error("usage: node scripts/evidence_report.mjs tests|build|ml");
    process.exitCode = 2;
  }
}
