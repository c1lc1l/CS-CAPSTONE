import { useEffect, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import type { ElectronSettings } from "../../types/electron";

const MONO = "'Share Tech Mono', monospace";

/**
 * Read-only view of this PC's startup settings. They are set per PC by an administrator in STATIONS and
 * applied at the next station sync; the main process ignores changes sent from here (settings:set), so
 * the old checkboxes here changed nothing while toasting success (pilot audit, issue A).
 */
export function StationSettings() {
  const api = useElectron();
  const [settings, setSettings] = useState<ElectronSettings | null>(null);

  useEffect(() => {
    void api.settings.get().then(setSettings).catch(() => setSettings(null));
  }, [api]);

  const row = (key: "autoStart" | "kioskMode", label: string, hint: string) => (
    <label className="flex items-start gap-2">
      <input type="checkbox" checked={!!settings?.[key]} disabled readOnly className="mt-0.5 accent-[#3a6fff]" />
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
        <p className="text-[#4a6fa5]" style={{ fontSize: "9px", fontFamily: MONO }}>
          Set per PC by an administrator in STATIONS; a change reaches this PC within about 2 minutes.
        </p>
      </div>
    </div>
  );
}
