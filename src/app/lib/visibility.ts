/**
 * Dashboards poll the cloud every few seconds. While their window is minimized or hidden nobody is
 * looking, so those polls are skipped: on a Lambda account with few concurrent executions, every call
 * a hidden dashboard does not make is one a student PC can.
 */
export function isPageHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

/**
 * Repeats `fn` while the page is visible. The next run is scheduled only after the last one finished, so
 * a slow cloud never gets overlapping requests, and each wait varies by 10% so PCs and panels that
 * started together drift apart instead of asking at the same moment. Returns the function that stops it.
 */
export function pollWhileVisible(fn: () => unknown, everyMs: number, random: () => number = Math.random): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    timer = setTimeout(run, everyMs * (0.9 + 0.2 * random()));
  };
  const run = async () => {
    if (stopped) return;
    if (!isPageHidden()) {
      try {
        await fn();
      } catch {
        /* the panel shows its own error; polling carries on */
      }
    }
    if (!stopped) wait();
  };
  wait();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
