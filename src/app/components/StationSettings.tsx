import { useEffect, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import { useNotificationContext } from "../providers/NotificationProvider";
import type { ElectronSettings } from "../../types/electron";

const MONO = "'Share Tech Mono', monospace";

/**
 * Per-machine startup settings for a lab PC, changed by staff while signed in
 * on that PC. Students cannot change these (the main process ignores them).
 */
export function StationSettings() {
  const api = useElectron();
  const { pushToast } = useNotificationContext();
  const [settings, setSettings] = useState<ElectronSettings | null>(null);
  /** True when IT manages this PC from the STATIONS tab; the cloud then overrides local changes. */
  const [managed, setManaged] = useState(false);

  useEffect(() => {
    void api.settings.get().then(setSettings).catch(() => setSettings(null));
    void api.labStation.get().then((st) => setManaged(st.managed === true)).catch(() => setManaged(false));
  }, [api]);

  const toggle = async (key: "autoStart" | "kioskMode", value: boolean) => {
    try {
      setSettings(await api.settings.set({ [key]: value }));
      pushToast(
        key === "autoStart"
          ? value
            ? "Runa will start when Windows signs in on this PC."
            : "Runa will no longer start automatically on this PC."
          : value
            ? "Kiosk mode on for this PC."
            : "Kiosk mode off for this PC.",
        "info",
      );
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not change the setting.", "error");
    }
  };

  const row = (key: "autoStart" | "kioskMode", label: string, hint: string) => (
    <label className="flex items-start gap-2 cursor-pointer">
      <input
        type="checkbox"
        checked={!!settings?.[key]}
        disabled={!settings || managed}
        onChange={(e) => void toggle(key, e.target.checked)}
        className="mt-0.5 accent-[#3a6fff]"
      />
      <span>
        <span className="block text-[#c5d5ea]" style={{ fontSize: "11px", fontFamily: MONO }}>{label}</span>
        <span className="block text-[#4a6080]" style={{ fontSize: "9px", fontFamily: MONO }}>{hint}</span>
      </span>
    </label>
  );

  return (
    <div>
      <span className="block text-[#4a6080] tracking-widest uppercase mb-3" style={{ fontSize: "8px", fontFamily: MONO }}>
        This PC
      </span>
      <div className="space-y-3">
        {row("autoStart", "Start with Windows", "Launch Runa at sign-in on this lab PC.")}
        {row("kioskMode", "Kiosk mode", "Full-screen; students cannot edit launchers.")}
        {managed && (
          <p className="text-[#4a6fa5]" style={{ fontSize: "9px", fontFamily: MONO }}>
            This PC is managed from the STATIONS tab. Change these there; a change made here would be undone within a minute.
          </p>
        )}
      </div>
    </div>
  );
}
