/**
 * Each person's Runa_Folder is their own on a shared lab PC.
 *
 *   node --no-warnings electron/runaFiles.test.mjs
 */

import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureUserVault, resolveUnderVault, setVaultUser, userVaultFolder } from "./runaFiles.ts";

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

const userData = mkdtempSync(join(tmpdir(), "runa-vault-"));
const app = { getPath: () => userData, isPackaged: false };

console.log("runaFiles");

test("nobody signed in means no folder at all", () => {
  setVaultUser(null);
  const r = resolveUnderVault(app, "notes.txt");
  assert.equal(r.ok, false);
  assert.match(r.error, /Sign in/);
  assert.equal(ensureUserVault(app), null);
});

test("each person gets a separate folder; one cannot reach the other's files", () => {
  setVaultUser("ana@pcu.edu.ph");
  const a = resolveUnderVault(app, "essay.txt");
  assert.equal(a.ok, true);
  writeFileSync(a.absolute, "Ana's work");

  setVaultUser("ben@pcu.edu.ph");
  const b = resolveUnderVault(app, "essay.txt");
  assert.equal(b.ok, true);
  assert.notEqual(b.absolute, a.absolute);
  assert.equal(existsSync(b.absolute), false, "Ben does not see Ana's file under the same name");
  for (const attempt of ["../" + userVaultFolder("ana@pcu.edu.ph") + "/essay.txt", "..\\essay.txt", a.absolute]) {
    assert.equal(resolveUnderVault(app, attempt).ok, false, attempt);
  }
});

test("folder names are readable, stable and do not collide for similar addresses", () => {
  assert.match(userVaultFolder("Ana.Cruz@pcu.edu.ph"), /^ana\.cruz-[0-9a-f]{8}$/);
  assert.equal(userVaultFolder("ana@pcu.edu.ph"), userVaultFolder(" ANA@pcu.edu.ph "));
  assert.notEqual(userVaultFolder("ana@pcu.edu.ph"), userVaultFolder("ana@other.edu"));
  assert.match(userVaultFolder("guest-ABC123-1@runa.access"), /^guest-abc123-1-[0-9a-f]{8}$/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
