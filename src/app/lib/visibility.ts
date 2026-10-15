/**
 * Dashboards poll the cloud every few seconds. While their window is minimized or hidden nobody is
 * looking, so those polls are skipped: on a Lambda account with few concurrent executions, every call
 * a hidden dashboard does not make is one a student PC can.
 */
export function isPageHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}
