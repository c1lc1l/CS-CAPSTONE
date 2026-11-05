import { useCallback, useEffect, useMemo, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import { useNotificationContext } from "../providers/NotificationProvider";
import { COMLAB_DEFINITIONS } from "../data/comlabs";
import type { ElectronStationRecord } from "../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_FONT_SANS, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "./admin/adminUiTokens";
import { pollWhileVisible } from "../lib/visibility";
import { stationConnectivity } from "../lib/labStatus";
import { errorText } from "../lib/ipcError";

const MONO = ADMIN_FONT_MONO;
const PC_LABEL_RE = /^PC-(0[1-9]|[1-9]\d)$/;

function ago(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

type Draft = { comlabId: string; label: string };

/**
 * Admin control of which comlab and PC label each lab machine runs as.
 * Machines register themselves by hostname on first launch; the admin assigns
 * them here and each PC adopts the assignment at its next sync (every 2 minutes).
 */
export function AdminStationsPanel() {
  const api = useElectron();
  const { pushToast } = useNotificationContext();
  const [stations, setStations] = useState<ElectronStationRecord[]>([]);
  const [self, setSelf] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [busyHost, setBusyHost] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setStations(await api.station.list());
    } catch (e) {
      pushToast(errorText(e, "Could not load stations."), "error");
    } finally {
      setLoading(false);
      setNow(Date.now());
    }
  }, [api, pushToast]);

  useEffect(() => {
    void api.station.self().then(setSelf).catch(() => setSelf(""));
    void load();
    const t = pollWhileVisible(load, 30_000);
    return () => t();
  }, [api, load]);

  const draftFor = (s: ElectronStationRecord): Draft =>
    drafts[s.hostname] ?? { comlabId: s.comlabId, label: s.workstationLabel };

  const setDraft = (host: string, patch: Partial<Draft>, s: ElectronStationRecord) =>
    setDrafts((prev) => ({ ...prev, [host]: { ...draftFor(s), ...patch } }));

  const assign = async (s: ElectronStationRecord) => {
    const d = draftFor(s);
    const label = d.label.trim().toUpperCase();
    if (!PC_LABEL_RE.test(label)) {
      pushToast("PC label must look like PC-01 (two digits, 01–99).", "warn");
      return;
    }
    setBusyHost(s.hostname);
    try {
      await api.station.set({ hostname: s.hostname, comlabId: d.comlabId, workstationLabel: label });
      setDrafts((prev) => {
        const { [s.hostname]: _gone, ...rest } = prev;
        return rest;
      });
      pushToast(`${s.hostname} assigned to ${label} in COMLAB ${d.comlabId}. The PC applies it at its next sync, within about 2 minutes (PENDING SYNC until then).`, "info");
      await load();
    } catch (e) {
      pushToast(errorText(e, "Could not assign the station."), "error");
    } finally {
      setBusyHost(null);
    }
  };

  const release = async (s: ElectronStationRecord) => {
    if (!window.confirm(`Release ${s.hostname} (${s.workstationLabel}, COMLAB ${s.comlabId})? Students cannot sign in on it until it is assigned again.`)) return;
    setBusyHost(s.hostname);
    try {
      await api.station.clear(s.hostname);
      pushToast(`${s.hostname} released.`, "info");
      await load();
    } catch (e) {
      pushToast(errorText(e, "Could not release the station."), "error");
    } finally {
      setBusyHost(null);
    }
  };

  const forget = async (s: ElectronStationRecord) => {
    if (!window.confirm(`Remove ${s.hostname} from this list? If Runa runs on it again it will reappear as unassigned.`)) return;
    setBusyHost(s.hostname);
    try {
      await api.station.forget(s.hostname);
      pushToast(`${s.hostname} removed from the list.`, "info");
      await load();
    } catch (e) {
      pushToast(errorText(e, "Could not remove the machine."), "error");
    } finally {
      setBusyHost(null);
    }
  };

  const toggle = async (s: ElectronStationRecord, key: "autoStart" | "kiosk" | "lockUntilSignIn") => {
    setBusyHost(s.hostname);
    try {
      await api.station.setSettings({ hostname: s.hostname, [key]: !s[key] });
      await load();
    } catch (e) {
      pushToast(errorText(e, "Could not change the setting."), "error");
    } finally {
      setBusyHost(null);
    }
  };

  const problems = useMemo(() => {
    const unassigned = stations.filter((s) => s.assignedAt === 0);
    const seen = new Map<string, string[]>();
    for (const s of stations) {
      if (s.assignedAt === 0) continue;
      const key = `${s.comlabId} ${s.workstationLabel}`;
      seen.set(key, [...(seen.get(key) ?? []), s.hostname]);
    }
    const swapped = stations.filter((s) => s.guidChangedAt > 0);
    return { unassigned, swapped, duplicates: Array.from(seen.entries()).filter(([, hosts]) => hosts.length > 1) };
  }, [stations]);

  const inputStyle = {
    background: "#0f1a2a",
    borderColor: "#1e2e48",
    color: "#c5d5ea",
    fontFamily: MONO,
    fontSize: "11px",
  } as const;

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5" style={{ background: "#0d1320", fontFamily: ADMIN_FONT_SANS }}>
      <div>
        <h2 className="text-[#c5d5ea]" style={{ fontSize: "24px", fontFamily: MONO }}>Stations</h2>
        <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
          Every lab PC appears here the first time Runa runs on it. Assign its comlab and PC label; students cannot change an
          assigned PC. Attendance, the monitoring view and audit rows all use this designation.
        </p>
      </div>

      {(problems.unassigned.length > 0 || problems.duplicates.length > 0 || problems.swapped.length > 0) && (
        <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-1`} style={{ ...ADMIN_PANEL_STYLE, borderColor: "#e8a83a66" }}>
          {problems.unassigned.length > 0 && (
            <p className="text-[#e8a83a]" style={{ fontFamily: MONO, fontSize: "11px" }}>
              {problems.unassigned.length} PC{problems.unassigned.length === 1 ? " has" : "s have"} not been assigned:{" "}
              {problems.unassigned.map((s) => s.hostname).join(", ")}
            </p>
          )}
          {problems.swapped.map((s) => (
            <p key={s.hostname} className="text-[#e8a83a]" style={{ fontFamily: MONO, fontSize: "11px" }}>
              {s.hostname}: a machine with a different hardware identity used this name on {new Date(s.guidChangedAt).toLocaleDateString("en-GB")}. It
              may be a clone, a re-image or a swap. An assigned station stays with its original machine and refuses student sign-in from the
              other one; if the hardware really changed, Release it and assign it again.
            </p>
          ))}
          {problems.duplicates.map(([key, hosts]) => (
            <p key={key} className="text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "11px" }}>
              Duplicate label {key}: {hosts.join(", ")}
            </p>
          ))}
        </div>
      )}

      <div className={ADMIN_PANEL_CLASS} style={ADMIN_PANEL_STYLE}>
        <div className="overflow-x-auto">
          <table className="w-full text-left" style={{ fontFamily: MONO, fontSize: "11px" }}>
            <thead>
              <tr className="text-[#4a6080] uppercase tracking-widest" style={{ fontSize: "8px" }}>
                {["Machine", "Comlab", "PC label", "Status", "Last seen", "On this PC", ""].map((h) => (
                  <th key={h} className="px-4 py-3 font-normal">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={7} className="px-4 py-6 text-center text-[#4a6080]">Loading…</td></tr>
              )}
              {!loading && stations.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[#4a6080]">
                    No machines have registered yet. Start Runa on a lab PC (with migration 007 applied) and it will appear here.
                  </td>
                </tr>
              )}
              {stations.map((s) => {
                const d = draftFor(s);
                const assigned = s.assignedAt > 0;
                const conn = stationConnectivity(s, now);
                const online = conn === "online";
                const dirty = !assigned || d.comlabId !== s.comlabId || d.label.trim().toUpperCase() !== s.workstationLabel;
                const busy = busyHost === s.hostname;
                return (
                  <tr key={s.hostname} className="border-t" style={{ borderColor: "#1a2640" }}>
                    <td className="px-4 py-2.5 text-[#c5d5ea]">
                      {s.hostname}
                      {s.hostname.toLowerCase() === self.toLowerCase() && (
                        <span className="ml-2 text-[#4a6fa5]" style={{ fontSize: "9px" }}>this PC</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        value={d.comlabId}
                        onChange={(e) => setDraft(s.hostname, { comlabId: e.target.value }, s)}
                        className="rounded-sm border px-2 py-1.5"
                        style={inputStyle}
                      >
                        {COMLAB_DEFINITIONS.map((c) => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <input
                        value={d.label}
                        onChange={(e) => setDraft(s.hostname, { label: e.target.value }, s)}
                        placeholder="PC-01"
                        className="rounded-sm border px-2 py-1.5 w-24"
                        style={inputStyle}
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <span style={{ color: assigned ? "#4ac77e" : "#e8a83a" }}>
                        {assigned ? "ASSIGNED" : "UNASSIGNED"}
                      </span>
                      <span className="ml-2" style={{ color: online ? "#4ac77e" : conn === "pending_sync" ? "#e8a83a" : "#4a6080", fontSize: "9px" }}>
                        {conn === "pending_sync" ? "pending sync" : conn}
                      </span>
                      {assigned && (
                        <span className="block" style={{ color: s.policyCurrent ? "#4ac77e" : "#4a6080", fontSize: "9px" }}>
                          {s.policyCurrent ? "blocklist received" : "blocklist not confirmed"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[#8fa6c4]">{conn === "pending_sync" ? "not confirmed" : ago(s.lastSeenAt, now)}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-col gap-1" style={{ fontSize: "9px" }}>
                        {([
                          ["autoStart", "Start at Windows sign-in"],
                          ["lockUntilSignIn", "Full-screen sign-in gate"],
                          ["kiosk", "Kiosk (full-screen app)"],
                        ] as const).map(([key, label]) => (
                          <label key={key} className="flex items-center gap-1.5 text-[#8fa6c4]">
                            <input type="checkbox" checked={s[key]} disabled={busy} onChange={() => void toggle(s, key)} />
                            {label}
                          </label>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy || !dirty}
                          onClick={() => void assign(s)}
                          className="rounded-sm px-3 py-1.5 uppercase tracking-widest disabled:opacity-40"
                          style={{ background: "#e8821a", color: "#0d1320", fontSize: "9px" }}
                        >
                          {busy ? "…" : assigned ? "Update" : "Assign"}
                        </button>
                        {assigned && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void release(s)}
                            className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4] disabled:opacity-40"
                            style={{ borderColor: "#2a3a55", fontSize: "9px" }}
                          >
                            Release
                          </button>
                        )}
                        {(!assigned || !online) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void forget(s)}
                            className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#e05c6a] disabled:opacity-40"
                            style={{ borderColor: "#e05c6a55", fontSize: "9px" }}
                            title="For a retired or re-imaged PC, or a laptop that ran Runa once"
                          >
                            Forget
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
