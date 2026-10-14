import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { BookOpen, CalendarDays, ClipboardList, History, Shield, User, Users } from "lucide-react";
import { NotificationsMenu, useNotificationContext } from "../providers/NotificationProvider";
import { PythonServiceBadge } from "./PythonServiceBadge";
import { useElectron } from "../ipc/useElectron";
import { proposeAction } from "../agentic/approvalQueue";
import { getComlab } from "../data/comlabs";
import type { ElectronClassRow } from "../../types/electron";
import { relevantWindow, windowAt } from "../attendance/attendanceStatus";
import { scheduleOf, useClassAttendance } from "../hooks/useClassAttendance";
import { useLivePresence } from "../hooks/useLivePresence";
import { ClassAttendanceCard, ClassAttendanceSummary } from "./attendance/ClassAttendanceCard";
import { ClassCalendar } from "./attendance/ClassCalendar";
import { ClassCodes } from "./attendance/ClassCodes";
import { ClassEditor } from "./attendance/ClassEditor";
import { ClassRecords } from "./attendance/ClassRecords";
import { ExamModeControl } from "./attendance/ExamModeControl";
import { MyRequests } from "./attendance/MyRequests";
import { VisitorCodeCard } from "./attendance/VisitorCodeCard";
import { RosterImporter } from "./attendance/RosterImporter";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "./admin/adminUiTokens";

const MONO = "'Share Tech Mono', monospace";
const GROTESK = "'Exo 2', sans-serif";
const BRAND = "'Orbitron', sans-serif";
const ACCENT = "#4ac77e";

type TabId = "today" | "live" | "records" | "roster" | "classes";

const TABS: { id: TabId; label: string; icon: ReactNode }[] = [
  { id: "today", label: "TODAY", icon: <CalendarDays size={20} /> },
  { id: "live", label: "LIVE CLASS", icon: <Users size={20} /> },
  { id: "records", label: "RECORDS", icon: <History size={20} /> },
  { id: "roster", label: "ROSTER", icon: <ClipboardList size={20} /> },
  { id: "classes", label: "CLASSES", icon: <BookOpen size={20} /> },
];

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function describeSchedule(c: ElectronClassRow): string {
  return `${c.days.map((d) => DAY_NAMES[d]).join("/")} ${c.startTime}–${c.endTime}`;
}

type ClassState = "in_session" | "upcoming" | "done" | "not_today";

function classState(c: ElectronClassRow, now: number): ClassState {
  const schedule = scheduleOf(c);
  if (windowAt(schedule, now)) return "in_session";
  const win = relevantWindow(schedule, now);
  if (!win) return "not_today";
  return now > win.end ? "done" : "upcoming";
}

const STATE_LABEL: Record<ClassState, { label: string; color: string }> = {
  in_session: { label: "IN SESSION", color: ACCENT },
  upcoming: { label: "UPCOMING", color: "#7eb5f5" },
  done: { label: "ENDED", color: "#4a6080" },
  not_today: { label: "NOT TODAY", color: "#2a3a55" },
};

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className={`${ADMIN_PANEL_CLASS} px-6 py-10 text-center text-[#4a6080]`} style={{ ...ADMIN_PANEL_STYLE, fontFamily: ADMIN_FONT_MONO, fontSize: "12px" }}>
      {children}
    </div>
  );
}

export function ProfessorDashboard() {
  const navigate = useNavigate();
  const api = useElectron();
  const { pushToast } = useNotificationContext();

  const [userId, setUserId] = useState("");
  const [displayName, setDisplayName] = useState("Faculty");
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<TabId>("today");
  const [classes, setClasses] = useState<ElectronClassRow[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editing, setEditing] = useState<ElectronClassRow | "new" | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    void api.session.get().then((s) => {
      if (!s?.userId) return;
      setUserId(s.userId);
      setDisplayName(s.displayName ?? s.userId);
    });
  }, [api]);

  const loadClasses = useCallback(async () => {
    if (!userId) return;
    try {
      const rows = await api.classes.list({ professorEmail: userId });
      setClasses(rows);
      setSelectedId((prev) => {
        if (prev !== null && rows.some((c) => c.id === prev)) return prev;
        const active = rows.find((c) => classState(c, Date.now()) === "in_session");
        return (active ?? rows[0])?.id ?? null;
      });
    } catch {
      pushToast("Could not load your classes.", "error");
    } finally {
      setLoadingClasses(false);
    }
  }, [api, userId, pushToast]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  const selected = useMemo(() => classes.find((c) => c.id === selectedId) ?? null, [classes, selectedId]);

  const handleLogout = async () => {
    await api.session.clear();
    navigate("/");
  };

  const openClass = (id: number, to: TabId) => {
    setSelectedId(id);
    setTab(to);
  };

  const timeStr = new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const dateStr = new Date(now)
    .toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    .toUpperCase();

  const classPicker = classes.length > 1 && (
    <select
      value={selectedId ?? ""}
      onChange={(e) => setSelectedId(Number(e.target.value))}
      className="rounded-sm border px-3 py-2 text-[#c5d5ea]"
      style={{ background: "#0f1a2a", borderColor: "#1e2e48", fontFamily: MONO, fontSize: "11px" }}
    >
      {classes.map((c) => (
        <option key={c.id} value={c.id}>
          {c.courseCode} {c.section} · {getComlab(c.comlabId).label}
        </option>
      ))}
    </select>
  );

  const noClass = (
    <EmptyState>
      You have no classes yet.{" "}
      <button type="button" className="underline text-[#4ac77e]" onClick={() => { setTab("classes"); setEditing("new"); }}>
        Create your first class
      </button>
      .
    </EmptyState>
  );

  return (
    <div className="flex flex-col h-full min-h-0" style={{ background: "#0d1320", fontFamily: GROTESK }}>
      <header className="flex items-center justify-between px-5 h-14 border-b border-[#1a2640] shrink-0" style={{ background: "#0f1828" }}>
        <div className="flex items-center gap-5">
          <span className="text-[#7eb5f5]" style={{ fontSize: "16px", fontFamily: BRAND, letterSpacing: "0.12em" }}>RUNA</span>
          <div className="flex items-center gap-2 px-3 py-1 rounded-sm border" style={{ background: "#12261e", borderColor: "#1f4a37" }}>
            <BookOpen size={11} style={{ color: ACCENT }} />
            <span className="tracking-widest uppercase" style={{ fontSize: "9px", fontFamily: MONO, color: ACCENT }}>Faculty Session</span>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <PythonServiceBadge />
          <div className="relative flex items-center gap-2 border border-[#1e2e48] rounded-sm px-3 py-1.5" style={{ background: "#111d30" }}>
            <div>
              <div className="text-[#4a6080] tracking-widest uppercase" style={{ fontSize: "8px", fontFamily: MONO }}>Faculty</div>
              <div className="text-[#c5d5ea]" style={{ fontSize: "11px", fontFamily: MONO }}>{displayName}</div>
            </div>
            <button
              className="w-8 h-8 rounded-sm bg-[#3a5a9a] flex items-center justify-center hover:bg-[#4a6ab5] transition-colors"
              onClick={() => setShowUserMenu((v) => !v)}
              title="Faculty menu"
            >
              <User size={16} className="text-[#c5d5ea]" />
            </button>
            {showUserMenu && (
              <div className="absolute top-full right-0 mt-2 rounded-sm border border-[#2a3a55] overflow-hidden z-[var(--z-popover)]" style={{ background: "#111d30", minWidth: "160px" }}>
                <div className="px-4 py-3 border-b border-[#1a2640]">
                  <p className="text-[#c5d5ea]" style={{ fontSize: "11px" }}>{displayName}</p>
                  <p className="text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>{userId}</p>
                </div>
                <button
                  className="w-full px-4 py-3 text-left text-[#e05c6a] hover:bg-[#1e2e48] transition-colors"
                  style={{ fontSize: "11px", fontFamily: MONO }}
                  onClick={handleLogout}
                >
                  Logout
                </button>
              </div>
            )}
          </div>
          <NotificationsMenu />
        </div>
      </header>
      <div className="h-[1px] bg-[#1a2640]" />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <aside className="flex flex-col items-center pt-4 pb-3 gap-1 border-r border-[#1a2640] shrink-0" style={{ width: "88px", background: "#0a1120" }}>
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className="flex flex-col items-center gap-1.5 py-3.5 w-full transition-all"
                style={{
                  background: active ? "#162035" : "transparent",
                  borderLeft: active ? `2px solid ${ACCENT}` : "2px solid transparent",
                  color: active ? ACCENT : "#3a5070",
                }}
                title={t.label}
              >
                {t.icon}
                <span className="tracking-widest" style={{ fontSize: "7px", fontFamily: MONO }}>{t.label}</span>
              </button>
            );
          })}
        </aside>

        <main className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {loadingClasses ? (
            <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "11px" }}>Loading your classes…</p>
          ) : (
            <>
              {tab === "today" && (
                <TodayTab classes={classes} now={now} onOpen={openClass} empty={noClass} />
              )}
              {tab === "live" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <SectionTitle title="Live class" subtitle={selected ? `${selected.courseCode} ${selected.section} · ${getComlab(selected.comlabId).label} · ${describeSchedule(selected)}` : undefined} />
                    {classPicker}
                  </div>
                  {selected ? (
                    <>
                      <ClassCodes cls={selected} big />
                      <LiveClass cls={selected} userId={userId} />
                    </>
                  ) : (
                    noClass
                  )}
                </div>
              )}
              {tab === "records" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <SectionTitle title="Attendance records" />
                    {classPicker}
                  </div>
                  {selected ? <ClassRecords key={selected.id} cls={selected} /> : noClass}
                </div>
              )}
              {tab === "roster" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <SectionTitle title="Class roster" />
                    {classPicker}
                  </div>
                  {selected ? <RosterTab key={selected.id} cls={selected} /> : noClass}
                </div>
              )}
              {tab === "classes" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <SectionTitle title="My classes" />
                    {!editing && (
                      <button
                        type="button"
                        onClick={() => setEditing("new")}
                        className="rounded-sm px-4 py-2 uppercase tracking-widest"
                        style={{ background: ACCENT, color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}
                      >
                        New class
                      </button>
                    )}
                  </div>
                  {editing && (
                    <ClassEditor
                      initial={editing === "new" ? null : editing}
                      professorEmail={userId}
                      professorName={displayName}
                      lockProfessor
                      onCancel={() => setEditing(null)}
                      onSaved={(saved) => {
                        setEditing(null);
                        setSelectedId(saved.id);
                        pushToast(`Saved ${saved.courseCode} ${saved.section}.`, "info");
                        void loadClasses();
                      }}
                    />
                  )}
                  {classes.length === 0 && !editing && noClass}
                  {selected && !editing && <ClassCodes key={`codes-${selected.id}`} cls={selected} />}
                  {selected && !editing && <ClassCalendar key={selected.id} cls={selected} onChanged={() => void loadClasses()} />}
                  <div className="space-y-2">
                    {classes.map((c) => (
                      <div key={c.id} className={`${ADMIN_PANEL_CLASS} flex items-center justify-between gap-3 px-4 py-3`} style={ADMIN_PANEL_STYLE}>
                        <div>
                          <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>{c.courseCode} {c.section} — {c.subject || "Untitled"}</p>
                          <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
                            {getComlab(c.comlabId).label} · {describeSchedule(c)} · late after {c.lateGraceMin} min
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditing(c)}
                          className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4]"
                          style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" }}
                        >
                          Edit
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <footer className="flex items-center justify-between px-5 h-11 border-t border-[#1a2640] shrink-0" style={{ background: "#0f1828" }}>
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-md border" style={{ background: "#162035", borderColor: "#2a3a55" }}>
          <Shield size={11} className="text-[#4ac77e]" />
          <span className="text-[#4ac77e] tracking-widest uppercase" style={{ fontSize: "8px", fontFamily: MONO }}>System Protection Active</span>
        </div>
        <div className="text-[#4a6080] text-right tabular-nums" style={{ fontSize: "10px", fontFamily: MONO }}>
          {timeStr} · {dateStr}
        </div>
      </footer>
    </div>
  );
}

function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <h2 className="text-[#c5d5ea]" style={{ fontSize: "20px", fontFamily: ADMIN_FONT_MONO }}>{title}</h2>
      {subtitle && <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>{subtitle}</p>}
    </div>
  );
}

function TodayTab({
  classes,
  now,
  onOpen,
  empty,
}: {
  classes: ElectronClassRow[];
  now: number;
  onOpen: (id: number, tab: TabId) => void;
  empty: ReactNode;
}) {
  const todays = classes
    .map((c) => ({ c, state: classState(c, now) }))
    .filter((x) => x.state !== "not_today")
    .sort((a, b) => a.c.startTime.localeCompare(b.c.startTime));

  return (
    <div className="space-y-4">
      <SectionTitle title="Today" subtitle={new Date(now).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} />
      {classes.length === 0 ? (
        empty
      ) : todays.length === 0 ? (
        <EmptyState>No classes scheduled today.</EmptyState>
      ) : (
        <div className="space-y-2">
          {todays.map(({ c, state }) => {
            const st = STATE_LABEL[state];
            return (
              <div key={c.id} className={`${ADMIN_PANEL_CLASS} flex flex-wrap items-center justify-between gap-3 px-4 py-3`} style={ADMIN_PANEL_STYLE}>
                <div>
                  <p className="text-[#c5d5ea]" style={{ fontSize: "14px" }}>{c.courseCode} {c.section} — {c.subject || "Untitled"}</p>
                  <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
                    {getComlab(c.comlabId).label} · {c.startTime}–{c.endTime}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded-sm px-2 py-0.5 tracking-widest" style={{ fontSize: "9px", fontFamily: MONO, color: st.color, border: `1px solid ${st.color}55` }}>
                    {st.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpen(c.id, state === "done" ? "records" : "live")}
                    className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4]"
                    style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" }}
                  >
                    {state === "done" ? "View records" : "Open class"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RosterTab({ cls }: { cls: ElectronClassRow }) {
  const attendance = useClassAttendance(cls);
  return <RosterImporter cls={cls} currentCount={attendance.roster.length} onImported={() => void attendance.refresh()} />;
}

function LiveClass({ cls, userId }: { cls: ElectronClassRow; userId: string }) {
  const { pushToast } = useNotificationContext();
  const attendance = useClassAttendance(cls);
  const emails = useMemo(() => attendance.roster.map((r) => r.studentEmail), [attendance.roster]);
  const presence = useLivePresence(emails);
  const [flagTarget, setFlagTarget] = useState("");
  const [flagNote, setFlagNote] = useState("");
  const [flagBusy, setFlagBusy] = useState(false);
  const [sentCount, setSentCount] = useState(0);

  const sendFlag = async () => {
    if (!flagNote.trim()) {
      pushToast("Add a short note for IT.", "info");
      return;
    }
    setFlagBusy(true);
    try {
      const res = await proposeAction(
        {
          type: "recommend_action",
          scope: "lab",
          reversible: true,
          payload: {
            source: "professor_request",
            comlabId: cls.comlabId,
            classId: cls.id,
            course: `${cls.courseCode} ${cls.section}`.trim(),
            targetUserId: flagTarget || undefined,
            note: flagNote.trim(),
          },
          reasoning: flagNote.trim(),
        },
        userId,
        "professor",
      );
      pushToast(res.autoExecuted ? "Request recorded." : "Sent to IT for review.", "info");
      setFlagNote("");
      setFlagTarget("");
      setSentCount((n) => n + 1);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not send the request.", "error");
    } finally {
      setFlagBusy(false);
    }
  };

  if (!attendance.meetsToday) {
    return <EmptyState>This class does not meet today ({describeSchedule(cls)}). See Records for past meetings.</EmptyState>;
  }
  if (attendance.roster.length === 0 && !attendance.loading) {
    return <EmptyState>No roster yet — import one from the Roster tab so absences can be counted.</EmptyState>;
  }

  return (
    <div className="space-y-4">
      <ExamModeControl comlabId={cls.comlabId} classId={cls.id} />
      {attendance.error && <p className="text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "11px" }}>{attendance.error}</p>}
      <ClassAttendanceSummary summary={attendance.summary} />
      <ClassAttendanceCard
        rows={attendance.rows}
        risk={presence.risk}
        liveIds={presence.liveIds}
        onCorrect={attendance.correct}
        onClearCorrection={attendance.clearCorrection}
      />

      <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-3`} style={ADMIN_PANEL_STYLE}>
        <div>
          <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>Ask IT to review</p>
          <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
            Faculty cannot lock or sign out machines. This sends a request to the IT approvals queue.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={flagTarget}
            onChange={(e) => setFlagTarget(e.target.value)}
            className="rounded-sm border px-3 py-2 text-[#c5d5ea] sm:w-56"
            style={{ background: "#0f1a2a", borderColor: "#1e2e48", fontFamily: MONO, fontSize: "11px" }}
          >
            <option value="">Whole lab</option>
            {attendance.rows.map((r) => (
              <option key={r.studentEmail} value={r.studentEmail}>{r.fullName || r.studentEmail}</option>
            ))}
          </select>
          <input
            value={flagNote}
            onChange={(e) => setFlagNote(e.target.value)}
            placeholder="What should IT look at?"
            className="flex-1 rounded-sm border px-3 py-2 text-[#c5d5ea]"
            style={{ background: "#0f1a2a", borderColor: "#1e2e48", fontFamily: MONO, fontSize: "11px" }}
          />
          <button
            type="button"
            disabled={flagBusy}
            onClick={() => void sendFlag()}
            className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50"
            style={{ background: "#e8821a", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}
          >
            {flagBusy ? "Sending…" : "Send to IT"}
          </button>
        </div>
      </div>
      <MyRequests userId={userId} refreshKey={sentCount} />
      <VisitorCodeCard comlabId={cls.comlabId} />
    </div>
  );
}
