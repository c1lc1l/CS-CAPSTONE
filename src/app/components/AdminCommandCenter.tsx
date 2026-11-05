import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  Download,
  FileText,
  Inbox,
  RefreshCw,
  Shield,
  ShieldAlert,
  Usb,
  Users,
} from "lucide-react";
import { animate } from "motion";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { COMLAB_IDS, getComlab, type ComlabId } from "../data/comlabs";
import { buildLabTiles, findMultiPcAccounts, summarizeLab, type PcStatus } from "../lib/labStatus";
import { serviceRowStatus, type SidecarHealth } from "../lib/sidecarHealth";
import { isCriticalEvent } from "../lib/criticalEvents";
import type { ElectronStationRecord } from "../../types/electron";
import { PRESENCE_LIVE_WINDOW_MS as PRESENCE_WINDOW_MS } from "../constants/presence";
import { useAdminLab } from "../context/AdminLabContext";
import { useElectron } from "../ipc/useElectron";
import { useNotificationContext } from "../providers/NotificationProvider";
import { ADMIN_COMMAND_PANEL_CLASS, ADMIN_COMMAND_PANEL_STYLE, ADMIN_FONT_MONO, ADMIN_FONT_SANS } from "./admin/adminUiTokens";

import { POLICY_BASIS, behaviorForEvent } from "../constants/policyMapping";
import { isPageHidden } from "../lib/visibility";
const MONO = ADMIN_FONT_MONO;
const GROTESK = ADMIN_FONT_SANS;
const AI_HEALTH_TTL_MS = 120_000;

const PC_STATUS_COLOR: Record<PcStatus, string> = {
  active: "#3a6fff",
  idle: "#2a3a55",
  alert: "#e05c6a",
  offline: "#1a2235",
};

type ServiceStatus = "online" | "unknown" | "degraded" | "offline";
interface CommandAuditRow {
  id: number;
  createdAt: number;
  eventType: string;
  eventDescription?: string;
  threatLevel?: string;
  actorUserId: string;
  actorRole?: string;
  detail?: string;
}
let aiHealthCache: { at: number; status: ServiceStatus } | null = null;

function formatAgo(minutes: number): string {
  if (minutes < 0.5) return "just now";
  if (minutes < 1) return "under 1 min ago";
  return `${Math.round(minutes)} min ago`;
}

function DashboardKPICard({
  label,
  value,
  delta,
  icon: Icon,
  color,
  animKey,
}: {
  label: string;
  value: number;
  delta: number;
  icon: typeof Users;
  color: string;
  animKey: number;
}) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const controls = animate(0, value, {
      duration: 1.2,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return () => controls.stop();
  }, [value, animKey]);

  const up = delta > 0;
  const flat = delta === 0;

  return (
    <div
      className={`${ADMIN_COMMAND_PANEL_CLASS} p-5 flex flex-col gap-3 min-h-0`}
      style={ADMIN_COMMAND_PANEL_STYLE}
    >
      <div className="flex items-start justify-between gap-2">
        <div
          className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
          style={{ background: `${color}22` }}
        >
          <Icon size={18} style={{ color }} />
        </div>
        {!flat && (
          <span
            className="tabular-nums shrink-0"
            style={{
              fontSize: "10px",
              fontFamily: MONO,
              color: up ? "#4ac77e" : "#e05c6a",
            }}
          >
            {up ? "▲" : "▼"} {Math.abs(delta)}%
          </span>
        )}
      </div>
      <div className="text-[#c5d5ea] tabular-nums" style={{ fontSize: "28px", fontFamily: MONO, lineHeight: 1 }}>
        {display}
      </div>
      <p className="text-[#4a6080] mt-auto" style={{ fontSize: "11px", fontFamily: GROTESK }}>
        {label}
      </p>
    </div>
  );
}

function statusPillStyle(status: ServiceStatus): { bg: string; fg: string; label: string } {
  if (status === "online") return { bg: "#4ac77e22", fg: "#4ac77e", label: "ONLINE" };
  if (status === "unknown") return { bg: "#e8821a22", fg: "#e8821a", label: "UNKNOWN" };
  if (status === "degraded") return { bg: "#e8a83a22", fg: "#e8a83a", label: "DEGRADED" };
  return { bg: "#e05c6a22", fg: "#e05c6a", label: "OFFLINE" };
}

export function SystemHealthWidget({
  onHealthResult,
  liveStudentCount,
  enabled = true,
}: {
  onHealthResult: (ok: boolean | null) => void;
  liveStudentCount: number;
  enabled?: boolean;
}) {
  const api = useElectron();
  const [rows, setRows] = useState<
    Array<{ name: string; status: ServiceStatus; icon: typeof Shield }>
  >([
    { name: "Security Service", status: "unknown", icon: Shield },
    { name: "AI Service", status: "unknown", icon: Bot },
    { name: "Audit Backend", status: "unknown", icon: FileText },
    { name: "Policy Backend", status: "unknown", icon: Usb },
    { name: "Student Sessions", status: "unknown", icon: Users },
  ]);

  const fetchHealth = useCallback(async () => {
    const next: Array<{ name: string; status: ServiceStatus; icon: typeof Shield }> = [
      { name: "Security Service", status: "unknown", icon: Shield },
      { name: "AI Service", status: "unknown", icon: Bot },
      { name: "Audit Backend", status: "unknown", icon: FileText },
      { name: "Policy Backend", status: "unknown", icon: Usb },
      { name: "Student Sessions", status: "unknown", icon: Users },
    ];
    let securityOnline = false;
    try {
      const r = await api.python.call<SidecarHealth>("/health", undefined, {
        method: "GET",
        timeoutMs: 4000,
      });
      const ok = !!(r.ok && r.data && (r.data as { status?: string }).status === "ok");
      onHealthResult(ok);
      next[0] = { ...next[0], status: serviceRowStatus(!!r.ok, (r.data as SidecarHealth) ?? null) };
      securityOnline = ok;
    } catch {
      onHealthResult(null);
      next[0] = { ...next[0], status: "offline" };
    }
    const cached = aiHealthCache;
    if (!securityOnline) {
      next[1] = { ...next[1], status: "offline" };
      aiHealthCache = { at: Date.now(), status: "offline" };
    } else if (cached && Date.now() - cached.at < AI_HEALTH_TTL_MS) {
      next[1] = { ...next[1], status: cached.status };
    } else {
      try {
        const ai = await api.python.call<{ ok?: boolean; response?: string; error?: string }>(
          "/ai-task",
          {
            prompt: "health-check",
            system: "Return one short token.",
            role: "admin",
            maxTokens: 8,
            temperature: 0,
          },
          { method: "POST", timeoutMs: 8000 },
        );
        const aiStatus: ServiceStatus = ai.ok ? "online" : "offline";
        next[1] = { ...next[1], status: aiStatus };
        aiHealthCache = { at: Date.now(), status: aiStatus };
      } catch {
        next[1] = { ...next[1], status: "offline" };
        aiHealthCache = { at: Date.now(), status: "offline" };
      }
    }
    try {
      await api.audit.list(1);
      next[2] = { ...next[2], status: "online" };
    } catch {
      next[2] = { ...next[2], status: "offline" };
    }
    try {
      await api.security.listBlockedDomains();
      next[3] = { ...next[3], status: "online" };
    } catch {
      next[3] = { ...next[3], status: "offline" };
    }
    next[4] = { ...next[4], status: liveStudentCount > 0 ? "online" : "unknown" };
    setRows(next);
  }, [api, liveStudentCount, onHealthResult]);

  useEffect(() => {
    if (!enabled) return;
    void fetchHealth();
    const id = window.setInterval(() => { if (!isPageHidden()) void fetchHealth(); }, 30_000);
    return () => window.clearInterval(id);
  }, [enabled, fetchHealth]);

  return (
    <div
      className={`${ADMIN_COMMAND_PANEL_CLASS} p-5 h-full flex flex-col gap-3 min-h-0`}
      style={ADMIN_COMMAND_PANEL_STYLE}
    >
      <p className="text-[#c5d5ea]" style={{ fontSize: "13px", fontFamily: GROTESK }}>
        System Health
      </p>
      <div className="space-y-2.5 flex-1">
        {rows.map((s) => {
          const Icon = s.icon;
          const st = statusPillStyle(s.status);
          return (
            <div key={s.name} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Icon size={14} className="text-[#7eb5f5] shrink-0" />
                <span className="text-[#c5d5ea] leading-tight" style={{ fontSize: "11px", fontFamily: MONO }}>
                  {s.name}
                </span>
              </div>
              <span
                className="px-2 py-0.5 rounded-full shrink-0 flex items-center gap-1.5"
                style={{ background: st.bg, color: st.fg, fontSize: "8px", fontFamily: MONO }}
              >
                {s.status === "online" && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4ac77e] motion-safe:animate-pulse" />
                )}
                {st.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type FeedType = "login" | "scan" | "threat" | "lock";

function feedDot(type: FeedType): string {
  if (type === "login") return "#3a6fff";
  if (type === "scan") return "#4ac77e";
  if (type === "threat") return "#e05c6a";
  return "#e8821a";
}

function LiveAuditFeed({
  items,
}: {
  items: Array<{ id: string; type: FeedType; station: string; user: string; msg: string; agoMin: number; policy: string | null }>;
}) {
  return (
    <div
      className={`${ADMIN_COMMAND_PANEL_CLASS} p-5 h-full flex flex-col gap-3 min-h-0`}
      style={ADMIN_COMMAND_PANEL_STYLE}
    >
      <p className="text-[#c5d5ea]" style={{ fontSize: "13px", fontFamily: GROTESK }}>
        Live Audit Feed
      </p>
      <div className="space-y-3 flex-1 overflow-y-auto min-h-0">
        {items.map((e) => (
          <div key={e.id} className="flex gap-3 items-start">
            <span className="w-2 h-2 rounded-full mt-1 shrink-0" style={{ background: feedDot(e.type) }} />
            <div className="min-w-0 flex-1">
              <p className="text-[#c5d5ea]" style={{ fontSize: "11px" }}>
                {e.msg}
              </p>
              {e.policy && (
                <p className="text-[#4a6fa5]" style={{ fontSize: "9px", fontFamily: MONO }}>
                  {e.policy}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
                <span className="text-[#2a3a55]" style={{ fontSize: "9px", fontFamily: MONO }}>
                  {formatAgo(e.agoMin)}
                </span>
                <span className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                  {e.station}
                </span>
                <span className="text-[#7eb5f5]" style={{ fontSize: "9px", fontFamily: MONO }}>
                  {e.user}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
function eventToFeedType(eventType: string): FeedType {
  if (eventType.startsWith("exam_")) return "lock";
  if (isCriticalEvent({ eventType })) return "threat";
  if (eventType.includes("scan")) return "scan";
  if (eventType.includes("lock") || eventType.includes("terminate")) return "lock";
  return "login";
}

/** Short "policy · standard" tag for events that evidence a monitored behavior. */
function policyTag(eventType: string): string | null {
  const id = behaviorForEvent(eventType);
  if (!id) return null;
  const p = POLICY_BASIS[id];
  return `${p.label} · ${p.standards.map((x) => `${x.framework.startsWith("ISO") ? "ISO 27001" : "CIS"} ${x.control}`).join(", ")}`;
}

function extractStation(detail?: string): string {
  if (!detail) return "—";
  try {
    const parsed = JSON.parse(detail) as Record<string, unknown>;
    const station = parsed.station ?? parsed.pc ?? parsed.device;
    return typeof station === "string" ? station : "—";
  } catch {
    return "—";
  }
}

function describeAuditEvent(row: CommandAuditRow): string {
  if (row.eventDescription?.trim()) return row.eventDescription.trim();
  const event = row.eventType;
  const actor = row.actorUserId || "system";
  if (event === "presence_heartbeat") return `${actor} reported active session`;
  if (event.includes("url_blocked")) return `${actor} blocked URL by policy`;
  if (event.includes("usb_inserted")) return `${actor} inserted USB device`;
  if (event.includes("usb_scan_complete")) return `${actor} completed USB scan`;
  if (event.includes("quarantine_usb")) return `${actor} requested USB quarantine`;
  if (event.includes("containment_requested")) return `${actor} requested session containment`;
  if (event.includes("approved")) return `Approval decision recorded by ${actor}`;
  if (event.includes("rejected")) return `Request rejected by ${actor}`;
  if (event.includes("hard_failed")) return `Action hard-failed and was logged`;
  if (event.includes("blocked") || event.includes("threat")) return `Security threat event recorded`;
  return event.replaceAll("_", " ");
}

export function AdminCommandCenter({
  pendingCount,
}: {
  pendingCount: number;
}) {
  const { labId, setLabId } = useAdminLab();
  const { pushToast } = useNotificationContext();
  const electron = useElectron();
  const [lastRefreshed, setLastRefreshed] = useState(() => new Date());
  const [kpiAnimKey, setKpiAnimKey] = useState(0);
  const [auditRows, setAuditRows] = useState<CommandAuditRow[]>([]);

  const handleRefresh = useCallback(() => {
    setKpiAnimKey((k) => k + 1);
    setLastRefreshed(new Date());
  }, []);

  useEffect(() => {
    let alive = true;
    const loadAudit = async () => {
      try {
        const rows = (await electron.audit.list(200, { excludeTypes: ["presence_heartbeat"] })) as CommandAuditRow[];
        if (!alive) return;
        setAuditRows(rows.sort((a, b) => b.createdAt - a.createdAt));
      } catch {
        if (alive) setAuditRows([]);
      }
    };
    void loadAudit();
    const t = window.setInterval(() => { if (!isPageHidden()) void loadAudit(); }, 15_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [electron]);

  // Who is online comes from the check-ins: an open session whose PC has reported recently.
  const [liveStudentIds, setLiveStudentIds] = useState<Set<string>>(() => new Set());
  const [multiPcEmails, setMultiPcEmails] = useState<Set<string>>(() => new Set());
  const liveStudentCount = liveStudentIds.size;

  // Real fleet state: assigned stations plus who is checked in on each, refreshed every 30 s.
  const [stations, setStations] = useState<ElectronStationRecord[]>([]);
  const [openByLab, setOpenByLab] = useState<Record<string, Map<string, string>>>({});
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [stationRows, ...perLab] = await Promise.all([
          electron.station.list(),
          ...COMLAB_IDS.map((id) => electron.attendance.list(id, 300)),
        ]);
        if (!alive) return;
        setStations(stationRows);
        const liveCutoff = Date.now() - PRESENCE_WINDOW_MS;
        const live = new Set<string>();
        for (const rows of perLab) {
          for (const r of rows) {
            if (r.studentEmail && !r.timeOut && r.lastSeenAt && Date.parse(r.lastSeenAt) >= liveCutoff) live.add(r.studentEmail);
          }
        }
        setLiveStudentIds(live);
        const openRows = perLab.flat().filter((r) => r.studentEmail && !r.timeOut);
        setMultiPcEmails(
          findMultiPcAccounts(
            openRows.map((r) => ({
              email: r.studentEmail as string,
              label: `${r.comlabId ?? ""}/${r.workstationLabel ?? ""}`,
              lastSeenAt: r.lastSeenAt ? Date.parse(r.lastSeenAt) : null,
            })),
            Date.now(),
            PRESENCE_WINDOW_MS,
          ),
        );
        const next: Record<string, Map<string, string>> = {};
        COMLAB_IDS.forEach((id, i) => {
          const open = new Map<string, string>();
          for (const r of perLab[i]) {
            if (r.studentEmail && !r.timeOut && !open.has(r.studentEmail)) open.set(r.studentEmail, r.workstationLabel || "");
          }
          next[id] = open;
        });
        setOpenByLab(next);
      } catch {
        /* keep the last good picture; the next poll retries */
      }
    };
    void load();
    const t = window.setInterval(() => { if (!isPageHidden()) void load(); }, 30_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [electron]);

  const fleet = useMemo(() => {
    const flagged = new Set(
      auditRows
        .filter(
          (r) =>
            r.createdAt >= Date.now() - 15 * 60 * 1000 &&
            r.actorRole === "student" &&
            isCriticalEvent(r),
        )
        .map((r) => r.actorUserId),
    );
    return COMLAB_IDS.map((id) => {
      const openSessions = openByLab[id] ?? new Map<string, string>();
      const tiles = buildLabTiles({
        stations,
        comlabId: id,
        openSessions,
        liveEmails: liveStudentIds,
        risk: {},
        flaggedEmails: flagged,
        multiPcEmails,
        now: Date.now(),
      });
      return { id, label: getComlab(id).label, tiles, summary: summarizeLab(tiles, openSessions) };
    });
  }, [stations, openByLab, liveStudentIds, multiPcEmails, auditRows]);

  const occupancyData = useMemo(
    () => fleet.map((f) => ({ lab: f.label, occupied: f.summary.occupied, capacity: f.summary.capacity })),
    [fleet],
  );

  const liveFeedItems = useMemo(
    () =>
      auditRows.slice(0, 8).map((row) => ({
        id: String(row.id),
        type: eventToFeedType(row.eventType),
        station: extractStation(row.detail),
        user: row.actorUserId || "SYSTEM",
        msg: describeAuditEvent(row),
        policy: policyTag(row.eventType),
        agoMin: Math.max(0, (Date.now() - row.createdAt) / 60000),
      })),
    [auditRows],
  );

  const kpiRows = useMemo(
    () =>
      [
        {
          label: "Pending HITL",
          value: pendingCount,
          delta: 0,
          icon: Inbox,
          color: "#e8821a",
        },
        {
          label: "Critical Events (15m)",
          value: auditRows.filter((r) => r.createdAt >= Date.now() - 15 * 60 * 1000 && isCriticalEvent(r)).length,
          delta: 0,
          icon: ShieldAlert,
          color: "#e05c6a",
        },
        {
          label: "Active Sessions",
          value: liveStudentCount,
          delta: 0,
          icon: Users,
          color: "#3a6fff",
        },
      ] as const,
    [auditRows, liveStudentCount, pendingCount],
  );

  const riskData = useMemo(() => {
    const riskWindowStart = Date.now() - 60 * 60 * 1000;
    let low = 0;
    let medium = 0;
    let high = 0;
    for (const row of auditRows) {
      if (row.createdAt < riskWindowStart) continue;
      if (isCriticalEvent(row)) {
        high += 1;
      } else if (
        row.eventType.includes("approved") ||
        row.eventType.includes("proposed") ||
        row.eventType.includes("requested")
      ) {
        medium += 1;
      } else {
        low += 1;
      }
    }
    return [
      { name: "High", value: high, fill: "#e05c6a" },
      { name: "Medium", value: medium, fill: "#e8821a" },
      { name: "Low", value: low, fill: "#4ac77e" },
    ];
  }, [auditRows]);
  const auditEventsLastHour = useMemo(
    () => auditRows.filter((r) => r.createdAt >= Date.now() - 60 * 60 * 1000).length,
    [auditRows],
  );
  const latestCriticalAt = useMemo(() => {
    const row = auditRows.find((r) => isCriticalEvent(r));
    return row?.createdAt ?? null;
  }, [auditRows]);
  const recentCriticalRows = useMemo(
    () =>
      auditRows
        .filter(
          (r) => r.eventType.includes("hard_failed") || r.eventType.includes("blocked") || r.eventType.includes("threat"),
        )
        .slice(0, 5),
    [auditRows],
  );
  const recommendedActions = useMemo(() => {
    const actions: string[] = [];
    if (pendingCount > 0) actions.push(`Review ${pendingCount} pending HITL request(s) immediately.`);
    if (riskData[0].value > 0) actions.push("Inspect high-risk events and run containment decision flow.");
    if (liveStudentCount === 0) actions.push("Verify student endpoints are visible from heartbeat stream.");
    if (actions.length === 0) actions.push("No immediate intervention required. Continue monitoring.");
    return actions.slice(0, 3);
  }, [liveStudentCount, pendingCount, riskData]);

  // What the policies are actually doing: audit events grouped by the behavior they enforce.
  const enforcementByPolicy = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of auditRows) {
      const id = behaviorForEvent(r.eventType);
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return Object.values(POLICY_BASIS).map((p) => ({ policy: p, count: counts.get(p.id) ?? 0 }));
  }, [auditRows]);

  return (
    <div className="h-full overflow-y-auto" style={{ background: "#0d1320", fontFamily: GROTESK }}>
      <div className="px-6 pt-5 pb-4 border-b border-[#1a2640]" style={{ background: "#0f1828" }}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 lg:gap-4 min-w-0">
            <span className="tracking-widest uppercase shrink-0" style={{ fontSize: "12px", fontFamily: MONO, color: "#7eb5f5" }}>
              RUNA COMMAND CENTER
            </span>
            <select
              value={labId}
              onChange={(e) => setLabId(e.target.value as ComlabId)}
              className="rounded-md border px-2 py-1 outline-none"
              style={{
                background: "#162035",
                borderColor: "#2a3a55",
                color: "#c5d5ea",
                fontSize: "10px",
                fontFamily: MONO,
              }}
              aria-label="Focus lab"
            >
              {COMLAB_IDS.map((id) => (
                <option key={id} value={id}>
                  {getComlab(id).label}
                </option>
              ))}
            </select>
            <span className="text-[#4a6080] hidden sm:inline" style={{ fontSize: "10px", fontFamily: MONO }}>
              last refreshed: {lastRefreshed.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              title="Refresh health"
              onClick={handleRefresh}
              className="w-9 h-9 rounded-md border border-[#2a3a55] flex items-center justify-center text-[#7eb5f5] hover:bg-[#162035] transition-colors"
            >
              <RefreshCw size={16} />
            </button>
            <button
              type="button"
              title="Export log"
              onClick={() => {
                const csv = [
                  ["id", "time", "event", "actor", "station"],
                  ...auditRows.map((r) => [
                    String(r.id),
                    new Date(r.createdAt).toISOString(),
                    r.eventType,
                    r.actorUserId,
                    extractStation(r.detail),
                  ]),
                ]
                  .map((row) => row.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","))
                  .join("\n");
                const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `runa-command-audit-${Date.now()}.csv`;
                a.click();
                URL.revokeObjectURL(url);
                pushToast("Audit export generated.", "success");
              }}
              className="w-9 h-9 rounded-md border border-[#2a3a55] flex items-center justify-center text-[#7eb5f5] hover:bg-[#162035] transition-colors"
            >
              <Download size={16} />
            </button>
          </div>
        </div>

      </div>

      <div className="p-6">
        <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-3">
          <div
            className={`${ADMIN_COMMAND_PANEL_CLASS} px-4 py-3`}
            style={ADMIN_COMMAND_PANEL_STYLE}
          >
            <p className="text-[#4a6080] uppercase" style={{ fontSize: "8px", fontFamily: MONO }}>
              Focus Lab
            </p>
            <p className="text-[#c5d5ea]" style={{ fontSize: "12px", fontFamily: MONO }}>
              {getComlab(labId).label}
            </p>
          </div>
          <div
            className={`${ADMIN_COMMAND_PANEL_CLASS} px-4 py-3`}
            style={ADMIN_COMMAND_PANEL_STYLE}
          >
            <p className="text-[#4a6080] uppercase" style={{ fontSize: "8px", fontFamily: MONO }}>
              Audit Events (1h)
            </p>
            <p className="text-[#c5d5ea] tabular-nums" style={{ fontSize: "12px", fontFamily: MONO }}>
              {auditEventsLastHour}
            </p>
          </div>
          <div
            className={`${ADMIN_COMMAND_PANEL_CLASS} px-4 py-3`}
            style={ADMIN_COMMAND_PANEL_STYLE}
          >
            <p className="text-[#4a6080] uppercase" style={{ fontSize: "8px", fontFamily: MONO }}>
              Latest Critical Event
            </p>
            <p className="text-[#c5d5ea] tabular-nums" style={{ fontSize: "12px", fontFamily: MONO }}>
              {latestCriticalAt
                ? new Date(latestCriticalAt).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })
                : "none"}
            </p>
          </div>
        </div>

        <div className="grid gap-4 grid-cols-1 xl:grid-cols-12">
          {/* Row 1 — KPI strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 xl:col-span-12">
            {kpiRows.map((k) => (
              <DashboardKPICard key={k.label} {...k} animKey={kpiAnimKey} />
            ))}
          </div>

          {/* Row 2 left — occupancy */}
          <div
            className="rounded-[10px] p-5 border min-h-[280px] flex flex-col xl:col-span-7"
            style={{ background: "#1a2640", borderColor: "rgba(58,111,255,0.15)" }}
          >
            <p className="text-[#c5d5ea] mb-2" style={{ fontSize: "13px" }}>
              Lab Occupancy (current window)
            </p>
            <div className="flex-1 min-h-[180px]">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={occupancyData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(58,111,255,0.1)" vertical={false} />
                  <XAxis dataKey="lab" tick={{ fill: "#c5d5ea", fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: "#c5d5ea", fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: "rgba(58,111,255,0.06)" }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as { lab: string; occupied: number; capacity: number };
                      return (
                        <div
                          className="rounded-md border px-2.5 py-1.5"
                          style={{ background: "#111d30", borderColor: "#1e2e48", fontSize: 11 }}
                        >
                          <div style={{ color: "#c5d5ea" }}>{label}</div>
                          <div style={{ color: "#7eb5f5", fontFamily: MONO }}>
                            {row.occupied}/{row.capacity} seats
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="occupied" fill="#3a6fff" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="capacity" fill="rgba(58,111,255,0.15)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Row 2 right — risk mix + operator actions */}
          <div
            className="rounded-[10px] p-5 border flex flex-col min-h-[280px] xl:col-span-5"
            style={{ background: "#1a2640", borderColor: "rgba(58,111,255,0.15)" }}
          >
            <p className="text-[#c5d5ea] mb-2" style={{ fontSize: "13px" }}>
              Risk & Operator Actions (60m)
            </p>
            <div className="space-y-3 mb-4">
              {riskData.map((d) => {
                const total = Math.max(1, riskData.reduce((sum, row) => sum + row.value, 0));
                const width = (d.value / total) * 100;
                return (
                  <div key={d.name}>
                    <div className="flex items-center justify-between mb-1">
                      <span style={{ color: "#c5d5ea", fontSize: "11px", fontFamily: MONO }}>{d.name}</span>
                      <span style={{ color: d.fill, fontSize: "10px", fontFamily: MONO }}>{d.value}</span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ background: "#111d30" }}>
                      <div className="h-full rounded-full" style={{ width: `${width}%`, background: d.fill }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="rounded-md border p-3 space-y-2" style={{ borderColor: "#2a3a55", background: "#111d30" }}>
              <p className="text-[#7eb5f5]" style={{ fontSize: "10px", fontFamily: MONO }}>
                Recommended next actions
              </p>
              {recommendedActions.map((line) => (
                <div key={line} className="flex items-start gap-2">
                  <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#7eb5f5] shrink-0" />
                  <span className="text-[#c5d5ea]" style={{ fontSize: "11px" }}>
                    {line}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Row 3 — audit stream and critical incidents */}
          <div className="min-h-[260px] xl:col-span-8">
            <LiveAuditFeed items={liveFeedItems} />
          </div>
          <div
            className="rounded-[10px] p-5 border min-h-[260px] xl:col-span-4"
            style={{ background: "#1a2640", borderColor: "rgba(58,111,255,0.15)" }}
          >
            <p className="text-[#c5d5ea] mb-3" style={{ fontSize: "13px" }}>
              Recent Critical Incidents
            </p>
            <div className="space-y-3">
              {recentCriticalRows.length === 0 ? (
                <p className="text-[#4a6080]" style={{ fontSize: "10px", fontFamily: MONO }}>
                  No high-risk incidents in the current stream.
                </p>
              ) : (
                recentCriticalRows.map((row) => (
                  <div key={row.id} className="rounded-md border p-2.5" style={{ borderColor: "#2a3a55", background: "#111d30" }}>
                    <p className="text-[#e05c6a]" style={{ fontSize: "10px", fontFamily: MONO }}>
                      {row.eventType.replaceAll("_", " ")}
                    </p>
                    <p className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>
                      {new Date(row.createdAt).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}{" "}
                      · {row.actorUserId || "system"}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Row 4 — fleet-wide workstation heatmap + access governance strip */}
          <div
            className="rounded-[10px] p-5 border xl:col-span-6"
            style={{ background: "#1a2640", borderColor: "rgba(58,111,255,0.15)" }}
          >
            <p className="text-[#c5d5ea] mb-3" style={{ fontSize: "13px" }}>
              Fleet Workstation Heatmap
            </p>
            <div className="space-y-3">
              {fleet.map((lab) => (
                <div key={lab.id} className="flex items-center gap-3">
                  <span
                    className="w-20 shrink-0 text-[#4a6080] truncate"
                    style={{ fontSize: "9px", fontFamily: MONO }}
                  >
                    {lab.label}
                  </span>
                  {lab.tiles.length === 0 ? (
                    <span className="text-[#2a3a55]" style={{ fontSize: "9px", fontFamily: MONO }}>
                      No PCs assigned yet
                    </span>
                  ) : (
                    <div className="grid grid-cols-8 gap-1 flex-1">
                      {lab.tiles.map((tile) => (
                        <span
                          key={tile.hostname}
                          title={`${tile.id} · ${tile.status}${tile.student ? ` · ${tile.student}` : ""}`}
                          className="rounded-sm"
                          style={{ background: PC_STATUS_COLOR[tile.status], aspectRatio: "1 / 1" }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-4 mt-3 pt-3" style={{ borderTop: "1px solid #2a3a55" }}>
              {(Object.keys(PC_STATUS_COLOR) as PcStatus[]).map((status) => (
                <div key={status} className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-sm shrink-0"
                    style={{ background: PC_STATUS_COLOR[status] }}
                  />
                  <span className="text-[#4a6080]" style={{ fontSize: "8px", fontFamily: MONO }}>
                    {status.toUpperCase()}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div
            className="rounded-[10px] p-5 border xl:col-span-6"
            style={{ background: "#1a2640", borderColor: "rgba(58,111,255,0.15)" }}
          >
            <p className="text-[#c5d5ea] mb-1" style={{ fontSize: "13px" }}>
              Policy Enforcement Activity
            </p>
            <p className="text-[#4a6080] mb-3" style={{ fontSize: "9px", fontFamily: MONO }}>
              Events in the latest {auditRows.length} audit rows, grouped by the policy they enforce.
            </p>
            <div className="space-y-3">
              {enforcementByPolicy.map(({ policy, count }) => {
                const max = Math.max(1, ...enforcementByPolicy.map((e) => e.count));
                return (
                  <div key={policy.id}>
                    <div className="flex items-center justify-between">
                      <span className="text-[#c5d5ea]" style={{ fontSize: "11px" }}>{policy.label}</span>
                      <span className="tabular-nums text-[#7eb5f5]" style={{ fontSize: "11px", fontFamily: MONO }}>{count}</span>
                    </div>
                    <div className="h-1.5 rounded-full mt-1" style={{ background: "#0f1828" }}>
                      <div className="h-1.5 rounded-full" style={{ width: `${(count / max) * 100}%`, background: count > 0 ? "#3a6fff" : "transparent" }} />
                    </div>
                    <p className="text-[#4a6080] mt-0.5" style={{ fontSize: "8px", fontFamily: MONO }}>
                      {policy.standards.map((s) => `${s.framework.startsWith("ISO") ? "ISO 27001" : "CIS"} ${s.control}`).join(" · ")}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
