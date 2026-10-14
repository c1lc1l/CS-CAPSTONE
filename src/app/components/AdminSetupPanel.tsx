import { useState } from "react";
import { CheckCircle2, CircleAlert, CircleHelp, RefreshCw } from "lucide-react";
import type { SetupHealth } from "../hooks/useSetupHealth";
import { BUNDLE_FILE } from "../constants/migrations";
import { ADMIN_FONT_MONO, ADMIN_FONT_SANS, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "./admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;

const STATE_STYLE = {
  ok: { label: "APPLIED", color: "#4ac77e", Icon: CheckCircle2 },
  missing: { label: "MISSING", color: "#e05c6a", Icon: CircleAlert },
  unchecked: { label: "VERIFY BY HAND", color: "#e8a83a", Icon: CircleHelp },
} as const;

/**
 * Database setup health: which migrations the cloud database has, which are missing, and
 * exactly which file to run. Reads the same probe the Lambdas expose as `schema_status`.
 */
export function AdminSetupPanel({ health }: { health: SetupHealth }) {
  const [copied, setCopied] = useState(false);
  const { loading, error, statuses, missing } = health;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be unavailable; the file name is on screen */
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5" style={{ background: "#0d1320", fontFamily: ADMIN_FONT_SANS }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[#c5d5ea]" style={{ fontSize: "24px", fontFamily: MONO }}>Setup</h2>
          <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
            Checks the cloud database against what this version of Runa needs. Run <b>{BUNDLE_FILE}</b> once in the Supabase
            SQL editor to apply everything; it is safe to run again.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void health.refresh()}
          className="flex items-center gap-2 rounded-sm border px-3 py-2 uppercase tracking-widest text-[#8fa6c4] disabled:opacity-50"
          style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "10px" }}
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Re-check
        </button>
      </div>

      {error && (
        <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-1`} style={{ ...ADMIN_PANEL_STYLE, borderColor: "#e05c6a66" }}>
          <p className="text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "11px" }}>The check could not run: {error}</p>
          <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
            Usual causes: this build has a <code>RUNA_API_KEY</code> (from <code>runa.config.json</code>) that does not match the
            Lambda's, or the policy Lambda has not been redeployed yet.
          </p>
        </div>
      )}

      {!error && !loading && missing.length === 0 && (
        <div className={`${ADMIN_PANEL_CLASS} p-4`} style={{ ...ADMIN_PANEL_STYLE, borderColor: "#4ac77e66" }}>
          <p className="text-[#4ac77e]" style={{ fontFamily: MONO, fontSize: "11px" }}>
            Every table and column Runa uses is present.
          </p>
        </div>
      )}

      {missing.length > 0 && (
        <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-2`} style={{ ...ADMIN_PANEL_STYLE, borderColor: "#e05c6a66" }}>
          <p className="text-[#e05c6a]" style={{ fontFamily: MONO, fontSize: "11px" }}>
            {missing.length} migration{missing.length === 1 ? " is" : "s are"} missing: {missing.map((n) => String(n).padStart(3, "0")).join(", ")}.
          </p>
          <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
            Open <b>{BUNDLE_FILE}</b>, paste it into the Supabase SQL editor and run it.
          </p>
          <button
            type="button"
            onClick={() => void copy(BUNDLE_FILE)}
            className="rounded-sm border px-3 py-1.5 uppercase tracking-widest text-[#8fa6c4]"
            style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "9px" }}
          >
            {copied ? "Copied" : "Copy file path"}
          </button>
        </div>
      )}

      <div className={ADMIN_PANEL_CLASS} style={ADMIN_PANEL_STYLE}>
        <table className="w-full text-left" style={{ fontFamily: MONO, fontSize: "11px" }}>
          <thead>
            <tr className="text-[#4a6080] uppercase tracking-widest" style={{ fontSize: "8px" }}>
              {["", "Migration", "Needed for", "Status"].map((h) => (
                <th key={h} className="px-4 py-3 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {statuses.map((m) => {
              const st = loading || error ? null : STATE_STYLE[m.state];
              return (
                <tr key={m.number} className="border-t align-top" style={{ borderColor: "#1a2640" }}>
                  <td className="px-4 py-2.5">{st ? <st.Icon size={14} style={{ color: st.color }} /> : null}</td>
                  <td className="px-4 py-2.5 text-[#c5d5ea]">{m.file}</td>
                  <td className="px-4 py-2.5 text-[#8fa6c4]">
                    {m.purpose}
                    {m.problems.map((p) => (
                      <div key={p} className="text-[#e05c6a]" style={{ fontSize: "10px" }}>{p}</div>
                    ))}
                  </td>
                  <td className="px-4 py-2.5" style={{ color: st?.color ?? "#4a6080" }}>
                    {loading ? "checking…" : error ? "—" : st?.label}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-1`} style={ADMIN_PANEL_STYLE}>
        <p className="text-[#c5d5ea]" style={{ fontSize: "12px" }}>Row level security (migration 009)</p>
        <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
          Runa cannot read this remotely. After running the bundle, run this in the SQL editor; every row must show true:
        </p>
        <pre className="rounded-sm p-3 overflow-x-auto text-[#7eb5f5]" style={{ background: "#0f1a2a", fontSize: "10px", fontFamily: MONO }}>
{`select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;`}
        </pre>
      </div>
    </div>
  );
}
