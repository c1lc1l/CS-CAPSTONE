/**
 * The packaging step of `npm run build:win`, after the sidecar is verified and the app is built.
 *
 *   release/rc-<version>       the per-user installer, its unpacked folder, manifest and hashes
 *   release/harness-<version>  the test build: the same code with runaTestHarness set in its package.json,
 *                              so it alone accepts the switches the packaged tests need. Never distributed.
 *
 * A version that has already been built is refused, so an earlier candidate can never be overwritten.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function releaseDirs(version) {
  return { rc: `release/rc-${version}`, harness: `release/harness-${version}` };
}

export function electronBuilderArgs(version) {
  const { rc, harness } = releaseDirs(version);
  return [
    ["--win", "nsis", `--config.directories.output=${rc}`],
    ["--win", "--dir", `--config.directories.output=${harness}`, "--config.extraMetadata.runaTestHarness=true"],
  ];
}

function main() {
  const { version } = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const { rc } = releaseDirs(version);
  if (existsSync(path.join(ROOT, rc))) {
    console.error(`\n${rc} already exists. A built candidate is never replaced: give this one a new version in package.json.\n`);
    return 1;
  }
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const args of electronBuilderArgs(version)) {
    execFileSync("npx", ["electron-builder", ...args], { cwd: ROOT, stdio: "inherit", shell: true, env });
  }
  execFileSync("node", ["--no-warnings", "scripts/release_manifest.mjs", rc], { cwd: ROOT, stdio: "inherit", shell: true });
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
