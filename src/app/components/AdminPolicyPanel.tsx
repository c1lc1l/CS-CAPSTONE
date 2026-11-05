import { useCallback, useEffect, useMemo, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import { useNotificationContext } from "../providers/NotificationProvider";
import { usePolicyAdoption } from "../hooks/usePolicyAdoption";
import { BEHAVIOR_IDS, POLICY_BASIS, type BehaviorId } from "../constants/policyMapping";
import { CONFIDENCE_THRESHOLD, RISK_RULES } from "../agentic/riskClassifier";
import { ADMIN_TOOLS, STUDENT_TOOLS } from "../agentic/toolRegistry";
import { listPending } from "../agentic/approvalQueue";
import { blockProposalState } from "../lib/labStatus";
import { pollWhileVisible } from "../lib/visibility";
import type { RiskTier } from "../agentic/types";
import { ADMIN_FONT_MONO, ADMIN_FONT_SANS, ADMIN_PANEL_CLASS, ADMIN_PANEL_STYLE } from "./admin/adminUiTokens";

const MONO = ADMIN_FONT_MONO;
const TIER_COLOR: Record<RiskTier, string> = { low: "#4ac77e", medium: "#e8a83a", high: "#e05c6a" };

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-[#c5d5ea]" style={{ fontSize: "16px", fontFamily: MONO }}>{title}</h3>
        {hint && <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const inputStyle = {
  background: "#0f1a2a",
  borderColor: "#1e2e48",
  color: "#c5d5ea",
  fontFamily: MONO,
  fontSize: "11px",
} as const;

/**
 * What the institution has actually adopted (and the document that says so), the live
 * blocklist, and the rules that bound the AI assistant. Everything shown here is read from
 * the same tables and constants the enforcement code uses.
 */
export function AdminPolicyPanel() {
  const api = useElectron();
  const { pushToast } = useNotificationContext();
  const adoption = usePolicyAdoption();
  const [docs, setDocs] = useState<Partial<Record<BehaviorId, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [stats, setStats] = useState<{ proposed: number; approved: number; rejected: number; executed: number; failed: number; pending: number } | null>(null);
  const [newDomain, setNewDomain] = useState("");
  const [proposals, setProposals] = useState<Array<{ id: string; domain: string; state: string }>>([]);

  const loadBlocked = useCallback(async () => {
    try {
      const list = await api.security.listBlockedDomains();
      setBlocked(list);
      const [requests, stations] = await Promise.all([api.agent.listAll(), api.station.list()]);
      setProposals(
        requests
          .filter((r) => r.action.type === "enforce_blocklist")
          .slice(0, 5)
          .map((r) => ({ id: r.id, domain: String(r.action.payload?.domain ?? ""), state: blockProposalState(r, list, stations) })),
      );
    } catch {
      setBlocked([]);
    }
  }, [api]);

  useEffect(() => pollWhileVisible(loadBlocked, 30_000), [loadBlocked]);

  // Goes through the same HIGH-risk approval as any other block: nothing is enforced from this form.
  const proposeDomain = async () => {
    const domain = newDomain.trim().toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
      pushToast("Enter a domain such as example.com.", "warn");
      return;
    }
    setBusy("propose");
    try {
      await api.agent.propose({
        action: {
          type: "enforce_blocklist",
          scope: "lab",
          reversible: true,
          payload: { domain, reason: "administrator_proposal" },
          confidence: 1,
          reasoning: `Administrator proposed adding ${domain} to the blocklist.`,
        },
      });
      setNewDomain("");
      pushToast(`${domain} is queued for approval. It is not blocked yet.`, "info");
      await loadBlocked();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not queue the proposal.", "error");
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    void loadBlocked();
    void (async () => {
      try {
        const rows = await api.audit.list(1000, { excludeTypes: ["presence_heartbeat"] });
        const count = (t: string) => rows.filter((r) => r.eventType === t).length;
        const pending = (await listPending()).length;
        setStats({
          proposed: count("action_proposed"),
          approved: count("action_approved"),
          rejected: count("action_rejected"),
          executed: count("action_executed"),
          failed: count("action_hard_failed"),
          pending,
        });
      } catch {
        setStats(null);
      }
    })();
  }, [api, loadBlocked]);

  const docFor = (id: BehaviorId) => docs[id] ?? adoption.byBehavior[id]?.documentRef ?? "";

  const record = async (id: BehaviorId, status: "confirmed" | "proposed-baseline") => {
    const documentRef = docFor(id).trim();
    if (status === "confirmed" && !documentRef) {
      pushToast("Enter the document that adopts this policy first.", "warn");
      return;
    }
    setBusy(id);
    try {
      await api.policy.adoptionSet({ behaviorId: id, status, documentRef });
      await adoption.refresh();
      pushToast(status === "confirmed" ? "Recorded as adopted." : "Reverted to proposed baseline.", "info");
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not save.", "error");
    } finally {
      setBusy(null);
    }
  };

  const removeDomain = async (d: string) => {
    setBusy(`domain:${d}`);
    try {
      setBlocked(await api.security.removeBlockedDomain(d));
      pushToast(`${d} removed from the blocklist.`, "info");
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not remove the domain.", "error");
    } finally {
      setBusy(null);
    }
  };

  const rulesByTier = useMemo(() => {
    const out: Record<RiskTier, string[]> = { low: [], medium: [], high: [] };
    for (const [action, tier] of Object.entries(RISK_RULES)) out[tier as RiskTier].push(action);
    return out;
  }, []);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-8" style={{ background: "#0d1320", fontFamily: ADMIN_FONT_SANS }}>
      <h2 className="text-[#c5d5ea]" style={{ fontSize: "24px", fontFamily: MONO }}>Policy &amp; AI governance</h2>

      <Section
        title="Policy adoption"
        hint="Each monitored behavior is a proposed baseline until you record the written institutional policy that adopts it. A confirmed policy must cite its document."
      >
        <div className="space-y-3">
          {BEHAVIOR_IDS.map((id) => {
            const p = POLICY_BASIS[id];
            const confirmed = adoption.statusOf(id) === "confirmed";
            const rec = adoption.byBehavior[id];
            return (
              <div key={id} className={`${ADMIN_PANEL_CLASS} p-4 space-y-2`} style={ADMIN_PANEL_STYLE}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[#c5d5ea]" style={{ fontSize: "13px" }}>{p.label}</p>
                  <span
                    className="rounded-sm px-2 py-0.5 tracking-widest"
                    style={{
                      fontFamily: MONO,
                      fontSize: "9px",
                      color: confirmed ? "#4ac77e" : "#e8a83a",
                      border: `1px solid ${confirmed ? "#4ac77e" : "#e8a83a"}55`,
                    }}
                  >
                    {confirmed ? "ADOPTED" : "PROPOSED BASELINE"}
                  </span>
                </div>
                <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>{p.pcuPolicy}</p>
                <p className="text-[#4a6fa5]" style={{ fontFamily: MONO, fontSize: "10px" }}>
                  {p.standards.map((s) => `${s.framework} ${s.control} (${s.title})`).join(" · ")}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={docFor(id)}
                    onChange={(e) => setDocs((d) => ({ ...d, [id]: e.target.value }))}
                    placeholder="Document that adopts this, e.g. PCU IT Acceptable Use Policy §4.2 (2026)"
                    className="flex-1 rounded-sm border px-3 py-2"
                    style={inputStyle}
                  />
                  <button
                    type="button"
                    disabled={busy === id}
                    onClick={() => void record(id, "confirmed")}
                    className="rounded-sm px-4 py-2 uppercase tracking-widest disabled:opacity-50"
                    style={{ background: "#4ac77e", color: "#0d1320", fontFamily: MONO, fontSize: "10px" }}
                  >
                    {confirmed ? "Update" : "Record adoption"}
                  </button>
                  {confirmed && (
                    <button
                      type="button"
                      disabled={busy === id}
                      onClick={() => void record(id, "proposed-baseline")}
                      className="rounded-sm border px-3 py-2 uppercase tracking-widest text-[#8fa6c4] disabled:opacity-50"
                      style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "10px" }}
                    >
                      Revert
                    </button>
                  )}
                </div>
                {confirmed && rec && (
                  <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "9px" }}>
                    Recorded by {rec.adoptedBy || "an administrator"}
                    {rec.adoptedAt ? ` on ${new Date(rec.adoptedAt).toLocaleDateString()}` : ""}.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Blocklist" hint="Domains on the shared list. A signed-in PC checks browser history against it and acts after a visit; this does not block the network. Every addition needs approval.">
        <div className={`${ADMIN_PANEL_CLASS} p-4`} style={ADMIN_PANEL_STYLE}>
          {blocked.length === 0 ? (
            <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "11px" }}>The blocklist is empty.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {blocked.map((d) => (
                <span key={d} className="flex items-center gap-2 rounded-sm border px-2 py-1 text-[#c5d5ea]" style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "11px" }}>
                  {d}
                  <button
                    type="button"
                    disabled={busy === `domain:${d}`}
                    onClick={() => void removeDomain(d)}
                    className="text-[#e05c6a] disabled:opacity-40"
                    aria-label={`Remove ${d}`}
                    title="Remove from blocklist"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <input
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="domain to propose"
              aria-label="Domain to propose for the blocklist"
              className="rounded-sm border px-2 py-1.5 w-64"
              style={inputStyle}
            />
            <button
              type="button"
              disabled={busy === "propose" || !newDomain.trim()}
              onClick={() => void proposeDomain()}
              className="rounded-sm border px-3 py-1.5 text-[#c5d5ea] disabled:opacity-40"
              style={{ borderColor: "#2a3a55", fontFamily: MONO, fontSize: "11px" }}
            >
              Propose block
            </button>
          </div>
          {proposals.length > 0 && (
            <ul className="mt-3 space-y-1">
              {proposals.map((p) => (
                <li key={p.id} className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
                  {p.domain}: {p.state}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      <Section
        title="AI assistant governance"
        hint="The limits are fixed in code, not in a prompt: the model can only call the tools listed, and every action is risk-classified before anything runs."
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-2`} style={ADMIN_PANEL_STYLE}>
            <p className="text-[#c5d5ea]" style={{ fontSize: "12px" }}>Risk tiers</p>
            {(["low", "medium", "high"] as RiskTier[]).map((tier) => (
              <div key={tier}>
                <p style={{ color: TIER_COLOR[tier], fontFamily: MONO, fontSize: "10px" }}>
                  {tier.toUpperCase()} — {tier === "low" ? "runs automatically" : tier === "medium" ? "needs approval" : "needs approval, always audited"}
                </p>
                <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>{rulesByTier[tier].join(", ")}</p>
              </div>
            ))}
            <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "10px" }}>
              Model confidence below {CONFIDENCE_THRESHOLD} escalates an action one tier. Unknown actions are treated as HIGH.
            </p>
          </div>

          <div className={`${ADMIN_PANEL_CLASS} p-4 space-y-2`} style={ADMIN_PANEL_STYLE}>
            <p className="text-[#c5d5ea]" style={{ fontSize: "12px" }}>What each role's assistant may use</p>
            <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
              <b>Students ({STUDENT_TOOLS.length}):</b> {STUDENT_TOOLS.map((t) => t.id).join(", ")}
            </p>
            <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
              <b>Administrators ({ADMIN_TOOLS.length}):</b> {ADMIN_TOOLS.map((t) => t.id).join(", ")}
            </p>
            <p className="text-[#8fa6c4]" style={{ fontFamily: MONO, fontSize: "10px" }}>
              <b>Faculty:</b> no assistant access.
            </p>
          </div>
        </div>

        <div className={`${ADMIN_PANEL_CLASS} p-4`} style={ADMIN_PANEL_STYLE}>
          <p className="text-[#c5d5ea] mb-2" style={{ fontSize: "12px" }}>Human oversight, from the audit log (latest 1,000 events, heartbeats excluded)</p>
          {stats ? (
            <div className="flex flex-wrap gap-3">
              {([
                ["Proposed", stats.proposed],
                ["Approved", stats.approved],
                ["Rejected", stats.rejected],
                ["Executed", stats.executed],
                ["Hard-failed", stats.failed],
                ["Waiting now", stats.pending],
              ] as const).map(([label, n]) => (
                <div key={label} className="rounded-md border px-3 py-2 min-w-[90px]" style={{ background: "#0f1828", borderColor: "#1e2e48" }}>
                  <div className="tabular-nums text-[#c5d5ea]" style={{ fontSize: "20px", fontFamily: MONO }}>{n}</div>
                  <div className="uppercase tracking-widest text-[#4a6080]" style={{ fontSize: "8px", fontFamily: MONO }}>{label}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[#4a6080]" style={{ fontFamily: MONO, fontSize: "11px" }}>Audit statistics are unavailable right now.</p>
          )}
        </div>
      </Section>
    </div>
  );
}
