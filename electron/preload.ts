/**
 * preload.ts
 *
 * Runs in the renderer context but with access to Node/Electron APIs.
 * Exposes a typed, safe API surface via contextBridge.
 */
import { contextBridge, ipcRenderer } from "electron";

type Role = "student" | "admin" | "professor";

interface SessionPayload {
  userId: string;
  role: Role;
  token: string;
  expiresAt: number;
  displayName?: string;
}

interface AppSettings {
  kioskMode: boolean;
  autoStart: boolean;
  theme: "dark" | "light";
  notifications: boolean;
}

interface PythonResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

type ActorRole = Role | "system" | "agent";

type RiskTier = "low" | "medium" | "high";

interface AgentActionPayload {
  type: string;
  scope: string;
  reversible: boolean;
  payload: Record<string, unknown>;
  confidence?: number;
  reasoning: string;
}

interface ApprovalEvidencePayload {
  scanResult?: unknown;
  aiConfidence?: number;
  sourceAlert?: string;
}

const api = {
  session: {
    get: (): Promise<SessionPayload | null> =>
      ipcRenderer.invoke("session:get"),
    clear: (): Promise<boolean> => ipcRenderer.invoke("session:clear"),
  },

  labStation: {
    get: (): Promise<{ comlabId: string; workstationLabel: string; managed: boolean }> =>
      ipcRenderer.invoke("labStation:get"),
  },

  station: {
    self: (): Promise<string> => ipcRenderer.invoke("station:self"),
    list: (): Promise<unknown[]> => ipcRenderer.invoke("station:list"),
    set: (args: { hostname: string; comlabId: string; workstationLabel: string }): Promise<unknown> =>
      ipcRenderer.invoke("station:set", args),
    clear: (hostname: string): Promise<boolean> => ipcRenderer.invoke("station:clear", hostname),
    forget: (hostname: string): Promise<boolean> => ipcRenderer.invoke("station:delete", hostname),
    setSettings: (args: { hostname: string; autoStart?: boolean; kiosk?: boolean; lockUntilSignIn?: boolean }): Promise<unknown> =>
      ipcRenderer.invoke("station:settings-set", args),
  },

  auth: {
    googleLogin: (): Promise<unknown> => ipcRenderer.invoke("auth:google-login"),
    cancel: (): Promise<boolean> => ipcRenderer.invoke("auth:cancel"),
    codeLogin: (code: string, identity?: string, name?: string): Promise<unknown> =>
      ipcRenderer.invoke("auth:code-login", code, identity, name),
    config: (): Promise<unknown> => ipcRenderer.invoke("auth:config"),
    classLogin: (args: { code: string; identity?: string; name?: string }): Promise<unknown> => ipcRenderer.invoke("auth:class-code", args),
    adminLogin: (args: { email: string; passphrase: string }): Promise<unknown> => ipcRenderer.invoke("auth:admin-login", args),
  },

  consent: {
    get: (version: string): Promise<unknown> => ipcRenderer.invoke("consent:get", version),
    accept: (version: string): Promise<boolean> => ipcRenderer.invoke("consent:accept", version),
  },

  codes: {
    issue: (args: { comlabId: string; minutes?: number; maxUses?: number; note?: string }): Promise<unknown> =>
      ipcRenderer.invoke("codes:issue", args),
    list: (): Promise<unknown[]> => ipcRenderer.invoke("codes:list"),
    revoke: (code: string): Promise<boolean> => ipcRenderer.invoke("codes:revoke", code),
  },

  accounts: {
    list: (): Promise<unknown[]> => ipcRenderer.invoke("account:list"),
    set: (args: { email: string; role: string; displayName?: string; active?: boolean }): Promise<unknown> =>
      ipcRenderer.invoke("account:set", args),
  },

  privacy: {
    export: (email?: string): Promise<unknown> => ipcRenderer.invoke("privacy:export", email),
    erase: (email: string): Promise<unknown> => ipcRenderer.invoke("privacy:erase", email),
    retentionSweep: (days: number): Promise<unknown> => ipcRenderer.invoke("retention:sweep", days),
  },

  overrides: {
    list: (classId: number, since?: string): Promise<unknown[]> => ipcRenderer.invoke("overrides:list", classId, since),
    set: (args: { classId: number; date: string; studentEmail: string; status: string; reason: string }): Promise<unknown> =>
      ipcRenderer.invoke("overrides:set", args),
    clear: (args: { classId: number; date: string; studentEmail: string }): Promise<boolean> =>
      ipcRenderer.invoke("overrides:clear", args),
  },

  power: {
    idleSeconds: (): Promise<number> => ipcRenderer.invoke("power:idle-seconds"),
  },

  clock: {
    status: (): Promise<{ offsetMs: number; known: boolean }> => ipcRenderer.invoke("clock:status"),
  },

  attendance: {
    checkIn: (payload: {
      studentEmail: string;
      comlabId: string;
      comlabLabel: string;
      workstationLabel: string;
      professorName: string;
      classId?: number | null;
    }): Promise<boolean> => ipcRenderer.invoke("attendance:checkIn", payload),
    list: (
      comlabId: string,
      limit?: number,
      opts?: { classId?: number; since?: string },
    ): Promise<unknown[]> => ipcRenderer.invoke("attendance:list", comlabId, limit ?? 500, opts),
    exportPdf: (request: { filters: string[]; groupBy: string; rows: string[][] }): Promise<unknown> =>
      ipcRenderer.invoke("attendance:exportPdf", request),
    verifyPdf: (data: Uint8Array): Promise<unknown> => ipcRenderer.invoke("attendance:verifyPdf", data),
  },

  classes: {
    list: (filter?: { professorEmail?: string; comlabId?: string }): Promise<unknown[]> =>
      ipcRenderer.invoke("classes:list", filter),
    upsert: (cls: Record<string, unknown>): Promise<unknown> => ipcRenderer.invoke("classes:upsert", cls),
    rotateCode: (args: { classId: number; which: "join" | "faculty" }): Promise<string> => ipcRenderer.invoke("classes:rotate-code", args),
    addException: (args: { classId: number; date: string; kind: string; startTime?: string; endTime?: string; note?: string }): Promise<unknown> =>
      ipcRenderer.invoke("classes:exception-add", args),
    removeException: (id: number): Promise<boolean> => ipcRenderer.invoke("classes:exception-remove", id),
  },

  exam: {
    get: (comlabId: string): Promise<unknown> => ipcRenderer.invoke("exam:get", comlabId),
    set: (args: {
      comlabId: string;
      enabled: boolean;
      durationMin?: number;
      classId?: number | null;
    }): Promise<unknown> => ipcRenderer.invoke("exam:set", args),
    report: (args: { comlabId: string; classId?: number; since: string; until: string }): Promise<unknown> =>
      ipcRenderer.invoke("exam:report", args),
  },

  roster: {
    list: (classId: number): Promise<unknown[]> => ipcRenderer.invoke("roster:list", classId),
    risk: (emails: string[]): Promise<unknown[]> => ipcRenderer.invoke("roster:risk", emails),
    replace: (
      classId: number,
      rows: { studentEmail: string; studentNo: string; fullName: string }[],
    ): Promise<{ count: number }> => ipcRenderer.invoke("roster:replace", classId, rows),
  },

  settings: {
    get: (): Promise<AppSettings> => ipcRenderer.invoke("settings:get"),
    set: (partial: Partial<AppSettings>): Promise<AppSettings> =>
      ipcRenderer.invoke("settings:set", partial),
  },

  window: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    maximize: () => ipcRenderer.invoke("window:maximize"),
    close: () => ipcRenderer.invoke("window:close"),
  },

  python: {
    call: <T = unknown>(
      endpoint: string,
      payload?: unknown,
      options?: { method?: "GET" | "POST"; timeoutMs?: number },
    ): Promise<PythonResult<T>> =>
      ipcRenderer.invoke("python:call", endpoint, payload ?? null, options ?? null),
  },

  dialog: {
    openFile: (
      filters?: { name: string; extensions: string[] }[],
    ): Promise<string | null> =>
      ipcRenderer.invoke("dialog:openFile", filters),
  },

  lab: {
    getShortcuts: (): Promise<
      Array<{ id: string; label: string; targetPath: string }>
    > => ipcRenderer.invoke("lab:get-shortcuts"),
    addShortcut: (payload: {
      label: string;
      targetPath: string;
    }): Promise<
      | { ok: true; shortcuts: Array<{ id: string; label: string; targetPath: string }>; item: { id: string; label: string; targetPath: string } }
      | { ok: false; shortcuts: Array<{ id: string; label: string; targetPath: string }>; error: string }
    > => ipcRenderer.invoke("lab:add-shortcut", payload),
    updateShortcut: (payload: {
      id: string;
      label: string;
      targetPath: string;
    }): Promise<
      | { ok: true; shortcuts: Array<{ id: string; label: string; targetPath: string }>; item: { id: string; label: string; targetPath: string } }
      | { ok: false; shortcuts: Array<{ id: string; label: string; targetPath: string }>; error: string }
    > => ipcRenderer.invoke("lab:update-shortcut", payload),
    removeShortcut: (
      id: string,
    ): Promise<
      | { ok: true; shortcuts: Array<{ id: string; label: string; targetPath: string }> }
      | { ok: false; shortcuts: Array<{ id: string; label: string; targetPath: string }>; error: string }
    > => ipcRenderer.invoke("lab:remove-shortcut", id),
    launch: (id: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke("lab:launch", id),
  },

  runaFiles: {
    getVaultRoot: (): Promise<{ ok: boolean; path: string | null; error?: string }> =>
      ipcRenderer.invoke("runaFiles:getVaultRoot"),
    getSessionWorkspaceRelative: (): Promise<{
      ok: boolean;
      relative: string | null;
      error?: string;
    }> => ipcRenderer.invoke("runaFiles:getSessionWorkspaceRelative"),
    createFolder: (
      relativePath: string,
    ): Promise<{ ok: boolean; error?: string; absolute?: string }> =>
      ipcRenderer.invoke("runaFiles:createFolder", relativePath),
    writeTextFile: (
      relativePath: string,
      content: string,
    ): Promise<{ ok: boolean; error?: string; absolute?: string }> =>
      ipcRenderer.invoke("runaFiles:writeTextFile", relativePath, content),
    readTextFile: (
      relativePath: string,
    ): Promise<{
      ok: boolean;
      error?: string;
      content?: string;
      byteLength?: number;
      absolute?: string;
    }> => ipcRenderer.invoke("runaFiles:readTextFile", relativePath),
    listDir: (
      relativePath: string,
    ): Promise<{ ok: boolean; entries: string[]; error?: string }> =>
      ipcRenderer.invoke("runaFiles:listDir", relativePath),
  },

  telemetry: {
    record: (event: string, meta?: Record<string, unknown>): Promise<boolean> =>
      ipcRenderer.invoke("telemetry:record", event, meta ?? {}),
  },

  tray: {
    notify: (title: string, body: string): void => {
      ipcRenderer.invoke("tray:notify", title, body);
    },
  },

  app: {
    version: (): Promise<string> => ipcRenderer.invoke("app:version"),
    platform: (): Promise<string> => ipcRenderer.invoke("app:platform"),
  },

  audit: {
    log: (args: {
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
    }): Promise<boolean> => ipcRenderer.invoke("audit:log", args),
    list: (limit?: number, opts?: { excludeTypes?: string[] }): Promise<unknown[]> =>
      ipcRenderer.invoke("audit:list", limit, opts),
    export: (sinceDays: number): Promise<unknown> => ipcRenderer.invoke("audit:export", sinceDays),
    verifyIntegrity: (): Promise<{
      ok: boolean;
      rowsChecked: number;
      brokenAtIndex: number | null;
      brokenRowId: number | null;
      reason: string | null;
    }> => ipcRenderer.invoke("audit:verify-integrity"),
  },

  // requesterId, requesterRole, approverUserId and byUserId are ignored by the main process: it acts
  // as the person signed in on this PC, and only an administrator may approve, reject or ask for info.
  agent: {
    propose: (args: {
      action: AgentActionPayload;
      requesterId: string;
      requesterRole: Role;
      evidence?: ApprovalEvidencePayload;
    }): Promise<unknown> => ipcRenderer.invoke("agent:propose", args),
    listAll: (): Promise<unknown[]> => ipcRenderer.invoke("agent:list-all"),
    listPending: (): Promise<unknown[]> =>
      ipcRenderer.invoke("agent:list-pending"),
    listHistory: (limit?: number): Promise<unknown[]> =>
      ipcRenderer.invoke("agent:list-history", limit),
    approve: (args: {
      id: string;
      approverUserId: string;
      comment?: string;
    }): Promise<unknown> => ipcRenderer.invoke("agent:approve", args),
    reject: (args: {
      id: string;
      approverUserId: string;
      comment?: string;
    }): Promise<unknown> => ipcRenderer.invoke("agent:reject", args),
    requestInfo: (args: {
      id: string;
      byUserId: string;
      text: string;
    }): Promise<unknown> => ipcRenderer.invoke("agent:request-info", args),
  },

  security: {
    listBlockedDomains: (): Promise<string[]> =>
      ipcRenderer.invoke("security:list-blocked-domains"),
    checkUrl: (
      url: string,
    ): Promise<{ ok: boolean; blocked: boolean; domain: string; reason: "policy_blocked" | "allowed" | "invalid_url" }> =>
      ipcRenderer.invoke("security:check-url", url),
    listQuarantinedUsb: (): Promise<Array<{ at: number; device: string; reason: string; approvalId?: string }>> =>
      ipcRenderer.invoke("security:list-quarantined-usb"),
    removeBlockedDomain: (domain: string): Promise<string[]> =>
      ipcRenderer.invoke("security:remove-blocked-domain", domain),
  },

  policy: {
    adoptionList: (): Promise<unknown[]> => ipcRenderer.invoke("policy:adoption-list"),
    adoptionSet: (args: {
      behaviorId: string;
      status: "proposed-baseline" | "confirmed";
      documentRef: string;
    }): Promise<unknown> => ipcRenderer.invoke("policy:adoption-set", args),
  },

  setup: {
    schemaStatus: (): Promise<unknown[]> => ipcRenderer.invoke("setup:schema-status"),
  },

  on: (channel: string, listener: (...args: unknown[]) => void) => {
    const validChannels = ["navigate", "notification:push", "usb:event", "session:force-logout", "session:idle-warning", "station:changed"];
    if (validChannels.includes(channel)) {
      ipcRenderer.on(channel, (_event, ...args) => listener(...args));
    }
  },
  off: (channel: string, listener: (...args: unknown[]) => void) => {
    ipcRenderer.removeListener(channel, listener);
  },
};

contextBridge.exposeInMainWorld("electronAPI", api);
