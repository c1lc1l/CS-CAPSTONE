import { useEffect, useRef, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import { isPageHidden } from "../lib/visibility";

export type ThreatBand = "benign" | "suspicious" | "malicious";

export interface TopFeature {
  feature: string;
  importance: number;
  /** Never populated for faculty: feature values could reveal what a student browsed or plugged in. */
  value: unknown;
}

/** Behavioural model output for one live session. */
export interface SessionRisk {
  probability: number;
  band: ThreatBand;
  topFeatures: TopFeature[];
}

export interface LivePresence {
  /** Student ids with a recent heartbeat. */
  liveIds: string[];
  /** Last heartbeat per student (epoch ms). */
  lastSeen: Record<string, number>;
  /** Behavioural anomaly band per live student; absent when unscored. */
  risk: Record<string, SessionRisk>;
  updatedAt: number | null;
}

const EMPTY: LivePresence = { liveIds: [], lastSeen: {}, risk: {}, updatedAt: null };

/**
 * Live presence and behavioural risk for a set of rostered students, refreshed
 * every 15 s.
 *
 * The main process fetches and scores the underlying audit rows and returns only
 * the band, probability and feature names, so the faculty renderer never holds
 * raw activity (URLs, USB devices). Students outside `ids` are never queried.
 */
export function useLivePresence(ids: string[]): LivePresence {
  const api = useElectron();
  const [state, setState] = useState<LivePresence>(EMPTY);
  const key = ids.map((e) => e.toLowerCase()).sort().join("|");
  const idsRef = useRef<string[]>(ids);
  idsRef.current = ids;

  useEffect(() => {
    if (!key) {
      setState(EMPTY);
      return;
    }
    let alive = true;
    const sync = async () => {
      try {
        const rows = await api.roster.risk(idsRef.current);
        if (!alive) return;
        const lastSeen: Record<string, number> = {};
        const risk: Record<string, SessionRisk> = {};
        const liveIds: string[] = [];
        for (const r of rows) {
          lastSeen[r.userId] = r.lastSeenAt;
          if (r.live) liveIds.push(r.userId);
          if (r.live && r.risk) {
            risk[r.userId] = {
              probability: r.risk.probability,
              band: r.risk.band,
              topFeatures: r.risk.topFeatures.map((f) => ({ ...f, value: null })),
            };
          }
        }
        setState({ liveIds, lastSeen, risk, updatedAt: Date.now() });
      } catch {
        if (alive) setState(EMPTY);
      }
    };
    void sync();
    const t = setInterval(() => { if (!isPageHidden()) void sync(); }, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [api, key]);

  return state;
}
