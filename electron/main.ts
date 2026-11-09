import {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  nativeImage,
  shell,
  dialog,
  clipboard,
  powerMonitor,
  net,
} from "electron";
import { createServer as createTcpServer } from "net";
import path from "path";
import os from "os";
import { spawn, execFile, execFileSync, ChildProcess } from "child_process";
import { randomUUID, createHash } from "crypto";
const Store = require("electron-store");
import fsSync from "fs";
import {
  ensureVaultExists,
  ensureUserVault,
  setVaultUser,
  resolveUnderVault,
  sessionRelativeFolder,
  MAX_TEXT_FILE_BYTES,
} from "./runaFiles";
import { createStudentRuntimeEnforcement } from "./enforcement/studentRuntimeEnforcement";
import { createExamModeController, type ExamState } from "./enforcement/examMode";
import {
  CONTAINMENT_ACTIONS,
  describeDispatchTarget,
  dispatchTargetFor,
  isTargetMine,
  type DispatchTarget,
} from "./enforcement/dispatchTarget";
import {
  resolveProfile,
  validateDesignation,
  type StationRecord,
} from "./enforcement/stationDesignation";
import { sealRow, verifyAuditChain } from "./auditChain";
import { beginGoogleSignIn, choosePrivateBrowser, SignInFailure, type PendingSignIn } from "./auth/googleSignIn";
import {
  failOpenStarted,
  gateState,
  idleDecision,
  isExpired,
  shouldEndSession,
  idleLimitFor,
} from "./auth/sessionPolicy";
import { parseMachineGuid, MACHINE_GUID_KEY } from "./enforcement/machineId";
import { buildCloudHeaders, clockOffsetFromDate, isSessionRejected, isThrottled, retryDelayMs, THROTTLE_RETRIES } from "./cloudAuth";
import { applyPackagedConfig, parsePackagedConfig } from "./packagedConfig";
import { enqueue, isPermanentRefusal, uploadPlan, type PendingUpload } from "./auditUpload";
import { approverOf, NOT_PENDING, proposerOf, reviewerOf } from "./approvalAuth";
import { mayWriteAuditRow } from "./auditActor";
import { evidenceForAudit } from "./auditPrivacy";
import { persistBlockedDomain } from "./blocklistPersist";
import { findPdfExport, footerHtml, parsePdfRequest, PDF_EXPORT_EVENT, readPdfStamp, reportHtml } from "./attendancePdf";
import { createStartupTimer } from "./startupTimings";
import { focusExistingWindow } from "./singleInstance";
import { HARNESS_SWITCHES, refusedLaunchArgs } from "./launchGuard";
import { READ_OPS, createCloudScheduler } from "./cloudScheduler";
import {
  mayMergeLocalAttendance,
  NOT_PERMITTED,
  recordViewer,
  SIGN_IN_REQUIRED,
  visibleAuditRows,
  visibleCachedClasses,
  visibleQueueRows,
  type RecordRole,
  type RecordViewer,
} from "./recordAccess";
import { decideInCloud, sameDecision, sameLatestComment, type CloudQueue, type DecisionFailure } from "./approvalDecision";
import { pageBackInTime } from "./auditPaging";
import { SIDECAR_TOKEN, sidecarHeaders } from "./sidecarAuth";
import { buildSessionRecord } from "../src/app/agentic/sessionFeatures";
import {
  disableClipboardHistory,
  restoreClipboardHistory,
  type ClipboardHistoryBackup,
  type RegExec,
} from "./enforcement/clipboardHistory";

/** Set only in the separate test build (scripts/build_release.mjs), inside the integrity-checked app.asar. */
const TEST_HARNESS: boolean = (() => {
  try {
    return JSON.parse(fsSync.readFileSync(path.join(app.getAppPath(), "package.json"), "utf8")).runaTestHarness === true;
  } catch {
    return false;
  }
})();

// The very first thing Runa does. A packaged build takes no switches: Chromium opens a debugging port
// after this file runs, so leaving here means nothing ever listens (see launchGuard.ts).
const refusedArgs = app.isPackaged
  ? refusedLaunchArgs([...process.argv.slice(1), ...process.execArgv], TEST_HARNESS ? HARNESS_SWITCHES : [], (s) => app.commandLine.hasSwitch(s))
  : [];
if (refusedArgs.length > 0) app.exit(1);

// A second launch shares this PC's store with the running app, so it must leave before it touches
// anything: app.quit() would fire before-quit, whose cleanup signs out the student still using the first
// window and closes their attendance. app.exit() skips that, and before the app is ready it ends the
// process at once (electron/integration/realElectron.test.mjs).
const isPrimaryInstance = refusedArgs.length === 0 && app.requestSingleInstanceLock();
if (!isPrimaryInstance) app.exit(0);

/** A packaged build reads no .env: a file beside the exe must not be able to change what it trusts. */
function loadRootEnvFile(): void {
  if (app.isPackaged) return;
  const candidates = [path.join(process.cwd(), ".env"), path.join(app.getAppPath(), ".env"), path.join(path.dirname(app.getAppPath()), ".env")];
  const envPath = candidates.find((p) => fsSync.existsSync(p));
  if (!envPath) return;
  try {
    const raw = fsSync.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      const value = trimmed.slice(idx + 1).trim().replace(/^"(.*)"$/, "$1");
      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    console.log(`[main] Loaded environment variables from ${envPath}`);
  } catch (e) {
    console.warn("[main] Failed loading root .env:", e);
  }
}

loadRootEnvFile();

/**
 * Settings built into the app (runa.config.json, packed at build time), so a PC needs no .env.
 * A real environment variable still wins; it grants nothing, since the Lambdas decide what a key may do.
 */
function loadPackagedConfig(): void {
  const candidates = [path.join(app.getAppPath(), "runa.config.json"), path.join(process.resourcesPath, "runa.config.json")];
  const file = candidates.find((p) => fsSync.existsSync(p));
  if (!file) return;
  try {
    const { values, problems } = parsePackagedConfig(fsSync.readFileSync(file, "utf8"));
    if (problems.length > 0) console.warn("[main] runa.config.json has problems:", problems.join(" "));
    const applied = applyPackagedConfig(process.env, values);
    if (applied.length > 0) console.log(`[main] Using built-in settings for: ${applied.join(", ")}`);
  } catch (e) {
    console.warn("[main] Failed reading runa.config.json:", e);
  }
}

loadPackagedConfig();

// ─────────────────────────────────────────────
//  Types (mirror src/app/agentic/types.ts — main stays self-contained)
// ─────────────────────────────────────────────
type RiskTier = "low" | "medium" | "high";
type Role = "student" | "admin" | "professor";
type ActorRole = "student" | "admin" | "professor" | "system" | "agent";

type ActionType =
  | "chat_response"
  | "audit_query"
  | "view_policy"
  | "health_check"
  | "recommend_action"
  | "draft_policy"
  | "mark_notification"
  | "runa_delete_within_vault"
  | "runa_create_folder"
  | "runa_write_file"
  | "runa_move_within_vault"
  | "runa_read_file"
  | "student_hitl_escalation"
  | "wipe_terminal"
  | "lock_cluster"
  | "terminate_session"
  | "quarantine_usb"
  | "force_logout"
  | "enforce_blocklist";

interface AgentAction {
  type: ActionType;
  scope: "self" | "session" | "lab" | "system";
  reversible: boolean;
  payload: Record<string, unknown>;
  confidence?: number;
  reasoning: string;
}

type ApprovalStatus = "pending" | "approved" | "rejected" | "info_requested";

/**
 * Where an approved action runs. Approval happens on the admin's machine, but
 * containment and student vault actions must take effect on the student's
 * machine, so they are handed off through the shared approvals queue.
 */
interface DispatchExecution {
  userId: string;
  workstation: string;
  at: number;
  ok: boolean;
  message: string;
}

interface ApprovalDispatch {
  target: DispatchTarget;
  dispatchedAt: number;
  executions?: DispatchExecution[];
}

interface ApprovalDecision {
  decidedAt: number;
  decidedByUserId: string;
  comment?: string;
  dispatch?: ApprovalDispatch;
}

interface ApprovalComment {
  at: number;
  byUserId: string;
  text: string;
}

interface ApprovalEvidence {
  scanResult?: unknown;
  aiConfidence?: number;
  sourceAlert?: string;
}

interface ApprovalRequest {
  id: string;
  createdAt: number;
  requesterId: string;
  requesterRole: Role;
  action: AgentAction;
  riskTier: RiskTier;
  evidence?: ApprovalEvidence;
  status: ApprovalStatus;
  decision?: ApprovalDecision;
  comments?: ApprovalComment[];
}

type ExecutionStatus = "executed" | "rejected" | "hard_failed" | "simulated" | "dispatched";

interface ActionExecutionResult {
  ok: boolean;
  status: ExecutionStatus;
  message: string;
  evidence?: Record<string, unknown>;
}

interface AuditRow {
  id: number;
  createdAt: number;
  eventType: string;
  /** Short human-readable line for operators (mirrors DB `event_description`). */
  eventDescription?: string;
  /** Canonical threat level for this row (mirrors DB `threat_level`). */
  threatLevel?: RiskTier;
  actorUserId: string;
  actorRole: ActorRole;
  detail: string;
  approvalId?: string;
  approverUserId?: string;
  riskTier?: RiskTier;
  confidenceScore?: number;
  /** Machine that wrote the row: hostname@comlab. Lets session features see one account on several PCs. */
  workstationId?: string;
  /** SHA-256 of the preceding row's rowHash. GENESIS_HASH for the first row. */
  prevHash?: string;
  /** SHA-256 over this row's canonical content plus prevHash. */
  rowHash?: string;
}

/** User-added OS shortcuts (.exe / .lnk); not pre-seeded by app defaults. */
interface LabShortcutRow {
  id: string;
  label: string;
  targetPath: string;
}

interface LabStationProfile {
  comlabId: string;
  workstationLabel: string;
}

interface StoreSchema {
  session: {
    userId: string;
    role: Role;
    token: string;
    expiresAt: number;
    displayName?: string;
  } | null;
  /** This machine's comlab + PC label (student attendance / institutional reporting). */
  labStationProfile: LabStationProfile;
  /** True when an admin has assigned this machine's comlab + PC label; students cannot change it. */
  stationManaged: boolean;
  settings: {
    kioskMode: boolean;
    /** Show a full-screen sign-in until someone signs in. Set remotely per PC from the Stations panel. */
    lockUntilSignIn: boolean;
    /** Launch Runa when Windows signs in, so lab PCs come up ready without a manual start. */
    autoStart: boolean;
    theme: "dark" | "light";
    notifications: boolean;
  };
  /** Dynamic list of lab / IDE shortcuts (add via UI). */
  labShortcuts: LabShortcutRow[];
  auditLog: AuditRow[];
  approvalsQueue: ApprovalRequest[];
  blockedDomains: string[];
  quarantinedUsbEvents: Array<{
    at: number;
    device: string;
    reason: string;
    approvalId?: string;
  }>;
  /** Offline-first attendance cache. `synced` is local bookkeeping, stripped before returning to renderer. */
  attendanceSessions: AttendanceSessionRow[];
  /** Last class list fetched from the cloud, so check-in can resolve the class while offline. */
  classesCache: ClassRow[];
  /** Last exam-mode state seen for this machine's comlab, used when the cloud is unreachable. */
  examModeCache: ExamState | null;
  /** Registry value saved while exam mode has Windows clipboard history off; restored on end or next start. */
  clipboardHistoryBackup: ClipboardHistoryBackup | null;
  /** Approval ids this machine has already executed from the shared queue, so none runs twice. */
  executedDispatchIds: string[];
  /** Audit rows the cloud has not received yet, with the session token they were written under. */
  auditPending: PendingUpload[];
  /** 2 once this PC's audit log holds only rows written here, in order (see upgradeAuditChain). */
  auditChainVersion?: number;
  /** The log as it was before that upgrade, kept for reference; it is not verified. */
  auditLogLegacy?: AuditRow[];
}

interface AttendanceSessionRow {
  id: string;
  studentEmail: string;
  comlabId: string;
  comlabLabel: string;
  workstationLabel: string;
  professorName: string;
  /** Class this check-in was resolved to (null for walk-ins with no scheduled class). */
  classId?: number | null;
  timeIn: string;
  timeOut: string | null;
  lastSeenAt: string | null;
  synced: boolean;
  /** The session this row was recorded under: the cloud accepts a replay only with it. Dropped once the row is settled. */
  token?: string;
}

interface ClassRow {
  id: number;
  courseCode: string;
  section: string;
  subject: string;
  professorEmail: string;
  professorName: string;
  comlabId: string;
  days: number[];
  startTime: string;
  endTime: string;
  lateGraceMin: number;
  term: string;
  /** Present only for an administrator or the class's professor; never kept on the PC. */
  joinCode?: string;
  facultyCode?: string;
}

interface RosterRow {
  studentEmail: string;
  studentNo: string;
  fullName: string;
}

// ─────────────────────────────────────────────
//  Constants
// ─────────────────────────────────────────────
// Never true in a packaged build: it loads the window from localhost and opens DevTools.
const IS_DEV = !app.isPackaged && process.env.NODE_ENV === "development";
/** Port of the local Python sidecar: 5001 unless something else holds it (chosen at start-up). */
let pythonPort = Number(process.env.FLASK_PORT) || 5001;
const VITE_DEV_SERVER_URL = "http://localhost:5173";
/** Prefer loopback IPv4 — avoids Windows resolving `localhost` to ::1 while Flask binds 127.0.0.1. */
function pythonBaseUrl(): string {
  return `http://127.0.0.1:${pythonPort}`;
}

// shortcut: appends about 0.6 KB per launch and is never rotated; add rotation if kept after the pilot.
const startupMark = createStartupTimer(Date.now() - Math.round(process.uptime() * 1000), (line) =>
  fsSync.appendFileSync(path.join(app.getPath("userData"), "startup-timings.log"), line),
);
startupMark("main_loaded");

/** Startup diagnostics only: when the local protection service first answers, and with which models. */
async function timeSidecarReady(): Promise<void> {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${pythonBaseUrl()}/health`, { headers: sidecarHeaders(), signal: AbortSignal.timeout(2_000) });
      if (res.ok) {
        const h = (await res.json()) as { models?: { url?: { loaded?: boolean }; behavioral?: { loaded?: boolean } }; build?: { sourceFingerprint?: string } };
        startupMark("sidecar_ready", `url_model=${h.models?.url?.loaded === true} behavioral_model=${h.models?.behavioral?.loaded === true} build=${String(h.build?.sourceFingerprint ?? "unknown").slice(0, 12)}`);
        return;
      }
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  startupMark("sidecar_not_ready_after_180s");
}

/** True if nothing on this PC is listening on the port. */
function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createTcpServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

/** The preferred port if it is free, otherwise any free port the system hands out. */
async function pickSidecarPort(preferred: number): Promise<number> {
  if (await portIsFree(preferred)) return preferred;
  return new Promise((resolve) => {
    const srv = createTcpServer();
    srv.once("error", () => resolve(preferred));
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : preferred;
      srv.close(() => resolve(port));
    });
  });
}

// Optional brand icon. If the asset is missing we silently fall back
// to Electron's default icon and skip the system tray (acceptable per
// sprint/decision-tree.md §8 — tray is a Day-1 nice-to-have).
// __dirname after compile is dist-electron/electron/, so we walk up
// two levels to reach the repo root before descending into src/.
const ICON_PATH = path.join(__dirname, "..", "..", "src", "imports", "image.png");
const HAS_ICON = fsSync.existsSync(ICON_PATH);

// ─────────────────────────────────────────────
//  Persistent store (electron-store)
// ─────────────────────────────────────────────
const store = new Store({
  defaults: {
    session: null,
    labStationProfile: { comlabId: "08", workstationLabel: "PC-01" } satisfies LabStationProfile,
    stationManaged: false,
    settings: {
      kioskMode: false,
      lockUntilSignIn: false,
      autoStart: false,
      theme: "dark",
      notifications: true,
    },
    labShortcuts: [] as LabShortcutRow[],
    auditLog: [] as AuditRow[],
    approvalsQueue: [] as ApprovalRequest[],
    blockedDomains: [] as string[],
    quarantinedUsbEvents: [] as Array<{
      at: number;
      device: string;
      reason: string;
      approvalId?: string;
    }>,
    attendanceSessions: [] as AttendanceSessionRow[],
    classesCache: [] as ClassRow[],
    examModeCache: null as ExamState | null,
    clipboardHistoryBackup: null as ClipboardHistoryBackup | null,
    executedDispatchIds: [] as string[],
    auditPending: [] as PendingUpload[],
  },
});

function normalizeDomain(input: string): string {
  const raw = String(input || "").trim().toLowerCase();
  if (!raw) return "";
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    return new URL(withScheme).hostname.replace(/^www\./, "");
  } catch {
    return raw.replace(/^www\./, "").split("/")[0];
  }
}

function readLabShortcuts(): LabShortcutRow[] {
  const raw = store.get("labShortcuts") as unknown;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (r): r is LabShortcutRow =>
      Boolean(r) &&
      typeof (r as LabShortcutRow).id === "string" &&
      typeof (r as LabShortcutRow).label === "string" &&
      typeof (r as LabShortcutRow).targetPath === "string",
  );
}

/** One-time migration from legacy `labAppShortcuts` record → `labShortcuts` list. */
function migrateLabShortcuts(): void {
  let rows = readLabShortcuts();
  const bag = store.store as Record<string, unknown>;
  const legacy = bag.labAppShortcuts as Record<string, string> | undefined;
  if (
    rows.length === 0 &&
    legacy &&
    typeof legacy === "object" &&
    Object.keys(legacy).length > 0
  ) {
    const labels: Record<string, string> = {
      vscode: "VS Code",
      intellij: "IntelliJ IDEA",
      netbeans: "NetBeans",
      blender: "Blender",
      inkscape: "Inkscape",
      chrome: "Google Chrome",
      terminal: "Terminal",
      explorer: "File Explorer",
    };
    rows = Object.entries(legacy).map(([key, targetPath]) => ({
      id: randomUUID(),
      label: labels[key] ?? key,
      targetPath: String(targetPath).trim(),
    }));
    store.set("labShortcuts", rows);
  }
  if (!Array.isArray(store.get("labShortcuts"))) {
    store.set("labShortcuts", rows);
  }
  if ("labAppShortcuts" in bag) {
    (store as unknown as { delete: (key: string) => void }).delete("labAppShortcuts");
  }
}

/** Rolling in-app audit row cap. Export / archive for thesis retention policy as needed. */
const AUDIT_LIMIT = 500;
const QUEUE_LIMIT = 100;
const CONFIDENCE_THRESHOLD = 0.7;
// The test build alone may be pointed at a local stand-in for the cloud.
const TEST_CLOUD = TEST_HARNESS ? (process.env.RUNA_TEST_CLOUD ?? "").replace(/\/+$/, "") : "";
const CLOUD_ENDPOINTS = TEST_CLOUD
  ? { approvals: `${TEST_CLOUD}/approvals`, audit: `${TEST_CLOUD}/audit`, policy: `${TEST_CLOUD}/policy` }
  : {
      // Demo cloud migration: set your deployed Lambda Function URLs here.
      approvals: "https://xvmsr6zgkb7p44xjv6frcktxoi0yunah.lambda-url.ap-southeast-1.on.aws/",
      audit: "https://zypg5u4vstffgujnvbp4yxtaly0hoill.lambda-url.ap-southeast-1.on.aws/",
      policy: "https://ayjccryrs24b7ckhiol3b7mrlm0xobcp.lambda-url.ap-southeast-1.on.aws/",
    };

const CLOUD_TIMEOUT_MS = 15_000;

const COMLAB_STATION_IDS = ["08", "09", "10", "11", "12"] as const;

/** When the cloud last answered at all. Drives the sign-in gate's fail-open. */
let cloudLastReachedAt = Date.now();

/**
 * Cloud requests go through Chromium's network stack (Electron's net.fetch): it follows the Windows
 * proxy settings and trusts the Windows certificate store, which a school network with a proxy or
 * HTTPS inspection needs. Before the app is ready only Node's fetch is available.
 */
function cloudFetch(url: string, init: RequestInit): Promise<Response> {
  return app.isReady() ? (net.fetch(url, init as never) as unknown as Promise<Response>) : fetch(url, init);
}

/** Server clock minus this PC's clock, learned from response Date headers (0 until the first answer). */
let clockOffsetMs = 0;
let clockOffsetKnown = false;

/** "Now" on the server's clock. Exam end times come from the server, so they are compared with this. */
function serverNow(): number {
  return Date.now() + clockOffsetMs;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("The operation was aborted due to timeout")), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

const cloudTraffic = createCloudScheduler();

/**
 * Every cloud request. Reads are shared, limited and held back while the cloud is out of capacity
 * (cloudScheduler.ts) and get one retry on a 429. Everything else is sent at once with the full retries,
 * so sign-ins and attendance never wait behind a dashboard.
 */
function cloudCall<T>(
  url: string,
  body: Record<string, unknown>,
  method: "POST" | "GET" = "POST",
  opts: { anonymous?: boolean; token?: string | null } = {},
): Promise<T> {
  if (!READ_OPS.has(String(body.op))) {
    cloudTraffic.wrote();
    return cloudSend<T>(url, body, method, opts, THROTTLE_RETRIES);
  }
  if (cloudTraffic.coolingDown()) return Promise.reject(new Error("server_busy"));
  const who = opts.anonymous ? "" : (opts.token ?? store.get("session")?.token ?? "");
  return cloudTraffic.read<T>(`${url}\0${who}\0${JSON.stringify(body)}`, () => cloudSend<T>(url, body, method, opts, 1));
}

async function cloudSend<T>(
  url: string,
  body: Record<string, unknown>,
  method: "POST" | "GET",
  opts: { anonymous?: boolean; token?: string | null },
  retries: number,
): Promise<T> {
  if (!url || url.includes("REPLACE_")) {
    throw new Error("Cloud endpoint URL is not configured in electron/main.ts.");
  }
  // The shared key identifies this app; the session token (issued by the cloud after sign-in)
  // identifies the person. The desktop never states a role itself.
  // `anonymous` sends the shared key only (the machine role), for calls made after a token has died.
  const sessionToken = (store.get("session")?.token as string | undefined) ?? null;
  const sentToken = opts.anonymous ? null : opts.token !== undefined ? opts.token : sessionToken;
  const headers = buildCloudHeaders(process.env.RUNA_API_KEY ?? "", sentToken);
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);
    const sentAt = Date.now();
    let res: Response;
    let text: string;
    try {
      res = await withTimeout(
        cloudFetch(url, {
          method,
          headers,
          body: method === "GET" ? undefined : JSON.stringify(body),
          signal: controller.signal,
        }),
        CLOUD_TIMEOUT_MS + 1_000,
      );
      text = await res.text();
    } finally {
      clearTimeout(t);
    }
    const offset = clockOffsetFromDate(res.headers.get("date"), sentAt, Date.now());
    if (offset !== null) {
      clockOffsetMs = clockOffsetKnown ? Math.round(clockOffsetMs * 0.7 + offset * 0.3) : Math.round(offset);
      clockOffsetKnown = true;
    }
    cloudLastReachedAt = Date.now(); // any HTTP answer means the network works
    startupMark("cloud_first_answer", `status=${res.status}`);
    // Lambda is out of concurrent executions: the request never ran, so it is safe to send again.
    if (isThrottled(res.status)) {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, retryDelayMs(attempt)));
        continue;
      }
      cloudTraffic.throttled();
      throw new Error("server_busy");
    }
    cloudTraffic.answered();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(`Cloud endpoint returned non-JSON response (${res.status}).`);
      }
    }
    if (!res.ok) {
      const msg = typeof parsed === "object" && parsed && "error" in parsed
        ? String((parsed as { error: unknown }).error)
        : `HTTP ${res.status}`;
      // The cloud no longer accepts this person's token (expired or revoked): end the session.
      // Only when it was this session's own token: an old token replayed from the upload queue says nothing about it.
      if (sentToken && sentToken === sessionToken && isSessionRejected(res.status, msg)) void endSession("rejected");
      throw new Error(msg);
    }
    return parsed as T;
  }
}

/** An attendance write the cloud refused with HTTP 200 and `ok: false` was not delivered (R-20). */
function throwIfRefused(data: { ok?: boolean; error?: string } | null | undefined, op: string): void {
  if (data && data.ok === false) throw new Error(data.error ?? `${op} failed`);
}

/** Closes the signed-in student's session in the cloud. The session decides whose and where. */
async function attendanceCheckOutCloud(): Promise<void> {
  throwIfRefused(await cloudCall<{ ok?: boolean; error?: string }>(CLOUD_ENDPOINTS.audit, { op: "attendance_check_out" }), "attendance_check_out");
}

async function attendanceListCloud(
  comlabId: string,
  limit: number,
  extra: { classId?: number; since?: string } = {},
): Promise<unknown[]> {
  const data = await cloudCall<{ ok?: boolean; rows?: unknown[] }>(CLOUD_ENDPOINTS.audit, {
    op: "attendance_list",
    comlabId,
    limit,
    ...extra,
  });
  return Array.isArray(data.rows) ? data.rows : [];
}

const ATTENDANCE_LIMIT = 500;

/** Sessions with no heartbeat for this long are closed (lid shut, power cut, crash). */
const ATTENDANCE_STALE_MIN = 20;
let lastStaleSweepAt = 0;

/** Asks the cloud to close abandoned sessions at their last-seen time. At most once every 2 minutes per machine. */
async function sweepStaleAttendance(): Promise<void> {
  const now = Date.now();
  if (now - lastStaleSweepAt < 120_000) return;
  lastStaleSweepAt = now;
  try {
    await cloudCall(CLOUD_ENDPOINTS.audit, { op: "attendance_close_stale", staleMinutes: ATTENDANCE_STALE_MIN });
  } catch (e) {
    console.warn("[main] sweepStaleAttendance failed:", e);
  }
}

function getLocalAttendance(): AttendanceSessionRow[] {
  const v = store.get("attendanceSessions") as AttendanceSessionRow[] | undefined;
  return Array.isArray(v) ? v : [];
}

function setLocalAttendance(rows: AttendanceSessionRow[]): void {
  store.set("attendanceSessions", rows.slice(-ATTENDANCE_LIMIT));
}

/** The cloud has this row. The token is kept only while the session is open, for a later check-out. */
function settleAttendance(id: string): void {
  setLocalAttendance(getLocalAttendance().map((r) => (r.id === id ? { ...r, synced: true, token: r.timeOut ? undefined : r.token } : r)));
}

function attendanceDedupeKey(row: { studentEmail?: string; comlabId?: string; timeIn?: string | null }): string {
  return `${row.studentEmail ?? ""}\0${row.comlabId ?? ""}\0${row.timeIn ?? ""}`;
}

/** Closes the most recent open local session for a student in a lab, if any. Returns its id. */
function closeLocalOpenAttendanceSession(studentEmail: string, comlabId: string): string | null {
  const nowIso = new Date().toISOString();
  const rows = getLocalAttendance();
  let matchedId: string | null = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].studentEmail === studentEmail && rows[i].comlabId === comlabId && !rows[i].timeOut) {
      matchedId = rows[i].id;
      break;
    }
  }
  if (matchedId) {
    setLocalAttendance(
      getLocalAttendance().map((r) =>
        r.id === matchedId ? { ...r, timeOut: nowIso, lastSeenAt: nowIso, synced: false } : r,
      ),
    );
  }
  return matchedId;
}

let attendanceFlushBusy = false;

/**
 * Best-effort push of session records recorded while offline. Stops at the first failure in a pass
 * (the cloud is likely still down) rather than retrying every row. Each row goes up under the session
 * it was recorded in, which may be long over: the cloud checks that token and holds the row to it, so
 * the shared key alone cannot write attendance. A row the cloud refuses for good is kept here and logged.
 */
async function flushPendingAttendance(): Promise<void> {
  if (attendanceFlushBusy) return;
  attendanceFlushBusy = true;
  try {
    const pending = getLocalAttendance()
      .filter((r) => !r.synced)
      .sort((a, b) => a.timeIn.localeCompare(b.timeIn));
    for (const row of pending) {
      try {
        if (!row.token) throw new Error("forbidden"); // written by a build that did not keep the session
        const replayed = await cloudCall<{ ok?: boolean; error?: string }>(CLOUD_ENDPOINTS.audit, {
          op: "attendance_replay",
          token: row.token,
          row: { opId: String(row.id), studentEmail: row.studentEmail, comlabId: row.comlabId, classId: row.classId ?? null, timeIn: row.timeIn, timeOut: row.timeOut },
        }, "POST", { anonymous: true });
        throwIfRefused(replayed, "attendance_replay");
        settleAttendance(row.id);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!isPermanentRefusal(msg)) {
          console.warn("[main] flushPendingAttendance: still offline, will retry later:", e);
          break;
        }
        setLocalAttendance(getLocalAttendance().map((r) => (r.id === row.id ? { ...r, synced: true, token: undefined } : r)));
        logEvent({
          eventType: "attendance_replay_refused",
          eventDescription: "The cloud refused an attendance record kept on this PC; it stays in the local copy only.",
          threatLevel: "medium",
          detail: JSON.stringify({ comlabId: row.comlabId, classId: row.classId ?? null, timeIn: row.timeIn }),
          actorUserId: "system",
          actorRole: "system",
          riskTier: "medium",
        });
      }
    }
  } finally {
    attendanceFlushBusy = false;
  }
}

/**
 * Adopts the admin's assignment for this machine (looked up by hostname), or
 * registers the machine so it shows up in the admin Stations list. Cloud
 * failures leave the current profile untouched.
 */
async function syncStationDesignation(): Promise<void> {
  const hostname = os.hostname();
  try {
    const local = getLabStationProfile();
    const res = await cloudCall<{ ok?: boolean; station?: StationRecord | null; error?: string }>(CLOUD_ENDPOINTS.policy, {
      op: "station_get",
      hostname,
      machineGuid,
      policyVersion: blocklistVersion,
    });
    if (res.ok === false) throw new Error(res.error ?? "station_get failed");

    if (!res.station) {
      await cloudCall(CLOUD_ENDPOINTS.policy, {
        op: "station_register",
        hostname,
        machineGuid,
        comlabId: local.comlabId,
        workstationLabel: local.workstationLabel,
      });
      startupMark("station_synced", "registered_unassigned");
      store.set("stationManaged", false);
      applyGate();
      return;
    }

    const { profile, managed } = resolveProfile(local, res.station);
    startupMark("station_synced", `managed=${managed}`);
    store.set("stationManaged", managed);
    if (managed && (profile.comlabId !== local.comlabId || profile.workstationLabel !== local.workstationLabel)) {
      store.set("labStationProfile", profile);
      logEvent({
        eventType: "station_designation_applied",
        eventDescription: `This PC is now ${profile.workstationLabel} in COMLAB ${profile.comlabId}.`,
        threatLevel: "low",
        detail: JSON.stringify({ hostname, from: local, to: profile, assignedBy: res.station.assignedBy }),
        actorUserId: "system",
        actorRole: "system",
        riskTier: "low",
      });
      mainWindow?.webContents.send("station:changed", profile);
    }
    applyRemoteStationSettings(res.station);
  } catch (e) {
    console.warn("[main] syncStationDesignation: cloud unavailable — keeping current profile:", e);
    applyGate(); // the gate may need to fail open
  }
}

/** Kiosk, start-with-Windows and the sign-in gate are set per PC by an administrator and applied here. */
function applyRemoteStationSettings(station: StationRecord & { autoStart?: boolean; kiosk?: boolean; lockUntilSignIn?: boolean }): void {
  const before = store.get("settings");
  const next = {
    ...before,
    kioskMode: station.kiosk === true,
    autoStart: station.autoStart === true,
    lockUntilSignIn: station.lockUntilSignIn === true,
  };
  store.set("settings", next);
  if (next.autoStart !== before.autoStart) applyAutoStart(next.autoStart);
  if (next.kioskMode !== before.kioskMode && !gateLocked) mainWindow?.setKiosk(next.kioskMode);
  applyGate();
}

function getLabStationProfile(): LabStationProfile {
  const raw = store.get("labStationProfile") as LabStationProfile | undefined;
  if (raw && COMLAB_STATION_IDS.includes(raw.comlabId as (typeof COMLAB_STATION_IDS)[number])) {
    return {
      comlabId: raw.comlabId,
      workstationLabel: String(raw.workstationLabel ?? "PC-01").slice(0, 64),
    };
  }
  return { comlabId: "08", workstationLabel: "PC-01" };
}

const RISK_RULES: Readonly<Record<ActionType, RiskTier>> = {
  chat_response: "low",
  audit_query: "low",
  view_policy: "low",
  health_check: "low",
  recommend_action: "medium",
  draft_policy: "medium",
  mark_notification: "medium",
  runa_delete_within_vault: "medium",
  runa_create_folder: "low",
  runa_write_file: "low",
  runa_move_within_vault: "low",
  runa_read_file: "low",
  student_hitl_escalation: "high",
  wipe_terminal: "high",
  lock_cluster: "high",
  terminate_session: "high",
  quarantine_usb: "high",
  force_logout: "high",
  enforce_blocklist: "high",
};

function classifyAction(action: AgentAction): RiskTier {
  const base: RiskTier = RISK_RULES[action.type] ?? "high";
  if (action.confidence !== undefined && action.confidence < CONFIDENCE_THRESHOLD) {
    if (base === "low") return "medium";
    return "high";
  }
  return base;
}

function getAuditRows(): AuditRow[] {
  const v = store.get("auditLog") as AuditRow[] | undefined;
  return Array.isArray(v) ? v : [];
}

function setAuditRows(rows: AuditRow[]): void {
  store.set("auditLog", rows.slice(-AUDIT_LIMIT));
}

function getQueue(): ApprovalRequest[] {
  const v = store.get("approvalsQueue") as ApprovalRequest[] | undefined;
  return Array.isArray(v) ? v : [];
}

function setQueue(rows: ApprovalRequest[]): void {
  store.set("approvalsQueue", rows.slice(-QUEUE_LIMIT));
}

function fromIsoMaybe(v: string | null | undefined, fallback = Date.now()): number {
  if (!v) return fallback;
  const parsed = Date.parse(v);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeAuditCreatedAtMs(createdAt: unknown): number {
  if (typeof createdAt === "number" && Number.isFinite(createdAt)) return createdAt;
  if (typeof createdAt === "string") return fromIsoMaybe(createdAt);
  return Date.now();
}

/** Collapse duplicate rows when the same event exists locally and in Supabase (second-level bucket). */
function auditStreamDedupeKey(row: AuditRow): string {
  const tSec = Math.floor(normalizeAuditCreatedAtMs(row.createdAt) / 1000);
  const detailHead = (row.detail ?? "").slice(0, 96);
  return `${row.eventType}\0${row.actorUserId}\0${tSec}\0${detailHead}`;
}

function normalizeAuditRowTimestamps(row: AuditRow): AuditRow {
  return {
    ...row,
    createdAt: normalizeAuditCreatedAtMs(row.createdAt),
  };
}

/**
 * Supabase list can be empty or lag behind while `logEvent` has already appended to electron-store.
 * Never replace local-only history with an empty remote response.
 */
function mergeAuditStreams(remote: AuditRow[], local: AuditRow[]): AuditRow[] {
  const merged = new Map<string, AuditRow>();
  for (const r of remote.map(normalizeAuditRowTimestamps)) {
    merged.set(auditStreamDedupeKey(r), r);
  }
  for (const r of local.map(normalizeAuditRowTimestamps)) {
    const k = auditStreamDedupeKey(r);
    if (!merged.has(k)) merged.set(k, r);
  }
  return Array.from(merged.values()).sort(
    (a, b) => normalizeAuditCreatedAtMs(b.createdAt) - normalizeAuditCreatedAtMs(a.createdAt),
  );
}

async function listApprovalsRemote(limit: number = QUEUE_LIMIT): Promise<ApprovalRequest[]> {
  try {
    const response = await cloudCall<{ ok?: boolean; rows?: unknown[] }>(
      CLOUD_ENDPOINTS.approvals,
      { op: "list", limit },
    );
    const incoming = Array.isArray(response.rows) ? response.rows : [];
    const rows = incoming.map((row) => {
      const r = row as Record<string, unknown>;
      const requesterRole: Role =
        r.requesterRole === "admin" || r.requesterRole === "professor" ? r.requesterRole : "student";
      return {
      id: String(r.id ?? ""),
      createdAt: typeof r.createdAt === "number" ? r.createdAt : fromIsoMaybe(String(r.createdAt ?? "")),
      requesterId: String(r.requesterId ?? ""),
      requesterRole,
      action: r.action as AgentAction,
      riskTier: (r.riskTier ?? "high") as RiskTier,
      evidence: (r.evidence ?? undefined) as ApprovalEvidence | undefined,
      status: (r.status ?? "pending") as ApprovalStatus,
      decision: (r.decision ?? undefined) as ApprovalDecision | undefined,
      comments: (r.comments ?? undefined) as ApprovalComment[] | undefined,
      };
    });
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  } catch (e) {
    console.error("[main] Cloud listApprovals failed:", e);
    throw new Error(`Cloud approvals unavailable: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function upsertApprovalsRemote(rows: ApprovalRequest[]): Promise<void> {
  try {
    await cloudCall(
      CLOUD_ENDPOINTS.approvals,
      { op: "upsert", rows: rows.slice(-QUEUE_LIMIT) },
    );
  } catch (e) {
    console.error("[main] Cloud upsertApprovals failed:", e);
    throw new Error(`Cloud approvals write failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function readQueueShared(): Promise<ApprovalRequest[]> {
  try {
    const remote = await listApprovalsRemote();
    setQueue(remote);
    return remote;
  } catch (e) {
    console.warn("[main] readQueueShared: cloud unavailable — using local cache:", e);
    return getQueue();
  }
}

/**
 * The approvals queue in the cloud, one row at a time. Decisions go through decideInCloud
 * (approvalDecision.ts): they are never taken from this PC's cache and never saved only here.
 * Reads ask for the Lambda's maximum so a decision on an older request can still be confirmed.
 */
const approvalsCloud: CloudQueue<ApprovalRequest> = {
  read: () => listApprovalsRemote(500),
  write: async (row) => {
    const res = await cloudCall<{ ok?: boolean; error?: string; conflicts?: unknown[] }>(CLOUD_ENDPOINTS.approvals, {
      op: "upsert",
      rows: [row],
    });
    if (res.ok === false) throw new Error(res.error ?? "approvals write refused");
    return { conflicts: Array.isArray(res.conflicts) ? res.conflicts.map(String) : [] };
  },
};
const decisionsInFlight = new Set<string>();

/** Puts one row into this PC's display cache (the cloud copy replaces it on the next read). */
function cacheApproval(row: ApprovalRequest): void {
  setQueue([...getQueue().filter((r) => r.id !== row.id), row]);
}

/** A decision that was not made is itself recorded, so fail-closed behaviour shows in the audit trail. */
function logDecisionFailure(decision: "approve" | "reject" | "request_info", approvalId: string, reason: DecisionFailure): void {
  const s = store.get("session");
  logEvent({
    eventType: "approval_decision_failed",
    detail: JSON.stringify({ approvalId: String(approvalId).slice(0, 80), decision, reason }),
    actorUserId: s?.userId ?? "system",
    actorRole: s?.role ?? "system",
    riskTier: reason === "unauthorized" ? "high" : "medium",
  });
}

function nextAuditId(): number {
  const rows = getAuditRows();
  const max = rows.reduce((m, r) => Math.max(m, r.id), 0);
  return max + 1;
}

/** Identifies this machine on audit rows: hostname plus the comlab it is configured for. */
function currentWorkstationId(): string {
  return `${os.hostname()}@${getLabStationProfile().comlabId}`.slice(0, 120);
}

function logEvent(row: Omit<AuditRow, "id" | "createdAt"> & { id?: number; createdAt?: number }): AuditRow {
  const threatLevel: RiskTier = row.threatLevel ?? row.riskTier ?? "low";
  const eventDescription =
    row.eventDescription?.trim() ||
    row.eventType.replace(/_/g, " ");
  const full: AuditRow = {
    id: row.id ?? nextAuditId(),
    createdAt: row.createdAt ?? Date.now(),
    eventType: row.eventType,
    eventDescription,
    threatLevel,
    actorUserId: row.actorUserId,
    actorRole: row.actorRole,
    detail: row.detail,
    approvalId: row.approvalId,
    approverUserId: row.approverUserId,
    riskTier: row.riskTier ?? threatLevel,
    confidenceScore: row.confidenceScore,
    workstationId: row.workstationId ?? currentWorkstationId(),
  };

  // Link this row to the current tail before persisting, so the chain is
  // sealed at write time rather than reconstructed later.
  const existing = getAuditRows();
  sealRow(full, existing[existing.length - 1]);

  setAuditRows([...existing, full]);
  // The row is already in the local chain. If the cloud does not get it now, it is queued with the
  // token it was written under and uploaded later (flushPendingAudit).
  const s = store.get("session");
  const entry: PendingUpload = { id: full.id, token: s?.token ?? null, exp: s?.expiresAt ?? 0 };
  insertAuditRemote(full).catch((e: unknown) => {
    const msg = e instanceof Error ? e.message.replace(/^Cloud audit write failed: /, "") : String(e);
    if (!isPermanentRefusal(msg)) store.set("auditPending", enqueue(store.get("auditPending") ?? [], entry));
  });
  return full;
}

let auditFlushBusy = false;
/** Uploads queued audit rows, oldest first, each under the session it was written in. */
async function flushPendingAudit(): Promise<void> {
  if (auditFlushBusy) return;
  auditFlushBusy = true;
  try {
    for (const entry of [...(store.get("auditPending") ?? [])]) {
      const row = getAuditRows().find((r) => r.id === entry.id);
      const drop = () => store.set("auditPending", (store.get("auditPending") ?? []).filter((x: PendingUpload) => x.id !== entry.id));
      if (!row) {
        drop(); // trimmed from the local log; nothing left to send
        continue;
      }
      const plan = uploadPlan(entry, Date.now());
      try {
        if (plan.op === "insert") {
          await cloudCall(CLOUD_ENDPOINTS.audit, { op: "insert", row }, "POST", plan.token ? { token: plan.token } : { anonymous: true });
        } else {
          await cloudCall(CLOUD_ENDPOINTS.audit, { op: "insert_late", row, token: plan.token }, "POST", { anonymous: true });
        }
        drop();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (isPermanentRefusal(msg)) drop();
        else break; // still offline: keep the order and try again later
      }
    }
  } finally {
    auditFlushBusy = false;
  }
}

function normalizeRemoteAuditRow(row: unknown, idx: number): AuditRow {
  const r = row as Record<string, unknown>;
  const createdRaw = r.createdAt ?? r.created_at;
  return {
    id: Number(r.id ?? idx + 1),
    createdAt:
      typeof createdRaw === "number"
        ? createdRaw
        : fromIsoMaybe(String(createdRaw ?? "")),
    eventType: String(r.eventType ?? r.event_type ?? "unknown"),
    eventDescription:
      typeof r.eventDescription === "string"
        ? r.eventDescription
        : typeof r.event_description === "string"
          ? r.event_description
          : undefined,
    threatLevel: (r.threatLevel ?? r.threat_level) as RiskTier | undefined,
    actorUserId: String(r.actorUserId ?? r.actor_user_id ?? "unknown"),
    actorRole: (r.actorRole ?? r.actor_role ?? "system") as ActorRole,
    detail: String(r.detail ?? ""),
    approvalId: (r.approvalId ?? r.approval_id) as string | undefined,
    approverUserId: (r.approverUserId ?? r.approver_user_id) as string | undefined,
    riskTier: (r.riskTier ?? r.risk_tier) as RiskTier | undefined,
    confidenceScore:
      typeof r.confidenceScore === "number"
        ? r.confidenceScore
        : typeof r.confidence_score === "number"
          ? r.confidence_score
          : undefined,
    workstationId:
      typeof (r.workstationId ?? r.workstation_id) === "string"
        ? String(r.workstationId ?? r.workstation_id)
        : undefined,
  };
}

async function listAuditRemote(
  limit = 200,
  excludeTypes?: string[],
  window: { since?: number; before?: number | null } = {},
): Promise<AuditRow[]> {
  try {
    const response = await cloudCall<{ ok?: boolean; rows?: unknown[] }>(
      CLOUD_ENDPOINTS.audit,
      {
        op: "list",
        limit,
        ...(excludeTypes?.length ? { excludeTypes } : {}),
        ...(window.since ? { since: new Date(window.since).toISOString() } : {}),
        ...(window.before ? { before: new Date(window.before).toISOString() } : {}),
      },
    );
    const incoming = Array.isArray(response.rows) ? response.rows : [];
    return incoming.map(normalizeRemoteAuditRow);
  } catch (e) {
    console.error("[main] Cloud listAudit failed:", e);
    throw new Error(`Cloud audit unavailable: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function insertAuditRemote(row: AuditRow): Promise<void> {
  try {
    await cloudCall(CLOUD_ENDPOINTS.audit, { op: "insert", row });
  } catch (e) {
    console.error("[main] Cloud insertAudit failed:", e);
    throw new Error(`Cloud audit write failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function listBlockedDomainsRemote(): Promise<string[]> {
  try {
    const response = await cloudCall<{ ok?: boolean; domains?: unknown[]; version?: string }>(
      CLOUD_ENDPOINTS.policy,
      { op: "list_blocked_domains" },
    );
    const incoming = Array.isArray(response.domains) ? response.domains : [];
    blocklistVersion = String(response.version ?? "");
    return Array.from(
      new Set(
        incoming
          .map((row) => normalizeDomain(String(row)))
          .filter(Boolean),
      ),
    );
  } catch (e) {
    console.error("[main] Cloud listBlockedDomains failed:", e);
    throw new Error(`Cloud policy unavailable: ${e instanceof Error ? e.message : String(e)}`);
  }
}

let blockedDomainsFetchedAt = 0;
/** The version of the blocklist this PC last received, reported with its station sync. */
let blocklistVersion = "";

/**
 * The blocklist rarely changes, so the student enforcement loop (every 15 s) re-reads it from the cloud
 * at most once a minute (`maxAgeMs`). Admin views ask with 0 and always get the current list.
 */
async function readBlockedDomainsShared(maxAgeMs = 0): Promise<string[]> {
  if (maxAgeMs > 0 && Date.now() - blockedDomainsFetchedAt < maxAgeMs) {
    const cached = store.get("blockedDomains") as string[] | undefined;
    if (Array.isArray(cached)) return cached;
  }
  try {
    const remote = await listBlockedDomainsRemote();
    store.set("blockedDomains", remote);
    blockedDomainsFetchedAt = Date.now();
    return remote;
  } catch (e) {
    console.warn("[main] readBlockedDomainsShared: cloud unavailable — using local cache:", e);
    const cached = store.get("blockedDomains") as string[] | undefined;
    return Array.isArray(cached) ? cached : [];
  }
}

async function getExamModeRemote(comlabId: string): Promise<ExamState | null> {
  const res = await cloudCall<{ ok?: boolean; exam?: ExamState | null; error?: string }>(CLOUD_ENDPOINTS.policy, {
    op: "get_exam_mode",
    comlabId,
  });
  if (res.ok === false) throw new Error(res.error ?? "get_exam_mode failed");
  return res.exam ?? null;
}

/** Cloud state, falling back to the last cached state for this comlab if the cloud is unreachable. */
async function readExamModeShared(comlabId: string): Promise<ExamState | null> {
  try {
    const remote = await getExamModeRemote(comlabId);
    store.set("examModeCache", remote);
    return remote;
  } catch (e) {
    console.warn("[main] readExamModeShared: cloud unavailable — using local cache:", e);
    const cached = store.get("examModeCache") as ExamState | null | undefined;
    return cached && cached.comlabId === comlabId ? cached : null;
  }
}

function findRequest(id: string): ApprovalRequest | undefined {
  return getQueue().find((r) => r.id === id);
}

// ── Approved-action dispatch ────────────────────────────────────────────
// An approval is decided on the admin's machine, but most approved actions
// are meant for a student's machine: the student's own vault request, or
// containment of a lab. Executing those where the approval was clicked would
// lock, sign out, or delete on the admin's machine instead. They are marked
// for dispatch and picked up by the target machine from the shared queue.

// Request budget: a Lambda account may allow only 10 calls at once, shared by every PC. These are
// spread out and staggered so a full lab stays well inside it (see docs/DEPLOYMENT_CHECKLIST.md).
const DISPATCH_POLL_MS = 30_000;
const STATION_SYNC_MS = 120_000;
const BLOCKLIST_MAX_AGE_MS = 60_000;

/** Runs `fn` every `everyMs`, starting at a random point in the first interval so PCs that booted together do not poll in step. */
function everyStaggered(fn: () => unknown, everyMs: number): void {
  setTimeout(() => {
    void fn();
    setInterval(() => void fn(), everyMs);
  }, Math.floor(Math.random() * everyMs));
}
/** Mirrors PRESENCE_LIVE_WINDOW_MS in src/app/constants/presence.ts (two heartbeats plus slack). */
const PRESENCE_LIVE_WINDOW_MS = 5 * 60_000 * 2 + 60_000;
/** A dispatched action older than this is stale and never executed. */
const DISPATCH_MAX_AGE_MS = 15 * 60_000;
const EXECUTED_DISPATCH_LIMIT = 500;
/** When the current RUNA session began on this machine; containment dispatched before it is ignored. */
let sessionStartedAt = Date.now();

function getExecutedDispatchIds(): string[] {
  const v = store.get("executedDispatchIds") as string[] | undefined;
  return Array.isArray(v) ? v : [];
}

function markDispatchExecuted(id: string): void {
  store.set("executedDispatchIds", [...getExecutedDispatchIds(), id].slice(-EXECUTED_DISPATCH_LIMIT));
}

let dispatchPollBusy = false;

/**
 * Runs on student machines: executes approved actions dispatched to this
 * student or this machine's lab. Each approval id is recorded locally before
 * execution, so a lock or sign-out can never fire twice on one machine.
 */
async function pollDispatchedActions(): Promise<void> {
  const session = store.get("session");
  if (!session || session.role !== "student" || dispatchPollBusy) return;
  dispatchPollBusy = true;
  try {
    let queue: ApprovalRequest[];
    try {
      queue = await listApprovalsRemote();
    } catch {
      return; // offline: dispatched actions wait until the cloud is reachable
    }
    const station = getLabStationProfile();
    const executed = new Set(getExecutedDispatchIds());
    const now = Date.now();

    for (const req of queue.sort((a, b) => a.createdAt - b.createdAt)) {
      const dispatch = req.decision?.dispatch;
      if (req.status !== "approved" || !dispatch || executed.has(req.id)) continue;
      if (now - dispatch.dispatchedAt > DISPATCH_MAX_AGE_MS) continue;
      const { target } = dispatch;
      const isMine = isTargetMine(target, {
        userId: session.userId,
        hostname: os.hostname(),
        comlabId: station.comlabId,
      });
      if (!isMine) continue;
      // Containment approved before this student signed in is not theirs to receive.
      if (CONTAINMENT_ACTIONS.has(req.action.type) && dispatch.dispatchedAt < sessionStartedAt) continue;

      markDispatchExecuted(req.id);
      const approvedBy = req.decision?.decidedByUserId ?? "unknown";
      const result = await executeAction({
        ...req.action,
        payload: { ...req.action.payload, approvalId: req.id, approvedBy },
      });
      logEvent({
        eventType: result.ok ? "action_executed" : "action_hard_failed",
        detail: JSON.stringify({
          approvalId: req.id,
          actionType: req.action.type,
          message: result.message,
          status: result.status,
          executedOn: station.workstationLabel,
          comlabId: station.comlabId,
          evidence: evidenceForAudit(result.evidence),
        }),
        actorUserId: session.userId,
        actorRole: "student",
        approvalId: req.id,
        approverUserId: approvedBy,
        riskTier: req.riskTier,
      });

      const execution: DispatchExecution = {
        userId: session.userId,
        workstation: station.workstationLabel,
        at: Date.now(),
        ok: result.ok,
        message: result.message,
      };
      const updated: ApprovalRequest = {
        ...req,
        decision: {
          ...(req.decision as ApprovalDecision),
          dispatch: { ...dispatch, executions: [...(dispatch.executions ?? []), execution] },
        },
      };
      // Only this row is written back, so a stale copy of other rows never overwrites them.
      void upsertApprovalsRemote([updated]).catch(() => {});

      // A sign-out ends the session this loop was acting for.
      if (!store.get("session")) break;
    }
  } finally {
    dispatchPollBusy = false;
  }
}

async function executeAction(action: AgentAction): Promise<ActionExecutionResult> {
  // The type only: a payload can hold the text of a file being written.
  console.log("[main] executeAction", action.type);

  if (action.type === "runa_create_folder") {
    const rel = String(action.payload.relativePath ?? "").trim();
    const resolved = resolveUnderVault(app, rel);
    if (!resolved.ok) return { ok: false, status: "hard_failed", message: resolved.error };
    try {
      fsSync.mkdirSync(resolved.absolute, { recursive: true });
      return { ok: true, status: "executed", message: `Created folder under Runa_Folder: ${rel || "."}` };
    } catch (e) {
      return { ok: false, status: "hard_failed", message: e instanceof Error ? e.message : String(e) };
    }
  }

  if (action.type === "runa_write_file") {
    const rel = String(action.payload.relativePath ?? "").trim();
    const content = String(action.payload.content ?? "");
    const buf = Buffer.from(content, "utf8");
    if (buf.length > MAX_TEXT_FILE_BYTES) {
      return {
        ok: false,
        status: "hard_failed",
        message: `File exceeds maximum size (${MAX_TEXT_FILE_BYTES} bytes).`,
      };
    }
    const resolved = resolveUnderVault(app, rel);
    if (!resolved.ok) return { ok: false, status: "hard_failed", message: resolved.error };
    try {
      fsSync.mkdirSync(path.dirname(resolved.absolute), { recursive: true });
      fsSync.writeFileSync(resolved.absolute, buf, { encoding: "utf8" });
      return { ok: true, status: "executed", message: `Wrote file under Runa_Folder: ${rel}` };
    } catch (e) {
      return { ok: false, status: "hard_failed", message: e instanceof Error ? e.message : String(e) };
    }
  }

  if (action.type === "runa_move_within_vault") {
    const fromRel = String(action.payload.fromRelative ?? "").trim();
    const toRel = String(action.payload.toRelative ?? "").trim();
    const a = resolveUnderVault(app, fromRel);
    const b = resolveUnderVault(app, toRel);
    if (!a.ok) return { ok: false, status: "hard_failed", message: a.error };
    if (!b.ok) return { ok: false, status: "hard_failed", message: b.error };
    try {
      fsSync.mkdirSync(path.dirname(b.absolute), { recursive: true });
      fsSync.renameSync(a.absolute, b.absolute);
      return { ok: true, status: "executed", message: `Moved within Runa_Folder: ${fromRel} → ${toRel}` };
    } catch (e) {
      return { ok: false, status: "hard_failed", message: e instanceof Error ? e.message : String(e) };
    }
  }

  if (action.type === "runa_read_file") {
    const rel = String(action.payload.relativePath ?? "").trim();
    if (!rel) {
      return { ok: false, status: "hard_failed", message: "relativePath is required." };
    }
    const resolved = resolveUnderVault(app, rel);
    if (!resolved.ok) return { ok: false, status: "hard_failed", message: resolved.error };
    try {
      const st = fsSync.statSync(resolved.absolute);
      if (st.isDirectory()) {
        return { ok: false, status: "hard_failed", message: "Path is a directory, not a file." };
      }
      if (st.size > MAX_TEXT_FILE_BYTES) {
        return {
          ok: false,
          status: "hard_failed",
          message: `File exceeds maximum size (${MAX_TEXT_FILE_BYTES} bytes).`,
        };
      }
      const text = fsSync.readFileSync(resolved.absolute, { encoding: "utf8" });
      return {
        ok: true,
        status: "executed",
        message: `Read ${st.size} byte(s) from Runa_Folder: ${rel}`,
        evidence: { relativePath: rel, content: text, byteLength: st.size },
      };
    } catch (e) {
      return { ok: false, status: "hard_failed", message: e instanceof Error ? e.message : String(e) };
    }
  }

  if (action.type === "runa_delete_within_vault") {
    const rel = String(action.payload.relativePath ?? "").trim();
    if (!rel) {
      return { ok: false, status: "hard_failed", message: "relativePath is required." };
    }
    const resolved = resolveUnderVault(app, rel);
    if (!resolved.ok) return { ok: false, status: "hard_failed", message: resolved.error };
    try {
      const st = fsSync.statSync(resolved.absolute);
      if (st.isDirectory()) {
        return {
          ok: false,
          status: "hard_failed",
          message: "Refusing to delete directories — only single files under Runa_Folder.",
        };
      }
      fsSync.unlinkSync(resolved.absolute);
      return {
        ok: true,
        status: "executed",
        message: `Deleted file under Runa_Folder: ${rel}`,
        evidence: { relativePath: rel },
      };
    } catch (e) {
      return { ok: false, status: "hard_failed", message: e instanceof Error ? e.message : String(e) };
    }
  }

  if (action.type === "student_hitl_escalation") {
    return {
      ok: true,
      status: "executed",
      message:
        "Request recorded. Lab staff will follow up — Runa cannot send email, submit coursework, or change policies autonomously.",
    };
  }

  if (action.type === "enforce_blocklist") {
    const candidate = String(action.payload.domain ?? action.payload.url ?? "").trim();
    const domain = normalizeDomain(candidate);
    if (!domain) {
      return {
        ok: false,
        status: "hard_failed",
        message: "Cannot enforce blocklist: missing valid domain/url.",
      };
    }
    const saved = await persistBlockedDomain(domain, (d) =>
      cloudCall<{ ok?: boolean; error?: string }>(CLOUD_ENDPOINTS.policy, { op: "upsert_blocked_domain", domain: d }),
    );
    if (!saved.ok) {
      return {
        ok: false,
        status: "hard_failed",
        message: `Blocklist NOT saved to the cloud (${saved.error}), so no student PC will enforce ${domain}. Propose the block again.`,
        evidence: { domain },
      };
    }
    const current = store.get("blockedDomains") as string[] | undefined;
    const list = Array.isArray(current) ? current : [];
    if (!list.includes(domain)) {
      store.set("blockedDomains", [...list, domain]);
    }
    return {
      ok: true,
      status: "executed",
      message: `Blocklist saved to the cloud for domain: ${domain}. Signed-in student PCs pick it up within about 75 s.`,
      evidence: { domain },
    };
  }

  if (action.type === "quarantine_usb") {
    const device = String(action.payload.device ?? action.payload.product ?? "Unknown USB device");
    const reason = String(action.payload.reason ?? action.payload.threat ?? "policy_review");
    const approvalId = typeof action.payload.approvalId === "string" ? action.payload.approvalId : undefined;
    const current = store.get("quarantinedUsbEvents") as
      | Array<{ at: number; device: string; reason: string; approvalId?: string }>
      | undefined;
    const rows = Array.isArray(current) ? current : [];
    // A request raised by a student PC names its drives; they are ejected here, on that PC.
    const roots = (Array.isArray(action.payload.driveRoots) ? action.payload.driveRoots : [])
      .map((r) => String(r))
      .filter((r) => /^[A-Za-z]:\\?$/.test(r));
    const ejected: string[] = [];
    for (const root of roots) {
      if (await ejectDrive(root)) ejected.push(root);
    }
    store.set("quarantinedUsbEvents", [
      ...rows,
      {
        at: Date.now(),
        device,
        reason,
        approvalId,
      },
    ]);
    if (roots.length > 0) {
      try {
        tray?.displayBalloon({ title: "RUNA", content: ejected.length ? "A USB drive was ejected for review by lab staff." : "Lab staff asked for a USB drive to be removed." });
      } catch {
        /* optional */
      }
    }
    const allEjected = roots.length === 0 || ejected.length === roots.length;
    return {
      ok: allEjected,
      status: allEjected ? "executed" : "hard_failed",
      message:
        roots.length === 0
          ? `USB quarantined: ${device}`
          : allEjected
            ? `USB drive ejected: ${ejected.join(", ")}`
            : `Could not eject ${roots.filter((r) => !ejected.includes(r)).join(", ")}; ask the student to remove it.`,
      evidence: { device, reason, approvalId: approvalId ?? null, roots, ejected },
    };
  }

  if (action.type === "lock_cluster") {
    if (process.platform !== "win32") {
      return {
        ok: false,
        status: "hard_failed",
        message: "lock_cluster requires Windows (LockWorkStation is a Win32 API).",
      };
    }
    try {
      execFileSync("rundll32.exe", ["user32.dll,LockWorkStation"]);
      return { ok: true, status: "executed", message: "Workstation locked (Win32 LockWorkStation)." };
    } catch (e) {
      return { ok: false, status: "hard_failed", message: e instanceof Error ? e.message : String(e) };
    }
  }

  if (action.type === "terminate_session" || action.type === "force_logout") {
    const prev = store.get("session");
    if (prev?.role === "student") {
      const station = getLabStationProfile();
      const closedId = closeLocalOpenAttendanceSession(prev.userId, station.comlabId);
      try {
        await attendanceCheckOutCloud();
        if (closedId) settleAttendance(closedId);
      } catch (e) {
        console.warn("[main] executeAction terminate_session: attendance sync failed, retained locally:", e);
      }
    }
    store.set("session", null);
    setVaultUser(null);
    syncStudentRuntimeEnforcement();
    mainWindow?.webContents.send("session:force-logout");
    return {
      ok: true,
      status: "executed",
      message: prev
        ? `RUNA session terminated for ${prev.userId}; returned to login.`
        : "No active RUNA session on this terminal; nothing to terminate.",
    };
  }

  if (action.type === "wipe_terminal") {
    try {
      const root = ensureVaultExists(app);
      const entries = fsSync.readdirSync(root);
      for (const entry of entries) {
        fsSync.rmSync(path.join(root, entry), { recursive: true, force: true });
      }
      return {
        ok: true,
        status: "executed",
        message: `Wiped RUNA-managed vault on this terminal (${entries.length} item(s) removed under Runa_Folder).`,
        evidence: { itemsRemoved: entries.length },
      };
    } catch (e) {
      return { ok: false, status: "hard_failed", message: e instanceof Error ? e.message : String(e) };
    }
  }

  return { ok: true, status: "simulated", message: `Simulated non-sensitive action: ${action.type}` };
}

// ─────────────────────────────────────────────
//  Globals
// ─────────────────────────────────────────────
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let pythonProcess: ChildProcess | null = null;
/** Set while Runa itself is shutting the sidecar down, so that exit is not treated as a failure. */
let sidecarStopping = false;
let sidecarRestartDelayMs = 2_000;
let stopStudentEnforcement: (() => void) | null = null;
/** True while exam mode is active on this student machine: the app must not be closed or quit. */
let examQuitLocked = false;
/** Windows is shutting down or logging off. */
let systemShuttingDown = false;

/** Registers or removes the Windows login item. */
function applyAutoStart(enabled: boolean): void {
  if (IS_DEV || process.platform !== "win32") return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: process.execPath,
    });
  } catch (e) {
    console.warn("[main] applyAutoStart failed:", e);
  }
}

/** Runs reg.exe (Windows only). Never throws; failure is reported through ok=false. */
const runReg: RegExec = (args) =>
  new Promise((resolve) => {
    if (process.platform !== "win32") return resolve({ ok: false, stdout: "" });
    execFile("reg", args, { windowsHide: true, timeout: 8_000 }, (err, stdout) =>
      resolve({ ok: !err, stdout: String(stdout ?? "") }),
    );
  });

/** Exam mode started or ended on this machine: take Windows clipboard history out of play, or put it back. */
async function setClipboardHistoryForExam(active: boolean, actorUserId: string): Promise<void> {
  if (active) {
    const { backup, result } = await disableClipboardHistory(runReg);
    // Keep the original only if we actually changed something, and never overwrite an earlier backup.
    if (result.ok && !store.get("clipboardHistoryBackup")) store.set("clipboardHistoryBackup", backup);
    logEvent({
      eventType: result.ok ? "exam_clipboard_history_disabled" : "exam_clipboard_history_unchanged",
      eventDescription: result.detail,
      threatLevel: result.ok ? "low" : "medium",
      detail: JSON.stringify({ ok: result.ok }),
      actorUserId,
      actorRole: "student",
      riskTier: result.ok ? "low" : "medium",
    });
    return;
  }
  const backup = store.get("clipboardHistoryBackup") as ClipboardHistoryBackup | null;
  if (!backup) return;
  const result = await restoreClipboardHistory(runReg, backup);
  if (result.ok) store.set("clipboardHistoryBackup", null);
  logEvent({
    eventType: result.ok ? "exam_clipboard_history_restored" : "exam_clipboard_history_restore_failed",
    eventDescription: result.detail,
    threatLevel: result.ok ? "low" : "medium",
    detail: JSON.stringify({ ok: result.ok }),
    actorUserId,
    actorRole: "student",
    riskTier: result.ok ? "low" : "medium",
  });
}

function syncStudentRuntimeEnforcement(): void {
  if (stopStudentEnforcement) {
    stopStudentEnforcement();
    stopStudentEnforcement = null;
  }
  const session = store.get("session");
  if (!session || session.role !== "student") return;

  const ctl = createStudentRuntimeEnforcement({
    pythonPort,
    sidecarHeaders: sidecarHeaders(),
    pollIntervalMs: 15_000,
    getSession: () => store.get("session"),
    getBlockedDomains: async () => {
      try {
        return await readBlockedDomainsShared(BLOCKLIST_MAX_AGE_MS);
      } catch {
        const local = store.get("blockedDomains") as string[] | undefined;
        return Array.isArray(local) ? local : [];
      }
    },
    logStructured: (row) => {
      logEvent({
        eventType: row.eventType,
        eventDescription: row.eventDescription,
        threatLevel: row.threatLevel,
        detail: row.detail,
        actorUserId: row.actorUserId,
        actorRole: row.actorRole,
        riskTier: row.riskTier ?? row.threatLevel,
      });
    },
    notifyTray: (title, body) => {
      if (!tray) return;
      try {
        tray.displayBalloon({ title, content: body });
      } catch {
        /* optional */
      }
    },
    onUsbSignal: (info) => void proposeUsbQuarantine(info),
  });

  const exam = createExamModeController({
    getComlabId: () => getLabStationProfile().comlabId,
    getState: () => readExamModeShared(getLabStationProfile().comlabId),
    getSession: () => store.get("session"),
    // Which kinds of data are on the clipboard, never the data: an entry's `types` is read, never getType().
    clipboard: {
      availableFormats: async () => (await clipboard.read()).flatMap((item) => item.types),
      clear: () => clipboard.clear(),
    },
    // The exam's end time is the server's; this PC's clock may be off.
    now: () => serverNow(),
    logStructured: (row) => {
      logEvent({
        eventType: row.eventType,
        eventDescription: row.eventDescription,
        threatLevel: row.threatLevel,
        detail: row.detail,
        actorUserId: row.actorUserId,
        actorRole: row.actorRole,
        riskTier: row.riskTier ?? row.threatLevel,
      });
    },
    notifyTray: (title, body) => {
      if (!tray) return;
      try {
        tray.displayBalloon({ title, content: body });
      } catch {
        /* optional */
      }
    },
    setQuitLocked: (locked) => {
      examQuitLocked = locked;
    },
    onActiveChange: (active) => {
      void setClipboardHistoryForExam(active, store.get("session")?.userId ?? "student");
    },
  });

  stopStudentEnforcement = () => {
    ctl.stop();
    exam.stop();
  };
}

// ─────────────────────────────────────────────
//  Python microservice launcher
// ─────────────────────────────────────────────
function startPythonService(): void {
  try {
    const isPacked = app.isPackaged;
    const serviceExe = path.join(process.resourcesPath, "python-service", "service", "service.exe");
    // Compiled main lives in dist-electron/electron/ — repo root is two levels up.
    const scriptPath = path.join(__dirname, "..", "..", "python-service", "service.py");

    let cmd: string;
    let args: string[];

    if (isPacked) {
      // Only the verified sidecar: a packaged app never falls back to a script or an interpreter named by the environment.
      if (!fsSync.existsSync(serviceExe)) {
        console.warn(`[main] Packaged sidecar missing at ${serviceExe}; sidecar disabled.`);
        return;
      }
      cmd = serviceExe;
      args = [];
    } else if (!fsSync.existsSync(scriptPath)) {
      console.warn(`[main] Python service script not found at ${scriptPath} — sidecar disabled.`);
      return;
    } else {
      cmd = process.env.PCU_PYTHON_EXE || (process.platform === "win32" ? "python" : "python3");
      args = [scriptPath];
    }

    console.log(`[main] Starting Python service: ${cmd} ${args.join(" ")}`);

    pythonProcess = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        AI_PROVIDER: process.env.AI_PROVIDER ?? "groq",
        GROQ_MODEL: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
        AWS_REGION: process.env.AWS_REGION ?? "ap-southeast-1",
        FLASK_PORT: String(pythonPort),
        // Only this desktop process knows the token, so other programs on the PC cannot drive the sidecar.
        RUNA_LOCAL_TOKEN: SIDECAR_TOKEN,
      },
      windowsHide: true,
    });

    pythonProcess.on("error", (err) => {
      console.error("[main] Python sidecar failed to start:", err.message);
      pythonProcess = null;
    });

    pythonProcess.stdout?.on("data", (d) =>
      console.log("[python]", d.toString().trim()),
    );
    pythonProcess.stderr?.on("data", (d) =>
      console.error("[python:err]", d.toString().trim()),
    );
    const startedAt = Date.now();
    pythonProcess.on("exit", (code) => {
      console.warn(`[main] Python service exited with code ${code}`);
      pythonProcess = null;
      if (sidecarStopping) return;
      // USB scans, blocked-site checks, the models and the assistant all live in the sidecar, so a
      // stopped sidecar (a crash, or someone ending it in Task Manager) is restarted and reported.
      if (Date.now() - startedAt > 120_000) sidecarRestartDelayMs = 2_000;
      const session = store.get("session");
      logEvent({
        eventType: "sidecar_stopped",
        eventDescription: "Runa's local protection service stopped and is being restarted.",
        threatLevel: session?.role === "student" ? "high" : "medium",
        detail: JSON.stringify({ exitCode: code, restartInMs: sidecarRestartDelayMs, signedIn: session?.userId ?? null }),
        actorUserId: session?.userId ?? "system",
        actorRole: session?.role ?? "system",
        riskTier: session?.role === "student" ? "high" : "medium",
      });
      setTimeout(() => {
        if (!sidecarStopping && !pythonProcess) startPythonService();
      }, sidecarRestartDelayMs);
      sidecarRestartDelayMs = Math.min(60_000, sidecarRestartDelayMs * 2);
    });
  } catch (e) {
    console.error("[main] startPythonService:", e);
  }
}

function stopPythonService(): void {
  sidecarStopping = true;
  if (pythonProcess && !pythonProcess.killed) {
    pythonProcess.kill();
    pythonProcess = null;
  }
}

// ─────────────────────────────────────────────
//  Main window factory
// ─────────────────────────────────────────────
function createMainWindow(): BrowserWindow {
  const settings = store.get("settings");

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1280,
    minHeight: 800,
    title: "PCU Lab Portal",
    backgroundColor: "#0d1320",
    // Hide the default frame so we can use a custom titlebar
    frame: false,
    titleBarStyle: "hidden",
    kiosk: settings.kioskMode,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // Packaged builds cannot open DevTools, so a student cannot script the renderer
      // (call IPC directly, read stored values) on a lab PC.
      devTools: IS_DEV,
    },
    ...(HAS_ICON ? { icon: ICON_PATH } : {}),
  });

  win.webContents.once("did-finish-load", () => startupMark("renderer_loaded"));

  // Load the app
  if (IS_DEV) {
    win.loadURL(VITE_DEV_SERVER_URL);
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    // dist-electron output lives in dist-electron/electron/, while renderer build is in dist/
    win.loadFile(path.join(__dirname, "..", "..", "dist", "index.html"));
  }

  // Intercept navigation – prevent leaving the app in kiosk mode
  // If the page crashes (out of memory, a GPU fault), reload it rather than leave a blank window, which
  // on a PC with the sign-in gate or kiosk mode would stay stuck until a reboot.
  const recentCrashes: number[] = [];
  win.webContents.on("render-process-gone", (_event, details) => {
    logEvent({
      eventType: "renderer_crashed",
      eventDescription: "The Runa window crashed and was reloaded.",
      threatLevel: "medium",
      detail: JSON.stringify({ reason: details.reason, exitCode: details.exitCode }),
      actorUserId: "system",
      actorRole: "system",
      riskTier: "medium",
    });
    const now = Date.now();
    while (recentCrashes.length && now - recentCrashes[0] > 10 * 60_000) recentCrashes.shift();
    recentCrashes.push(now);
    if (details.reason !== "clean-exit" && recentCrashes.length <= 5) {
      setTimeout(() => {
        if (!win.isDestroyed()) win.reload();
      }, 1_500);
    }
  });

  win.webContents.on("will-navigate", (event, url) => {
    const allowed = IS_DEV
      ? url.startsWith(VITE_DEV_SERVER_URL)
      : url.startsWith("file://");
    if (!allowed) {
      event.preventDefault();
      shell.openExternal(url); // Open external links in the OS browser
    }
  });

  // During exam mode a student machine cannot close the window to escape the clipboard lock.
  win.on("close", (event) => {
    if (examQuitLocked || gateLocked) {
      event.preventDefault();
      // Under the gate, closing must not hide it; during an exam the student may still use Windows.
      if (!gateLocked && !win.isDestroyed()) win.minimize();
    }
  });

  // Windows is logging off or shutting down: never hold it up, whatever lock is on.
  win.on("session-end" as never, () => {
    systemShuttingDown = true;
    examQuitLocked = false;
    gateLocked = false;
  });

  win.on("closed", () => {
    mainWindow = null;
  });

  return win;
}

// ─────────────────────────────────────────────
//  System tray
// ─────────────────────────────────────────────
function createTray(): Tray | null {
  if (!HAS_ICON) {
    console.warn(
      `[main] Tray icon not found at ${ICON_PATH} — skipping tray creation. ` +
      `Add a 16x16 PNG to enable the tray (see sprint/daily-checklist.md Day 4).`
    );
    return null;
  }
  const icon = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });
  const t = new Tray(icon);

  const menu = Menu.buildFromTemplate([
    { label: "PCU Lab Portal", enabled: false },
    { type: "separator" },
    {
      label: "Show Window",
      click: () => {
        mainWindow?.show();
        mainWindow?.focus();
      },
    },
    {
      label: "Settings",
      click: () => {
        mainWindow?.webContents.send("navigate", "/settings");
        mainWindow?.show();
      },
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        if (examQuitLocked || gateLocked) return;
        app.quit();
      },
    },
  ]);

  t.setToolTip("PCU Lab Portal");
  t.setContextMenu(menu);
  t.on("double-click", () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  return t;
}

// ─────────────────────────────────────────────
//  Session lifecycle: sign-in, expiry, idle sign-out, sign-in gate
// ─────────────────────────────────────────────
interface CloudSession {
  ok?: boolean;
  error?: string;
  token?: string;
  expiresAt?: number;
  user?: { email: string; role: Role; displayName: string };
  /** Milliseconds the token is valid for, counted from receipt (used instead of expiresAt: PC clocks drift). */
  expiresInMs?: number;
  /** Set when the person signed in with a class code. */
  classId?: number;
  className?: string;
  onRoster?: boolean;
}

/** What sign-in methods the cloud offers, fetched from the server so a PC needs no setup of its own. */
interface AuthConfig {
  classCode: boolean;
  adminSignIn: boolean;
  google: boolean;
  googleClientId: string;
  googleClientSecret: string;
  domain: string;
}
let authConfigCache: { at: number; value: AuthConfig } | null = null;
const AUTH_CONFIG_TTL_MS = 5 * 60_000;

async function getAuthConfig(force = false): Promise<AuthConfig> {
  if (!force && authConfigCache && Date.now() - authConfigCache.at < AUTH_CONFIG_TTL_MS) return authConfigCache.value;
  const res = await cloudCall<Partial<AuthConfig> & { ok?: boolean }>(CLOUD_ENDPOINTS.policy, { op: "auth_config" });
  const value: AuthConfig = {
    classCode: res.classCode === true,
    adminSignIn: res.adminSignIn === true,
    google: res.google === true,
    googleClientId: String(res.googleClientId ?? ""),
    googleClientSecret: String(res.googleClientSecret ?? ""),
    domain: String(res.domain ?? "pcu.edu.ph"),
  };
  authConfigCache = { at: Date.now(), value };
  return value;
}

let pendingSignIn: PendingSignIn | null = null;
/** True while the full-screen sign-in gate is up; the window cannot be closed or quit then. */
let gateLocked = false;
let lastIdleWarningAt = 0;

function openSignInBrowser(url: string): void {
  // A private window means a previous student's Google session on this shared PC is never reused.
  const choice = process.platform === "win32" ? choosePrivateBrowser((p) => fsSync.existsSync(p), process.env) : null;
  if (choice) {
    try {
      const child = spawn(choice.exe, [...choice.args, url], { detached: true, stdio: "ignore", windowsHide: false });
      child.on("error", () => void shell.openExternal(url));
      child.unref();
      return;
    } catch {
      /* fall through to the default browser */
    }
  }
  void shell.openExternal(url);
}

/**
 * A sign-in call that threw. If the server answered with an error code (for example "unauthorized"
 * when the build's key is wrong) the person gets the matching message; otherwise it is a network problem.
 */
function signInFailure(tag: string, e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  if (/^[a-z_]{3,40}$/.test(msg)) {
    recordFailedSignIn(`${tag}:${msg}`);
    return { ok: false as const, error: msg };
  }
  recordFailedSignIn(`${tag}:cloud_error`);
  return { ok: false as const, error: "cloud_unreachable" as const, detail: msg };
}

function recordFailedSignIn(reason: string): void {
  logEvent({
    eventType: "login_failed",
    eventDescription: "Sign-in failed.",
    threatLevel: "medium",
    detail: JSON.stringify({ reason }),
    actorUserId: "unknown",
    actorRole: "system",
    riskTier: "medium",
  });
}

/** Students may only sign in on a PC an administrator has assigned, or their attendance would land in the wrong lab. */
function stationReadyForStudents(): boolean {
  return store.get("stationManaged") === true || (!app.isPackaged && process.env.RUNA_ALLOW_UNASSIGNED === "1");
}

/** What a sign-in says about this machine; the cloud checks it against the station table. */
function thisPc() {
  return { comlabId: getLabStationProfile().comlabId, hostname: os.hostname(), machineGuid };
}

type SignInMethod = "google" | "visitor_code" | "class_code" | "faculty_code" | "admin_passphrase";

async function completeSignIn(res: CloudSession, method: SignInMethod) {
  if (!res.ok || !res.token || !res.user || typeof res.expiresAt !== "number") {
    recordFailedSignIn(`${method}:${res.error ?? "refused"}`);
    return { ok: false as const, error: (res.error ?? "refused") as string };
  }
  const user = res.user;
  if (user.role === "student" && !stationReadyForStudents()) {
    return { ok: false as const, error: "unassigned_pc" as const };
  }
  store.set("session", {
    userId: user.email,
    role: user.role,
    displayName: user.displayName,
    token: res.token,
    // Counted on this PC's own clock, so a PC whose clock is wrong still ends the session on time.
    expiresAt: typeof res.expiresInMs === "number" && res.expiresInMs > 0 ? Date.now() + res.expiresInMs : res.expiresAt,
  });
  setVaultUser(user.email);
  sessionStartedAt = Date.now();
  syncStudentRuntimeEnforcement();
  applyGate();
  logEvent({
    eventType: method === "visitor_code" ? "guest_access_login" : "login",
    detail: JSON.stringify({ email: user.email, role: user.role, method, classId: res.classId ?? null }),
    actorUserId: user.email,
    actorRole: user.role,
    riskTier: "low",
  });
  return { ok: true as const, user, ...(typeof res.classId === "number" ? { classId: res.classId } : {}) };
}

type SessionEndReason = "signed_out" | "expired" | "idle" | "rejected";

let endingSession = false;
async function endSession(reason: SessionEndReason): Promise<void> {
  const prev = store.get("session");
  if (!prev || endingSession) return;
  endingSession = true;
  try {
    if (reason !== "rejected") {
      // While the token is still ours: close attendance and leave a record of why the session ended.
      if (prev.role === "student") {
        const comlabId = getLabStationProfile().comlabId;
        // Closed locally first, so a failed upload is retried by the queue instead of being lost.
        const closedId = closeLocalOpenAttendanceSession(prev.userId, comlabId);
        try {
          // Normally the token is still valid here (the watchdog ends sessions a minute early). If the
          // PC slept past the expiry, the token is dead, so the queue replays the closed row instead.
          if (isExpired(prev, Date.now())) void flushPendingAttendance();
          else {
            await attendanceCheckOutCloud();
            if (closedId) settleAttendance(closedId);
          }
        } catch (e) {
          console.warn("[main] Attendance check-out skipped or failed; queued for retry:", e);
        }
      }
      logEvent({
        eventType: reason === "signed_out" ? "logout" : "session_ended",
        eventDescription: reason === "signed_out" ? "Signed out." : `Session ended: ${reason}.`,
        threatLevel: "low",
        detail: JSON.stringify({ reason }),
        actorUserId: prev.userId,
        actorRole: prev.role,
        riskTier: "low",
      });
    }
    store.set("session", null);
    setVaultUser(null);
    syncStudentRuntimeEnforcement();
    applyGate();
    if (reason !== "signed_out") mainWindow?.webContents.send("session:force-logout", { reason });
  } finally {
    endingSession = false;
  }
}

/** Ends expired sessions and signs idle students out so the next person cannot inherit their identity. */
function startSessionWatchdog(): void {
  setInterval(() => {
    const s = store.get("session");
    if (!s) return;
    if (shouldEndSession(s, Date.now())) {
      void endSession("expired");
      return;
    }
    let idleSec = 0;
    try {
      idleSec = powerMonitor.getSystemIdleTime();
    } catch {
      return;
    }
    const d = idleDecision({ role: s.role, idleSec, examActive: examQuitLocked, managedPc: store.get("stationManaged") === true });
    if (d === "logout") {
      void endSession("idle");
    } else if (d === "warn" && Date.now() - lastIdleWarningAt > 60_000) {
      lastIdleWarningAt = Date.now();
      mainWindow?.webContents.send("session:idle-warning", { secondsLeft: Math.max(0, idleLimitFor(s.role) - idleSec) });
    }
  }, 15_000);
}

/**
 * The optional full-screen sign-in gate (a per-PC setting). Up when nobody is signed in; opens by
 * itself if the cloud has been unreachable for a few minutes so a class is never stranded.
 */
function applyGate(): void {
  const settings = store.get("settings");
  const state = gateState({
    lockUntilSignIn: settings.lockUntilSignIn === true,
    signedIn: !!store.get("session"),
    cloudUnreachableMs: Date.now() - cloudLastReachedAt,
  });
  // Logged on entry from either branch below; it used to be logged only when the lock state was
  // unchanged, which the usual locked -> fail_open path never is.
  if (failOpenStarted(lastGateState, state)) {
    logEvent({
      eventType: "gate_fail_open",
      eventDescription: "Sign-in gate opened because the cloud was unreachable.",
      threatLevel: "medium",
      detail: "{}",
      actorUserId: "system",
      actorRole: "system",
      riskTier: "medium",
    });
  }
  lastGateState = state;
  const locked = state === "locked";
  const win = mainWindow;
  if (locked === gateLocked) {
    // A locked gate that was minimised or hidden (Win+D, Win+M) comes back within one 5 s tick.
    if (locked && win && !win.isDestroyed() && (win.isMinimized() || !win.isVisible())) {
      win.restore();
      win.show();
      win.focus();
    }
    return;
  }
  gateLocked = locked;
  if (!win || win.isDestroyed()) return;
  if (locked) {
    win.setKiosk(true);
    win.setAlwaysOnTop(true, "screen-saver");
    win.show();
    win.focus();
  } else {
    win.setAlwaysOnTop(false);
    win.setKiosk(settings.kioskMode === true);
    // Signed in: step aside so the student can use Windows, unless this PC is a kiosk.
    if (settings.kioskMode !== true && store.get("session")) win.minimize();
  }
}
let lastGateState: "locked" | "open" | "fail_open" = "open";

/** Windows MachineGuid, read once; reported with the hostname so a swapped or cloned PC is noticed. */
let machineGuid = "";
function readMachineGuid(): void {
  if (process.platform !== "win32") return;
  execFile("reg", ["query", MACHINE_GUID_KEY, "/v", "MachineGuid"], { windowsHide: true, timeout: 8_000 }, (err, stdout) => {
    if (!err) machineGuid = parseMachineGuid(String(stdout ?? ""));
  });
}

// ─────────────────────────────────────────────
//  IPC handlers
// ─────────────────────────────────────────────
/** The person allowed to read records now, from the stored session only; throws a safe message otherwise. */
function recordReader(...roles: RecordRole[]): RecordViewer {
  const viewer = recordViewer(store.get("session"), Date.now());
  if (!viewer) throw new Error(SIGN_IN_REQUIRED);
  if (roles.length > 0 && !roles.includes(viewer.role)) throw new Error(NOT_PERMITTED);
  return viewer;
}

function registerIpcHandlers(): void {
  migrateLabShortcuts();

  // ── Session management ──────────────────────
  // Who is signed in, without the token: the page has no use for it, and only this process talks to the cloud.
  ipcMain.handle("session:get", () => {
    const s = store.get("session");
    if (!s) return null;
    const { token: _token, ...person } = s;
    return person;
  });

  ipcMain.handle("session:clear", async () => {
    await endSession("signed_out");
    return true;
  });

  // Sign-in lives here, not in the renderer: the renderer cannot write a session, so it cannot
  // claim a role. The cloud verifies the Google ID token and tells us who the person is.
  ipcMain.handle("auth:google-login", async () => {
    if (pendingSignIn) return { ok: false as const, error: "in_progress" as const };
    try {
      // The Google client comes from the cloud, so the PC holds no Google settings of its own.
      const cfg = await getAuthConfig();
      if (!cfg.google) return { ok: false as const, error: "not_configured" as const };
      pendingSignIn = await beginGoogleSignIn({
        config: { clientId: cfg.googleClientId, clientSecret: cfg.googleClientSecret, domain: cfg.domain.toLowerCase() },
        openBrowser: (url) => openSignInBrowser(url),
        fetchFn: (url, init) => cloudFetch(url, init),
      });
      const { idToken, nonce } = await pendingSignIn.result;
      mainWindow?.show();
      mainWindow?.focus();
      const res = await cloudCall<CloudSession>(CLOUD_ENDPOINTS.policy, { op: "auth_google", idToken, nonce, ...thisPc() });
      return await completeSignIn(res, "google");
    } catch (e) {
      if (e instanceof SignInFailure) {
        if (e.code !== "cancelled") recordFailedSignIn(`google:${e.code}`);
        return { ok: false as const, error: e.code };
      }
      return signInFailure("google", e);
    } finally {
      pendingSignIn = null;
      mainWindow?.show();
      mainWindow?.focus();
    }
  });

  ipcMain.handle("auth:cancel", () => {
    pendingSignIn?.cancel();
    return true;
  });

  // A staff-issued lab code (lab-scoped, expiring, limited use). Alone it signs in a visitor; with a
  // student's @pcu.edu.ph address it is open-lab use under their name, outside class hours.
  ipcMain.handle("auth:code-login", async (_e, code: string, identity?: string, name?: string) => {
    try {
      const res = await cloudCall<CloudSession>(CLOUD_ENDPOINTS.policy, {
        op: "auth_code",
        code: String(code ?? ""),
        identity: String(identity ?? ""),
        name: String(name ?? ""),
        ...thisPc(),
      });
      return await completeSignIn(res, "visitor_code");
    } catch (e) {
      return signInFailure("code", e);
    }
  });

  // Which sign-in methods the server offers. If the server cannot be reached, offer the code forms
  // anyway: they will say "cannot reach the server" instead of leaving the screen empty.
  ipcMain.handle("auth:config", async () => {
    try {
      const c = await getAuthConfig(true);
      return { classCode: c.classCode, adminSignIn: c.adminSignIn, google: c.google, reachable: true };
    } catch {
      return { classCode: true, adminSignIn: true, google: false, reachable: false };
    } finally {
      startupMark("signin_interactive"); // the sign-in screen asks this as soon as it is on screen
    }
  });

  // A class's student code or faculty code (prototype sign-in). The cloud decides which it is, checks
  // the lab and the schedule, and tells us who signed in.
  ipcMain.handle("auth:class-code", async (_e, args: { code: string; identity?: string; name?: string }) => {
    try {
      const res = await cloudCall<CloudSession>(CLOUD_ENDPOINTS.policy, {
        op: "auth_class_code",
        code: String(args?.code ?? ""),
        identity: String(args?.identity ?? ""),
        name: String(args?.name ?? ""),
        ...thisPc(),
      });
      return await completeSignIn(res, res.user?.role === "professor" ? "faculty_code" : "class_code");
    } catch (e) {
      return signInFailure("class_code", e);
    }
  });

  ipcMain.handle("auth:admin-login", async (_e, args: { email: string; passphrase: string }) => {
    try {
      const res = await cloudCall<CloudSession>(CLOUD_ENDPOINTS.policy, {
        op: "auth_admin",
        email: String(args?.email ?? ""),
        passphrase: String(args?.passphrase ?? ""),
        hostname: os.hostname(),
      });
      return await completeSignIn(res, "admin_passphrase");
    } catch (e) {
      return signInFailure("admin", e);
    }
  });

  ipcMain.handle("labStation:get", () => ({
    ...getLabStationProfile(),
    managed: store.get("stationManaged") === true,
  }));

  // ── Station designation (admin) ─────────────
  const requireAdmin = (): { userId: string } => {
    const session = store.get("session");
    if (!session || session.role !== "admin") throw new Error("Only administrators can manage stations.");
    return { userId: session.userId };
  };

  ipcMain.handle("station:self", () => os.hostname());

  ipcMain.handle("station:list", async () => {
    requireAdmin();
    const res = await staffCloudCall<{ ok?: boolean; stations?: Array<StationRecord & { policyVersion?: string }>; policyVersion?: string; error?: string }>(CLOUD_ENDPOINTS.policy, {
      op: "station_list",
    });
    if (res.ok === false) throw new Error(res.error ?? "station_list failed");
    const stations = Array.isArray(res.stations) ? res.stations : [];
    return stations.map((s) => ({ ...s, policyCurrent: !!s.policyVersion && s.policyVersion === res.policyVersion }));
  });

  ipcMain.handle(
    "station:set",
    async (_e, args: { hostname: string; comlabId: string; workstationLabel: string }) => {
      const admin = requireAdmin();
      const v = validateDesignation({ comlabId: args?.comlabId, workstationLabel: args?.workstationLabel });
      if (!v.ok) throw new Error(v.error);
      const hostname = String(args?.hostname ?? "").trim();
      if (!hostname) throw new Error("hostname required");
      const res = await staffCloudCall<{ ok?: boolean; station?: StationRecord; error?: string }>(CLOUD_ENDPOINTS.policy, {
        op: "station_set",
        hostname,
        comlabId: v.profile.comlabId,
        workstationLabel: v.profile.workstationLabel,
        assignedBy: admin.userId,
      });
      if (!res.ok || !res.station) {
        const err = res.error ?? "station_set failed";
        throw new Error(
          err.startsWith("label_in_use:")
            ? `${v.profile.workstationLabel} in COMLAB ${v.profile.comlabId} is already assigned to ${err.slice("label_in_use:".length)}.`
            : err,
        );
      }
      logEvent({
        eventType: "station_designated",
        eventDescription: `${hostname} assigned to ${v.profile.workstationLabel} in COMLAB ${v.profile.comlabId}.`,
        threatLevel: "low",
        detail: JSON.stringify({ hostname, ...v.profile }),
        actorUserId: admin.userId,
        actorRole: "admin",
        riskTier: "low",
      });
      // The admin's own machine adopts it immediately; others pick it up on their next sync.
      if (hostname.toLowerCase() === os.hostname().toLowerCase()) void syncStationDesignation();
      return res.station;
    },
  );

  // Forget a machine entirely (retired, re-imaged, or a laptop that ran Runa once). It registers
  // again if Runa runs on it later.
  ipcMain.handle("station:delete", async (_e, hostname: string) => {
    const admin = requireAdmin();
    const host = String(hostname ?? "").trim();
    if (!host) throw new Error("hostname required");
    const res = await staffCloudCall<{ ok?: boolean; error?: string }>(CLOUD_ENDPOINTS.policy, { op: "station_delete", hostname: host });
    if (res.ok === false) throw new Error(res.error ?? "station_delete failed");
    logEvent({
      eventType: "station_forgotten",
      eventDescription: `${host} was removed from the stations list.`,
      threatLevel: "low",
      detail: JSON.stringify({ hostname: host }),
      actorUserId: admin.userId,
      actorRole: "admin",
      riskTier: "low",
    });
    return true;
  });

  // How far this PC's clock is from the server's, for the "clock is wrong" warning.
  ipcMain.handle("clock:status", () => ({ offsetMs: clockOffsetMs, known: clockOffsetKnown }));

  ipcMain.handle("station:clear", async (_e, hostname: string) => {
    const admin = requireAdmin();
    const host = String(hostname ?? "").trim();
    if (!host) throw new Error("hostname required");
    const res = await staffCloudCall<{ ok?: boolean; error?: string }>(CLOUD_ENDPOINTS.policy, {
      op: "station_clear",
      hostname: host,
    });
    if (res.ok === false) throw new Error(res.error ?? "station_clear failed");
    logEvent({
      eventType: "station_released",
      eventDescription: `${host} released from its PC label.`,
      threatLevel: "low",
      detail: JSON.stringify({ hostname: host }),
      actorUserId: admin.userId,
      actorRole: "admin",
      riskTier: "low",
    });
    if (host.toLowerCase() === os.hostname().toLowerCase()) void syncStationDesignation();
    return true;
  });

  ipcMain.handle(
    "attendance:checkIn",
    async (
      _e,
      payload: {
        studentEmail: string;
        comlabId: string;
        comlabLabel: string;
        workstationLabel: string;
        professorName: string;
        classId?: number | null;
      },
    ) => {
      // Only a signed-in student has an attendance session; there is no writing one for someone else.
      const who = store.get("session");
      const viewer = recordViewer(who, Date.now());
      if (!who || viewer?.role !== "student") return false;
      const nowIso = new Date().toISOString();
      // Who is checking in, and from where, is decided here. The window only supplies the class it
      // resolved, and the cloud holds even that to the session.
      const place = getLabStationProfile();
      const local: AttendanceSessionRow = {
        id: randomUUID(),
        studentEmail: who.userId,
        comlabId: place.comlabId,
        comlabLabel: `COMLAB ${place.comlabId}`,
        workstationLabel: place.workstationLabel,
        professorName: payload.professorName ?? "",
        classId: payload.classId ?? null,
        timeIn: nowIso,
        timeOut: null,
        lastSeenAt: nowIso,
        synced: false,
        token: who.token,
      };
      setLocalAttendance([...getLocalAttendance(), local]);
      try {
        const answer = await cloudCall<{ ok?: boolean; error?: string }>(CLOUD_ENDPOINTS.audit, {
          op: "attendance_check_in",
          opId: local.id,
          classId: local.classId ?? null,
          timeIn: local.timeIn,
        });
        throwIfRefused(answer, "attendance_check_in");
        settleAttendance(local.id);
        void flushPendingAttendance(); // the cloud answered, so push anything recorded while it was away
      } catch (e) {
        console.warn("[main] attendance:checkIn: offline — recorded locally, will sync later:", e);
      }
      return true;
    },
  );

  ipcMain.handle(
    "attendance:list",
    async (_e, comlabId: string, limit = 500, opts?: { classId?: number; since?: string }) => {
      // Students have no attendance listing; the cloud refuses them too.
      const viewer = recordReader("admin", "professor");
      const cid = String(comlabId || "08").trim();
      const cap = Math.min(1000, Math.max(1, limit));
      const classId = typeof opts?.classId === "number" ? opts.classId : undefined;
      const since = typeof opts?.since === "string" ? opts.since : undefined;
      await sweepStaleAttendance();
      let remoteRows: AttendanceSessionRow[] = [];
      let cloudOk = false;
      try {
        remoteRows = (await attendanceListCloud(cid, cap, { classId, since })) as AttendanceSessionRow[];
        cloudOk = true;
      } catch (e) {
        console.warn("[main] attendance:list: cloud unavailable — using local cache:", e);
        if (viewer.role !== "admin") {
          throw new Error(e instanceof Error && e.message === "forbidden" ? NOT_PERMITTED : "Could not load attendance from the server.");
        }
      }
      if (cloudOk) {
        void flushPendingAttendance();
      }
      const localRows = !mayMergeLocalAttendance(viewer, cloudOk)
        ? []
        : getLocalAttendance().filter(
            (r) =>
              r.comlabId === cid &&
              (classId === undefined || r.classId === classId) &&
              (since === undefined || r.timeIn >= since),
          );
      const merged = new Map<string, AttendanceSessionRow>();
      for (const r of remoteRows) merged.set(attendanceDedupeKey(r), { ...r, synced: true });
      for (const r of localRows) {
        const key = attendanceDedupeKey(r);
        if (!merged.has(key)) merged.set(key, r);
      }
      return Array.from(merged.values())
        .sort((a, b) => (b.timeIn ?? "").localeCompare(a.timeIn ?? ""))
        .slice(0, cap)
        .map(({ synced: _synced, token: _token, ...rest }) => rest);
    },
  );

  // ── Classes & rosters ───────────────────────
  ipcMain.handle("classes:list", async (_e, filter?: { professorEmail?: string; comlabId?: string }) => {
    const viewer = recordReader();
    const professorEmail = filter?.professorEmail?.trim().toLowerCase() || undefined;
    const comlabId = filter?.comlabId?.trim() || undefined;
    try {
      const data = await cloudCall<{ ok?: boolean; rows?: ClassRow[] }>(CLOUD_ENDPOINTS.audit, {
        op: "class_list",
        professorEmail,
        comlabId,
      });
      const rows = Array.isArray(data.rows) ? data.rows : [];
      // Cache the unfiltered picture only when asked for everything / a lab, so
      // check-in can still resolve a class while the cloud is unreachable.
      if (!professorEmail) {
        const others = (store.get("classesCache") as ClassRow[]).filter(
          (c) => comlabId !== undefined && c.comlabId !== comlabId,
        );
        // The cache outlives the session on a shared PC, so the sign-in codes are never written to it.
        const withoutCodes = rows.map((r) => ({ ...r, joinCode: "", facultyCode: "" }));
        store.set("classesCache", [...others, ...withoutCodes]);
      }
      return rows;
    } catch (e) {
      console.warn("[main] classes:list: cloud unavailable — using cache:", e);
      return visibleCachedClasses(viewer, store.get("classesCache") as ClassRow[], getLabStationProfile().comlabId).filter(
        (c) =>
          (!professorEmail || c.professorEmail === professorEmail) && (!comlabId || c.comlabId === comlabId),
      );
    }
  });

  ipcMain.handle("classes:rotate-code", async (_e, args: { classId: number; which: "join" | "faculty" }) => {
    requireRole("admin", "professor");
    const r = await cloudOp<{ ok?: boolean; code?: string }>(CLOUD_ENDPOINTS.audit, {
      op: "class_code_rotate",
      classId: args?.classId,
      which: args?.which === "faculty" ? "faculty" : "join",
    });
    return String(r.code ?? "");
  });

  ipcMain.handle("classes:upsert", async (_e, cls: Partial<ClassRow> & { id?: number }) => {
    const data = await staffCloudCall<{ ok?: boolean; error?: string; row?: ClassRow }>(CLOUD_ENDPOINTS.audit, {
      op: "class_upsert",
      class: cls,
    });
    if (!data.ok || !data.row) throw new Error(data.error ?? "class_upsert failed");
    return data.row;
  });

  ipcMain.handle("roster:list", async (_e, classId: number) => {
    const data = await staffCloudCall<{ ok?: boolean; rows?: RosterRow[]; error?: string }>(CLOUD_ENDPOINTS.audit, {
      op: "roster_list",
      classId,
    });
    if (data.ok === false) throw new Error(data.error ?? "roster_list failed");
    return Array.isArray(data.rows) ? data.rows : [];
  });

  ipcMain.handle("roster:replace", async (_e, classId: number, rows: RosterRow[]) => {
    const data = await staffCloudCall<{ ok?: boolean; count?: number; error?: string }>(CLOUD_ENDPOINTS.audit, {
      op: "roster_replace",
      classId,
      rows,
    });
    if (!data.ok) throw new Error(data.error ?? "roster_replace failed");
    return { count: data.count ?? 0 };
  });

  // ── Helpers for the handlers below ────────────
  const requireRole = (...roles: Role[]): { userId: string; role: Role } => {
    const who = store.get("session");
    if (!who || !roles.includes(who.role)) throw new Error("Your account is not allowed to do that.");
    return { userId: who.userId, role: who.role };
  };

  /** cloudCall for staff actions: a thrown code (server_busy, a refusal) becomes a sentence a person can act on. */
  async function staffCloudCall<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
    try {
      return await cloudCall<T>(endpoint, body);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(FRIENDLY[msg] ?? msg);
    }
  }

  const FRIENDLY: Record<string, string> = {
    forbidden: "You do not have permission to do that.",
    reason_required: "Enter a reason (at least 3 characters).",
    not_on_roster: "That student is not on this class's roster.",
    invalid_times: "The end time must be after the start time.",
    invalid_exception: "Check the date and type of that calendar change.",
    invalid_comlab: "Choose a valid comlab.",
    invalid_email: "Enter a valid @pcu.edu.ph address.",
    bootstrap_admin_locked: "This administrator is set in the server configuration and cannot be changed here.",
    cannot_erase_self: "You cannot erase your own account.",
    minimum_30_days: "Retention must be at least 30 days.",
    code_collision: "Could not create a unique code. Try again.",
    station_not_found: "That PC has not registered yet.",
    invalid_term_dates: "The term must end on or after the day it starts.",
    invalid_professor_email: "The professor's email must be an @pcu.edu.ph address.",
    lab_not_assigned: "You can only add classes in a lab where an administrator has already given you one.",
    domain_not_listed: "That domain is not on the blocklist, so nothing was removed.",
    server_error: "The Runa server had a problem and nothing was changed. Try again in a moment.",
    // Raised by cloudCall after its 429 retries; staff toasts used to show the raw code.
    server_busy: "The Runa server is busy (too many requests at once). Nothing was changed; wait a minute and try again.",
  };

  /** Calls a Lambda op and turns an `ok: false` answer into an Error with a message a person can act on. */
  async function cloudOp<T extends { ok?: boolean; error?: string }>(endpoint: string, body: Record<string, unknown>): Promise<T> {
    const res = await staffCloudCall<T>(endpoint, body);
    if (res.ok === false) throw new Error(FRIENDLY[res.error ?? ""] ?? res.error ?? "The request failed.");
    return res;
  }

  // ── Consent (per person, stored in the cloud) ──
  ipcMain.handle("consent:get", async (_e, version: string) => {
    requireRole("admin", "professor", "student");
    const r = await cloudOp<{ ok?: boolean; accepted?: boolean; acceptedAt?: number }>(CLOUD_ENDPOINTS.policy, { op: "consent_get", version });
    return { accepted: r.accepted === true, acceptedAt: r.acceptedAt ?? 0 };
  });

  ipcMain.handle("consent:accept", async (_e, version: string) => {
    const who = requireRole("admin", "professor", "student");
    await cloudOp(CLOUD_ENDPOINTS.policy, { op: "consent_accept", version });
    logEvent({
      eventType: "consent_given",
      eventDescription: "Accepted the data-privacy notice.",
      threatLevel: "low",
      detail: JSON.stringify({ version }),
      actorUserId: who.userId,
      actorRole: who.role,
      riskTier: "low",
    });
    return true;
  });

  // ── Visitor codes ──────────────────────────────
  ipcMain.handle("codes:issue", async (_e, args: { comlabId: string; minutes?: number; maxUses?: number; note?: string }) => {
    const who = requireRole("admin", "professor");
    const r = await cloudOp<{ ok?: boolean; code?: string; comlabId?: string; expiresAt?: number; maxUses?: number }>(CLOUD_ENDPOINTS.policy, {
      op: "access_code_issue",
      ...args,
    });
    logEvent({
      eventType: "visitor_code_issued",
      eventDescription: `Visitor code issued for COMLAB ${args.comlabId}.`,
      threatLevel: "low",
      detail: JSON.stringify({ comlabId: args.comlabId, minutes: args.minutes, maxUses: args.maxUses, note: args.note ?? "" }),
      actorUserId: who.userId,
      actorRole: who.role,
      riskTier: "low",
    });
    return r;
  });
  ipcMain.handle("codes:list", async () => {
    requireRole("admin", "professor");
    return (await cloudOp<{ ok?: boolean; rows?: unknown[] }>(CLOUD_ENDPOINTS.policy, { op: "access_code_list" })).rows ?? [];
  });
  ipcMain.handle("codes:revoke", async (_e, code: string) => {
    requireRole("admin", "professor");
    await cloudOp(CLOUD_ENDPOINTS.policy, { op: "access_code_revoke", code });
    return true;
  });

  // ── Accounts (admin) ───────────────────────────
  ipcMain.handle("account:list", async () => {
    requireRole("admin");
    return (await cloudOp<{ ok?: boolean; rows?: unknown[] }>(CLOUD_ENDPOINTS.policy, { op: "account_list" })).rows ?? [];
  });
  ipcMain.handle("account:set", async (_e, args: { email: string; role: string; displayName?: string; active?: boolean }) => {
    const who = requireRole("admin");
    const r = await cloudOp<{ ok?: boolean; row?: unknown }>(CLOUD_ENDPOINTS.policy, { op: "account_set", ...args });
    logEvent({
      eventType: "account_changed",
      eventDescription: `${args.email} set to ${args.role}${args.active === false ? " (disabled)" : ""}.`,
      threatLevel: "medium",
      detail: JSON.stringify({ email: args.email, role: args.role, active: args.active !== false }),
      actorUserId: who.userId,
      actorRole: "admin",
      riskTier: "medium",
    });
    return r.row;
  });

  // ── Privacy: export, erasure, retention ────────
  ipcMain.handle("privacy:export", async (_e, email?: string) => {
    const who = requireRole("admin", "professor", "student");
    const target = who.role === "admin" && email ? email.trim().toLowerCase() : who.userId;
    const data = await cloudOp<Record<string, unknown>>(CLOUD_ENDPOINTS.audit, { op: "privacy_export", email: target });
    const safe = target.replace(/[^a-z0-9._-]/gi, "_");
    const picked = await dialog.showSaveDialog(mainWindow!, {
      title: "Save a copy of the data Runa holds",
      defaultPath: `runa-data-${safe}.json`,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (picked.canceled || !picked.filePath) return { saved: false as const };
    await fsSync.promises.writeFile(picked.filePath, JSON.stringify(data, null, 2), "utf8");
    logEvent({
      eventType: "privacy_export",
      eventDescription: `Data export for ${target}.`,
      threatLevel: "low",
      detail: JSON.stringify({ subject: target }),
      actorUserId: who.userId,
      actorRole: who.role,
      riskTier: "low",
    });
    return { saved: true as const, path: picked.filePath };
  });
  ipcMain.handle("privacy:erase", async (_e, email: string) => {
    requireRole("admin");
    const r = await cloudOp<{ ok?: boolean; alias?: string; counts?: Record<string, number> }>(CLOUD_ENDPOINTS.audit, { op: "privacy_erase", email });
    return { alias: r.alias ?? "", counts: r.counts ?? {} };
  });
  ipcMain.handle("retention:sweep", async (_e, days: number) => {
    requireRole("admin");
    const r = await cloudOp<{ ok?: boolean; cutoff?: string; counts?: Record<string, number> }>(CLOUD_ENDPOINTS.audit, { op: "retention_sweep", olderThanDays: days });
    return { cutoff: r.cutoff ?? "", counts: r.counts ?? {} };
  });

  // ── Read-only attendance export ──
  // Printed here, not in the window, so the audit row holds the hash of the exact bytes handed out.
  ipcMain.handle("attendance:exportPdf", async (_e, request: unknown) => {
    const viewer = recordReader("admin");
    const req = parsePdfRequest(request);
    const exportId = randomUUID();
    const exportedAt = Date.now();
    const file = path.join(app.getPath("temp"), `runa-export-${exportId}.html`);
    fsSync.writeFileSync(file, reportHtml(req, { exportId, exportedAt, exportedBy: viewer.userId }), "utf8");
    const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await win.loadFile(file);
      const pdf = await win.webContents.printToPDF({
        landscape: true,
        pageSize: "A4",
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: footerHtml(exportId),
        margins: { top: 0.4, bottom: 0.5, left: 0.4, right: 0.4 }, // inches
      });
      const sha256 = createHash("sha256").update(pdf).digest("hex");
      logEvent({
        eventType: PDF_EXPORT_EVENT,
        eventDescription: "Attendance exported as a read-only PDF",
        detail: JSON.stringify({ exportId, sha256, rows: req.rows.length - 1, bytes: pdf.length }),
        actorUserId: viewer.userId,
        actorRole: "admin",
        riskTier: "low",
      });
      return { exportId, sha256, pdf: new Uint8Array(pdf) };
    } finally {
      win.destroy();
      fsSync.rmSync(file, { force: true });
    }
  });

  ipcMain.handle("attendance:verifyPdf", async (_e, data: unknown) => {
    recordReader("admin");
    if (!(data instanceof Uint8Array) || data.byteLength === 0 || data.byteLength > 50 * 1024 * 1024) throw new Error("invalid_request");
    const stamp = readPdfStamp(data);
    if (!stamp) return { ok: false, reason: "not_runa" };
    const sha256 = createHash("sha256").update(data).digest("hex");
    let row = findPdfExport(getAuditRows(), stamp.exportId, sha256);
    if (!row) {
      // Exported on another PC: its row is in the cloud log, within minutes of the time in the PDF.
      try {
        const near = await listAuditRemote(1000, ["presence_heartbeat"], { since: stamp.exportedAt - 10 * 60_000, before: stamp.exportedAt + 10 * 60_000 });
        row = findPdfExport(near, stamp.exportId, sha256);
      } catch {
        return { ok: false, reason: "offline", exportId: stamp.exportId };
      }
    }
    return row
      ? { ok: true, exportId: stamp.exportId, sha256, exportedBy: row.actorUserId, exportedAt: row.createdAt }
      : { ok: false, reason: "changed", exportId: stamp.exportId };
  });

  // ── Attendance corrections and the class calendar ──
  ipcMain.handle("overrides:list", async (_e, classId: number, since?: string) => {
    requireRole("admin", "professor");
    return (await cloudOp<{ ok?: boolean; rows?: unknown[] }>(CLOUD_ENDPOINTS.audit, { op: "attendance_override_list", classId, since })).rows ?? [];
  });
  ipcMain.handle("overrides:set", async (_e, args: { classId: number; date: string; studentEmail: string; status: string; reason: string }) => {
    requireRole("admin", "professor");
    return (await cloudOp<{ ok?: boolean; row?: unknown }>(CLOUD_ENDPOINTS.audit, { op: "attendance_override_set", ...args })).row;
  });
  ipcMain.handle("overrides:clear", async (_e, args: { classId: number; date: string; studentEmail: string }) => {
    requireRole("admin", "professor");
    await cloudOp(CLOUD_ENDPOINTS.audit, { op: "attendance_override_clear", ...args });
    return true;
  });
  ipcMain.handle("classes:exception-add", async (_e, args: { classId: number; date: string; kind: string; startTime?: string; endTime?: string; note?: string }) => {
    requireRole("admin", "professor");
    return (await cloudOp<{ ok?: boolean; row?: unknown }>(CLOUD_ENDPOINTS.audit, { op: "class_exception_add", ...args })).row ?? null;
  });
  ipcMain.handle("classes:exception-remove", async (_e, id: number) => {
    requireRole("admin", "professor");
    await cloudOp(CLOUD_ENDPOINTS.audit, { op: "class_exception_remove", id });
    return true;
  });
  ipcMain.handle("exam:report", async (_e, args: { comlabId: string; classId?: number; since: string; until: string }) => {
    requireRole("admin", "professor");
    return await cloudOp<{ ok?: boolean; rows?: unknown[]; totalAttempts?: number; students?: number }>(CLOUD_ENDPOINTS.audit, { op: "exam_report", ...args });
  });

  // ── Remote per-PC settings (admin) ─────────────
  ipcMain.handle("station:settings-set", async (_e, args: { hostname: string; autoStart?: boolean; kiosk?: boolean; lockUntilSignIn?: boolean }) => {
    const who = requireRole("admin");
    const r = await cloudOp<{ ok?: boolean; station?: StationRecord }>(CLOUD_ENDPOINTS.policy, { op: "station_settings_set", ...args });
    logEvent({
      eventType: "station_settings_changed",
      eventDescription: `Settings changed for ${args.hostname}.`,
      threatLevel: "low",
      detail: JSON.stringify(args),
      actorUserId: who.userId,
      actorRole: "admin",
      riskTier: "low",
    });
    if (args.hostname.toLowerCase() === os.hostname().toLowerCase()) void syncStationDesignation();
    return r.station;
  });

  // Seconds since the last keyboard or mouse input anywhere in Windows (not just inside Runa).
  ipcMain.handle("power:idle-seconds", () => {
    try {
      return powerMonitor.getSystemIdleTime();
    } catch {
      return 0;
    }
  });

  // ── Exam mode ───────────────────────────────
  ipcMain.handle("exam:get", async (_e, comlabId: string) => {
    const cid = String(comlabId || "").trim();
    if (!cid) return null;
    return getExamModeRemote(cid);
  });

  ipcMain.handle(
    "exam:set",
    async (_e, args: { comlabId: string; enabled: boolean; durationMin?: number; classId?: number | null }) => {
      const session = store.get("session");
      if (!session || (session.role !== "admin" && session.role !== "professor")) {
        throw new Error("Only faculty or administrators can change exam mode.");
      }
      const comlabId = String(args.comlabId || "").trim();
      if (!comlabId) throw new Error("comlabId required");
      const durationMin = Math.min(480, Math.max(1, Math.floor(Number(args.durationMin) || 120)));
      let res: { ok?: boolean; exam?: ExamState; error?: string };
      try {
        res = await cloudCall<{ ok?: boolean; exam?: ExamState; error?: string }>(CLOUD_ENDPOINTS.policy, {
          op: "set_exam_mode",
          comlabId,
          enabled: !!args.enabled,
          durationMin,
          classId: args.classId ?? null,
          startedBy: session.userId,
        });
      } catch (e) {
        if (e instanceof Error && e.message === "forbidden") {
          throw new Error("Faculty can run exam mode only in a lab where they are teaching right now.");
        }
        throw e;
      }
      if (!res.ok || !res.exam) throw new Error(res.error ?? "set_exam_mode failed");
      logEvent({
        eventType: args.enabled ? "exam_mode_enabled" : "exam_mode_disabled",
        eventDescription: args.enabled
          ? `Exam mode turned on for COMLAB ${comlabId} for ${durationMin} min.`
          : `Exam mode turned off for COMLAB ${comlabId}.`,
        threatLevel: "low",
        detail: JSON.stringify({ comlabId, durationMin, classId: args.classId ?? null, endsAt: res.exam.endsAt }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
      return res.exam;
    },
  );

  // ── Settings ────────────────────────────────
  ipcMain.handle("settings:get", () => ({ ...store.get("settings") }));

  ipcMain.handle(
    "settings:set",
    (_event, requested: Partial<StoreSchema["settings"]>) => {
      // Kiosk mode, start-with-Windows and the sign-in gate are per-PC settings an administrator
      // controls from the Stations panel; they cannot be changed from the PC itself.
      const { theme, notifications } = requested;
      const current = store.get("settings");
      const updated = {
        ...current,
        ...(theme === "dark" || theme === "light" ? { theme } : {}),
        ...(typeof notifications === "boolean" ? { notifications } : {}),
      };
      store.set("settings", updated);
      return updated;
    }
  );

  // ── Window controls ─────────────────────────
  ipcMain.handle("window:minimize", () => {
    if (!gateLocked) mainWindow?.minimize(); // the title-bar button must not hide a locked gate
  });
  ipcMain.handle("window:maximize", () => {
    if (mainWindow?.isMaximized()) mainWindow.unmaximize();
    else mainWindow?.maximize();
  });
  ipcMain.handle("window:close", () => mainWindow?.close());

  // ── Python microservice proxy ────────────────
  ipcMain.handle(
    "python:call",
    async (
      _event,
      endpoint: string,
      payload?: unknown,
      options?: { method?: "GET" | "POST"; timeoutMs?: number },
    ) => {
      const { default: axios } = await import("axios");
      const method = options?.method ?? "POST";
      const timeoutMs = options?.timeoutMs ?? 15_000;
      const url = `${pythonBaseUrl()}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
      // The assistant answers people, not windows: the cloud takes its role from this session, whatever the page asks for.
      let body = payload ?? {};
      let session: Record<string, string> = {};
      if (/^\/?ai-task\b/.test(endpoint)) {
        const who = store.get("session");
        const viewer = recordViewer(who, Date.now());
        if (!who || !viewer) return { ok: false, error: SIGN_IN_REQUIRED };
        body = { ...(body as object), role: viewer.role };
        session = { "x-runa-session": who.token };
      }
      try {
        const res =
          method === "GET"
            ? await axios.get(url, { timeout: timeoutMs, headers: sidecarHeaders() })
            : await axios.post(url, body, {
                timeout: timeoutMs,
                headers: { "Content-Type": "application/json", ...sidecarHeaders(), ...session },
              });
        return { ok: true, data: res.data };
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Python service error";
        return { ok: false, error: message };
      }
    },
  );

  // ── File dialog ─────────────────────────────
  ipcMain.handle("dialog:openFile", async (_event, filters) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ["openFile"],
      filters: filters ?? [{ name: "All Files", extensions: ["*"] }],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  // ── Student lab shortcuts (dynamic list — add/remove in UI) ─────────────────
  ipcMain.handle("lab:get-shortcuts", () => [...readLabShortcuts()]);

  ipcMain.handle(
    "lab:add-shortcut",
    (_event, payload: { label: string; targetPath: string }) => {
      const session = store.get("session");
      const settings = store.get("settings");
      const list = readLabShortcuts();

      if (settings.kioskMode && session?.role === "student") {
        logEvent({
          eventType: "lab_shortcut_edit_denied",
          detail: JSON.stringify({ reason: "kiosk_student_readonly", op: "add" }),
          actorUserId: session?.userId ?? "unknown",
          actorRole: "student",
          riskTier: "low",
        });
        return {
          ok: false as const,
          shortcuts: list,
          error:
            "Kiosk mode: shortcuts are managed by IT. Contact lab tech to add or change applications.",
        };
      }

      const label = String(payload?.label ?? "").trim().slice(0, 80);
      const targetPath = String(payload?.targetPath ?? "").trim();
      if (!label || !targetPath) {
        return {
          ok: false as const,
          shortcuts: list,
          error: "Enter a display name and choose an executable or shortcut file.",
        };
      }

      const item: LabShortcutRow = { id: randomUUID(), label, targetPath };
      const next = [...list, item];
      store.set("labShortcuts", next);
      logEvent({
        eventType: "lab_shortcut_added",
        detail: JSON.stringify({ id: item.id, label: item.label }),
        actorUserId: session?.userId ?? "system",
        actorRole: session?.role ?? "system",
        riskTier: "low",
      });
      return { ok: true as const, shortcuts: next, item };
    },
  );

  ipcMain.handle(
    "lab:update-shortcut",
    (_event, payload: { id: string; label: string; targetPath: string }) => {
      const session = store.get("session");
      const settings = store.get("settings");
      const list = readLabShortcuts();

      if (settings.kioskMode && session?.role === "student") {
        logEvent({
          eventType: "lab_shortcut_edit_denied",
          detail: JSON.stringify({ id: payload.id, reason: "kiosk_student_readonly", op: "update" }),
          actorUserId: session?.userId ?? "unknown",
          actorRole: "student",
          riskTier: "low",
        });
        return {
          ok: false as const,
          shortcuts: list,
          error:
            "Kiosk mode: shortcuts are managed by IT. Contact lab tech to change applications.",
        };
      }

      const id = String(payload?.id ?? "").trim();
      const idx = list.findIndex((r) => r.id === id);
      if (idx === -1) {
        return {
          ok: false as const,
          shortcuts: list,
          error: "Shortcut not found.",
        };
      }

      const label = String(payload?.label ?? "").trim().slice(0, 80);
      const targetPath = String(payload?.targetPath ?? "").trim();
      if (!label || !targetPath) {
        return {
          ok: false as const,
          shortcuts: list,
          error: "Display name and target path are required.",
        };
      }

      const next = [...list];
      next[idx] = { ...list[idx], label, targetPath };
      store.set("labShortcuts", next);
      logEvent({
        eventType: "lab_shortcut_updated",
        detail: JSON.stringify({ id, label }),
        actorUserId: session?.userId ?? "system",
        actorRole: session?.role ?? "system",
        riskTier: "low",
      });
      return { ok: true as const, shortcuts: next, item: next[idx] };
    },
  );

  ipcMain.handle("lab:remove-shortcut", (_event, id: string) => {
    const session = store.get("session");
    const settings = store.get("settings");
    const list = readLabShortcuts();

    if (settings.kioskMode && session?.role === "student") {
      logEvent({
        eventType: "lab_shortcut_edit_denied",
        detail: JSON.stringify({ id, reason: "kiosk_student_readonly", op: "remove" }),
        actorUserId: session?.userId ?? "unknown",
        actorRole: "student",
        riskTier: "low",
      });
      return {
        ok: false as const,
        shortcuts: list,
        error:
          "Kiosk mode: shortcuts are managed by IT. Contact lab tech to remove an entry.",
      };
    }

    const next = list.filter((r) => r.id !== id);
    store.set("labShortcuts", next);
    logEvent({
      eventType: "lab_shortcut_removed",
      detail: JSON.stringify({ id }),
      actorUserId: session?.userId ?? "system",
      actorRole: session?.role ?? "system",
      riskTier: "low",
    });
    return { ok: true as const, shortcuts: next };
  });

  ipcMain.handle("lab:launch", async (_event, id: string) => {
    const session = store.get("session");
    const row = readLabShortcuts().find((r) => r.id === id);
    const p = row?.targetPath?.trim();
    if (!p) {
      logEvent({
        eventType: "lab_app_launch",
        detail: JSON.stringify({ id, ok: false, reason: "not_found" }),
        actorUserId: session?.userId ?? "unknown",
        actorRole: session?.role ?? "system",
        riskTier: "low",
      });
      return {
        ok: false,
        error:
          "That shortcut is missing. Add it from the side panel (Add shortcut), or ask lab tech in kiosk labs.",
      };
    }
    try {
      const err = await shell.openPath(p);
      logEvent({
        eventType: "lab_app_launch",
        detail: JSON.stringify({ id, label: row?.label, ok: !err, pathTail: p.slice(-64) }),
        actorUserId: session?.userId ?? "unknown",
        actorRole: session?.role ?? "system",
        riskTier: "low",
      });
      if (err) return { ok: false, error: err };
      return { ok: true as const };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logEvent({
        eventType: "lab_app_launch",
        detail: JSON.stringify({ id, ok: false, error: msg }),
        actorUserId: session?.userId ?? "unknown",
        actorRole: session?.role ?? "system",
        riskTier: "low",
      });
      return { ok: false, error: msg };
    }
  });

  // ── Runa_Folder vault (student-safe automation root) ───────────────────────
  ipcMain.handle("runaFiles:getVaultRoot", () => {
    try {
      const root = ensureUserVault(app);
      if (!root) return { ok: false as const, error: "Sign in to use your Runa_Folder.", path: null as string | null };
      return { ok: true as const, path: root };
    } catch (e) {
      return {
        ok: false as const,
        error: e instanceof Error ? e.message : String(e),
        path: null as string | null,
      };
    }
  });

  ipcMain.handle("runaFiles:getSessionWorkspaceRelative", () => {
    const session = store.get("session");
    if (!session?.userId) {
      return { ok: false as const, error: "Not signed in.", relative: null as string | null };
    }
    return {
      ok: true as const,
      relative: sessionRelativeFolder(session.userId),
    };
  });

  ipcMain.handle("runaFiles:createFolder", (_e, relativePath: string) => {
    const session = store.get("session");
    if (!session?.userId) {
      return { ok: false as const, error: "Not signed in." };
    }
    const resolved = resolveUnderVault(app, relativePath);
    if (!resolved.ok) {
      return { ok: false as const, error: resolved.error };
    }
    try {
      fsSync.mkdirSync(resolved.absolute, { recursive: true });
      logEvent({
        eventType: "runa_files_mkdir",
        detail: JSON.stringify({ relativePath }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
      return { ok: true as const, absolute: resolved.absolute };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logEvent({
        eventType: "runa_files_error",
        detail: JSON.stringify({ op: "mkdir", relativePath, error: msg }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
      return { ok: false as const, error: msg };
    }
  });

  ipcMain.handle("runaFiles:writeTextFile", (_e, relativePath: string, content: string) => {
    const session = store.get("session");
    if (!session?.userId) {
      return { ok: false as const, error: "Not signed in." };
    }
    const buf = Buffer.from(String(content ?? ""), "utf8");
    if (buf.length > MAX_TEXT_FILE_BYTES) {
      return { ok: false as const, error: `File too large (max ${MAX_TEXT_FILE_BYTES} bytes).` };
    }
    const resolved = resolveUnderVault(app, relativePath);
    if (!resolved.ok) {
      return { ok: false as const, error: resolved.error };
    }
    try {
      fsSync.mkdirSync(path.dirname(resolved.absolute), { recursive: true });
      fsSync.writeFileSync(resolved.absolute, buf, { encoding: "utf8" });
      logEvent({
        eventType: "runa_files_write",
        detail: JSON.stringify({ relativePath, bytes: buf.length }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
      return { ok: true as const, absolute: resolved.absolute };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logEvent({
        eventType: "runa_files_error",
        detail: JSON.stringify({ op: "write", relativePath, error: msg }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
      return { ok: false as const, error: msg };
    }
  });

  ipcMain.handle("runaFiles:readTextFile", (_e, relativePath: string) => {
    const session = store.get("session");
    if (!session?.userId) {
      return { ok: false as const, error: "Not signed in." };
    }
    const rel = String(relativePath ?? "").trim();
    if (!rel) {
      return { ok: false as const, error: "relativePath is required." };
    }
    const resolved = resolveUnderVault(app, rel);
    if (!resolved.ok) {
      return { ok: false as const, error: resolved.error };
    }
    try {
      const st = fsSync.statSync(resolved.absolute);
      if (st.isDirectory()) {
        return { ok: false as const, error: "Path is a directory, not a file." };
      }
      if (st.size > MAX_TEXT_FILE_BYTES) {
        return { ok: false as const, error: `File too large (max ${MAX_TEXT_FILE_BYTES} bytes).` };
      }
      const text = fsSync.readFileSync(resolved.absolute, { encoding: "utf8" });
      logEvent({
        eventType: "runa_files_read",
        detail: JSON.stringify({ relativePath: rel, bytes: st.size }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
      return {
        ok: true as const,
        absolute: resolved.absolute,
        content: text,
        byteLength: st.size,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logEvent({
        eventType: "runa_files_error",
        detail: JSON.stringify({ op: "read", relativePath: rel, error: msg }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
      return { ok: false as const, error: msg };
    }
  });

  ipcMain.handle("runaFiles:listDir", (_e, relativePath: string) => {
    const session = store.get("session");
    if (!session?.userId) {
      return { ok: false as const, error: "Not signed in.", entries: [] as string[] };
    }
    const resolved = resolveUnderVault(app, relativePath);
    if (!resolved.ok) {
      return { ok: false as const, error: resolved.error, entries: [] as string[] };
    }
    try {
      const names = fsSync.readdirSync(resolved.absolute);
      logEvent({
        eventType: "runa_files_list",
        detail: JSON.stringify({ relativePath, count: names.length }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
      return { ok: true as const, entries: names };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { ok: false as const, error: msg, entries: [] as string[] };
    }
  });

  ipcMain.handle(
    "telemetry:record",
    (_e, event: string, meta?: Record<string, unknown>) => {
      const session = store.get("session");
      logEvent({
        eventType: "feature_usage",
        detail: JSON.stringify({ event, meta: meta ?? {} }),
        actorUserId: session?.userId ?? "anonymous",
        actorRole: session?.role ?? "system",
        riskTier: "low",
      });
      return true;
    },
  );

  // ── Notifications ───────────────────────────
  ipcMain.handle("tray:notify", (_event, title: string, body: string) => {
    if (!tray) return;
    try {
      tray.displayBalloon({ title, content: body });
    } catch {
      /* optional tray balloon */
    }
  });

  // ── Audit log (electron-store) ──────────────
  ipcMain.handle(
    "audit:log",
    (
      _e,
      args: {
        eventType: string;
        detail: string;
        actorUserId: string;
        actorRole: ActorRole;
        approvalId?: string;
        approverUserId?: string;
        riskTier?: RiskTier;
        confidenceScore?: number;
        eventDescription?: string;
        threatLevel?: RiskTier;
      },
    ) => {
      // Same rule as the audit Lambda: a row may not claim to come from staff or from someone else.
      if (!mayWriteAuditRow(args, store.get("session"))) throw new Error("forbidden");
      logEvent({
        eventType: args.eventType,
        detail: args.detail,
        actorUserId: args.actorUserId,
        actorRole: args.actorRole,
        approvalId: args.approvalId,
        approverUserId: args.approverUserId,
        riskTier: args.riskTier,
        confidenceScore: args.confidenceScore,
        eventDescription: args.eventDescription,
        threatLevel: args.threatLevel,
      });
      // A student heartbeat also refreshes last_seen_at on their open attendance
      // row, so "still here" is visible on the institutional record.
      if (args.eventType === "presence_heartbeat" && args.actorRole === "student") {
        void cloudCall(CLOUD_ENDPOINTS.audit, { op: "attendance_touch" }).catch(() => {});
      }
      return true;
    },
  );

  ipcMain.handle("audit:list", async (_e, limit = 200, opts?: { excludeTypes?: string[] }) => {
    const viewer = recordReader();
    const exclude = Array.isArray(opts?.excludeTypes) ? opts.excludeTypes.map(String).slice(0, 10) : [];
    // Faculty never read raw audit rows; their risk view comes from roster:risk,
    // which returns only bands and feature names for their own students.
    if (viewer.role === "professor") return [];
    // Remote reads are not limited by how much this PC keeps locally.
    const cap = Math.min(1000, Math.max(limit, 250));
    let remoteRows: AuditRow[] = [];
    try {
      remoteRows = await listAuditRemote(cap, exclude);
    } catch (e) {
      console.warn("[main] audit:list: remote audit unavailable — merging local only:", e);
    }
    const localRows = getAuditRows();
    // Shown merged, never saved merged: this PC's log is a hash chain of the rows written here, in the
    // order they were written. Saving the cloud copy over it (an earlier bug) broke the chain.
    const merged = mergeAuditStreams(remoteRows, localRows);
    // A shared lab PC's local log holds earlier users' rows too: a student sees only their own.
    const mine = visibleAuditRows(viewer, merged);
    const visible = exclude.length ? mine.filter((r) => !exclude.includes(r.eventType)) : mine;
    return visible.slice(0, limit);
  });

  // Full audit history for a time window (the Chapter 4 field export). Admin only; paged past the
  // per-call limit. `complete` is false if the safety stop was reached before the start of the window.
  ipcMain.handle("audit:export", async (_e, sinceDays: number) => {
    const viewer = store.get("session");
    if (!viewer || viewer.role !== "admin") throw new Error("Only administrators can export audit history.");
    const days = Math.max(1, Math.min(60, Math.floor(Number(sinceDays) || 1)));
    const since = Date.now() - days * 86_400_000;
    const { rows, complete } = await pageBackInTime(
      (before) => listAuditRemote(1000, [], { since, before }),
      { since, pageSize: 1000, maxPages: 100 },
    );
    const local = getAuditRows().filter((r) => r.createdAt >= since);
    return { rows: mergeAuditStreams(rows, local), complete, sinceDays: days };
  });

  // Risk bands for a professor's own students. Raw audit rows are fetched and scored
  // here in the main process and never reach the faculty renderer.
  ipcMain.handle("roster:risk", async (_e, emails: string[]) => {
    const session = store.get("session");
    if (!session || (session.role !== "professor" && session.role !== "admin")) {
      throw new Error("Only faculty or administrators can view class risk.");
    }
    const wanted = Array.isArray(emails) ? emails.map((x) => String(x)).slice(0, 300) : [];
    if (wanted.length === 0) return [];
    // The last 12 hours cover any current session. Paged, because a whole class's heartbeats pass the
    // 1,000-row limit within a few hours and the oldest rows (each student's sign-in) would be cut off.
    const since = Date.now() - 12 * 3_600_000;
    const { rows } = await pageBackInTime(
      async (before) => {
        const res = await cloudCall<{ ok?: boolean; rows?: unknown[]; error?: string }>(CLOUD_ENDPOINTS.audit, {
          op: "audit_for_users",
          emails: wanted,
          limit: 1000,
          since: new Date(since).toISOString(),
          ...(before ? { before: new Date(before).toISOString() } : {}),
        });
        if (res.ok === false) throw new Error(res.error ?? "audit_for_users failed");
        return (Array.isArray(res.rows) ? res.rows : []).map(normalizeRemoteAuditRow);
      },
      { since, pageSize: 1000, maxPages: 8 },
    );

    const cutoff = Date.now() - PRESENCE_LIVE_WINDOW_MS;
    const lastSeen = new Map<string, number>();
    for (const r of rows) {
      if (r.eventType !== "presence_heartbeat" || r.actorRole !== "student") continue;
      if (r.createdAt > (lastSeen.get(r.actorUserId) ?? 0)) lastSeen.set(r.actorUserId, r.createdAt);
    }

    const out: Array<{
      userId: string;
      lastSeenAt: number;
      live: boolean;
      risk: { probability: number; band: string; topFeatures: Array<{ feature: string; importance: number }> } | null;
    }> = [];
    for (const [userId, seenAt] of lastSeen) {
      const live = seenAt >= cutoff;
      let risk = null;
      if (live) {
        const record = buildSessionRecord(rows, userId);
        if (record) {
          try {
            const scored = await fetch(`${pythonBaseUrl()}/score-session`, {
              method: "POST",
              headers: { "content-type": "application/json", ...sidecarHeaders() },
              body: JSON.stringify(record),
              signal: AbortSignal.timeout(10_000),
            });
            const d = (await scored.json()) as {
              ok?: boolean;
              anomalyProbability?: number;
              band?: string;
              topFeatures?: Array<{ feature: string; importance: number }>;
            };
            if (d.ok && typeof d.anomalyProbability === "number" && d.band) {
              risk = {
                probability: d.anomalyProbability,
                band: d.band,
                // Feature names only: values could reveal what a student browsed or plugged in.
                topFeatures: (d.topFeatures ?? []).map((f) => ({ feature: f.feature, importance: f.importance })),
              };
            }
          } catch {
            /* unscored rather than failing the whole view */
          }
        }
      }
      out.push({ userId, lastSeenAt: seenAt, live, risk });
    }
    return out;
  });

  // ── Agent / HITL queue ───────────────────────
  ipcMain.handle(
    "agent:propose",
    async (
      _e,
      // The renderer also sends requesterId and requesterRole. They are ignored: the requester is
      // whoever is signed in on this PC (approvalAuth.ts).
      args: {
        action: AgentAction;
        evidence?: ApprovalEvidence;
      },
    ) => {
      const who = proposerOf(store.get("session"));
      if (!who.ok) throw new Error(who.error);
      const requesterId = who.value.userId;
      const requesterRole = who.value.role as Role;
      const { action, evidence } = args;
      const tier = classifyAction(action);

      if (tier === "high" || tier === "medium") {
        const request = await queueApproval(action, requesterId, requesterRole, tier, evidence);
        return { autoExecuted: false, tier, request };
      }

      const result = await executeAction(action);
      logEvent({
        eventType: result.ok ? "action_executed" : "action_hard_failed",
        detail: JSON.stringify({
          actionType: action.type,
          message: result.message,
          status: result.status,
          evidence: evidenceForAudit(result.evidence),
        }),
        actorUserId: requesterId,
        actorRole: requesterRole,
        riskTier: tier,
        confidenceScore: action.confidence,
      });
      return { autoExecuted: true as const, tier, result };
    },
  );

  ipcMain.handle("agent:list-pending", async () => {
    const viewer = recordReader();
    return visibleQueueRows(viewer, await readQueueShared()).filter((r) => r.status === "pending");
  });

  // Pending and decided requests from one cloud read, for views that need both.
  ipcMain.handle("agent:list-all", async () => {
    const viewer = recordReader();
    return visibleQueueRows(viewer, await readQueueShared());
  });

  ipcMain.handle("agent:list-history", async (_e, limit = 50) => {
    const viewer = recordReader();
    return visibleQueueRows(viewer, await readQueueShared())
      .filter((r) => r.status !== "pending")
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  });

  ipcMain.handle(
    "agent:approve",
    async (
      _e,
      // The renderer also sends approverUserId. It is ignored: the approver is the administrator
      // signed in on this PC (approvalAuth.ts). The decision must be saved in, and confirmed by, the
      // cloud before anything runs (approvalDecision.ts); while offline, nothing is decided.
      args: { id: string; comment?: string },
    ) => {
      const session = store.get("session");
      const outcome = await decideInCloud<ApprovalRequest>(approvalsCloud, decisionsInFlight, {
        id: args.id,
        decider: reviewerOf(session),
        allow: (row) => {
          const check = approverOf(session, row);
          return check.ok ? null : check.error;
        },
        apply: (row, approverUserId) => {
          const target = dispatchTargetFor(row);
          const decidedAt = Date.now();
          return {
            ...row,
            status: "approved",
            decision: {
              decidedAt,
              decidedByUserId: approverUserId,
              comment: args.comment,
              ...(target ? { dispatch: { target, dispatchedAt: decidedAt } } : {}),
            },
          };
        },
        confirmed: sameDecision,
      });
      if (!outcome.ok) {
        logDecisionFailure("approve", args.id, outcome.code);
        throw new Error(outcome.error);
      }
      const req = outcome.request;
      const approverUserId = req.decision?.decidedByUserId ?? "";
      const target = req.decision?.dispatch?.target ?? null;
      cacheApproval(req);

      logEvent({
        eventType: "action_approved",
        detail: JSON.stringify({ approvalId: req.id, actionType: req.action.type }),
        actorUserId: approverUserId,
        actorRole: "admin",
        approvalId: req.id,
        approverUserId,
        riskTier: req.riskTier,
      });

      if (target) {
        const message = `Approved. Sent to ${describeDispatchTarget(target)}; it runs there within about ${Math.round(DISPATCH_POLL_MS / 1000)} seconds while that student is signed in and online.`;
        logEvent({
          eventType: "action_dispatched",
          detail: JSON.stringify({ approvalId: req.id, actionType: req.action.type, target }),
          actorUserId: approverUserId,
          actorRole: "admin",
          approvalId: req.id,
          approverUserId,
          riskTier: req.riskTier,
        });
        return {
          request: req,
          result: { ok: true, status: "dispatched" as const, message },
        };
      }

      // An approval runs at most once on this PC, whatever the cloud shows later.
      if (getExecutedDispatchIds().includes(req.id)) {
        return {
          request: req,
          result: { ok: false, status: "hard_failed" as const, message: "Already carried out on this PC; not run again." },
        };
      }
      markDispatchExecuted(req.id);

      const approvedAction: AgentAction = {
        ...req.action,
        payload: {
          ...req.action.payload,
          approvalId: req.id,
          approvedBy: approverUserId,
        },
      };
      const result = await executeAction(approvedAction);
      logEvent({
        eventType: result.ok ? "action_executed" : "action_hard_failed",
        detail: JSON.stringify({
          approvalId: req.id,
          message: result.message,
          status: result.status,
          evidence: evidenceForAudit(result.evidence),
        }),
        actorUserId: approverUserId,
        actorRole: "admin",
        approvalId: req.id,
        approverUserId,
        riskTier: req.riskTier,
      });

      return { request: req, result };
    },
  );

  // ── Security policy helpers ───────────────────
  ipcMain.handle("security:list-blocked-domains", async () => readBlockedDomainsShared());

  ipcMain.handle("security:remove-blocked-domain", async (_e, domain: string) => {
    const session = store.get("session");
    if (!session || session.role !== "admin") throw new Error("Only administrators can change the blocklist.");
    const d = normalizeDomain(String(domain ?? ""));
    if (!d) throw new Error("Enter a valid domain.");
    const res = await cloudCall<{ ok?: boolean; error?: string }>(CLOUD_ENDPOINTS.policy, {
      op: "delete_blocked_domain",
      domain: d,
    });
    if (res.ok === false) {
      throw new Error(res.error === "domain_not_listed" ? "That domain is not on the blocklist, so nothing was removed." : (res.error ?? "delete_blocked_domain failed"));
    }
    store.set("blockedDomains", (store.get("blockedDomains") as string[]).filter((x) => x !== d));
    logEvent({
      eventType: "blocklist_domain_removed",
      eventDescription: `${d} removed from the blocklist.`,
      threatLevel: "low",
      detail: JSON.stringify({ domain: d }),
      actorUserId: session.userId,
      actorRole: "admin",
      riskTier: "low",
    });
    return readBlockedDomainsShared();
  });

  ipcMain.handle("policy:adoption-list", async () => {
    const res = await cloudCall<{ ok?: boolean; rows?: unknown[]; error?: string }>(CLOUD_ENDPOINTS.policy, {
      op: "policy_adoption_list",
    });
    if (res.ok === false) throw new Error(res.error ?? "policy_adoption_list failed");
    return Array.isArray(res.rows) ? res.rows : [];
  });

  ipcMain.handle(
    "policy:adoption-set",
    async (_e, args: { behaviorId: string; status: "proposed-baseline" | "confirmed"; documentRef: string }) => {
      const session = store.get("session");
      if (!session || session.role !== "admin") throw new Error("Only administrators can record policy adoption.");
      const res = await cloudCall<{ ok?: boolean; row?: unknown; error?: string }>(CLOUD_ENDPOINTS.policy, {
        op: "policy_adoption_set",
        behaviorId: args.behaviorId,
        status: args.status,
        documentRef: args.documentRef,
      });
      if (!res.ok || !res.row) {
        const friendly: Record<string, string> = {
          document_required: "Enter the document that adopts this policy before confirming it.",
          invalid_behavior: "Unknown behavior.",
          invalid_status: "Invalid status.",
        };
        throw new Error(friendly[res.error ?? ""] ?? res.error ?? "policy_adoption_set failed");
      }
      logEvent({
        eventType: "policy_adoption_recorded",
        eventDescription: `${args.behaviorId} marked ${args.status}.`,
        threatLevel: "low",
        detail: JSON.stringify({ behaviorId: args.behaviorId, status: args.status, documentRef: args.documentRef }),
        actorUserId: session.userId,
        actorRole: "admin",
        riskTier: "low",
      });
      return res.row;
    },
  );

  ipcMain.handle("setup:schema-status", async () => {
    const session = store.get("session");
    if (!session || session.role !== "admin") throw new Error("Only administrators can run the setup check.");
    const res = await cloudCall<{ ok?: boolean; checks?: unknown[]; error?: string }>(CLOUD_ENDPOINTS.policy, {
      op: "schema_status",
    });
    if (res.ok === false) throw new Error(res.error ?? "schema_status failed");
    return Array.isArray(res.checks) ? res.checks : [];
  });

  ipcMain.handle("audit:verify-integrity", () => {
    recordReader("admin");
    const report = verifyAuditChain(getAuditRows(), { retentionLimit: AUDIT_LIMIT });
    // The verification itself is an auditable act: record who checked and what
    // the result was, so integrity checks are part of the trail they inspect.
    const session = store.get("session");
    logEvent({
      eventType: report.ok ? "audit_integrity_verified" : "audit_integrity_failed",
      detail: JSON.stringify({
        rowsChecked: report.rowsChecked,
        brokenRowId: report.brokenRowId,
        reason: report.reason,
      }),
      actorUserId: session?.userId ?? "system",
      actorRole: session?.role ?? "system",
      riskTier: report.ok ? "low" : "high",
    });
    return report;
  });

  ipcMain.handle("security:list-quarantined-usb", () => {
    recordReader("admin");
    const v = store.get("quarantinedUsbEvents") as
      | Array<{ at: number; device: string; reason: string; approvalId?: string }>
      | undefined;
    return Array.isArray(v) ? [...v].sort((a, b) => b.at - a.at) : [];
  });

  ipcMain.handle("security:check-url", async (_e, rawUrl: string) => {
    const domain = normalizeDomain(rawUrl);
    if (!domain) {
      return { ok: false, blocked: false, domain: "", reason: "invalid_url" as const };
    }
    const blockedDomains = await readBlockedDomainsShared();
    const blocked = blockedDomains.some((d) => domain === d || domain.endsWith(`.${d}`));
    return {
      ok: true,
      blocked,
      domain,
      reason: blocked ? ("policy_blocked" as const) : ("allowed" as const),
    };
  });

  ipcMain.handle(
    "agent:reject",
    async (
      _e,
      // approverUserId from the renderer is ignored: the reviewer is the signed-in administrator.
      // Like an approval, a rejection counts only once the cloud has saved and confirmed it.
      args: { id: string; comment?: string },
    ) => {
      const outcome = await decideInCloud<ApprovalRequest>(approvalsCloud, decisionsInFlight, {
        id: args.id,
        decider: reviewerOf(store.get("session")),
        allow: (row) => (row && row.status === "pending" ? null : NOT_PENDING),
        apply: (row, approverUserId) => ({
          ...row,
          status: "rejected",
          decision: { decidedAt: Date.now(), decidedByUserId: approverUserId, comment: args.comment },
        }),
        confirmed: sameDecision,
      });
      if (!outcome.ok) {
        logDecisionFailure("reject", args.id, outcome.code);
        throw new Error(outcome.error);
      }
      const req = outcome.request;
      const updated = req;
      const approverUserId = req.decision?.decidedByUserId ?? "";
      cacheApproval(req);

      logEvent({
        eventType: "action_rejected",
        detail: JSON.stringify({ approvalId: req.id }),
        actorUserId: approverUserId,
        actorRole: "admin",
        approvalId: req.id,
        approverUserId,
        riskTier: "high",
      });

      return updated;
    },
  );

  ipcMain.handle(
    "agent:request-info",
    // byUserId from the renderer is ignored: the reviewer is the signed-in administrator.
    async (_e, args: { id: string; text: string }) => {
      const outcome = await decideInCloud<ApprovalRequest>(approvalsCloud, decisionsInFlight, {
        id: args.id,
        decider: reviewerOf(store.get("session")),
        allow: (row) => (row && row.status === "pending" ? null : NOT_PENDING),
        apply: (row, byUserId) => ({
          ...row,
          status: "info_requested",
          comments: [...(row.comments ?? []), { at: Date.now(), byUserId, text: args.text }],
        }),
        confirmed: sameLatestComment,
      });
      if (!outcome.ok) {
        logDecisionFailure("request_info", args.id, outcome.code);
        throw new Error(outcome.error);
      }
      const req = outcome.request;
      const updated = req;
      const byUserId = req.comments?.[req.comments.length - 1]?.byUserId ?? "";
      cacheApproval(req);

      logEvent({
        eventType: "action_info_requested",
        detail: args.text.slice(0, 500),
        actorUserId: byUserId,
        actorRole: "admin",
        approvalId: req.id,
        approverUserId: byUserId,
        riskTier: "high",
      });

      return updated;
    },
  );

  // ── App info ────────────────────────────────
  ipcMain.handle("app:version", () => app.getVersion());
  ipcMain.handle("app:platform", () => process.platform);
}

// ─────────────────────────────────────────────
//  App lifecycle
// ─────────────────────────────────────────────
/** Adds a pending request to the shared approvals queue and records that it was proposed. */
async function queueApproval(
  action: AgentAction,
  requesterId: string,
  requesterRole: Role,
  tier: RiskTier,
  evidence?: ApprovalEvidence,
): Promise<ApprovalRequest> {
  const request: ApprovalRequest = {
    id: randomUUID(),
    createdAt: Date.now(),
    requesterId,
    requesterRole,
    action,
    riskTier: tier,
    evidence,
    status: "pending",
  };
  // Only the new request is sent: re-sending the whole cached queue could overwrite newer decisions
  // on other rows. If the cloud is unreachable it stays on this PC only (known limit L-18).
  cacheApproval(request);
  try {
    await approvalsCloud.write(request);
  } catch (e) {
    console.warn("[main] queueApproval: the request could not be sent to the cloud; it is on this PC only:", e);
  }
  logEvent({
    eventType: "action_proposed",
    detail: JSON.stringify({ approvalId: request.id, actionType: action.type, targetPc: action.payload?.targetPc ?? null }),
    actorUserId: requesterId,
    actorRole: requesterRole,
    approvalId: request.id,
    riskTier: tier,
    confidenceScore: action.confidence,
  });
  return request;
}

/**
 * A removable drive on a student PC goes to IT for review when the scan found something, or when an
 * exam is running in this lab. An ordinary USB stick in class is only logged, so IT is not flooded.
 * The request names this PC, so an approved quarantine is carried out here (the drive is ejected).
 */
async function proposeUsbQuarantine(info: {
  roots: string[];
  filesScanned: number;
  threats: Array<{ path: string; kind: string; detail: string }>;
}): Promise<void> {
  const session = store.get("session");
  if (!session || session.role !== "student" || info.roots.length === 0) return;
  const duringExam = examQuitLocked;
  if (info.threats.length === 0 && !duringExam) return;
  const station = getLabStationProfile();
  const why = info.threats.length > 0 ? `${info.threats.length} threat signal(s) found by the scan` : "a USB drive was inserted during an exam";
  try {
    await queueApproval(
      {
        type: "quarantine_usb",
        scope: "session",
        reversible: true,
        payload: {
          targetHostname: os.hostname(),
          targetPc: station.workstationLabel,
          comlabId: station.comlabId,
          studentId: session.userId,
          driveRoots: info.roots,
          device: `Removable drive ${info.roots.join(", ")}`,
          reason: info.threats.length > 0 ? "threat_found" : "usb_during_exam",
          threats: info.threats.slice(0, 5).map((t) => ({ kind: t.kind, path: String(t.path).slice(0, 160) })),
        },
        confidence: info.threats.length > 0 ? 0.9 : 0.7,
        reasoning: `On ${station.workstationLabel} in COMLAB ${station.comlabId}: ${why}. Proposed: eject the drive.`,
      },
      session.userId,
      "student",
      "high",
      { scanResult: { roots: info.roots, filesScanned: info.filesScanned, threats: info.threats.length }, sourceAlert: info.threats.length > 0 ? "usb_auto_scan_threat" : "usb_during_exam" },
    );
  } catch (e) {
    console.warn("[main] proposeUsbQuarantine: could not reach the approvals queue:", e);
  }
}

/** Ejects a removable drive (Windows), the way Explorer's "Eject" does. True if the drive is gone afterwards. */
function ejectDrive(root: string): Promise<boolean> {
  const letter = /^([A-Za-z]):/.exec(String(root))?.[1]?.toUpperCase();
  if (!letter || process.platform !== "win32") return Promise.resolve(false);
  const script = `$s = New-Object -ComObject Shell.Application; $d = $s.Namespace(17).ParseName('${letter}:'); if ($d) { $d.InvokeVerb('Eject') }`;
  return new Promise((resolve) => {
    execFile("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 20_000 }, () => {
      setTimeout(() => resolve(!fsSync.existsSync(`${letter}:\\`)), 1_500);
    });
  });
}

/**
 * A session still stored at start-up belongs to whoever used the PC before Runa was closed or the PC
 * restarted. It is ended here, before any window shows, so the next person never lands in it. The
 * attendance row is closed locally and uploaded by the queue (as the machine).
 */
function endLeftoverSession(): void {
  const prev = store.get("session");
  if (!prev) return;
  store.set("session", null);
  setVaultUser(null);
  if (prev.role === "student") closeLocalOpenAttendanceSession(prev.userId, getLabStationProfile().comlabId);
  logEvent({
    eventType: "session_ended",
    eventDescription: "A session left from before Runa restarted was closed.",
    threatLevel: "low",
    detail: JSON.stringify({ reason: "app_restart", user: prev.userId, role: prev.role }),
    actorUserId: "system",
    actorRole: "system",
    riskTier: "low",
  });
}

const AUDIT_CHAIN_VERSION = 2;

/**
 * Earlier versions saved the merged cloud copy over this PC's log, which broke its hash chain. On the
 * first start of this version a log like that is set aside (kept, not verified) and a fresh chain starts,
 * with a first row saying so. A PC that never had the bug (a fresh install) just starts the chain.
 */
function upgradeAuditChain(): void {
  if ((store.get("auditChainVersion") ?? 1) >= AUDIT_CHAIN_VERSION) return;
  const old = getAuditRows();
  store.set("auditChainVersion", AUDIT_CHAIN_VERSION);
  if (old.length === 0) return;
  store.set("auditLogLegacy", old.slice(-AUDIT_LIMIT));
  setAuditRows([]);
  logEvent({
    eventType: "audit_chain_restarted",
    eventDescription: "This PC's audit chain was restarted after an upgrade; the earlier log is kept separately.",
    threatLevel: "low",
    detail: JSON.stringify({ previousRows: old.length, reason: "earlier versions mixed cloud copies into this PC's log" }),
    actorUserId: "system",
    actorRole: "system",
    riskTier: "low",
  });
}

app.whenReady().then(async () => {
  startupMark("app_ready");
  upgradeAuditChain();
  endLeftoverSession();
  registerIpcHandlers();
  try {
    ensureVaultExists(app);
  } catch (e) {
    console.error("[main] Runa_Folder vault init:", e);
  }
  pythonPort = await pickSidecarPort(pythonPort);
  startPythonService();
  void timeSidecarReady();
  mainWindow = createMainWindow();
  startupMark("window_created");
  tray = createTray();
  syncStudentRuntimeEnforcement();
  // Re-assert the login item from the last settings an administrator pushed to this PC.
  applyAutoStart(store.get("settings").autoStart === true);
  everyStaggered(() => pollDispatchedActions(), DISPATCH_POLL_MS);
  readMachineGuid();
  // Give reg.exe a moment to answer so the first station sync already carries the hardware identity.
  setTimeout(() => void syncStationDesignation(), 1_500);
  everyStaggered(() => syncStationDesignation(), STATION_SYNC_MS);
  startSessionWatchdog();
  // The sign-in gate must come up at launch (before any sync) and track cloud reachability.
  applyGate();
  setInterval(() => applyGate(), 5_000);
  // Offline check-ins recorded on this PC upload as soon as the cloud is reachable again.
  setInterval(() => void flushPendingAttendance(), 120_000);
  // Anything left from before the restart (a check-out after a reboot) goes up soon, not in two minutes.
  setTimeout(() => void flushPendingAttendance(), 15_000);
  // Audit rows recorded while the cloud was unreachable follow the same way.
  setInterval(() => void flushPendingAudit(), 120_000);
  void flushPendingAudit();
  // If Runa was killed mid-exam, give the user their clipboard history setting back.
  // A still-running exam turns it off again within seconds.
  void setClipboardHistoryForExam(false, "system");

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  // On macOS keep the process alive; on Windows/Linux quit
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", (event) => {
  if (!isPrimaryInstance) return; // this cleanup belongs to the instance that owns the session
  if ((examQuitLocked || gateLocked) && !systemShuttingDown) {
    event.preventDefault();
    return;
  }
  try {
    const session = store.get("session") as StoreSchema["session"];
    if (session?.role === "student" && session.userId) {
      const profile = getLabStationProfile();
      closeLocalOpenAttendanceSession(session.userId, profile.comlabId);
      // Best-effort; don't block app quit on a network round trip. The queue retries it if needed.
      void attendanceCheckOutCloud().catch(() => {});
    }
    if (session) {
      logEvent({
        eventType: "logout",
        eventDescription: "Signed out because Runa was closed.",
        threatLevel: "low",
        detail: JSON.stringify({ reason: "app_quit" }),
        actorUserId: session.userId,
        actorRole: session.role,
        riskTier: "low",
      });
    }
    // A closed Runa must not reopen as the last person: lab PCs are shared and are not reset.
    store.set("session", null);
    setVaultUser(null);
  } catch (e) {
    console.warn("[main] before-quit: attendance checkout failed:", e);
  }
  if (stopStudentEnforcement) {
    stopStudentEnforcement();
    stopStudentEnforcement = null;
  }
  stopPythonService();
});

app.on("second-instance", () => {
  focusExistingWindow(mainWindow);
});
