import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { AlertTriangle, Users, Activity, X, Usb, Shield, ChevronRight, Power } from "lucide-react";
import { useNotificationContext } from "../providers/NotificationProvider";
import { useElectron } from "../ipc/useElectron";
import { useAdminLab } from "../context/AdminLabContext";
import { logAudit, proposeAction } from "../agentic/approvalQueue";
import { useLivePresence } from "../hooks/useLivePresence";
import { isCriticalEvent } from "../lib/criticalEvents";
import { inLab, latestStudentUsb } from "../lib/usbTimeline";
import { COMLAB_DEFINITIONS, getComlab, type ComlabId } from "../data/comlabs";
import { buildLabTiles, findMultiPcAccounts } from "../lib/labStatus";
import type { ElectronStationRecord } from "../../types/electron";
import { PRESENCE_LIVE_WINDOW_MS as PRESENCE_WINDOW_MS } from "../constants/presence";
import { findActiveClass } from "../attendance/attendanceStatus";
import { useClassAttendance } from "../hooks/useClassAttendance";
import { ClassAttendanceSummary } from "./attendance/ClassAttendanceCard";
import { ExamModeControl } from "./attendance/ExamModeControl";
import { POLICY_BASIS, behaviorForFeatures, describePolicyBasis } from "../constants/policyMapping";
import { usePolicyAdoption } from "../hooks/usePolicyAdoption";
import type { ElectronClassRow } from "../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_FONT_SANS, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "./admin/adminUiTokens";
import { isPageHidden } from "../lib/visibility";

const MONO = ADMIN_FONT_MONO;
const GROTESK = ADMIN_FONT_SANS;

type PCStatus = "active" | "idle" | "alert" | "offline";

const PC_STATUS_STYLE: Record<PCStatus, { bg: string; border: string; text: string }> = {
  active: { bg: "#162a50", border: "#3a6fff", text: "#7eb5f5" },
  idle: { bg: "#111d30", border: "#1e2e48", text: "#4a6080" },
  alert: { bg: "#3a1020", border: "#e05c6a", text: "#e05c6a" },
  offline: { bg: "#0d1320", border: "#1a2235", text: "#2a3a55" },
};

type UsbDevice = {
  vendor_id?: string;
  product_id?: string;
  manufacturer?: string | null;
  product?: string | null;
};

type MonitoringPc = { id: string; status: PCStatus };

type ThreatBand = "benign" | "suspicious" | "malicious";

/** Operational bands over a calibrated model probability (see python-service/service.py). */
const BAND_STYLE: Record<ThreatBand, { label: string; color: string }> = {
  benign: { label: "BENIGN", color: "#4ac77e" },
  suspicious: { label: "SUSPICIOUS", color: "#e8a83a" },
  malicious: { label: "MALICIOUS", color: "#e05c6a" },
};

interface UrlVerdict {
  url: string;
  band: ThreatBand;
  probability: number | null;
  engine: string;
  topFeatures: Array<{ feature: string; importance: number; value: unknown }>;
  outcome: string;
}

/** Behavioural model output for one live session. */
interface SessionRisk {
  probability: number;
  band: ThreatBand;
  topFeatures: Array<{ feature: string; importance: number; value: unknown }>;
}

/** Session-facing names for the same three bands. */
const SESSION_BAND_LABEL: Record<ThreatBand, string> = {
  benign: "NORMAL",
  suspicious: "WATCH",
  malicious: "ANOMALOUS",
};

interface AnalyzeUrlResponse {
  ok?: boolean;
  suspicious?: boolean;
  score?: number;
  probability?: number;
  band?: ThreatBand;
  engine?: string;
  url?: string;
  topFeatures?: Array<{ feature: string; importance: number; value: unknown }>;
}
type TimelineStatus = "pending" | "active" | "done";
interface PresenceAuditRow {
  id: number;
  createdAt: number;
  eventType: string;
  actorUserId: string;
  actorRole?: string;
  detail?: string;
  /** "<hostname>@<comlab>" of the PC that wrote the row */
  workstationId?: string;
}
interface LiveStudentPresence {
  userId: string;
  lastSeenAt: number;
}

interface UsbTimelineState {
  visible: boolean;
  deviceLabel: string;
  perceptionAt?: string;
  reasoningAt?: string;
  actionAt?: string;
  perception: TimelineStatus;
  reasoning: TimelineStatus;
  action: TimelineStatus;
  actionNote: string;
}

export function LabMonitoringPanel() {
  const { pushToast } = useNotificationContext();
  const api = useElectron();
  const { labId, setLabId } = useAdminLab();
  const [activeTab, setActiveTab] = useState<ComlabId>(labId);

  useEffect(() => {
    setActiveTab(labId);
  }, [labId]);

  const labDef = getComlab(activeTab);
  const [stations, setStations] = useState<ElectronStationRecord[]>([]);
  /** Read by the audit poll without restarting it whenever the stations list refreshes. */
  const stationsRef = useRef<ElectronStationRecord[]>([]);
  stationsRef.current = stations;
  const [recentWarning, setRecentWarning] = useState<string | null>(null);

  const [showAlert, setShowAlert] = useState(true);
  const [expandedPC, setExpandedPC] = useState<string | null>(null);
  const [usbDevices, setUsbDevices] = useState<UsbDevice[]>([]);
  const [usbError, setUsbError] = useState<string | null>(null);
  const [usbBackendReady, setUsbBackendReady] = useState(false);
  const [quarantinedUsb, setQuarantinedUsb] = useState<
    Array<{ at: number; device: string; reason: string; approvalId?: string }>
  >([]);
  const [actorId, setActorId] = useState("admin");
  const [urlInput, setUrlInput] = useState("");
  const [blockedDomains, setBlockedDomains] = useState<string[]>([]);
  const [urlCheckBusy, setUrlCheckBusy] = useState(false);
  const [urlVerdict, setUrlVerdict] = useState<UrlVerdict | null>(null);
  const [containBusy, setContainBusy] = useState(false);
  const [terminateBusy, setTerminateBusy] = useState(false);
  const [terminateConfirm, setTerminateConfirm] = useState(false);
  const [usbTimeline, setUsbTimeline] = useState<UsbTimelineState>({
    visible: false,
    deviceLabel: "",
    perception: "pending",
    reasoning: "pending",
    action: "pending",
    actionNote: "Waiting for USB event.",
  });
  const seenUsbSignaturesRef = useRef<Set<string>>(new Set());
  /** Time of the student-PC USB event the timeline last showed, so an older one never replaces a newer one. */
  const studentUsbShownAtRef = useRef(0);
  const usbBaselineReadyRef = useRef(false);

  const refreshQuarantinedUsb = useCallback(async () => {
    const rows = await api.security.listQuarantinedUsb();
    setQuarantinedUsb(rows);
  }, [api]);

  useEffect(() => {
    void refreshQuarantinedUsb();
    const id = setInterval(() => void refreshQuarantinedUsb(), 5000);
    return () => clearInterval(id);
  }, [refreshQuarantinedUsb]);

  const refreshBlockedDomains = useCallback(async () => {
    const rows = await api.security.listBlockedDomains();
    setBlockedDomains(rows);
  }, [api]);

  useEffect(() => {
    void api.session.get().then((s) => {
      if (s?.userId) setActorId(s.userId);
    });
    void refreshBlockedDomains();
  }, [api, refreshBlockedDomains]);

  /** Open check-ins for the selected lab: email -> workstation. Null until loaded or when the lookup fails. */
  const [openSessions, setOpenSessions] = useState<Map<string, string> | null>(null);
  const [labClasses, setLabClasses] = useState<ElectronClassRow[]>([]);
  const [multiPcEmails, setMultiPcEmails] = useState<Set<string>>(() => new Set());

  // Liveness and behavioural risk for the students checked in to this lab. The main process fetches
  // and scores only these students' rows, so a busy lab cannot push anyone out of a shared audit window.
  const openEmails = useMemo(() => Array.from(openSessions?.keys() ?? []), [openSessions]);
  const presence = useLivePresence(openEmails);
  const liveStudentIds = presence.liveIds;
  const sessionRisk = presence.risk;
  const presenceUpdatedAt = presence.updatedAt;
  const liveStudentPresence = useMemo<LiveStudentPresence[]>(
    () => Object.entries(presence.lastSeen).map(([userId, lastSeenAt]) => ({ userId, lastSeenAt })),
    [presence.lastSeen],
  );

  useEffect(() => {
    let alive = true;
    setOpenSessions(null);
    const load = async () => {
      try {
        const [rows, classes, stationRows] = await Promise.all([
          api.attendance.list(activeTab, 300),
          api.classes.list({ comlabId: activeTab }),
          api.station.list().catch(() => [] as ElectronStationRecord[]),
        ]);
        if (!alive) return;
        const open = new Map<string, string>();
        // Rows arrive newest first; keep the latest open check-in per student.
        for (const r of rows) {
          if (r.studentEmail && !r.timeOut && !open.has(r.studentEmail)) {
            open.set(r.studentEmail, r.workstationLabel || "—");
          }
        }
        setOpenSessions(open);
        setMultiPcEmails(
          findMultiPcAccounts(
            rows
              .filter((r) => r.studentEmail && !r.timeOut)
              .map((r) => ({
                email: r.studentEmail as string,
                label: r.workstationLabel ?? "",
                lastSeenAt: r.lastSeenAt ? Date.parse(r.lastSeenAt) : null,
              })),
            Date.now(),
            PRESENCE_WINDOW_MS,
          ),
        );
        setLabClasses(classes);
        setStations(stationRows);
      } catch {
        if (alive) setOpenSessions(null);
      }
    };
    void load();
    const t = setInterval(() => { if (!isPageHidden()) void load(); }, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [activeTab, api]);

  const activeClass = useMemo(
    () => findActiveClass(labClasses, activeTab, Date.now()),
    [labClasses, activeTab],
  );
  const classAttendance = useClassAttendance(activeClass);
  const policyAdoption = usePolicyAdoption();

  // The grid is built only from assigned stations, check-ins, heartbeats and model bands.
  const pcs = useMemo(
    () =>
      buildLabTiles({
        stations,
        comlabId: activeTab,
        openSessions: openSessions ?? new Map<string, string>(),
        liveEmails: new Set(liveStudentIds),
        risk: Object.fromEntries(Object.entries(sessionRisk).map(([k, v]) => [k, { band: v.band, probability: v.probability }])),
        multiPcEmails,
        now: Date.now(),
      }),
    [stations, activeTab, openSessions, liveStudentIds, sessionRisk, presenceUpdatedAt, multiPcEmails],
  );
  const alertTile = pcs.find((p) => p.id === expandedPC && p.status === "alert") ?? null;

  useEffect(() => {
    const alertPc = pcs.find((p) => p.status === "alert");
    setExpandedPC((prev) => (prev && pcs.some((p) => p.id === prev) ? prev : (alertPc?.id ?? null)));
  }, [pcs]);

  // The latest policy event for this lab. Heartbeats are left out so they cannot hide it.
  useEffect(() => {
    let alive = true;
    const look = async () => {
      try {
        const rows = (await api.audit.list(200, { excludeTypes: ["presence_heartbeat"] })) as PresenceAuditRow[];
        if (!alive) return;
        const latest = rows.find((r) => {
          if (!isCriticalEvent(r)) return false;
          // Student PCs stamp their rows with "<hostname>@<lab>"; older rows named the lab in their detail.
          if (inLab(r, activeTab)) return true;
          if (!r.detail) return false;
          try {
            const parsed = JSON.parse(r.detail) as Record<string, unknown>;
            return parsed.labId === activeTab || parsed.lab === activeTab || parsed.comlab === activeTab || parsed.comlabId === activeTab;
          } catch {
            return false;
          }
        });
        setRecentWarning(latest ? latest.eventType.replaceAll("_", " ") : null);

        // USB activity on the lab's student PCs drives the same Perception -> Reasoning -> Action timeline
        // as a USB in this PC's own port.
        const hostLabels = new Map(stationsRef.current.map((st) => [st.hostname.toLowerCase(), st.workstationLabel]));
        const usb = latestStudentUsb(rows, activeTab, (h) => hostLabels.get(h.toLowerCase()), Date.now());
        if (usb && usb.scannedAt >= studentUsbShownAtRef.current) {
          const fmt = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          if (usb.threats > 0 && usb.scannedAt > studentUsbShownAtRef.current) {
            pushToast(`USB threat on ${usb.pcLabel} (${usb.student}). Review it in Approvals.`, "warn");
          }
          studentUsbShownAtRef.current = usb.scannedAt;
          setUsbTimeline({
            visible: true,
            deviceLabel: `${usb.pcLabel} · ${usb.student} · removable drive ${usb.roots.join(", ") || ""}`.trim(),
            perception: "done",
            reasoning: "done",
            action: usb.outcome ? "done" : usb.proposal ? "active" : "done",
            perceptionAt: fmt(usb.scannedAt),
            reasoningAt: fmt(usb.scannedAt),
            actionAt: usb.outcome ? fmt(usb.outcome.at) : usb.proposal ? fmt(usb.proposal.at) : undefined,
            actionNote: usb.outcome
              ? usb.outcome.message || (usb.outcome.ok ? "Drive ejected on the PC." : "The PC could not eject the drive.")
              : usb.proposal
                ? `Sent to IT for approval${usb.proposal.approvalId ? ` (#${usb.proposal.approvalId.slice(0, 8)})` : ""}. Approving ejects the drive on ${usb.pcLabel}.`
                : usb.threats > 0
                  ? "Threat found; waiting for the PC to file its request."
                  : "Clean drive, no exam running: logged only.",
          });
        }
      } catch {
        if (alive) setRecentWarning(null);
      }
    };
    void look();
    const t = setInterval(() => { if (!isPageHidden()) void look(); }, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [activeTab, api]);

  const orchestrateUsbInsertion = useCallback(
    async (device: UsbDevice) => {
      const label = `${device.manufacturer ?? "Unknown"} ${device.product ?? "USB"}`.trim();
      const now = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      setUsbTimeline({
        visible: true,
        deviceLabel: label,
        perception: "done",
        reasoning: "active",
        action: "pending",
        perceptionAt: now,
        reasoningAt: now,
        actionNote: "Scanning USB and preparing proposal...",
      });
      pushToast(`USB detected: ${label}`, "warn");
      await logAudit({
        eventType: "usb_inserted",
        detail: JSON.stringify({ device }),
        actorUserId: actorId,
        actorRole: "admin",
        riskTier: "low",
      });

      const scan = await api.python.call<{ ok?: boolean; devices?: UsbDevice[]; count?: number }>(
        "/scan-usb",
        {},
        { method: "POST", timeoutMs: 30_000 },
      );
      const scanAt = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      await logAudit({
        eventType: "usb_scan_complete",
        detail: JSON.stringify({ ok: scan.ok, deviceLabel: label }),
        actorUserId: actorId,
        actorRole: "admin",
        riskTier: "medium",
      });

      const proposal = await proposeAction(
        {
          type: "quarantine_usb",
          scope: "session",
          reversible: true,
          payload: {
            device: label,
            product: device.product ?? "unknown",
            vendor: device.vendor_id ?? "unknown",
            reason: "removable_media_policy",
          },
          confidence: 0.85,
          reasoning: `USB orchestrator policy triggered for newly inserted device: ${label}`,
        },
        actorId,
        "admin",
        { scanResult: scan.data ?? null, sourceAlert: "usb_inserted" },
      );

      const actionAt = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      if (proposal.autoExecuted) {
        setUsbTimeline((prev) => ({
          ...prev,
          reasoning: "done",
          action: "done",
          reasoningAt: scanAt,
          actionAt,
          actionNote: `${proposal.result.message} (status: ${proposal.result.ok ? "executed" : "hard_failed"})`,
        }));
        void refreshQuarantinedUsb();
      } else {
        setUsbTimeline((prev) => ({
          ...prev,
          reasoning: "done",
          action: "done",
          reasoningAt: scanAt,
          actionAt,
          actionNote: `${proposal.tier.toUpperCase()} risk queued for HITL approval: ${proposal.request.id.slice(0, 8)}…`,
        }));
      }
    },
    [actorId, api, pushToast, refreshQuarantinedUsb],
  );

  useEffect(() => {
    let cancelled = false;
    const pollUsb = async () => {
      const r = await api.python.call<{ ok?: boolean; devices?: UsbDevice[]; count?: number }>(
        "/usb-list",
        undefined,
        { method: "GET", timeoutMs: 8000 },
      );
      if (cancelled) return;
      if (r.ok && r.data && typeof r.data === "object" && (r.data as { ok?: boolean }).ok !== false) {
        const body = r.data as { devices?: UsbDevice[]; count?: number };
        const nextDevices = Array.isArray(body.devices) ? body.devices : [];
        setUsbDevices(nextDevices);
        setUsbError(null);
        setUsbBackendReady(true);
        const signatures = nextDevices.map((d) => `${d.vendor_id ?? "?"}:${d.product_id ?? "?"}:${d.product ?? "?"}`);
        if (!usbBaselineReadyRef.current) {
          seenUsbSignaturesRef.current = new Set(signatures);
          usbBaselineReadyRef.current = true;
          return;
        }
        const seen = seenUsbSignaturesRef.current;
        const inserted = nextDevices.filter((d) => {
          const sig = `${d.vendor_id ?? "?"}:${d.product_id ?? "?"}:${d.product ?? "?"}`;
          return !seen.has(sig);
        });
        seenUsbSignaturesRef.current = new Set(signatures);
        if (inserted.length > 0) {
          void orchestrateUsbInsertion(inserted[0]);
        }
      } else {
        setUsbDevices([]);
        setUsbError(r.error ?? "unreachable");
        setUsbBackendReady(false);
      }
    };
    void pollUsb();
    const id = setInterval(() => void pollUsb(), 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [api, orchestrateUsbInsertion]);

  const evaluateUrl = useCallback(async () => {
    const raw = urlInput.trim();
    if (!raw) return;
    setUrlCheckBusy(true);
    setUrlVerdict(null);
    try {
      const check = await api.security.checkUrl(raw);
      if (check.ok && check.blocked) {
        // Layer order matters: an enforced policy hit is authoritative and
        // the model is never consulted.
        setUrlVerdict({
          url: raw,
          band: "malicious",
          probability: null,
          engine: "enforced blocklist",
          topFeatures: [],
          outcome: "Blocked by enforced policy. Model not consulted.",
        });
        pushToast(`Blocked by policy: ${check.domain}`, "warn");
        await logAudit({
          eventType: "url_blocked",
          detail: JSON.stringify({ domain: check.domain, source: "local_policy" }),
          actorUserId: actorId,
          actorRole: "admin",
          riskTier: "high",
        });
        return;
      }

      const analysis = await api.python.call<AnalyzeUrlResponse>(
        "/analyze-url",
        { url: raw },
        { method: "POST", timeoutMs: 30_000 },
      );
      if (!analysis.ok || !analysis.data) {
        pushToast(`URL check failed: ${analysis.error ?? "unknown error"}`, "error");
        return;
      }
      const body = analysis.data;
      const band: ThreatBand = body.band ?? (body.suspicious ? "malicious" : "benign");
      const verdictBase = {
        url: raw,
        band,
        probability: typeof body.probability === "number" ? body.probability : body.score ?? null,
        engine: body.engine ?? "unknown",
        topFeatures: body.topFeatures ?? [],
      };
      if (body.suspicious) {
        const domain = check.domain || raw;
        const proposal = await proposeAction(
          {
            type: "enforce_blocklist",
            scope: "lab",
            reversible: true,
            payload: {
              domain,
              url: raw,
              score: body.score ?? 0.9,
              reason: "suspicious_url_detected",
            },
            confidence: 0.8,
            reasoning: `URL analyzer marked this URL suspicious (${body.score ?? 0}). Propose adding ${domain} to blocklist.`,
          },
          actorId,
          "admin",
        );
        if (proposal.autoExecuted) {
          setUrlVerdict({ ...verdictBase, outcome: `Blocklist enforced for ${domain}.` });
          pushToast(`Blocklist enforced for ${domain}`, "warn");
        } else {
          const id = proposal.request.id.slice(0, 8);
          setUrlVerdict({
            ...verdictBase,
            outcome:
              band === "suspicious"
                ? `Uncertain — queued for human review (approval ${id}…). Not blocked automatically.`
                : `High confidence — blocking still requires approval (${id}…), since policy changes are HIGH risk.`,
          });
          pushToast(`${BAND_STYLE[band].label} URL queued for HITL approval: ${id}…`, "warn");
        }
      } else {
        setUrlVerdict({ ...verdictBase, outcome: "Allowed. No action taken." });
        pushToast("URL is currently allowed by analyzer/policy", "success");
      }
      await refreshBlockedDomains();
    } finally {
      setUrlCheckBusy(false);
    }
  }, [actorId, api, pushToast, refreshBlockedDomains, urlInput]);

  const sessionStr = useMemo(() => {
    if (!activeClass) return "--:--";
    const [eh, em] = activeClass.endTime.split(":").map(Number);
    const now = new Date();
    const end = new Date(now);
    end.setHours(eh, em, 0, 0);
    const mins = Math.max(0, Math.floor((end.getTime() - now.getTime()) / 60_000));
    return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
  }, [activeClass, presenceUpdatedAt]);

  const prof = activeClass
    ? {
        name: activeClass.professorName || activeClass.professorEmail,
        subject: `${activeClass.courseCode} ${activeClass.section}`.trim() + (activeClass.subject ? ` · ${activeClass.subject}` : ""),
        timeRange: `${activeClass.startTime} — ${activeClass.endTime}`,
      }
    : {
        name: "—",
        subject: "No class in session",
        timeRange: "--:--",
      };
  // Students checked in to this lab. A student with a recent heartbeat is ONLINE,
  // otherwise NO SIGNAL. If the check-in lookup failed, fall back to raw presence.
  const attendance = useMemo(() => {
    const lastSeen = new Map(liveStudentPresence.map((p) => [p.userId, p.lastSeenAt]));
    const live = new Set(liveStudentIds.map((e) => e.toLowerCase()));
    if (openSessions === null) {
      return [...liveStudentPresence]
        .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
        .map((row, i) => ({
          name: row.userId,
          id: row.userId,
          pc: `PC-${String(i + 1).padStart(2, "0")}`,
          ip: "live-client",
          status: "ONLINE",
          color: "#4ac77e",
        }));
    }
    return Array.from(openSessions.entries())
      .map(([email, pc]) => ({
        name: email,
        id: email,
        pc,
        ip: "checked in",
        status: live.has(email.toLowerCase()) ? "ONLINE" : "NO SIGNAL",
        color: live.has(email.toLowerCase()) ? "#4ac77e" : "#4a6080",
        seen: lastSeen.get(email) ?? lastSeen.get(email.toLowerCase()) ?? 0,
      }))
      .sort((a, b) => b.seen - a.seen);
  }, [liveStudentPresence, liveStudentIds, openSessions]);
  const activeCount = pcs.filter((p) => p.status === "active").length;

  return (
    <div className="h-full overflow-y-auto" style={{ background: "#0d1320", fontFamily: GROTESK }}>
      {/* Top bar */}
      <div
        className="flex items-center justify-between px-6 h-12 border-b border-[#1a2640] shrink-0"
        style={{ background: "#0a1020" }}
      >
        <div className="flex items-center gap-3">
          <span className="text-[#c5d5ea]" style={{ fontSize: "13px", fontFamily: MONO }}>RUNA · LAB MONITORING</span>
          <div className="flex items-center gap-1.5">
            <div className="w-1.5 h-1.5 rounded-full bg-[#4ac77e]" />
            <span className="text-[#4ac77e] tracking-widest" style={{ fontSize: "8px", fontFamily: MONO }}>SYSTEM SYNCHRONIZED</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[#4a6080]" style={{ fontSize: "10px", fontFamily: MONO }}>
            {new Date().toLocaleTimeString("en-GB")} UTC
          </span>
        </div>
      </div>

      {/* COMLAB tabs */}
      <div className="flex border-b border-[#1a2640]" style={{ background: "#0f1828" }}>
        {COMLAB_DEFINITIONS.map((lab) => (
          <button
            key={lab.id}
            type="button"
            onClick={() => {
              setActiveTab(lab.id);
              setLabId(lab.id);
            }}
            className="flex items-center gap-2 px-5 py-3 transition-all"
            style={{
              borderBottom: activeTab === lab.id ? "2px solid #3a6fff" : "2px solid transparent",
              color: activeTab === lab.id ? "#7eb5f5" : "#4a6080",
            }}
          >
            <span style={{ fontSize: "12px", fontFamily: MONO }}>{lab.label}</span>
          </button>
        ))}
      </div>

      <div className="p-6 space-y-5">
        {/* Session hero */}
        <div
          className="flex items-center justify-between px-6 py-4 rounded-xl border"
          style={{ background: "#111d30", borderColor: "#1e2e48" }}
        >
          <div>
            <p className="text-[#4a6080] tracking-widest uppercase mb-1" style={{ fontSize: "8px", fontFamily: MONO }}>
              Currently Active Session · {labDef.label}
            </p>
            <p className="text-[#c5d5ea]" style={{ fontSize: "20px" }}>{prof.name}</p>
            <p className="text-[#4a6080]" style={{ fontSize: "11px", fontFamily: MONO }}>
              {prof.subject} &nbsp;·&nbsp; {prof.timeRange}
            </p>
          </div>
          <div className="text-center">
            <p className="text-[#4a6080] tracking-widest uppercase mb-1" style={{ fontSize: "8px", fontFamily: MONO }}>Session Time Left (Scheduled)</p>
            <p className="text-[#c5d5ea] tabular-nums" style={{ fontSize: "36px", fontFamily: MONO, lineHeight: 1 }}>
              {sessionStr}
            </p>
            <p className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>END OF LAB PERIOD</p>
          </div>
          <div className="text-center">
            <p className="text-[#4a6080] tracking-widest uppercase mb-1" style={{ fontSize: "8px", fontFamily: MONO }}>Occupancy</p>
            <p className="text-[#c5d5ea]" style={{ fontSize: "28px", fontFamily: MONO, lineHeight: 1 }}>
              {activeCount}<span className="text-[#4a6080]" style={{ fontSize: "16px" }}>/{pcs.length}</span>
            </p>
          </div>
          <div className="text-center">
            <p className="text-[#4a6080] tracking-widest uppercase mb-2" style={{ fontSize: "8px", fontFamily: MONO }}>Alert Level</p>
            <span
              className="px-4 py-1.5 rounded"
              style={{
                background: recentWarning ? "#e05c6a20" : "#4ac77e20",
                color: recentWarning ? "#e05c6a" : "#4ac77e",
                fontSize: "13px",
                fontFamily: MONO,
                border: `1px solid ${recentWarning ? "#e05c6a40" : "#4ac77e40"}`,
              }}
            >
              {recentWarning ? "ELEVATED" : "HEALTHY"}
            </span>
          </div>
        </div>

        <div className={`${ADMIN_PANEL_CLASS} px-4 py-3 flex flex-wrap items-start gap-3`} style={ADMIN_PANEL_STYLE}>
          <div className="w-full flex items-center justify-between border-b border-[#1e2e48] pb-2 mb-1">
            <span className="text-[#c5d5ea]" style={{ fontSize: "11px", fontFamily: MONO }}>
              Active student sessions (current lab): {liveStudentIds.length}
            </span>
            <span className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
              {presenceUpdatedAt
                ? `audit refreshed ${new Date(presenceUpdatedAt).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}`
                : "audit refresh pending"}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Usb size={14} className="text-[#7eb5f5]" />
            <span className="text-[#c5d5ea]" style={{ fontSize: "12px" }}>
              USB monitor (security service)
            </span>
            <span className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
              refresh 5s
            </span>
            <span
              style={{
                color: usbBackendReady ? "#4ac77e" : "#e8821a",
                fontSize: "9px",
                fontFamily: MONO,
              }}
            >
              {usbBackendReady ? "backend ready" : "backend unavailable"}
            </span>
          </div>
          {usbError ? (
            <p className="text-[#e8821a]" style={{ fontSize: "10px", fontFamily: MONO }}>
              {usbError}
            </p>
          ) : usbDevices.length === 0 ? (
            <p className="text-[#4a6080]" style={{ fontSize: "10px", fontFamily: MONO }}>
              No USB devices reported by security service.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2 m-0 p-0 list-none flex-1 min-w-0">
              {usbDevices.slice(0, 12).map((d, i) => (
                <li
                  key={`${d.vendor_id}-${d.product_id}-${i}`}
                  className="px-2 py-1 rounded border text-[#4a6080]"
                  style={{ borderColor: "#2a3a55", fontSize: "9px", fontFamily: MONO }}
                >
                  {(d.manufacturer ?? "?")} · {(d.product ?? "device")}{" "}
                  <span className="text-[#2a3a55]">
                    {d.vendor_id}/{d.product_id}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {quarantinedUsb.length > 0 && (
            <div className="mt-3 pt-3" style={{ borderTop: "1px solid #1e2e48" }}>
              <div className="flex items-center gap-2 mb-2">
                <Shield size={11} className="text-[#e05c6a]" />
                <span className="text-[#e05c6a]" style={{ fontSize: "10px", fontFamily: MONO }}>
                  QUARANTINED ({quarantinedUsb.length})
                </span>
              </div>
              <ul className="flex flex-wrap gap-2 m-0 p-0 list-none">
                {quarantinedUsb.slice(0, 8).map((q, i) => (
                  <li
                    key={`${q.at}-${i}`}
                    className="px-2 py-1 rounded border"
                    style={{ borderColor: "#e05c6a50", color: "#e05c6a", fontSize: "9px", fontFamily: MONO }}
                    title={`Reason: ${q.reason}${q.approvalId ? ` · approval ${q.approvalId.slice(0, 8)}…` : ""}`}
                  >
                    {q.device} · {new Date(q.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className={`${ADMIN_PANEL_CLASS} p-4`} style={ADMIN_PANEL_STYLE}>
          <div className="flex items-center gap-2 mb-2">
            <Shield size={14} className="text-[#e8821a]" />
            <span className="text-[#c5d5ea]" style={{ fontSize: "12px" }}>
              URL policy enforcement
            </span>
          </div>
          <p className="text-[#4a6080] mb-3" style={{ fontSize: "10px", fontFamily: MONO }}>
            Enforced blocklist first, then the URL threat model: benign &lt; 0.3 · suspicious · malicious ≥ 0.7.
            Any non-benign result queues `enforce_blocklist` for human approval.
          </p>
          <div className="flex gap-2 mb-3">
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 rounded px-2 py-1.5 border outline-none"
              style={{
                background: "#0d1320",
                borderColor: "#1e2e48",
                color: "#c5d5ea",
                fontSize: "10px",
                fontFamily: MONO,
              }}
            />
            <button
              type="button"
              onClick={() => void evaluateUrl()}
              disabled={urlCheckBusy || !urlInput.trim()}
              className="px-3 py-1.5 rounded disabled:opacity-50"
              style={{ background: "#3a6fff", color: "#c5d5ea", fontSize: "10px", fontFamily: MONO }}
            >
              CHECK
            </button>
          </div>
          {urlVerdict && (
            <div
              className="rounded-lg border p-3 mb-3"
              style={{ background: "#0d1320", borderColor: `${BAND_STYLE[urlVerdict.band].color}55` }}
            >
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                <span
                  className="px-2 py-0.5 rounded"
                  style={{
                    background: `${BAND_STYLE[urlVerdict.band].color}22`,
                    color: BAND_STYLE[urlVerdict.band].color,
                    fontSize: "10px",
                    fontFamily: MONO,
                    fontWeight: 600,
                  }}
                >
                  {BAND_STYLE[urlVerdict.band].label}
                </span>
                {urlVerdict.probability !== null && (
                  <span className="text-[#c5d5ea]" style={{ fontSize: "10px", fontFamily: MONO }}>
                    P(malicious) = {urlVerdict.probability.toFixed(3)}
                  </span>
                )}
                <span className="text-[#4a6080] truncate" style={{ fontSize: "9px", fontFamily: MONO }}>
                  {urlVerdict.url}
                </span>
              </div>
              {urlVerdict.probability !== null && (
                <div className="relative h-1.5 rounded-full mb-2 overflow-hidden" style={{ background: "#1a2235" }}>
                  <div
                    className="absolute inset-y-0 left-0"
                    style={{
                      width: `${Math.min(100, urlVerdict.probability * 100)}%`,
                      background: BAND_STYLE[urlVerdict.band].color,
                    }}
                  />
                  <div className="absolute inset-y-0" style={{ left: "30%", width: 1, background: "#4a6080" }} />
                  <div className="absolute inset-y-0" style={{ left: "70%", width: 1, background: "#4a6080" }} />
                </div>
              )}
              <p className="text-[#c5d5ea] mb-1" style={{ fontSize: "10px" }}>
                {urlVerdict.outcome}
              </p>
              <p className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                engine: {urlVerdict.engine}
                {urlVerdict.band !== "benign" && ` · ${describePolicyBasis("risky_url", policyAdoption.statusOf("risky_url"))}`}
                {urlVerdict.topFeatures.length > 0 &&
                  ` · top signals: ${urlVerdict.topFeatures
                    .map((f) => `${f.feature}=${typeof f.value === "number" ? Number(f.value.toFixed(2)) : String(f.value)}`)
                    .join(", ")}`}
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {blockedDomains.length === 0 ? (
              <span className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                No enforced blocked domains yet.
              </span>
            ) : (
              blockedDomains.map((domain) => (
                <span
                  key={domain}
                  className="px-2 py-1 rounded border"
                  style={{ borderColor: "#e05c6a50", color: "#e05c6a", fontSize: "9px", fontFamily: MONO }}
                >
                  {domain}
                </span>
              ))
            )}
          </div>
        </div>

        {usbTimeline.visible && (
          <div className="rounded-xl border p-4" style={{ background: "#111d30", borderColor: "#1e2e48" }}>
            <div className="flex items-center gap-2 mb-3">
              <Activity size={14} className="text-[#7eb5f5]" />
              <span className="text-[#c5d5ea]" style={{ fontSize: "12px" }}>
                USB orchestrator timeline
              </span>
              <span className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                {usbTimeline.deviceLabel}
              </span>
            </div>
            {(
              [
                { key: "perception", label: "Perception", at: usbTimeline.perceptionAt, status: usbTimeline.perception },
                { key: "reasoning", label: "Reasoning", at: usbTimeline.reasoningAt, status: usbTimeline.reasoning },
                { key: "action", label: "Action", at: usbTimeline.actionAt, status: usbTimeline.action },
              ] as const
            ).map((stage) => (
              <div key={stage.key} className="flex items-center gap-2 mb-2">
                <ChevronRight size={11} className="text-[#4a6080]" />
                <span className="text-[#c5d5ea]" style={{ fontSize: "10px" }}>
                  {stage.label}
                </span>
                <span className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                  {stage.at ?? "--:--:--"}
                </span>
                <span
                  style={{
                    fontSize: "8px",
                    fontFamily: MONO,
                    color:
                      stage.status === "done"
                        ? "#4ac77e"
                        : stage.status === "active"
                          ? "#e8a83a"
                          : "#4a6080",
                  }}
                >
                  {stage.status.toUpperCase()}
                </span>
              </div>
            ))}
            <p className="mt-2 text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
              {usbTimeline.actionNote}
            </p>
          </div>
        )}

        <ExamModeControl comlabId={activeTab} classId={activeClass?.id ?? null} />

        <div className="grid grid-cols-3 gap-5">
          {/* Workstation Layout */}
          <div className="col-span-2 rounded-xl p-5 border" style={{ background: "#111d30", borderColor: "#1e2e48" }}>
            <div className="flex items-center justify-between mb-4">
              <span className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>Lab Workstation Layout</span>
            </div>
            {pcs.length === 0 && (
              <p className="text-center text-[#4a6080] py-8" style={{ fontSize: "11px", fontFamily: MONO }}>
                No PCs are assigned to {labDef.label}. Assign machines in the STATIONS tab and they will appear here.
              </p>
            )}
            <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(6, 1fr)" }}>
              {pcs.map((pc) => {
                const style = PC_STATUS_STYLE[pc.status];
                const isExpanded = expandedPC === pc.id;
                const shouldAutoExpand = pc.status === "alert";

                return (
                  <div
                    key={pc.id}
                    title={`${pc.hostname}${pc.student ? ` · ${pc.student}` : ""}`}
                    className="rounded-md p-2 flex flex-col items-center gap-1 cursor-pointer hover:brightness-110 transition-all"
                    style={{
                      background: style.bg,
                      border: shouldAutoExpand ? `2px solid ${style.border}` : `1px solid ${style.border}`,
                      boxShadow: shouldAutoExpand ? `0 0 12px ${style.border}50` : "none",
                    }}
                    onClick={() => setExpandedPC(isExpanded ? null : pc.id)}
                  >
                    <svg width="18" height="14" viewBox="0 0 24 18" fill="none">
                      <rect x="0" y="0" width="24" height="14" rx="2" stroke={style.border} strokeWidth="1.5" fill={style.bg} />
                      <line x1="12" y1="14" x2="12" y2="18" stroke={style.border} strokeWidth="1.5" />
                      <line x1="8" y1="18" x2="16" y2="18" stroke={style.border} strokeWidth="1.5" />
                      {pc.status === "active" && <circle cx="12" cy="7" r="3" fill={style.border} opacity="0.6" />}
                      {pc.status === "alert" && <path d="M12 4 L14.5 9 H9.5 Z" fill={style.border} opacity="0.9" />}
                    </svg>
                    <span style={{ color: style.text, fontSize: "8px", fontFamily: MONO }}>{pc.id}</span>
                    {pc.status !== "idle" && pc.status !== "offline" && (
                      <span style={{ color: style.text, fontSize: "8px", fontFamily: MONO, textTransform: "uppercase" }}>
                        {pc.status}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Expanded PC Alert Details */}
            {alertTile && (
              <div className="mt-4 p-4 rounded-lg border" style={{ background: "#1a0d1a", borderColor: "#e05c6a50" }}>
                <div className="flex items-start gap-3">
                  <AlertTriangle size={16} className="text-[#e05c6a] mt-0.5" />
                  <div className="flex-1">
                    <p className="text-[#e05c6a]" style={{ fontSize: "11px", fontFamily: MONO }}>
                      SESSION FLAGGED: {alertTile.id}
                    </p>
                    {alertTile.multiPc && (
                      <p className="text-[#e8a83a] mt-1.5" style={{ fontSize: "10px" }}>
                        {alertTile.student} is signed in on more than one PC right now. That can mean shared credentials or a
                        session left open on another machine.
                      </p>
                    )}
                    {alertTile.band !== null && (
                      <p className="text-[#a07080] mt-1.5" style={{ fontSize: "10px" }}>
                        The behavioural model flagged {alertTile.student ?? "this session"}
                        {alertTile.probability !== null ? ` (${Math.round(alertTile.probability * 100)}% anomalous)` : ""}.
                        It is a prototype trained on a synthetic reference dataset, so treat this as a prompt for staff review,
                        not a finding.
                      </p>
                    )}
                    <div className="flex items-center gap-3 mt-3">
                      <div>
                        <p className="text-[#4a6080]" style={{ fontSize: "8px", fontFamily: MONO }}>MACHINE</p>
                        <p className="text-[#c5d5ea]" style={{ fontSize: "10px", fontFamily: MONO }}>{alertTile.hostname}</p>
                      </div>
                      <div>
                        <p className="text-[#4a6080]" style={{ fontSize: "8px", fontFamily: MONO }}>STUDENT</p>
                        <p className="text-[#c5d5ea]" style={{ fontSize: "10px", fontFamily: MONO }}>{alertTile.student ?? "—"}</p>
                      </div>
                      {(() => {
                        const behavior = alertTile.student
                          ? behaviorForFeatures(sessionRisk[alertTile.student]?.topFeatures ?? [])
                          : null;
                        return behavior ? (
                          <div>
                            <p className="text-[#4a6080]" style={{ fontSize: "8px", fontFamily: MONO }}>POLICY BASIS</p>
                            <p className="text-[#7eb5f5]" style={{ fontSize: "10px", fontFamily: MONO }} title={describePolicyBasis(behavior, policyAdoption.statusOf(behavior))}>
                              {POLICY_BASIS[behavior].label}
                            </p>
                          </div>
                        ) : null;
                      })()}
                    </div>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); setExpandedPC(null); }}
                    className="text-[#4a6080] hover:text-[#c5d5ea] transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Live Attendance */}
          <div className="rounded-xl p-5 border" style={{ background: "#111d30", borderColor: "#1e2e48" }}>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Users size={13} className="text-[#3a6fff]" />
                <span className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>Live Attendance</span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className="px-2 py-0.5 rounded"
                  style={{ background: "#1e3055", color: "#7eb5f5", fontSize: "9px", fontFamily: MONO }}
                >
                  {activeCount} ACTIVE
                </span>
                <button
                  type="button"
                  className="flex items-center gap-1 px-2 py-0.5 rounded border transition-colors hover:bg-[#3a102080] disabled:opacity-50"
                  style={{ borderColor: "#e05c6a50", color: "#e05c6a", fontSize: "9px", fontFamily: MONO }}
                  disabled={terminateBusy || attendance.length === 0}
                  onClick={() => setTerminateConfirm(true)}
                  title="Force sign-out all active sessions in this lab (routed through HITL if not auto-executable)"
                >
                  <Power size={11} />
                  FORCE SIGN-OUT
                </button>
              </div>
            </div>
            {activeClass && classAttendance.rows.length > 0 && (
              <div className="mb-4">
                <p className="text-[#4a6080] mb-2" style={{ fontSize: "9px", fontFamily: MONO }}>
                  {prof.subject} · roster of {classAttendance.summary.rosterSize}
                </p>
                <ClassAttendanceSummary summary={classAttendance.summary} />
              </div>
            )}
            <div className="space-y-3">
              {attendance.length === 0 && (
                <p className="text-center text-[#4a6080] py-4" style={{ fontSize: "10px", fontFamily: MONO }}>
                  No students are checked in to {labDef.label} right now.
                </p>
              )}
              {attendance.map((a, i) => (
                <div
                  key={i}
                  className="p-3 rounded-lg border"
                  style={{ background: "#0d1320", borderColor: "#1e2e48" }}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[#c5d5ea]" style={{ fontSize: "12px" }}>{a.name}</span>
                    <span
                      className="px-2 py-0.5 rounded"
                      style={{ background: a.color + "20", color: a.color, fontSize: "8px", fontFamily: MONO }}
                    >
                      {a.status}
                    </span>
                  </div>
                  <p className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>{a.id}</p>
                  {sessionRisk[a.id] && (
                    <div className="flex items-center gap-2 mt-1.5">
                      <span
                        className="px-1.5 py-0.5 rounded"
                        title="Behavioural anomaly model - prototype trained on a synthetic reference dataset"
                        style={{
                          background: `${BAND_STYLE[sessionRisk[a.id].band].color}22`,
                          color: BAND_STYLE[sessionRisk[a.id].band].color,
                          fontSize: "8px",
                          fontFamily: MONO,
                          fontWeight: 600,
                        }}
                      >
                        SESSION {SESSION_BAND_LABEL[sessionRisk[a.id].band]}
                      </span>
                      <span className="text-[#4a6080]" style={{ fontSize: "8px", fontFamily: MONO }}>
                        P(anomalous) {sessionRisk[a.id].probability.toFixed(2)}
                      </span>
                    </div>
                  )}
                  {sessionRisk[a.id] && sessionRisk[a.id].band !== "benign" && (() => {
                    const behavior = behaviorForFeatures(sessionRisk[a.id].topFeatures);
                    return behavior ? (
                      <p
                        className="mt-1 text-[#4a6fa5]"
                        style={{ fontSize: "8px", fontFamily: MONO }}
                        title={describePolicyBasis(behavior, policyAdoption.statusOf(behavior))}
                      >
                        Policy basis: {POLICY_BASIS[behavior].label} ·{" "}
                        {POLICY_BASIS[behavior].standards[0].framework.startsWith("ISO") ? "ISO 27001" : "CIS"}{" "}
                        {POLICY_BASIS[behavior].standards[0].control}
                      </p>
                    ) : null;
                  })()}
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-[#2a3a55]" style={{ fontSize: "9px", fontFamily: MONO }}>{a.pc}</span>
                    <span className="text-[#2a3a55]" style={{ fontSize: "9px", fontFamily: MONO }}>
                      {a.ip}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[#4a6080] mt-3 text-center" style={{ fontSize: "9px", fontFamily: MONO }}>
              Active sessions shown from current lab audit evidence. Session risk comes from the behavioural anomaly
              model, a prototype trained on a synthetic reference dataset modeled on lab-security standards.
            </p>
          </div>
        </div>

        {/* System Flag Alert */}
        {recentWarning && showAlert && (
          <div
            className="rounded-xl p-5 border flex items-start gap-5"
            style={{ background: "#1a0d1a", borderColor: "#e05c6a50" }}
          >
            <div className="w-12 h-12 rounded-lg flex items-center justify-center shrink-0" style={{ background: "#e05c6a20" }}>
              <AlertTriangle size={22} className="text-[#e05c6a]" />
            </div>
            <div className="flex-1">
              <p className="text-[#e05c6a]" style={{ fontSize: "12px", fontFamily: MONO }}>SYSTEM FLAG</p>
              <p className="text-[#a07080] mt-1" style={{ fontSize: "11px" }}>
                Latest warning from shared audit stream: {recentWarning}.
              </p>
              <div className="flex items-center gap-3 mt-3">
                <button
                  type="button"
                  className="px-4 py-1.5 rounded text-white transition-colors hover:opacity-90 disabled:opacity-50"
                  style={{ background: "#e05c6a", fontSize: "10px", fontFamily: MONO }}
                  disabled={containBusy}
                  onClick={() => {
                    void (async () => {
                      setContainBusy(true);
                      const tile = alertTile ?? pcs.find((p) => p.status === "alert") ?? null;
                      if (!tile) {
                        pushToast("No flagged session to contain", "info");
                        setContainBusy(false);
                        return;
                      }
                      const target = tile.id;
                      const proposal = await proposeAction(
                        {
                          type: "lock_cluster",
                          scope: "lab",
                          reversible: true,
                          payload: { labId: activeTab, targetPc: target, targetHostname: tile.hostname, source: "model_flag" },
                          confidence: 0.88,
                          reasoning: `Containment requested for ${target} (${tile.hostname}) in ${labDef.label}${tile.student ? `, signed in as ${tile.student}` : ""}.`,
                        },
                        actorId,
                        "admin",
                      );
                      if (proposal.autoExecuted) {
                        if (proposal.result.ok) {
                          pushToast(`Containment executed for ${target}`, "warn");
                        } else {
                          pushToast(`Containment hard-failed: ${proposal.result.message}`, "error");
                        }
                      } else {
                        pushToast(`Containment queued for HITL: ${proposal.request.id.slice(0, 8)}…`, "warn");
                      }
                      await logAudit({
                        eventType: "containment_requested",
                        detail: JSON.stringify({
                          targetPc: target,
                          targetHostname: tile.hostname,
                          source: "model_flag",
                          proposalId: proposal.autoExecuted ? null : proposal.request.id,
                        }),
                        actorUserId: actorId,
                        actorRole: "admin",
                        riskTier: "high",
                      });
                      setContainBusy(false);
                    })();
                  }}
                >
                  {containBusy ? "QUEUING..." : "CONTAIN SESSION (GOVERNED)"}
                </button>
                <button
                  type="button"
                  className="px-4 py-1.5 rounded border transition-colors hover:bg-[#1e2e48]"
                  style={{ borderColor: "#2a3a55", color: "#4a6080", fontSize: "10px", fontFamily: MONO }}
                  onClick={() => {
                    pushToast("Alert acknowledged and logged", "info");
                    setShowAlert(false);
                  }}
                >
                  ACKNOWLEDGE
                </button>
                <div className="ml-auto text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                  Source: shared audit evidence
                </div>
              </div>
            </div>
            <button
              onClick={() => setShowAlert(false)}
              className="text-[#4a6080] hover:text-[#c5d5ea] transition-colors"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Force sign-out confirm modal */}
        {terminateConfirm && (
          <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center" style={{ background: "rgba(0,0,0,0.7)" }}>
            <div className="rounded-xl p-6 border shadow-2xl" style={{ background: "#1a0d18", borderColor: "#e05c6a50", width: "340px" }}>
              <div className="flex items-center gap-2 mb-3">
                <Power size={16} className="text-[#e05c6a]" />
                <span className="text-[#e05c6a]" style={{ fontSize: "14px" }}>Force Sign-out Active Sessions?</span>
              </div>
              <p className="text-[#a07080] mb-5" style={{ fontSize: "11px", fontFamily: MONO }}>
                {`This signs out ${activeCount} active session${activeCount === 1 ? "" : "s"} in ${labDef.label}. Use after containment review.`}
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    void (async () => {
                      setTerminateBusy(true);
                      const proposal = await proposeAction(
                        {
                          type: "terminate_session",
                          scope: "lab",
                          reversible: false,
                          payload: { labId: activeTab, sessionCount: activeCount },
                          confidence: 0.9,
                          reasoning: `Force sign-out requested for ${labDef.label}.`,
                        },
                        actorId,
                        "admin",
                      );
                      if (proposal.autoExecuted && proposal.result.ok) {
                        pushToast("Termination executed", "warn");
                      } else if (proposal.autoExecuted) {
                        pushToast(`Termination hard-failed: ${proposal.result.message}`, "error");
                      } else {
                        pushToast(`Termination queued for HITL: ${proposal.request.id.slice(0, 8)}…`, "warn");
                      }
                      await logAudit({
                        eventType: "force_signout_requested",
                        detail: JSON.stringify({ labId: activeTab, sessionCount: activeCount }),
                        actorUserId: actorId,
                        actorRole: "admin",
                        riskTier: "high",
                      });
                      setTerminateBusy(false);
                      setTerminateConfirm(false);
                    })();
                  }}
                  className="flex-1 py-2 rounded-md text-white transition-colors disabled:opacity-50"
                  style={{ background: "#e05c6a", fontSize: "11px", fontFamily: MONO }}
                  disabled={terminateBusy}
                >
                  {terminateBusy ? "QUEUING..." : "FORCE SIGN-OUT"}
                </button>
                <button
                  onClick={() => setTerminateConfirm(false)}
                  className="flex-1 py-2 rounded-md border transition-colors"
                  style={{ borderColor: "#2a3a55", color: "#4a6080", fontSize: "11px", fontFamily: MONO }}
                >
                  CANCEL
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
