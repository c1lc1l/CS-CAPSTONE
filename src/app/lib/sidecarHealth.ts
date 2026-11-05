/**
 * What the security-service badge may claim. "OK" used to mean only that /health answered, even when
 * both threat models had failed to load (pilot audit, issue D). The models load before the service
 * listens, so an answer without them means they failed, not that they are still starting.
 *
 * Type-only, so node can run sidecarHealth.test.mjs directly.
 */
export type SidecarHealth = {
  status?: string;
  models?: { url?: { loaded?: boolean }; behavioral?: { loaded?: boolean } };
};

export type BadgeState = "checking" | "ok" | "degraded" | "offline";
export type ServiceRowStatus = "online" | "degraded" | "offline";

/** The COMMAND tab's Security Service row, from the same rule as the badge. */
export function serviceRowStatus(reachable: boolean, health: SidecarHealth | null): ServiceRowStatus {
  const state = badgeState(reachable, health);
  return state === "ok" ? "online" : state === "degraded" ? "degraded" : "offline";
}

export function badgeState(reachable: boolean | null, health: SidecarHealth | null): BadgeState {
  if (reachable === null) return "checking";
  if (!reachable || !health || health.status !== "ok") return "offline";
  return health.models?.url?.loaded === true && health.models?.behavioral?.loaded === true ? "ok" : "degraded";
}
