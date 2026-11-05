/**
 * Student-session host enforcement: Chrome policy probe via sidecar + USB quick scan.
 * Bounded autonomy: log → notify → optional Chrome termination on blocklist hits.
 */

import { execFile } from "child_process";
import type { ActorRole } from "./auditTypes";

type RiskTier = "low" | "medium" | "high";
type Role = "student" | "admin" | "professor";

export type LogStructuredAudit = (row: {
  eventType: string;
  eventDescription: string;
  threatLevel: RiskTier;
  detail: string;
  actorUserId: string;
  actorRole: ActorRole;
  riskTier?: RiskTier;
}) => void;

type ChromeViolation = { url: string; host: string; matchedBlocked: string; browser?: string; visitedAtMs?: number };

async function postSidecar<T>(port: number, path: string, body: unknown, timeoutMs: number, extraHeaders: Record<string, string> = {}): Promise<{ ok: boolean; data?: T; error?: string }> {
  const { default: axios } = await import("axios");
  const url = `http://127.0.0.1:${port}${path.startsWith("/") ? path : `/${path}`}`;
  try {
    const res = await axios.post(url, body, {
      timeout: timeoutMs,
      headers: { "Content-Type": "application/json", ...extraHeaders },
    });
    return { ok: true, data: res.data as T };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: msg };
  }
}

const BROWSER_PROCESS: Record<string, string> = {
  chrome: "chrome.exe",
  edge: "msedge.exe",
  brave: "brave.exe",
  firefox: "firefox.exe",
};

/** Closes the browser a violation came from. Unknown names fall back to Chrome. */
export function terminateBrowserBestEffort(browser = "chrome"): Promise<void> {
  const image = BROWSER_PROCESS[browser] ?? BROWSER_PROCESS.chrome;
  if (process.platform === "win32") {
    return new Promise((resolve) => {
      execFile("taskkill", ["/IM", image, "/F", "/T"], { windowsHide: true }, () => resolve());
    });
  }
  return terminateChromeBestEffort();
}

export function terminateChromeBestEffort(): Promise<void> {
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      execFile("taskkill", ["/IM", "chrome.exe", "/F", "/T"], { windowsHide: true }, () => resolve());
    } else if (process.platform === "darwin") {
      execFile("pkill", ["-9", "-x", "Google Chrome"], () => resolve());
    } else {
      execFile("pkill", ["-f", "chrome"], () => resolve());
    }
  });
}

/**
 * The next history lower bound after a pass that found `violations`: just past the newest one acted on,
 * so it is not acted on again. A violation without a time (an older sidecar) moves the bound to now.
 */
export function nextHistorySince(since: number, violations: Array<{ visitedAtMs?: number }>, now: number): number {
  let next = since;
  for (const v of violations) next = Math.max(next, (v.visitedAtMs && v.visitedAtMs > 0 ? v.visitedAtMs : now) + 1);
  return next;
}

type Session = { userId: string; role: Role; token: string; persistent: boolean; expiresAt: number } | null;

export function createStudentRuntimeEnforcement(opts: {
  pythonPort: number;
  /** Headers the sidecar requires (its per-launch access token). */
  sidecarHeaders?: Record<string, string>;
  pollIntervalMs: number;
  getSession: () => Session;
  getBlockedDomains: () => Promise<string[]>;
  logStructured: LogStructuredAudit;
  notifyTray: (title: string, body: string) => void;
  /** A new removable drive (or a new scan result) was seen; the main process decides whether IT reviews it. */
  onUsbSignal?: (info: { roots: string[]; filesScanned: number; threats: Array<{ path: string; kind: string; detail: string }> }) => void;
}): { stop: () => void; runOnce: () => Promise<void> } {
  const { pythonPort, getSession, getBlockedDomains, logStructured, notifyTray } = opts;
  const sidecarHeaders = opts.sidecarHeaders ?? {};
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  // One controller per student session (main.ts recreates it on every sign-in), so history from
  // before now belongs to someone else. Moved past each hit so the same visit is acted on once but a
  // new visit to the same site is caught again (it used to be de-duplicated for the whole session).
  let historySince = Date.now();
  let lastUsbSignature = "";

  // A slow sidecar must not let passes pile up and report the same event twice.
  let running = false;
  const runOnce = async () => {
    if (running) return;
    running = true;
    try {
      await runPass();
    } finally {
      running = false;
    }
  };

  const runPass = async () => {
    if (stopped) return;
    const session = getSession();
    if (!session || session.role !== "student") return;

    const uid = session.userId ?? "student";
    const actorRole = session.role as ActorRole;

    let blocked: string[] = [];
    try {
      blocked = await getBlockedDomains();
    } catch {
      blocked = [];
    }

    const chromeRes = blocked.length
      ? await postSidecar<{
          ok?: boolean;
          violations?: ChromeViolation[];
          detail?: string;
          error?: string;
        }>(pythonPort, "/enforcement/chrome-policy-check", { blockedDomains: blocked, sinceMs: historySince }, 20_000, sidecarHeaders)
      : { ok: false as const };

    if (chromeRes.ok && chromeRes.data?.violations?.length) {
      const violations = chromeRes.data.violations;
      historySince = nextHistorySince(historySince, violations, Date.now());
      for (const v of violations) {
        const browserName = v.browser ?? "chrome";
        const desc = `Blocked site visit in ${browserName}: ${v.host} (policy: ${v.matchedBlocked}). Browser terminated.`;
        logStructured({
          eventType: "browser_policy_enforcement",
          eventDescription: desc,
          threatLevel: "high",
          detail: JSON.stringify({
            source: "browser_history_probe",
            browser: browserName,
            // The host only: a full URL's path and query can carry personal data (T-02).
            host: v.host,
            matchedBlocked: v.matchedBlocked,
            action: "terminate_browser",
          }),
          actorUserId: uid,
          actorRole,
          riskTier: "high",
        });
        notifyTray("RUNA policy enforcement", desc);
        await terminateBrowserBestEffort(browserName);
      }
    }

    const usbRes = await postSidecar<{ ok?: boolean; report?: Record<string, unknown> }>(
      pythonPort,
      "/enforcement/usb-mount-scan",
      {},
      45_000,
      sidecarHeaders,
    );
    if (usbRes.ok && usbRes.data?.report) {
      const rep = usbRes.data.report as {
        roots?: string[];
        filesScanned?: number;
        threats?: Array<{ path: string; kind: string; detail: string }>;
        clean?: boolean;
      };
      const roots = rep.roots ?? [];
      const threats = rep.threats ?? [];
      const hasUsbSignal =
        roots.length > 0 || (rep.filesScanned ?? 0) > 0 || threats.length > 0;
      if (hasUsbSignal) {
        const sig = `${roots.sort().join("|")}:${String(rep.filesScanned ?? 0)}:${threats.length}`;
        if (sig !== lastUsbSignature) {
          lastUsbSignature = sig;
          const threatLevel: RiskTier = threats.length ? "high" : "low";
          const desc =
            threats.length > 0
              ? `USB removable scan found ${threats.length} threat signal(s) on ${roots.join(", ") || "removable media"}.`
              : `USB removable scan completed (${rep.filesScanned ?? 0} file(s) on ${roots.length} mount(s)).`;
          logStructured({
            eventType: threats.length ? "usb_auto_scan_threat" : "usb_auto_scan_complete",
            eventDescription: desc,
            threatLevel,
            detail: JSON.stringify({
              source: "usb_mount_quick_scan",
              roots,
              filesScanned: rep.filesScanned ?? 0,
              threats,
              clean: rep.clean ?? true,
            }),
            actorUserId: uid,
            actorRole,
            riskTier: threatLevel,
          });
          if (threats.length) {
            notifyTray("RUNA USB scan", desc);
          }
          opts.onUsbSignal?.({ roots, filesScanned: rep.filesScanned ?? 0, threats });
        }
      }
    }
  };

  void runOnce();
  timer = setInterval(() => {
    void runOnce();
  }, opts.pollIntervalMs);

  return {
    stop: () => {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
    },
    runOnce,
  };
}
