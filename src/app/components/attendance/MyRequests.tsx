import { useEffect, useState } from "react";
import { useElectron } from "../../ipc/useElectron";
import type { ElectronApprovalRequest } from "../../../types/electron";
import { ADMIN_FONT_MONO, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "../admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;
const STATUS: Record<ElectronApprovalRequest["status"], { label: string; color: string }> = {
  pending: { label: "WAITING FOR IT", color: "#e8a83a" },
  approved: { label: "APPROVED", color: "#4ac77e" },
  rejected: { label: "DECLINED", color: "#e05c6a" },
  info_requested: { label: "IT NEEDS MORE INFO", color: "#7eb5f5" },
};

/** The requests this person sent to IT, and what happened to them. */
export function MyRequests({ userId, refreshKey }: { userId: string; refreshKey?: number }) {
  const api = useElectron();
  const [rows, setRows] = useState<ElectronApprovalRequest[]>([]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [pending, history] = await Promise.all([api.agent.listPending(), api.agent.listHistory(100)]);
        const mine = [...pending, ...history]
          .filter((r) => r.requesterId.toLowerCase() === userId.toLowerCase())
          .sort((a, b) => b.createdAt - a.createdAt)
          .filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i)
          .slice(0, 8);
        if (alive) setRows(mine);
      } catch {
        /* keep the last list */
      }
    };
    if (userId) void load();
    const t = setInterval(() => void load(), 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [api, userId, refreshKey]);

  if (rows.length === 0) return null;
  return (
    <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-2`} style={ADMIN_PANEL_STYLE}>
      <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>My requests to IT</p>
      {rows.map((r) => {
        const st = STATUS[r.status];
        const note = typeof r.action.payload?.note === "string" ? r.action.payload.note : r.action.reasoning;
        return (
          <div key={r.id} className="flex items-start justify-between gap-3 rounded-sm border px-3 py-2" style={{ borderColor: "#1a2640", fontFamily: MONO, fontSize: "11px" }}>
            <div>
              <p className="text-[#8fa6c4]">{note}</p>
              {r.decision?.comment && <p className="text-[#4a6fa5]" style={{ fontSize: "10px" }}>IT: {r.decision.comment}</p>}
              <p className="text-[#4a6080]" style={{ fontSize: "9px" }}>{new Date(r.createdAt).toLocaleString("en-GB")}</p>
            </div>
            <span className="shrink-0 rounded-sm px-2 py-0.5 tracking-widest" style={{ fontSize: "9px", color: st.color, border: `1px solid ${st.color}55` }}>
              {st.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
