/**
 * The manifest step must refuse a package whose sidecar or main process is not the one just built.
 *
 *   node --no-warnings scripts/release_manifest.test.mjs
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { REQUIRED_FUSES, buildManifest, packagedProblems, sha256, sha256Lf, sourceState } from "./release_manifest.mjs";

const require = createRequire(import.meta.url);
const asar = require("@electron/asar");
const goodFuses = async () => ({ ...REQUIRED_FUSES });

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

async function fixture(appPackage = '{"name":"t","version":"9.9.9"}') {
  const dir = mkdtempSync(path.join(os.tmpdir(), "runa-manifest-"));
  const root = path.join(dir, "repo");
  const out = path.join(root, "release", "rc");
  const write = (p, text) => {
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, text);
  };
  write(path.join(root, "python-service/service/service.exe"), "sidecar");
  write(path.join(root, "python-service/service/BUILD_INFO.json"), '{"sourceFingerprint":"abc"}');
  write(path.join(root, "dist-electron/electron/main.js"), "main");
  const resources = path.join(out, "win-unpacked/resources");
  write(path.join(resources, "python-service/service/service.exe"), "sidecar");
  write(path.join(resources, "python-service/service/BUILD_INFO.json"), '{"sourceFingerprint":"abc"}');
  const app = path.join(dir, "app");
  write(path.join(app, "dist-electron/electron/main.js"), "main");
  write(path.join(app, "runa.config.json"), "{}");
  write(path.join(app, "package.json"), appPackage);
  await asar.createPackage(app, path.join(resources, "app.asar"));
  write(path.join(out, "PCU Lab Portal.exe"), "installer");
  for (const f of ["runa_audit_handler.py", "runa_policy_handler.py", "runa_approvals_handler.py", "runa_ai_task_handler.py"]) write(path.join(root, "aws/lambda", f), "handler\r\n");
  write(path.join(root, "package.json"), '{"name":"x","version":"9.9.9"}');
  write(path.join(root, ".gitignore"), "release/\ndist-electron/\npython-service/service/\nnode_modules/\n");
  for (const n of ["electron", "electron-builder"]) write(path.join(root, "node_modules", n, "package.json"), '{"version":"1.2.3"}');
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd: root });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "fixture");
  return { dir, root, out, resources };
}

await test("a package holding the verified sidecar and main process has no problems", async () => {
  const f = await fixture();
  assert.deepEqual(await packagedProblems(f.out, f.root, asar, goodFuses), []);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("an old sidecar in the package is refused", async () => {
  const f = await fixture();
  writeFileSync(path.join(f.resources, "python-service/service/service.exe"), "older sidecar");
  assert.deepEqual(await packagedProblems(f.out, f.root, asar, goodFuses), ["the packaged sidecar service.exe is not the verified one"]);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("a package with no build record is refused", async () => {
  const f = await fixture();
  rmSync(path.join(f.resources, "python-service/service/BUILD_INFO.json"));
  assert.deepEqual(await packagedProblems(f.out, f.root, asar, goodFuses), ["the package has no sidecar BUILD_INFO.json"]);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("a packaged main process that is not the one just built is refused", async () => {
  const f = await fixture();
  writeFileSync(path.join(f.root, "dist-electron/electron/main.js"), "rebuilt since");
  assert.deepEqual(await packagedProblems(f.out, f.root, asar, goodFuses), ["the packaged main process is not the one just built"]);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("the manifest names the commit, the sidecar build and every hash, and no secret", async () => {
  const f = await fixture();
  const m = await buildManifest(f.out, f.root, goodFuses);
  assert.equal(m.git.commit.length, 40);
  assert.equal(m.git.sourceClean, true);
  assert.equal(m.sidecar.sourceFingerprint, "abc");
  assert.equal(m.files.exe.sha256, sha256(Buffer.from("installer")));
  assert.equal(m.files.sidecarExe.sha256, sha256(Buffer.from("sidecar")));
  assert.equal(m.lambdaSourcesLfSha256["runa_audit_handler.py"], sha256(Buffer.from("handler\n")));
  assert.doesNotMatch(JSON.stringify(m), /RUNA_API_KEY|AI_LAMBDA_URL/);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("uncommitted source is reported; files outside the build are not", async () => {
  const f = await fixture();
  assert.equal(sourceState(f.root).sourceClean, true);
  writeFileSync(path.join(f.root, "thesis-notes.md"), "not part of the build");
  assert.equal(sourceState(f.root).sourceClean, true);
  writeFileSync(path.join(f.root, "package.json"), '{"name":"changed"}');
  assert.equal(sourceState(f.root).sourceClean, false);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("hashes for comparing with deployed code ignore line endings", () => {
  assert.equal(sha256Lf(Buffer.from("a\r\nb\r\n")), sha256Lf(Buffer.from("a\nb\n")));
});

await test("the test build can never pass as a release", async () => {
  const f = await fixture('{"name":"t","version":"9.9.9","runaTestHarness":true}');
  assert.deepEqual(await packagedProblems(f.out, f.root, asar, goodFuses), ["this is the test build, which accepts debugging switches"]);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("a package of a different version is refused", async () => {
  const f = await fixture('{"name":"t","version":"1.0.0"}');
  assert.deepEqual(await packagedProblems(f.out, f.root, asar, goodFuses), ["the packaged version is not this source's version"]);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("a package that can still run as Node or load unchecked code is refused", async () => {
  const f = await fixture();
  const fuses = async () => ({ ...REQUIRED_FUSES, RunAsNode: true, OnlyLoadAppFromAsar: false });
  assert.deepEqual(await packagedProblems(f.out, f.root, asar, fuses), ["fuse RunAsNode should be off", "fuse OnlyLoadAppFromAsar should be on"]);
  rmSync(f.dir, { recursive: true, force: true });
});

await test("build:win checks the source first, then the sidecar, then packages", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const steps = pkg.scripts["build:win"];
  assert.ok(steps.indexOf("release:preflight") < steps.indexOf("build:sidecar"));
  assert.ok(steps.indexOf("verify:sidecar") < steps.indexOf("build_release.mjs"));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
