/**
 * electron.d.ts
 *
 * Adds `window.electronAPI` typings so the renderer gets IntelliSense.
 */

export type ElectronRole = "student" | "admin" | "professor";

export type ElectronActorRole = ElectronRole | "system" | "agent";

export type ElectronRiskTier = "low" | "medium" | "high";

/** User-added launcher (.exe / .lnk); list starts empty until students or IT add entries. */
export interface ElectronLabShortcut {
  id: string;
  label: string;
  targetPath: string;
}

export type ElectronActionScope = "self" | "session" | "lab" | "system";

export type ElectronActionType =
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

export interface ElectronAgentAction {
  type: ElectronActionType;
  scope: ElectronActionScope;
  reversible: boolean;
  payload: Record<string, unknown>;
  confidence?: number;
  reasoning: string;
}

export interface ElectronApprovalEvidence {
  scanResult?: unknown;
  aiConfidence?: number;
  sourceAlert?: string;
}

export type ElectronApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "info_requested";

export interface ElectronApprovalDecision {
  decidedAt: number;
  decidedByUserId: string;
  comment?: string;
  dispatch?: {
    target: { kind: "user"; userId: string } | { kind: "lab"; comlabId: string } | { kind: "station"; hostname: string; label: string };
    dispatchedAt: number;
    executions?: Array<{ userId: string; workstation: string; at: number; ok: boolean; message: string }>;
  };
}

export interface ElectronApprovalComment {
  at: number;
  byUserId: string;
  text: string;
}

export interface ElectronApprovalRequest {
  id: string;
  createdAt: number;
  requesterId: string;
  requesterRole: ElectronRole;
  action: ElectronAgentAction;
  riskTier: ElectronRiskTier;
  evidence?: ElectronApprovalEvidence;
  status: ElectronApprovalStatus;
  decision?: ElectronApprovalDecision;
  comments?: ElectronApprovalComment[];
}

export interface ElectronAuditRow {
  id: number;
  createdAt: number;
  eventType: string;
  eventDescription?: string;
  threatLevel?: ElectronRiskTier;
  actorUserId: string;
  actorRole: ElectronActorRole;
  detail: string;
  approvalId?: string;
  approverUserId?: string;
  riskTier?: ElectronRiskTier;
  confidenceScore?: number;
  /** hostname@comlab of the machine that wrote the row. */
  workstationId?: string;
}

/** Result of recomputing the local audit hash chain. */
export interface ElectronAuditChainReport {
  ok: boolean;
  rowsChecked: number;
  brokenAtIndex: number | null;
  brokenRowId: number | null;
  reason: string | null;
}

/** Row from `lab_attendance_sessions` (Lambda returns camelCase). */
export interface ElectronAttendanceSessionRow {
  id: string | number;
  studentEmail?: string;
  comlabId?: string;
  comlabLabel?: string;
  workstationLabel?: string;
  professorName?: string;
  classId?: number | null;
  timeIn?: string;
  timeOut?: string | null;
  lastSeenAt?: string | null;
}

/** Row from `classes` (Lambda returns camelCase). days: 0 = Sunday … 6 = Saturday. */
export interface ElectronClassRow {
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
  /** Sign-in codes; blank unless you are an administrator or this class's professor. */
  joinCode: string;
  facultyCode: string;
  /** YYYY-MM-DD, or empty when the term is open-ended */
  termStart: string;
  termEnd: string;
  /** Cancelled and make-up meetings from yesterday onward */
  exceptions: ElectronClassException[];
}

export interface ElectronClassException {
  id: number;
  /** YYYY-MM-DD */
  date: string;
  kind: "cancelled" | "extra";
  startTime: string;
  endTime: string;
  note: string;
}

export interface ElectronRosterRow {
  studentEmail: string;
  studentNo: string;
  fullName: string;
}

/** Banded behavioural risk for one rostered student. Carries feature names only, never raw activity. */
export interface ElectronRosterRisk {
  userId: string;
  lastSeenAt: number;
  live: boolean;
  risk: {
    probability: number;
    band: "benign" | "suspicious" | "malicious";
    topFeatures: Array<{ feature: string; importance: number }>;
  } | null;
}

/** Institutional adoption of one behavior policy. documentRef is required when confirmed. */
export interface ElectronPolicyAdoption {
  behaviorId: string;
  status: "proposed-baseline" | "confirmed";
  documentRef: string;
  adoptedBy: string;
  adoptedAt: number;
}

/** One probe of the database schema. ok === null means it cannot be checked remotely. */
export interface ElectronSchemaCheck {
  migration: number;
  table: string;
  ok: boolean | null;
  detail: string;
}

/** A lab machine and its admin-assigned comlab + PC label. assignedAt is 0 until assigned. */
export interface ElectronStationRecord {
  hostname: string;
  comlabId: string;
  workstationLabel: string;
  assignedBy: string;
  assignedAt: number;
  lastSeenAt: number;
  /** This PC has reported the blocklist version the cloud holds now. */
  policyCurrent?: boolean;
  autoStart: boolean;
  kiosk: boolean;
  lockUntilSignIn: boolean;
  machineGuid: string;
  /** epoch ms; 0 if the hardware identity has never changed under this hostname */
  guidChangedAt: number;
}

/** Outcome of signing in. The main process verifies the Google sign-in with the cloud and starts the session itself. The main process verifies credentials and starts the session itself. */
export type ElectronLoginResult =
  | { ok: true; user: { email: string; role: ElectronRole; displayName: string }; classId?: number }
  | { ok: false; error: string; detail?: string };

export interface ElectronVisitorCode {
  code: string;
  comlabId: string;
  issuedBy?: string;
  expiresAt: number;
  maxUses: number;
  usedCount?: number;
  note?: string;
}

export interface ElectronAccount {
  email: string;
  role: ElectronRole;
  displayName: string;
  active: boolean;
  /** Set in the server configuration; cannot be edited here */
  bootstrap: boolean;
}

export interface ElectronOverride {
  classId: number;
  /** YYYY-MM-DD */
  date: string;
  studentEmail: string;
  status: "present" | "late" | "absent" | "excused";
  reason: string;
  setBy: string;
  setAt: string;
}

export interface ElectronExamReport {
  rows: Array<{ userId: string; attempts: number; events: number; firstAt: string; lastAt: string }>;
  totalAttempts: number;
  students: number;
}

/** Per-comlab exam mode. endsAt/startedAt are epoch ms. */
export interface ElectronExamState {
  comlabId: string;
  enabled: boolean;
  startedBy: string;
  startedAt: number;
  endsAt: number;
  classId?: number | null;
}

export type ElectronProposeResult =
  | {
      autoExecuted: true;
      tier: ElectronRiskTier;
      result: { ok: boolean; message: string; evidence?: Record<string, unknown> };
    }
  | {
      autoExecuted: false;
      tier: "medium" | "high";
      request: ElectronApprovalRequest;
    };

interface ElectronSession {
  userId: string;
  role: ElectronRole;
  expiresAt: number;
  displayName?: string;
}

export interface ElectronSettings {
  kioskMode: boolean;
  autoStart: boolean;
  theme: "dark" | "light";
  notifications: boolean;
}

export interface PythonResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface ElectronAPI {
  session: {
    get(): Promise<ElectronSession | null>;
    clear(): Promise<boolean>;
  };
  auth: {
    /** Opens Google sign-in in a private browser window and resolves when the person finishes (or gives up). */
    googleLogin(): Promise<ElectronLoginResult>;
    cancel(): Promise<boolean>;
    /** A staff-issued lab code. With a @pcu.edu.ph address it is open-lab use under that name; without, a visitor. */
    codeLogin(code: string, identity?: string, name?: string): Promise<ElectronLoginResult>;
    /** Which sign-in methods the server offers (the PC needs no settings of its own). */
    config(): Promise<{ classCode: boolean; adminSignIn: boolean; google: boolean; reachable: boolean }>;
    /** A class's student code (with a student number or @pcu.edu.ph email) or its faculty code. */
    classLogin(args: { code: string; identity?: string; name?: string }): Promise<ElectronLoginResult>;
    /** An administrator's email and the server's administrator passphrase. */
    adminLogin(args: { email: string; passphrase: string }): Promise<ElectronLoginResult>;
  };
  consent: {
    get(version: string): Promise<{ accepted: boolean; acceptedAt: number }>;
    accept(version: string): Promise<boolean>;
  };
  codes: {
    issue(args: { comlabId: string; minutes?: number; maxUses?: number; note?: string }): Promise<ElectronVisitorCode>;
    list(): Promise<ElectronVisitorCode[]>;
    revoke(code: string): Promise<boolean>;
  };
  accounts: {
    list(): Promise<ElectronAccount[]>;
    set(args: { email: string; role: ElectronRole; displayName?: string; active?: boolean }): Promise<ElectronAccount>;
  };
  privacy: {
    /** Saves a JSON copy of everything held about a person. A non-admin can only export their own. */
    export(email?: string): Promise<{ saved: boolean; path?: string }>;
    erase(email: string): Promise<{ alias: string; counts: Record<string, number> }>;
    retentionSweep(days: number): Promise<{ cutoff: string; counts: Record<string, number> }>;
  };
  overrides: {
    list(classId: number, since?: string): Promise<ElectronOverride[]>;
    set(args: {
      classId: number;
      date: string;
      studentEmail: string;
      status: ElectronOverride["status"];
      reason: string;
    }): Promise<ElectronOverride>;
    clear(args: { classId: number; date: string; studentEmail: string }): Promise<boolean>;
  };
  power: {
    /** Seconds since the last keyboard or mouse input anywhere in Windows. */
    idleSeconds(): Promise<number>;
  };
  clock: {
    /** Server clock minus this PC's clock, once the cloud has answered at least once. */
    status(): Promise<{ offsetMs: number; known: boolean }>;
  };
  settings: {
    get(): Promise<ElectronSettings>;
    set(partial: Partial<ElectronSettings>): Promise<ElectronSettings>;
  };
  window: {
    minimize(): void;
    maximize(): void;
    close(): void;
  };
  python: {
    call<T = unknown>(
      endpoint: string,
      payload?: unknown,
      options?: { method?: "GET" | "POST"; timeoutMs?: number },
    ): Promise<PythonResult<T>>;
  };
  dialog: {
    openFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null>;
  };
  lab: {
    getShortcuts(): Promise<ElectronLabShortcut[]>;
    addShortcut(payload: {
      label: string;
      targetPath: string;
    }): Promise<
      | { ok: true; shortcuts: ElectronLabShortcut[]; item: ElectronLabShortcut }
      | { ok: false; shortcuts: ElectronLabShortcut[]; error: string }
    >;
    updateShortcut(payload: {
      id: string;
      label: string;
      targetPath: string;
    }): Promise<
      | { ok: true; shortcuts: ElectronLabShortcut[]; item: ElectronLabShortcut }
      | { ok: false; shortcuts: ElectronLabShortcut[]; error: string }
    >;
    removeShortcut(id: string): Promise<
      | { ok: true; shortcuts: ElectronLabShortcut[] }
      | { ok: false; shortcuts: ElectronLabShortcut[]; error: string }
    >;
    launch(id: string): Promise<{ ok: boolean; error?: string }>;
  };
  runaFiles: {
    getVaultRoot(): Promise<{ ok: boolean; path: string | null; error?: string }>;
    getSessionWorkspaceRelative(): Promise<{
      ok: boolean;
      relative: string | null;
      error?: string;
    }>;
    createFolder(relativePath: string): Promise<{ ok: boolean; error?: string; absolute?: string }>;
    writeTextFile(
      relativePath: string,
      content: string,
    ): Promise<{ ok: boolean; error?: string; absolute?: string }>;
    readTextFile(
      relativePath: string,
    ): Promise<{ ok: boolean; error?: string; content?: string; byteLength?: number; absolute?: string }>;
    listDir(relativePath: string): Promise<{ ok: boolean; entries: string[]; error?: string }>;
  };
  telemetry: {
    record(event: string, meta?: Record<string, unknown>): Promise<boolean>;
  };
  tray: {
    notify(title: string, body: string): void;
  };
  app: {
    version(): Promise<string>;
    platform(): Promise<string>;
  };
  audit: {
    log(args: {
      eventType: string;
      detail: string;
      actorUserId: string;
      actorRole: ElectronActorRole;
      approvalId?: string;
      approverUserId?: string;
      riskTier?: ElectronRiskTier;
      confidenceScore?: number;
    }): Promise<boolean>;
    /** `excludeTypes` leaves out frequent event types (e.g. presence_heartbeat) so notable rows are not pushed past the limit. */
    list(limit?: number, opts?: { excludeTypes?: string[] }): Promise<ElectronAuditRow[]>;
    /** Every audit row of the last N days (1-60), paged past the per-call limit. Admin only. */
    export(sinceDays: number): Promise<{ rows: ElectronAuditRow[]; complete: boolean; sinceDays: number }>;
    verifyIntegrity(): Promise<ElectronAuditChainReport>;
  };
  labStation: {
    /** This PC's designation. Read-only here: administrators assign PCs in STATIONS. */
    get(): Promise<{ comlabId: string; workstationLabel: string; managed: boolean }>;
  };
  station: {
    self(): Promise<string>;
    list(): Promise<ElectronStationRecord[]>;
    set(args: { hostname: string; comlabId: string; workstationLabel: string }): Promise<ElectronStationRecord>;
    clear(hostname: string): Promise<boolean>;
    /** Removes a machine from the list entirely (it registers again if Runa runs on it). */
    forget(hostname: string): Promise<boolean>;
    setSettings(args: {
      hostname: string;
      autoStart?: boolean;
      kiosk?: boolean;
      lockUntilSignIn?: boolean;
    }): Promise<ElectronStationRecord>;
  };
  attendance: {
    checkIn(payload: {
      studentEmail: string;
      comlabId: string;
      comlabLabel: string;
      workstationLabel: string;
      professorName: string;
      classId?: number | null;
    }): Promise<boolean>;
    list(
      comlabId: string,
      limit?: number,
      opts?: { classId?: number; since?: string },
    ): Promise<ElectronAttendanceSessionRow[]>;
    /** Admin only. Prints the rows to a PDF and records its SHA-256 in the audit log. */
    exportPdf(request: { filters: string[]; groupBy: "professor" | "class" | "date"; rows: string[][] }): Promise<{ exportId: string; sha256: string; pdf: Uint8Array }>;
    /** Admin only. Whether these bytes are exactly a PDF this app exported. */
    verifyPdf(data: Uint8Array): Promise<
      | { ok: true; exportId: string; sha256: string; exportedBy: string; exportedAt: number }
      | { ok: false; reason: "not_runa" | "changed" | "offline"; exportId?: string }
    >;
  };
  classes: {
    list(filter?: { professorEmail?: string; comlabId?: string }): Promise<ElectronClassRow[]>;
    upsert(cls: Partial<ElectronClassRow>): Promise<ElectronClassRow>;
    /** Replaces a class's student code (`join`) or professor code (`faculty`); returns the new code. */
    rotateCode(args: { classId: number; which: "join" | "faculty" }): Promise<string>;
    addException(args: {
      classId: number;
      date: string;
      kind: "cancelled" | "extra";
      startTime?: string;
      endTime?: string;
      note?: string;
    }): Promise<ElectronClassException | null>;
    removeException(id: number): Promise<boolean>;
  };
  exam: {
    get(comlabId: string): Promise<ElectronExamState | null>;
    set(args: {
      comlabId: string;
      enabled: boolean;
      durationMin?: number;
      classId?: number | null;
    }): Promise<ElectronExamState>;
    report(args: { comlabId: string; classId?: number; since: string; until: string }): Promise<ElectronExamReport>;
  };
  roster: {
    list(classId: number): Promise<ElectronRosterRow[]>;
    risk(emails: string[]): Promise<ElectronRosterRisk[]>;
    replace(classId: number, rows: ElectronRosterRow[]): Promise<{ count: number }>;
  };
  agent: {
    propose(args: {
      action: ElectronAgentAction;
      /** Ignored by the main process, which uses whoever is signed in. */
      requesterId?: string;
      requesterRole?: ElectronRole;
      evidence?: ElectronApprovalEvidence;
    }): Promise<ElectronProposeResult>;
    /** Every request this person may see (pending and decided), from one cloud read. */
    listAll(): Promise<ElectronApprovalRequest[]>;
    listPending(): Promise<ElectronApprovalRequest[]>;
    listHistory(limit?: number): Promise<ElectronApprovalRequest[]>;
    approve(args: {
      id: string;
      approverUserId: string;
      comment?: string;
    }): Promise<{ request: ElectronApprovalRequest; result: { ok: boolean; message: string } }>;
    reject(args: {
      id: string;
      approverUserId: string;
      comment?: string;
    }): Promise<ElectronApprovalRequest>;
    requestInfo(args: {
      id: string;
      byUserId: string;
      text: string;
    }): Promise<ElectronApprovalRequest>;
  };
  security: {
    listBlockedDomains(): Promise<string[]>;
    checkUrl(url: string): Promise<{
      ok: boolean;
      blocked: boolean;
      domain: string;
      reason: "policy_blocked" | "allowed" | "invalid_url";
    }>;
    listQuarantinedUsb(): Promise<Array<{ at: number; device: string; reason: string; approvalId?: string }>>;
    removeBlockedDomain(domain: string): Promise<string[]>;
  };
  policy: {
    adoptionList(): Promise<ElectronPolicyAdoption[]>;
    adoptionSet(args: {
      behaviorId: string;
      status: "proposed-baseline" | "confirmed";
      documentRef: string;
    }): Promise<ElectronPolicyAdoption>;
  };
  setup: {
    schemaStatus(): Promise<ElectronSchemaCheck[]>;
  };
  on(channel: string, listener: (...args: unknown[]) => void): void;
  off(channel: string, listener: (...args: unknown[]) => void): void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

export {};
