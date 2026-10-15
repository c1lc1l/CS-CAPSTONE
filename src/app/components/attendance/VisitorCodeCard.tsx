import { useCallback, useEffect, useState } from "react";
import { useElectron } from "../../ipc/useElectron";
import { useNotificationContext } from "../../providers/NotificationProvider";
import type { ElectronVisitorCode } from "../../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;

/**
 * One-time sign-in codes for guests without a @pcu.edu.ph account (visiting speakers, exam
 * takers). A code works only in one lab, expires, and has a limited number of uses.
 */
export function VisitorCodeCard({ comlabId }: { comlabId: string }) {
  const api = useElectron();
  const { pushToast } = useNotificationContext();
  const [codes, setCodes] = useState<ElectronVisitorCode[]>([]);
  const [minutes, setMinutes] = useState(120);
  const [maxUses, setMaxUses] = useState(1);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await api.codes.list();
      setCodes(rows.filter((c) => c.comlabId === comlabId && c.expiresAt > Date.now()));
    } catch {
      /* leave the list as it was */
    }
  }, [api, comlabId]);

  useEffect(() => {
    void load();
  }, [load]);

  const issue = async () => {
    setBusy(true);
    try {
      const c = await api.codes.issue({ comlabId, minutes, maxUses, note: note.trim() || undefined });
      setNote("");
      pushToast(`Code ${c.code} issued.`, "info");
      await load();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not issue a code.", "error");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (code: string) => {
    try {
      await api.codes.revoke(code);
      await load();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not revoke the code.", "error");
    }
  };

  const input = { background: "#0f1a2a", borderColor: "#1e2e48", color: "#c5d5ea", fontFamily: MONO, fontSize: "11px" } as const;

  return (
    <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-3`} style={ADMIN_PANEL_STYLE}>
      <div>
        <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>Lab codes (open lab and visitors)</p>
        <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
          For using this lab outside class hours. A student enters the code with their @pcu.edu.ph email and is recorded
          under their name (a walk-in); a guest leaves the email blank and gets a visitor session. Each code works in this
          lab only, until it expires or is used up. For open-lab hours, set enough uses for everyone expected.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[#4a6fa5]" style={{ fontFamily: MONO, fontSize: "9px" }}>
          VALID FOR
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="mt-1 block rounded-sm border px-2 py-2" style={input}>
            {[30, 60, 120, 240, 480].map((m) => (
              <option key={m} value={m}>{m >= 60 ? `${m / 60} h` : `${m} min`}</option>
            ))}
          </select>
        </label>
        <label className="text-[#4a6fa5]" style={{ fontFamily: MONO, fontSize: "9px" }}>
          USES
          <input type="number" min={1} max={100} value={maxUses} onChange={(e) => setMaxUses(Math.max(1, Number(e.target.value) || 1))} className="mt-1 block w-20 rounded-sm border px-2 py-2" style={input} />
        </label>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who is it for?" className="flex-1 min-w-[140px] rounded-sm border px-2 py-2" style={input} />
        <button type="button" disabled={busy} onClick={() => void issue()} className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50" style={{ background: "#4ac77e", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}>
          Issue code
        </button>
      </div>
      {codes.length > 0 && (
        <ul className="space-y-1">
          {codes.map((c) => (
            <li key={c.code} className="flex items-center justify-between rounded-sm border px-3 py-1.5" style={{ borderColor: "#1a2640", fontFamily: MONO, fontSize: "11px" }}>
              <span className="text-[#c5d5ea] tracking-widest" style={{ fontSize: "14px" }}>{c.code}</span>
              <span className="text-[#4a6080]">
                until {new Date(c.expiresAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · used {c.usedCount ?? 0}/{c.maxUses}
                {c.note ? ` · ${c.note}` : ""}
              </span>
              <button type="button" onClick={() => void revoke(c.code)} className="text-[#e05c6a] uppercase tracking-widest" style={{ fontSize: "9px" }}>
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
