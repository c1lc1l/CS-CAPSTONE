import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { useElectron } from "../ipc/useElectron";

import type { ElectronRole } from "../../types/electron";

const PROTECTED_PREFIXES = ["/dashboard", "/student-dashboard", "/professor-dashboard"];

const ROLE_HOME: Record<ElectronRole, string> = {
  admin: "/dashboard",
  professor: "/professor-dashboard",
  student: "/student-dashboard",
};

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

export function Root() {
  const navigate = useNavigate();
  const location = useLocation();
  const api = useElectron();
  const [ready, setReady] = useState(false);
  /** Seconds until an idle student is signed out, while the warning is showing. */
  const [idleLeft, setIdleLeft] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const session = await api.session.get();
      if (cancelled) return;

      const path = location.pathname;

      if (isProtectedPath(path)) {
        if (!session) {
          navigate("/", { replace: true });
          setReady(true);
          return;
        }
        if (session.expiresAt <= Date.now()) {
          await api.session.clear();
          navigate("/", { replace: true, state: { reason: "expired" } });
          setReady(true);
          return;
        }
        const home = ROLE_HOME[session.role];
        if (path !== home && !path.startsWith(`${home}/`)) {
          navigate(home, { replace: true });
          setReady(true);
          return;
        }
        setReady(true);
        return;
      }

      if (path === "/") {
        if (session && session.expiresAt > Date.now()) {
          navigate(ROLE_HOME[session.role], { replace: true });
        }
      }
      setReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [api, location.pathname, navigate]);

  useEffect(() => {
    const handler = (...args: unknown[]) => {
      const route = args[0];
      if (typeof route === "string") navigate(route);
    };
    api.on("navigate", handler);
    return () => api.off("navigate", handler);
  }, [api, navigate]);

  // The main process ended the session (idle, expired, or the cloud stopped accepting it).
  // It has already cleared it; the window only needs to go back to sign-in and say why.
  useEffect(() => {
    const handler = (...args: unknown[]) => {
      const info = args[0] as { reason?: string } | undefined;
      setIdleLeft(null);
      navigate("/", { replace: true, state: { reason: info?.reason } });
    };
    api.on("session:force-logout", handler);
    return () => api.off("session:force-logout", handler);
  }, [api, navigate]);

  useEffect(() => {
    const handler = (...args: unknown[]) => {
      const info = args[0] as { secondsLeft?: number } | undefined;
      if (typeof info?.secondsLeft === "number") setIdleLeft(Math.ceil(info.secondsLeft));
    };
    api.on("session:idle-warning", handler);
    return () => api.off("session:idle-warning", handler);
  }, [api]);

  // Any movement counts as activity: the warning clears and the main process sees the PC is no longer idle.
  useEffect(() => {
    if (idleLeft === null) return;
    const clear = () => setIdleLeft(null);
    window.addEventListener("mousemove", clear, { once: true });
    window.addEventListener("keydown", clear, { once: true });
    return () => {
      window.removeEventListener("mousemove", clear);
      window.removeEventListener("keydown", clear);
    };
  }, [idleLeft]);

  if (!ready) {
    return (
      <div className="h-full w-full min-h-0" style={{ background: "#0d1320" }} />
    );
  }

  return (
    <div className="h-full min-h-0 flex flex-col">
      {idleLeft !== null && (
        <div
          role="alert"
          className="shrink-0 px-5 py-2 text-center"
          style={{ background: "#3a2a10", borderBottom: "1px solid #e8a83a66", color: "#f2c97d", fontSize: "12px", fontFamily: "'Share Tech Mono', monospace" }}
        >
          You will be signed out in about {Math.max(1, Math.round(idleLeft / 60))} minute
          {Math.round(idleLeft / 60) === 1 ? "" : "s"} because this PC is idle. Move the mouse to stay signed in.
        </div>
      )}
      <Outlet />
    </div>
  );
}
