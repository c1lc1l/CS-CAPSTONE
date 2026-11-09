/**
 * Runs the REAL compiled main process (dist-electron/electron/main.js) in plain Node, inside a fake
 * Electron shell with a fake cloud. Real: every IPC handler, the session and attendance logic, the store
 * layout. Simulated: windows, the cloud, and every operating-system command. This is a mocked
 * integration fixture, not an end-to-end test; see README.md beside this file.
 *
 * Safety: non-loopback sockets throw, child_process is replaced (nothing is ever really killed), and the
 * only process really started is the sidecar, against a throwaway profile. Each run uses its own folder.
 */
const Module = require("module");
const path = require("path");
const fs = require("fs");
const net = require("net");
const os = require("os");
const EventEmitter = require("events");
const realCp = require("child_process");

const REPO = path.resolve(__dirname, "..", "..");
/** Long app timers run this many times faster, so a 15 s poll takes 1.5 s. */
const SCALE = 10;

const real = {
  now: Date.now.bind(Date),
  setTimeout: global.setTimeout,
  setInterval: global.setInterval,
  fetch: global.fetch,
};
const sleep = (ms) => new Promise((r) => real.setTimeout(r, ms));
const waitFor = async (fn, ms) => {
  const t = real.now();
  while (real.now() - t < ms) {
    if (await fn()) return real.now() - t;
    await sleep(100);
  }
  return null;
};

function refuseRemoteSockets() {
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...a) {
    const o = Array.isArray(a[0]) ? a[0][0] : a[0];
    const host = typeof o === "object" && o ? o.host : a[1];
    if (host && !["127.0.0.1", "localhost", "::1"].includes(host)) throw new Error("fixture: non-loopback socket refused");
    return connect.apply(this, a);
  };
}

/** The endpoint constants are read from the source so no URL is repeated in this fixture. */
function endpoints() {
  const src = fs.readFileSync(path.join(REPO, "electron", "main.ts"), "utf8");
  const of = (n) => new RegExp(`\\b${n}: "([^"]+)"`).exec(src)[1];
  return { approvals: of("approvals"), audit: of("audit"), policy: of("policy") };
}

function createCloud() {
  const URLS = endpoints();
  const cloud = {
    online: true, gate: false, blocked: [], approvals: [], calls: [], force: {}, attendanceRows: [],
    /** role carried by each token this fake cloud issued */
    tokens: new Map(),
  };
  const answer = (status, body) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", date: new Date().toUTCString() } });
  const station = () => ({
    hostname: os.hostname(), comlabId: "08", workstationLabel: "PC-01", assignedBy: "admin", assignedAt: 1, lastSeenAt: Date.now(),
    autoStart: false, kiosk: false, lockUntilSignIn: cloud.gate, machineGuid: "", guidChangedAt: 0,
  });
  const session = (email, role) => {
    const token = `fake.${role}.${email}`;
    cloud.tokens.set(token, { role, email });
    return { ok: true, token, expiresAt: Date.now() + 3600e3, expiresInMs: 3600e3, user: { email, role, displayName: email.split("@")[0] }, classId: 1, className: "CS1 A" };
  };
  cloud.fetch = async (url, init) => {
    const lambda = Object.keys(URLS).find((k) => url === URLS[k]);
    const body = init && init.body ? JSON.parse(init.body) : {};
    const op = body.op;
    cloud.calls.push(`${lambda}:${op}`);
    if (!cloud.online) throw new Error("net::ERR_INTERNET_DISCONNECTED");
    const f = cloud.force[op];
    if (f === "429") return answer(429, { message: "Too Many Requests" });
    if (f === "refused") return answer(200, { ok: false, error: "invalid_domain" });
    if (f === "neterr") throw new Error("net::ERR_CONNECTION_RESET");
    const token = (init.headers || {})["x-runa-token"];
    const who = token ? cloud.tokens.get(token) : null;
    if (lambda === "policy") {
      if (op === "station_get") return answer(200, { ok: true, station: station() });
      if (op === "auth_config") return answer(200, { ok: true, google: false, domain: "pcu.edu.ph" });
      if (op === "auth_admin") return answer(200, session(body.email, "admin"));
      if (op === "auth_class_code") return answer(200, session(body.identity, body.code === "FACULT" ? "professor" : "student"));
      if (op === "upsert_blocked_domain") {
        if (!cloud.blocked.includes(body.domain)) cloud.blocked.push(body.domain);
        return answer(200, { ok: true, domain: body.domain });
      }
      if (op === "delete_blocked_domain") {
        cloud.blocked = cloud.blocked.filter((d) => d !== body.domain);
        return answer(200, { ok: true });
      }
      if (op === "list_blocked_domains") return answer(200, { ok: true, domains: cloud.blocked });
      if (op === "get_exam_mode") return answer(200, { ok: true, state: null });
      if (op === "consent_get") return answer(200, { ok: true, accepted: true, acceptedAt: 1 });
      if (op === "station_set") return answer(200, { ok: true, station: station() });
      return answer(200, { ok: true });
    }
    if (lambda === "approvals") {
      // As runa_approvals_handler.py: the shared key alone may not read the queue.
      if (!who) return answer(403, { ok: false, error: "forbidden" });
      if (op === "list") {
        const rows = who.role === "admin" ? cloud.approvals : cloud.approvals.filter((r) => String(r.requesterId).toLowerCase() === who.email.toLowerCase());
        return answer(200, { ok: true, rows });
      }
      if (op === "upsert") {
        for (const r of body.rows || []) {
          const i = cloud.approvals.findIndex((x) => x.id === r.id);
          if (i >= 0) cloud.approvals[i] = r;
          else cloud.approvals.push(r);
        }
        return answer(200, { ok: true, conflicts: [] });
      }
      return answer(200, { ok: true });
    }
    if (lambda === "audit") {
      if (op === "insert") return answer(200, { ok: true });
      // As runa_audit_handler.py: admins and students may list; the shared key and professors may not.
      if (op === "list") return !who || who.role === "professor" ? answer(403, { ok: false, error: "forbidden" }) : answer(200, { ok: true, rows: [] });
      if (op === "attendance_list") {
        if (!who || who.role === "student") return answer(403, { ok: false, error: "forbidden" });
        if (who.role === "professor" && body.classId !== 1) return answer(403, { ok: false, error: "forbidden" });
        return answer(200, { ok: true, rows: cloud.attendanceRows });
      }
      if (op === "class_list") return answer(200, { ok: true, rows: [] });
      return answer(200, { ok: true });
    }
    return answer(404, { ok: false, error: "unknown" });
  };
  return cloud;
}

function createWindow(log) {
  const events = {};
  const state = { minimized: false, visible: true };
  const win = {
    _state: state,
    _emit: (name, e) => (events[name] || []).forEach((f) => f(e)),
    webContents: {
      on() {}, send() {}, openDevTools() {}, setWindowOpenHandler() {}, reload() {},
      once(name, cb) { if (name === "did-finish-load") real.setTimeout(cb, 20); },
    },
    on(name, f) { (events[name] = events[name] || []).push(f); return win; },
    once(name, f) { return win.on(name, f); },
    isDestroyed: () => false,
    isMinimized: () => state.minimized,
    isVisible: () => state.visible,
    isMaximized: () => false,
    minimize() { state.minimized = true; log.window.push("minimize"); },
    restore() { state.minimized = false; log.window.push("restore"); },
    show() { state.visible = true; log.window.push("show"); },
    hide() { state.visible = false; },
    focus() { log.window.push("focus"); },
    setKiosk(v) { log.window.push(`setKiosk(${v})`); },
    setAlwaysOnTop(v) { log.window.push(`setAlwaysOnTop(${v})`); },
    loadFile() {}, loadURL() {}, close() {}, maximize() {}, unmaximize() {},
  };
  return win;
}

/**
 * Loads main.js and returns handles to drive it. Options: dir (run folder, shared by "two launches"),
 * lockGranted (false = this process is the second launch), offset (mutable clock offset holder).
 */
function boot({ dir, lockGranted = true, sidecar = false, ready = true }) {
  fs.mkdirSync(dir, { recursive: true });
  const userData = path.join(dir, "userData");
  const profile = path.join(dir, "profile");
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(path.join(profile, "Local"), { recursive: true });
  fs.mkdirSync(path.join(profile, "Roaming"), { recursive: true });

  process.chdir(dir);
  process.resourcesPath = dir;
  delete process.env.NODE_ENV;
  process.env.RUNA_API_KEY = "fixture-not-a-real-key";
  process.env.FLASK_PORT = String(20000 + (process.pid % 20000));
  process.env.PCU_PYTHON_EXE = sidecar || "python-sidecar-disabled-in-this-scenario";

  refuseRemoteSockets();
  const clock = { offset: 0 };
  Date.now = () => real.now() + clock.offset;
  const scaled = (ms) => (ms >= 5000 ? Math.ceil(ms / SCALE) : ms);
  global.setTimeout = (f, ms, ...a) => real.setTimeout(f, scaled(ms), ...a);
  global.setInterval = (f, ms, ...a) => real.setInterval(f, scaled(ms), ...a);

  const cloud = createCloud();
  const handlers = new Map();
  const appEvents = {};
  const log = { window: [], exec: [], kills: [] };
  let win = null;
  class BrowserWindow {
    constructor() { win = createWindow(log); return win; }
    static getAllWindows() { return win ? [win] : []; }
  }
  class Tray { setToolTip() {} setContextMenu() {} on() {} displayBalloon() {} destroy() {} }
  const fireQuit = () => {
    const e = { prevented: false, preventDefault() { this.prevented = true; } };
    (appEvents["before-quit"] || []).forEach((f) => f(e));
    return e;
  };
  const electron = {
    app: {
      isPackaged: false, isReady: () => true,
      whenReady: () => (ready ? Promise.resolve() : new Promise(() => {})),
      getPath: () => userData, getAppPath: () => dir, getVersion: () => "1.0.0", getName: () => "fixture",
      on(n, f) { (appEvents[n] = appEvents[n] || []).push(f); },
      once(n, f) { this.on(n, f); },
      // Real Electron emits before-quit from quit(), even before ready; a real exit() does not, and ends
      // the process at once. Both verified in realElectron.test.mjs.
      quit() { fireQuit(); },
      exit(code) { process.exit(code); },
      relaunch() {}, setLoginItemSettings() {}, getLoginItemSettings: () => ({}), setAppUserModelId() {},
      requestSingleInstanceLock: () => lockGranted,
    },
    BrowserWindow, Tray,
    ipcMain: { handle: (c, f) => handlers.set(c, f), on() {}, removeHandler() {} },
    Menu: { buildFromTemplate: () => ({}), setApplicationMenu() {} },
    nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize() { return this; } }), createEmpty: () => ({}) },
    shell: { openExternal: async () => {}, openPath: async () => "" },
    dialog: { showMessageBox: async () => ({ response: 0 }), showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    clipboard: { readText: () => "", writeText() {}, clear() {} },
    powerMonitor: { getSystemIdleTime: () => 0, on() {} },
    // Late-bound so a scenario can point the app at another cloud (e.g. aws/lambda/local_cloud.py).
    net: { fetch: (...a) => cloud.fetch(...a) },
  };

  // File-backed like electron-store: every get reads the file, so two processes see each other's writes.
  const storeFile = path.join(userData, "config.json");
  class FileStore {
    constructor({ defaults } = {}) {
      this.defaults = JSON.parse(JSON.stringify(defaults || {}));
      FileStore.instance = this;
    }
    get store() {
      try {
        return { ...this.defaults, ...JSON.parse(fs.readFileSync(storeFile, "utf8")) };
      } catch {
        return { ...this.defaults };
      }
    }
    set store(v) { fs.writeFileSync(storeFile, JSON.stringify(v)); }
    get(k, dflt) { const v = this.store[k]; return v === undefined ? dflt : v; }
    set(k, v) { const s = this.store; s[k] = v; this.store = s; }
    has(k) { return k in this.store; }
    delete(k) { const s = this.store; delete s[k]; this.store = s; }
  }

  let sidecarProcess = null;
  const fakeCp = {
    ...realCp,
    spawn(cmd, args, opts) {
      if (!sidecar || cmd !== sidecar) {
        log.exec.push(String(cmd));
        const e = new EventEmitter();
        setImmediate(() => e.emit("error", new Error("fixture: not started")));
        return e;
      }
      const env = { ...opts.env, LOCALAPPDATA: path.join(profile, "Local"), APPDATA: path.join(profile, "Roaming") };
      delete env.AI_LAMBDA_URL;
      delete env.RUNA_API_KEY;
      sidecarProcess = realCp.spawn(cmd, args, { ...opts, env });
      return sidecarProcess;
    },
    execFile(cmd, args, o, cb) {
      const done = typeof o === "function" ? o : cb;
      log.exec.push(String(cmd));
      if (/taskkill/i.test(cmd)) log.kills.push(args);
      if (done) setImmediate(() => done(null, "", ""));
      return { on() {} };
    },
    execFileSync(cmd) { log.exec.push(String(cmd)); return ""; },
  };

  const load = Module._load;
  Module._load = function (req, parent, isMain) {
    if (req === "electron") return electron;
    if (req === "electron-store") return FileStore;
    if (req === "child_process" || req === "node:child_process") return fakeCp;
    return load.call(this, req, parent, isMain);
  };

  const quiet = () => {};
  const print = console.log.bind(console);
  console.log = quiet;
  console.warn = quiet;
  console.error = quiet;

  require(path.join(REPO, "dist-electron", "electron", "main.js"));

  const ctx = {
    handlers, cloud, log, clock, appEvents, userData, profile, storeFile, print, fireQuit,
    get win() { return win; },
    store: () => FileStore.instance,
    call: async (channel, ...args) => {
      try {
        return { value: await handlers.get(channel)({}, ...args) };
      } catch (e) {
        return { error: e.message };
      }
    },
    audit: () => FileStore.instance.get("auditLog") || [],
    emitSecondInstance: () => (appEvents["second-instance"] || []).forEach((f) => f({}, [], "")),
    sidecarHeaders: () => require(path.join(REPO, "dist-electron", "electron", "sidecarAuth.js")).sidecarHeaders(),
    stopSidecar: () => {
      if (sidecarProcess) {
        try { realCp.execFileSync("taskkill", ["/PID", String(sidecarProcess.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* already gone */ }
      }
    },
    signInStudent: (email) => ctx.call("auth:class-code", { code: "ABC234", identity: email }),
    signInProfessor: (email) => ctx.call("auth:class-code", { code: "FACULT", identity: email }),
    signInAdmin: (email) => ctx.call("auth:admin-login", { email, passphrase: "fixture" }),
  };
  return ctx;
}

module.exports = { boot, sleep, waitFor, real, REPO, SCALE, endpoints };
