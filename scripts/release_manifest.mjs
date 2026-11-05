/**
 * Release-candidate checks and manifest. Run by `npm run build:win`.
 *
 *   node --no-warnings scripts/release_manifest.mjs --preflight   before building: source must be committed
 *   node --no-warnings scripts/release_manifest.mjs release/rc-<version>    after packaging: proves what was packaged
 *
 * After packaging it refuses unless the packaged sidecar and main process are byte-for-byte the ones just
 * built and verified, then writes release-manifest.json and SHA256SUMS.txt. It records hashes only: never
 * the contents of runa.config.json.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** What goes into the exe. The thesis documents at the repository root are deliberately not here. */
export const SOURCE_PATHS = ["electron", "src", "python-service", "ml", "aws/lambda", "scripts", "package.json", "package-lock.json", "index.html", "vite.config.mjs", "tsconfig.json", "tsconfig.electron.json"];
const LAMBDAS = ["runa_audit_handler.py", "runa_policy_handler.py", "runa_approvals_handler.py", "runa_ai_task_handler.py"];

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
/** Hash with LF endings: git stores LF, a Windows checkout has CRLF, and a deployed zip may have either. */
export const sha256Lf = (buf) => sha256(Buffer.from(buf.toString("latin1").replace(/\r\n/g, "\n"), "latin1"));

const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

export function sourceState(root = ROOT) {
  const dirty = git(["status", "--porcelain", "--", ...SOURCE_PATHS], root).split("\n").filter(Boolean);
  return { commit: git(["rev-parse", "HEAD"], root), sourceClean: dirty.length === 0, dirty };
}

/** Problems with a packaged folder, as plain sentences; empty means it is the build that was verified. */
export async function packagedProblems(outDir, root = ROOT, asar = require("@electron/asar"), readFuses = packagedFuses) {
  const problems = [];
  const unpacked = path.join(outDir, "win-unpacked", "resources");
  const builtSidecar = path.join(root, "python-service", "service");
  const packedSidecar = path.join(unpacked, "python-service", "service");
  for (const file of ["service.exe", "BUILD_INFO.json"]) {
    const a = path.join(builtSidecar, file);
    const b = path.join(packedSidecar, file);
    if (!existsSync(a)) problems.push(`the verified sidecar has no ${file}`);
    else if (!existsSync(b)) problems.push(`the package has no sidecar ${file}`);
    else if (sha256(readFileSync(a)) !== sha256(readFileSync(b))) problems.push(`the packaged sidecar ${file} is not the verified one`);
  }
  const archive = path.join(unpacked, "app.asar");
  if (!existsSync(archive)) return [...problems, "the package has no app.asar"];
  const list = asar.listPackage(archive);
  const entry = list.find((f) => f.replaceAll("\\", "/") === "/dist-electron/electron/main.js");
  if (!entry) problems.push("the package has no main process");
  else if (sha256(asar.extractFile(archive, entry.slice(1))) !== sha256(readFileSync(path.join(root, "dist-electron", "electron", "main.js")))) {
    problems.push("the packaged main process is not the one just built");
  }
  if (!list.some((f) => f.endsWith("runa.config.json"))) problems.push("the package has no built-in configuration");
  const packed = JSON.parse(asar.extractFile(archive, "package.json").toString("utf8"));
  if ("runaTestHarness" in packed) problems.push("this is the test build, which accepts debugging switches");
  if (packed.version !== JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version) problems.push("the packaged version is not this source's version");
  const fuses = await readFuses(outDir);
  for (const [name, wanted] of Object.entries(REQUIRED_FUSES)) {
    if (fuses[name] !== wanted) problems.push(`fuse ${name} should be ${wanted ? "on" : "off"}`);
  }
  return problems;
}

/** Off: ways to run the binary as something else. On: only the checked app.asar may load. */
export const REQUIRED_FUSES = {
  RunAsNode: false,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  EnableEmbeddedAsarIntegrityValidation: true,
  OnlyLoadAppFromAsar: true,
};

const FUSE_ON = 49; // the byte "1" in the binary's fuse wire; the package does not export this

export async function packagedFuses(outDir) {
  const { FuseV1Options, getCurrentFuseWire } = require("@electron/fuses");
  const exe = readdirSync(path.join(outDir, "win-unpacked")).find((f) => f.toLowerCase().endsWith(".exe"));
  const wire = await getCurrentFuseWire(path.join(outDir, "win-unpacked", exe));
  return Object.fromEntries(Object.keys(REQUIRED_FUSES).map((name) => [name, wire[FuseV1Options[name]] === FUSE_ON]));
}

export async function buildManifest(outDir, root = ROOT, readFuses = packagedFuses) {
  const unpacked = path.join(outDir, "win-unpacked", "resources");
  const exes = readdirSync(outDir).filter((f) => f.toLowerCase().endsWith(".exe"));
  if (exes.length !== 1) throw new Error(`expected one exe in ${outDir}, found ${exes.length}`);
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const { commit, sourceClean } = sourceState(root);
  const version = (name) => JSON.parse(readFileSync(path.join(root, "node_modules", name, "package.json"), "utf8")).version;
  const lambdaDir = path.join(root, "aws", "lambda");
  return {
    generatedAt: new Date().toISOString(),
    app: { name: pkg.name, version: pkg.version },
    packaging: "NSIS per-user installer: no administrator rights, installs under %LOCALAPPDATA%\\Programs",
    fuses: await readFuses(outDir),
    git: { commit, sourceClean },
    tools: { node: process.version, electron: version("electron"), electronBuilder: version("electron-builder") },
    sidecar: JSON.parse(readFileSync(path.join(unpacked, "python-service", "service", "BUILD_INFO.json"), "utf8")),
    files: {
      exe: { name: exes[0], sha256: sha256(readFileSync(path.join(outDir, exes[0]))) },
      appAsar: { sha256: sha256(readFileSync(path.join(unpacked, "app.asar"))) },
      sidecarExe: { sha256: sha256(readFileSync(path.join(unpacked, "python-service", "service", "service.exe"))) },
    },
    // What this build expects of the cloud. Compare with the deployed functions, LF-normalised.
    lambdaSourcesLfSha256: Object.fromEntries(LAMBDAS.map((f) => [f, sha256Lf(readFileSync(path.join(lambdaDir, f)))])),
  };
}

async function main(args) {
  if (args[0] === "--preflight") {
    const { commit, sourceClean, dirty } = sourceState();
    if (!sourceClean) {
      console.error(`\nA release candidate must come from a commit. Uncommitted source:\n  ${dirty.join("\n  ")}\n`);
      return 1;
    }
    console.log(`source is committed at ${commit}`);
    return 0;
  }
  if (!args[0]) {
    console.error("usage: release_manifest.mjs --preflight | <release folder>");
    return 1;
  }
  const outDir = path.resolve(args[0]);
  const problems = await packagedProblems(outDir);
  if (problems.length > 0) {
    console.error(`\nThis package must not be distributed:\n  ${problems.join("\n  ")}\n`);
    return 1;
  }
  const manifest = await buildManifest(outDir);
  writeFileSync(path.join(outDir, "release-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(path.join(outDir, "SHA256SUMS.txt"), `${manifest.files.exe.sha256} *${manifest.files.exe.name}\n`);
  console.log(`manifest written for ${manifest.files.exe.name}\ncommit  ${manifest.git.commit}\nsha256  ${manifest.files.exe.sha256}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
