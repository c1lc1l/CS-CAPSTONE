import { useCallback, useEffect, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import { useNotificationContext } from "../providers/NotificationProvider";
import { COMLAB_DEFINITIONS } from "../data/comlabs";
import type { ElectronAccount, ElectronRole } from "../../types/electron";
import { VisitorCodeCard } from "./attendance/VisitorCodeCard";
import { ADMIN_FONT_MONO, ADMIN_FONT_SANS, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "./admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;
const RETENTION_DAYS = 180;
const SWEEP_KEY = "runa.retention.lastSweep";

const input = { background: "#0f1a2a", borderColor: "#1e2e48", color: "#c5d5ea", fontFamily: MONO, fontSize: "11px" } as const;

/** Runs the retention sweep at most once a day when an admin has the app open. Errors are ignored. */
export function useDailyRetentionSweep(): void {
  const api = useElectron();
  useEffect(() => {
    try {
      const last = Number(localStorage.getItem(SWEEP_KEY) ?? 0);
      if (Date.now() - last < 24 * 3_600_000) return;
    } catch {
      /* storage unavailable: sweep anyway */
    }
    api.privacy
      .retentionSweep(RETENTION_DAYS)
      .then(() => {
        try {
          localStorage.setItem(SWEEP_KEY, String(Date.now()));
        } catch {
          /* ignore */
        }
      })
      .catch(() => undefined);
  }, [api]);
}

/**
 * Who may sign in as what, visitor codes, and the data-privacy tools (export, erase, retention).
 * Roles: any @pcu.edu.ph account is a student until an admin sets it otherwise here.
 */
export function AdminAccessPanel() {
  const api = useElectron();
  const { pushToast } = useNotificationContext();
  const [accounts, setAccounts] = useState<ElectronAccount[]>([]);
  const [email, setEmail] = useState("");
  const [action, setAction] = useState<"admin" | "block">("admin");
  const [name, setName] = useState("");
  const [comlabId, setComlabId] = useState<string>(COMLAB_DEFINITIONS[0].id);
  const [subject, setSubject] = useState("");
  const [confirmErase, setConfirmErase] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setAccounts(await api.accounts.list());
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not load accounts.", "error");
    }
  }, [api, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (args: { email: string; role: ElectronRole; displayName?: string; active?: boolean }) => {
    setBusy(true);
    try {
      await api.accounts.set(args);
      await load();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not save the account.", "error");
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const addr = email.trim().toLowerCase();
    if (!addr.endsWith("@pcu.edu.ph")) {
      pushToast("Use the person's @pcu.edu.ph address.", "warn");
      return;
    }
    const existing = accounts.find((a) => a.email === addr);
    if (action === "admin") {
      await save({ email: addr, role: "admin", displayName: name.trim() || undefined, active: true });
    } else {
      // Blocking keeps whatever role the person had; it only stops them signing in.
      await save({ email: addr, role: existing?.role ?? "student", displayName: name.trim() || undefined, active: false });
    }
    setEmail("");
    setName("");
  };

  const exportData = async () => {
    const who = subject.trim().toLowerCase();
    if (!who) return pushToast("Enter the person's email first.", "info");
    try {
      const r = await api.privacy.export(who);
      pushToast(r.saved ? `Saved to ${r.path}.` : "Export cancelled.", "info");
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Export failed.", "error");
    }
  };

  const erase = async () => {
    const who = subject.trim().toLowerCase();
    if (!who || confirmErase.trim().toLowerCase() !== who) {
      return pushToast("Type the same email again to confirm erasure.", "warn");
    }
    setBusy(true);
    try {
      const r = await api.privacy.erase(who);
      const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
      pushToast(`Erased. ${total} record(s) now carry the alias ${r.alias}.`, "info");
      setSubject("");
      setConfirmErase("");
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Erase failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const sweepNow = async () => {
    setBusy(true);
    try {
      const r = await api.privacy.retentionSweep(RETENTION_DAYS);
      const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
      pushToast(`Removed ${total} record(s) older than ${RETENTION_DAYS} days.`, "info");
      try {
        localStorage.setItem(SWEEP_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Sweep failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5" style={{ background: "#0d1320", fontFamily: ADMIN_FONT_SANS }}>
      <div>
        <h2 className="text-[#c5d5ea]" style={{ fontSize: "24px", fontFamily: MONO }}>Access &amp; privacy</h2>
        <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
          Students and professors sign in with their class's codes (see CLASSES → Codes). Administrators sign in with their email
          and the administrator passphrase. This list adds administrators beyond the ones set on the server, and lets you switch
          a person off: a disabled account cannot sign in. Assigning a professor to a class also creates their account.
        </p>
      </div>

      <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-3`} style={ADMIN_PANEL_STYLE}>
        <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>Accounts</p>
        <div className="flex flex-wrap items-end gap-2">
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@pcu.edu.ph" className="flex-1 min-w-[180px] rounded-sm border px-2 py-2" style={input} />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" className="flex-1 min-w-[140px] rounded-sm border px-2 py-2" style={input} />
          <select value={action} onChange={(e) => setAction(e.target.value as "admin" | "block")} className="rounded-sm border px-2 py-2" style={input}>
            <option value="admin">Make administrator</option>
            <option value="block">Block from signing in</option>
          </select>
          <button type="button" disabled={busy} onClick={() => void add()} className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50" style={{ background: "#e8821a", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}>
            Save
          </button>
        </div>
        <table className="w-full text-left" style={{ fontFamily: MONO, fontSize: "11px" }}>
          <thead>
            <tr className="text-[#4a6080] uppercase tracking-widest" style={{ fontSize: "8px" }}>
              {["Email", "Name", "Role", "Can sign in"].map((h) => (
                <th key={h} className="py-2 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {accounts.length === 0 && (
              <tr><td colSpan={4} className="py-4 text-center text-[#4a6080]">No accounts yet.</td></tr>
            )}
            {accounts.map((a) => (
              <tr key={a.email} className="border-t text-[#8fa6c4]" style={{ borderColor: "#1a2640" }}>
                <td className="py-2">
                  {a.email}
                  {a.bootstrap && <span className="ml-2 text-[#4a6fa5]" style={{ fontSize: "9px" }}>set in server config</span>}
                </td>
                <td className="py-2">{a.displayName}</td>
                <td className="py-2">
                  <span className="mr-2">{a.role === "admin" ? "Administrator" : a.role === "professor" ? "Professor (from a class)" : "Student"}</span>
                  {!a.bootstrap && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void save({ email: a.email, role: a.role === "admin" ? "student" : "admin" })}
                      className="rounded-sm border px-2 py-0.5 uppercase tracking-widest text-[#8fa6c4] disabled:opacity-40"
                      style={{ borderColor: "#2a3a55", fontSize: "8px" }}
                    >
                      {a.role === "admin" ? "Remove admin" : "Make admin"}
                    </button>
                  )}
                </td>
                <td className="py-2">
                  <input
                    type="checkbox"
                    checked={a.active}
                    disabled={busy || a.bootstrap}
                    onChange={() => void save({ email: a.email, role: a.role, active: !a.active })}
                    title="Turn off to block this person from signing in"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-3`} style={ADMIN_PANEL_STYLE}>
        <div className="flex items-center gap-2">
          <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>Lab codes (open lab and visitors) for</p>
          <select value={comlabId} onChange={(e) => setComlabId(e.target.value)} className="rounded-sm border px-2 py-1" style={input}>
            {COMLAB_DEFINITIONS.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>
        <VisitorCodeCard comlabId={comlabId} />
      </div>

      <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-3`} style={ADMIN_PANEL_STYLE}>
        <div>
          <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>Data privacy requests (RA 10173)</p>
          <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
            Export gives the person a copy of what is held about them. Erase replaces their identity with an alias in the
            audit trail and attendance records and removes their roster entries, consent and account. Free-text notes in older audit rows may still mention the address.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="student@pcu.edu.ph" className="flex-1 min-w-[200px] rounded-sm border px-2 py-2" style={input} />
          <button type="button" onClick={() => void exportData()} className="rounded-sm border px-4 py-2 uppercase tracking-widest text-[#8fa6c4]" style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "10px" }}>
            Export their data
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <input value={confirmErase} onChange={(e) => setConfirmErase(e.target.value)} placeholder="Type the email again to confirm" className="flex-1 min-w-[200px] rounded-sm border px-2 py-2" style={input} />
          <button type="button" disabled={busy} onClick={() => void erase()} className="rounded-sm border px-4 py-2 uppercase tracking-widest text-[#e05c6a] disabled:opacity-50" style={{ borderColor: "#e05c6a66", fontFamily: MONO, fontSize: "10px" }}>
            Erase their data
          </button>
        </div>
        <div className="border-t pt-3 flex items-center justify-between" style={{ borderColor: "#1a2640" }}>
          <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
            Audit rows and attendance older than {RETENTION_DAYS} days are removed automatically once a day while an admin
            has Runa open.
          </p>
          <button type="button" disabled={busy} onClick={() => void sweepNow()} className="rounded-sm border px-4 py-2 uppercase tracking-widest text-[#8fa6c4] disabled:opacity-50" style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "10px" }}>
            Run now
          </button>
        </div>
      </div>
    </div>
  );
}
