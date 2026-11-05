/**
 * Exam mode: while a proctor or professor has exam mode on for a comlab, a
 * student machine in that lab keeps its clipboard empty, so copy-paste fails
 * in every application. Alt-tab and window switching are deliberately left alone.
 *
 * Everything touching Electron is injected so this runs under plain node tests.
 * The clipboard's contents are never read into the audit trail, only which
 * kinds of data were blocked and how many times.
 */

import type { ActorRole } from "./auditTypes";

export interface ExamState {
  comlabId: string;
  enabled: boolean;
  startedBy: string;
  /** epoch ms */
  startedAt: number;
  /** epoch ms. Exam mode always has an end, so a missed "off" cannot lock a lab forever. */
  endsAt: number;
  classId?: number | null;
}

export interface ClipboardLike {
  /**
   * The kinds of data on the clipboard (MIME types), never the data itself. Electron's clipboard
   * answers asynchronously (since Electron 44); a synchronous answer is accepted too.
   */
  availableFormats(): string[] | Promise<string[]>;
  clear(): void;
}

type RiskTier = "low" | "medium" | "high";

export type ExamAuditLogger = (row: {
  eventType: string;
  eventDescription: string;
  threatLevel: RiskTier;
  detail: string;
  actorUserId: string;
  actorRole: ActorRole;
  riskTier?: RiskTier;
}) => void;

export function isExamActive(state: ExamState | null | undefined, comlabId: string, now: number): boolean {
  return !!state && state.enabled && state.comlabId === comlabId && now < state.endsAt;
}

/** Collapse mime types to coarse kinds so the audit row says what was blocked, not what it contained. */
export function formatKinds(formats: string[]): string[] {
  const kinds = new Set<string>();
  for (const f of formats) {
    const m = f.toLowerCase();
    if (m.startsWith("image/")) kinds.add("image");
    else if (m.includes("uri-list") || m.includes("file")) kinds.add("files");
    else if (m === "text/html") kinds.add("html");
    else if (m.startsWith("text/")) kinds.add("text");
    else kinds.add("other");
  }
  return Array.from(kinds).sort();
}

export interface ExamModeControllerOptions {
  getComlabId: () => string;
  getState: () => Promise<ExamState | null>;
  getSession: () => { userId: string } | null;
  clipboard: ClipboardLike;
  logStructured: ExamAuditLogger;
  notifyTray: (title: string, body: string) => void;
  /** Called with true while exam mode is active so the app can refuse to quit. */
  setQuitLocked: (locked: boolean) => void;
  /** Called whenever exam mode switches on or off (e.g. to disable Windows clipboard history). */
  onActiveChange?: (active: boolean) => void;
  now?: () => number;
  pollMs?: number;
  tickMs?: number;
  /** Minimum gap between exam_clipboard_blocked audit rows. */
  auditEveryMs?: number;
  /** Tests drive refresh()/tick() by hand instead of using timers. */
  autoStart?: boolean;
}

export interface ExamModeController {
  stop(): void;
  refresh(): Promise<void>;
  tick(): void;
  isActive(): boolean;
}

export function createExamModeController(opts: ExamModeControllerOptions): ExamModeController {
  const now = opts.now ?? Date.now;
  const pollMs = opts.pollMs ?? 20_000;
  // 100 ms keeps the window between a copy and the clear too short for a human paste.
  const tickMs = opts.tickMs ?? 100;
  const auditEveryMs = opts.auditEveryMs ?? 60_000;

  let lastState: ExamState | null = null;
  let active = false;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  let pendingCount = 0;
  const pendingKinds = new Set<string>();
  let lastAuditAt = 0;

  const actor = () => opts.getSession()?.userId ?? "student";

  const flushBlocked = () => {
    if (pendingCount === 0) return;
    const kinds = Array.from(pendingKinds).sort();
    opts.logStructured({
      eventType: "exam_clipboard_blocked",
      eventDescription: `Exam mode cleared the clipboard ${pendingCount} time(s).`,
      threatLevel: "medium",
      detail: JSON.stringify({ count: pendingCount, kinds, windowMs: auditEveryMs }),
      actorUserId: actor(),
      actorRole: "student",
      riskTier: "medium",
    });
    pendingCount = 0;
    pendingKinds.clear();
    lastAuditAt = now();
  };

  const startTick = () => {
    if (tickTimer || opts.autoStart === false) return;
    tickTimer = setInterval(tick, tickMs);
  };

  const stopTick = () => {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
  };

  const setActive = (next: boolean) => {
    if (next === active) return;
    active = next;
    if (next) {
      opts.setQuitLocked(true);
      opts.onActiveChange?.(true);
      startTick();
      opts.logStructured({
        eventType: "exam_mode_started",
        eventDescription: `Exam mode started for COMLAB ${opts.getComlabId()}: copy-paste disabled.`,
        threatLevel: "low",
        detail: JSON.stringify({
          comlabId: opts.getComlabId(),
          startedBy: lastState?.startedBy,
          endsAt: lastState?.endsAt,
          classId: lastState?.classId ?? null,
        }),
        actorUserId: actor(),
        actorRole: "student",
        riskTier: "low",
      });
      opts.notifyTray("Exam mode", "Copy and paste are disabled until your proctor ends exam mode.");
    } else {
      stopTick();
      flushBlocked();
      opts.setQuitLocked(false);
      opts.onActiveChange?.(false);
      opts.logStructured({
        eventType: "exam_mode_ended",
        eventDescription: `Exam mode ended for COMLAB ${opts.getComlabId()}.`,
        threatLevel: "low",
        detail: JSON.stringify({ comlabId: opts.getComlabId() }),
        actorUserId: actor(),
        actorRole: "student",
        riskTier: "low",
      });
      opts.notifyTray("Exam mode ended", "Copy and paste are available again.");
    }
  };

  function tick(): void {
    if (!active || stopped) return;
    // Expiry is checked every tick so an unreachable cloud cannot extend a lock.
    if (!isExamActive(lastState, opts.getComlabId(), now())) {
      setActive(false);
      return;
    }
    // One question in flight at a time: an asynchronous clipboard is not asked again until it answers.
    if (probing) return;
    let formats: string[] | Promise<string[]>;
    try {
      formats = opts.clipboard.availableFormats();
    } catch {
      return;
    }
    if (Array.isArray(formats)) {
      blockIfFilled(formats);
      return;
    }
    probing = true;
    formats
      .then((f) => {
        if (active && !stopped) blockIfFilled(f);
      })
      .catch(() => undefined)
      .finally(() => {
        probing = false;
      });
  }

  let probing = false;

  function blockIfFilled(formats: string[]): void {
    if (formats.length === 0) return;
    try {
      opts.clipboard.clear();
    } catch {
      return;
    }
    pendingCount += 1;
    for (const k of formatKinds(formats)) pendingKinds.add(k);
    if (now() - lastAuditAt >= auditEveryMs) flushBlocked();
  }

  let refreshing = false;
  const refresh = async () => {
    if (stopped || refreshing) return;
    refreshing = true;
    try {
      lastState = await opts.getState();
    } catch {
      // Keep the last known state; tick() still enforces its expiry.
    } finally {
      refreshing = false;
    }
    setActive(isExamActive(lastState, opts.getComlabId(), now()));
  };

  if (opts.autoStart !== false) {
    void refresh();
    // PCs signing in together would otherwise poll in step for the rest of the class.
    pollTimer = setTimeout(() => {
      void refresh();
      if (!stopped) pollTimer = setInterval(() => void refresh(), pollMs);
    }, Math.floor(Math.random() * pollMs));
  }

  return {
    stop: () => {
      if (stopped) return;
      if (active) {
        stopTick();
        flushBlocked();
        opts.setQuitLocked(false);
        opts.onActiveChange?.(false);
        active = false;
      }
      stopped = true;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
    },
    refresh,
    tick,
    isActive: () => active,
  };
}
