import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import { useRouteError } from "react-router";

const MONO = "'Share Tech Mono', monospace";

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error).slice(0, 300);
  } catch {
    return "Unknown error";
  }
}

/** Records the failure in the audit trail so IT can see it happened (best-effort). */
function report(error: unknown, where: string): void {
  try {
    void window.electronAPI?.audit.log({
      eventType: "renderer_error",
      detail: JSON.stringify({ where, message: describe(error).slice(0, 300) }),
      actorUserId: "system",
      actorRole: "system",
      riskTier: "medium",
    });
  } catch {
    /* reporting must never throw */
  }
}

function Recovery({ message }: { message: string }) {
  const signOut = async () => {
    try {
      await window.electronAPI?.session.clear();
    } finally {
      window.location.hash = "#/";
      window.location.reload();
    }
  };
  return (
    <div
      role="alert"
      style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0d1320", padding: 24 }}
    >
      <div style={{ maxWidth: 460, border: "1px solid #2a3a55", borderRadius: 8, background: "#111d30", padding: 24, color: "#c5d5ea" }}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Something went wrong on this screen</h2>
        <p style={{ margin: "8px 0 0", fontSize: 12, color: "#8aa0c0" }}>
          Runa is still running and protecting this PC. Reload the screen, or sign out and back in. If it keeps happening, tell lab staff.
        </p>
        <p style={{ margin: "12px 0 0", fontSize: 10, color: "#4a6080", fontFamily: MONO, wordBreak: "break-word" }}>{message}</p>
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ border: "1px solid #3a6fff55", background: "#3a5a9a", color: "#e6eefb", borderRadius: 6, padding: "8px 14px", cursor: "pointer", fontSize: 12 }}
          >
            Reload
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            style={{ border: "1px solid #2a3a55", background: "transparent", color: "#8fa6c4", borderRadius: 6, padding: "8px 14px", cursor: "pointer", fontSize: 12 }}
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shown by the router instead of its developer error page when a screen fails to render. */
export function RouteErrorScreen() {
  const error = useRouteError();
  useEffect(() => report(error, "route"), [error]);
  return <Recovery message={describe(error)} />;
}

/** Catches errors in parts of the window outside the router (title bar, privacy notice). */
export class AppErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  componentDidCatch(error: unknown, _info: ErrorInfo) {
    report(error, "app");
  }

  render() {
    if (this.state.error) return this.props.fallback ?? <Recovery message={describe(this.state.error)} />;
    return this.props.children;
  }
}
