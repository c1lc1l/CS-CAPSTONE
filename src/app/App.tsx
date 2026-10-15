/**
 * App.tsx  (updated for Electron)
 *
 * Wraps the entire app in a flex-column layout:
 *   ┌──────────────────────┐
 *   │  TitleBar (36px)     │  ← custom window chrome
 *   ├──────────────────────┤
 *   │  Router outlet       │  ← all existing pages unchanged
 *   └──────────────────────┘
 *
 * Also sends the presence heartbeat and shows the per-person privacy notice.
 */
import { RouterProvider } from "react-router";
import { Toaster } from "sonner";
import { useEffect } from "react";
import { router } from "./routes";
import { TitleBar } from "./components/TitleBar";
import { ConsentGate } from "./components/ConsentGate";
import { AppErrorBoundary } from "./components/ErrorScreens";
import { NotificationProvider } from "./providers/NotificationProvider";
import { PRESENCE_HEARTBEAT_INTERVAL_MS } from "./constants/presence";

/** How often to check whether someone new has signed in, so their first heartbeat is not delayed. */
const SESSION_WATCH_MS = 10_000;

export default function App() {
  useEffect(() => {
    let cancelled = false;
    let lastSentAt = 0;
    let lastUser: string | null = null;

    const sendHeartbeat = async (reason: "interval" | "visibility_change" | "sign_in") => {
      if (typeof window === "undefined" || !window.electronAPI) return;
      const now = Date.now();
      const visible = typeof document !== "undefined" ? document.visibilityState === "visible" : true;
      const minIntervalMs = visible ? PRESENCE_HEARTBEAT_INTERVAL_MS : PRESENCE_HEARTBEAT_INTERVAL_MS * 2;
      if (reason === "interval" && now - lastSentAt < minIntervalMs) return;
      try {
        const session = await window.electronAPI.session.get();
        if (!session) {
          lastUser = null;
          return;
        }
        // Seconds since the last keyboard or mouse input anywhere in Windows, so an idle PC can be told
        // apart from a student busy in another program. Best-effort: a failure just reports 0.
        const idleSec = await window.electronAPI.power.idleSeconds().catch(() => 0);
        await window.electronAPI.audit.log({
          eventType: "presence_heartbeat",
          detail: JSON.stringify({
            platform: "desktop",
            visible,
            reason,
            idleSec: Math.round(idleSec),
          }),
          actorUserId: session.userId,
          actorRole: session.role,
          riskTier: "low",
        });
        lastUser = session.userId;
        lastSentAt = now;
      } catch {
        // Heartbeat is best-effort.
      }
    };

    const onVisibilityChange = () => {
      if (!cancelled) void sendHeartbeat("visibility_change");
    };

    // The regular beat, plus an immediate one the moment a different person signs in.
    const timer = window.setInterval(() => {
      if (!cancelled) void sendHeartbeat("interval");
    }, PRESENCE_HEARTBEAT_INTERVAL_MS);
    const watcher = window.setInterval(async () => {
      if (cancelled || !window.electronAPI) return;
      const s = await window.electronAPI.session.get().catch(() => null);
      if (s && s.userId !== lastUser) void sendHeartbeat("sign_in");
      if (!s) lastUser = null;
    }, SESSION_WATCH_MS);

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    return () => {
      cancelled = true;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      window.clearInterval(timer);
      window.clearInterval(watcher);
    };
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <AppErrorBoundary fallback={null}>
        <TitleBar />
      </AppErrorBoundary>
      <div style={{ flex: 1, overflow: "hidden" }}>
        <NotificationProvider>
          <RouterProvider router={router} />
        </NotificationProvider>
      </div>
      <Toaster richColors position="bottom-right" theme="dark" closeButton />
      <AppErrorBoundary fallback={null}>
        <ConsentGate />
      </AppErrorBoundary>
    </div>
  );
}
