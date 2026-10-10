import { useCallback, useEffect, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import { PRIVACY_NOTICE, PRIVACY_NOTICE_INTRO, PRIVACY_NOTICE_VERSION } from "../constants/privacyNotice";

const MONO = "'Share Tech Mono', monospace";

/**
 * Asks each person to accept the data-privacy notice the first time they sign in (and again whenever the
 * notice version changes). The answer is stored in the cloud against their account, not on the PC, so
 * the next student on the same PC is asked for themselves. Declining signs them out.
 */
export function ConsentGate() {
  const api = useElectron();
  const [userId, setUserId] = useState<string | null>(null);
  const [needsConsent, setNeedsConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Notice who is signed in. The session changes in the main process, so look every few seconds.
  useEffect(() => {
    let alive = true;
    const look = async () => {
      const s = await api.session.get().catch(() => null);
      if (alive) setUserId(s?.userId ?? null);
    };
    void look();
    const t = setInterval(() => void look(), 3_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [api]);

  useEffect(() => {
    setError(null);
    if (!userId) {
      setNeedsConsent(false);
      return;
    }
    let alive = true;
    api.consent
      .get(PRIVACY_NOTICE_VERSION)
      .then((r) => alive && setNeedsConsent(!r.accepted))
      // If the cloud cannot be asked, ask the person rather than assume they agreed.
      .catch(() => alive && setNeedsConsent(true));
    return () => {
      alive = false;
    };
  }, [api, userId]);

  const accept = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await api.consent.accept(PRIVACY_NOTICE_VERSION);
      setNeedsConsent(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your choice. Check the network and try again.");
    } finally {
      setBusy(false);
    }
  }, [api]);

  const decline = useCallback(async () => {
    await api.session.clear();
    setNeedsConsent(false);
    window.location.hash = "#/";
  }, [api]);

  if (!needsConsent) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-title"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(8,12,20,0.92)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 11000,
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "620px",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          border: "1px solid #2a3a55",
          background: "#111d30",
          borderRadius: "10px",
          color: "#c5d5ea",
          fontFamily: "'Exo 2', sans-serif",
        }}
      >
        <div style={{ padding: "18px 20px 8px" }}>
          <h2 id="privacy-title" style={{ margin: 0, fontSize: "17px" }}>Data privacy notice</h2>
          <p style={{ margin: "6px 0 0", fontSize: "12px", color: "#8aa0c0" }}>{PRIVACY_NOTICE_INTRO}</p>
        </div>

        <div style={{ overflowY: "auto", padding: "4px 20px 12px" }}>
          {PRIVACY_NOTICE.map((section) => (
            <section key={section.heading} style={{ marginTop: "12px" }}>
              <h3 style={{ margin: 0, fontSize: "12px", letterSpacing: "0.08em", textTransform: "uppercase", color: "#7eb5f5", fontFamily: MONO }}>
                {section.heading}
              </h3>
              <ul style={{ margin: "6px 0 0", paddingLeft: "18px", fontSize: "12px", lineHeight: 1.55, color: "#b4c4dc" }}>
                {section.items.map((item) => (
                  <li key={item} style={{ marginBottom: "3px" }}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div style={{ padding: "12px 20px 18px", borderTop: "1px solid #1e2e48" }}>
          {error && <p style={{ margin: "0 0 8px", fontSize: "11px", color: "#e05c6a", fontFamily: MONO }}>{error}</p>}
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void accept()}
              style={{ border: "1px solid #3a6fff55", background: "#3a5a9a", color: "#e6eefb", borderRadius: "6px", padding: "9px 16px", cursor: "pointer", fontSize: "12px", opacity: busy ? 0.6 : 1 }}
            >
              {busy ? "Saving…" : "I understand and agree"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void decline()}
              style={{ border: "1px solid #2a3a55", background: "transparent", color: "#8fa6c4", borderRadius: "6px", padding: "9px 16px", cursor: "pointer", fontSize: "12px" }}
            >
              I do not agree (sign out)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
