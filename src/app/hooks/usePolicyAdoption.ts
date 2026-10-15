import { useCallback, useEffect, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import type { ElectronPolicyAdoption } from "../../types/electron";
import type { BehaviorId, PcuPolicyStatus } from "../constants/policyMapping";
import { isPageHidden } from "../lib/visibility";

export interface PolicyAdoptionState {
  byBehavior: Partial<Record<BehaviorId, ElectronPolicyAdoption>>;
  /** The institution's recorded status for a behavior; proposed baseline until an admin records adoption. */
  statusOf: (id: BehaviorId) => PcuPolicyStatus;
  refresh: () => Promise<void>;
}

/** The institution's recorded adoption of each behavior policy, refreshed every minute. */
export function usePolicyAdoption(): PolicyAdoptionState {
  const api = useElectron();
  const [rows, setRows] = useState<ElectronPolicyAdoption[]>([]);

  const refresh = useCallback(async () => {
    try {
      setRows(await api.policy.adoptionList());
    } catch {
      /* before the migration or while offline every policy simply reads as a proposed baseline */
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => { if (!isPageHidden()) void refresh(); }, 60_000);
    return () => clearInterval(t);
  }, [refresh]);

  const byBehavior: PolicyAdoptionState["byBehavior"] = {};
  for (const r of rows) byBehavior[r.behaviorId as BehaviorId] = r;

  return {
    byBehavior,
    statusOf: (id) => (byBehavior[id]?.status === "confirmed" ? "confirmed" : "proposed-baseline"),
    refresh,
  };
}
