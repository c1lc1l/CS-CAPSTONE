/**
 * Keeps one PC from spending the account's few concurrent Lambda executions on repeated reads. All cloud
 * traffic passes through cloudCall, so doing this here covers every dashboard, poll and queue at once.
 *
 *  - identical reads in flight share one request, and an answer is reused for a few seconds;
 *  - at most a few reads run at once, the rest wait their turn, so a dashboard refresh is not one burst;
 *  - after the cloud runs out of capacity, reads stop for a growing, jittered time instead of retrying
 *    in step with every other PC. Writes and sign-ins are never held back by this.
 *
 * Pure apart from timers, so it is tested without Electron.
 */

/** Operations that change nothing a person would notice if answered a moment late. */
export const READ_OPS: ReadonlySet<string> = new Set([
  "list",
  "attendance_list",
  "class_list",
  "roster_list",
  "audit_for_users",
  "list_blocked_domains",
  "get_exam_mode",
  "station_get",
  "station_list",
  "policy_adoption_list",
  "account_list",
  "access_code_list",
  "schema_status",
  "attendance_override_list",
  "consent_get",
]);

export const MAX_CONCURRENT_READS = 3;
export const READ_CACHE_MS = 3_000;
export const BUSY_BASE_MS = 15_000;
export const BUSY_MAX_MS = 120_000;

/** How long reads stay off after the nth busy answer in a row (1-based), with up to a quarter of jitter. */
export function busyDelayMs(streak: number, random: () => number = Math.random): number {
  const base = Math.min(BUSY_MAX_MS, BUSY_BASE_MS * 2 ** (Math.max(1, streak) - 1));
  return Math.round(base * (1 + 0.25 * random()));
}

export function createCloudScheduler(now: () => number = Date.now, random: () => number = Math.random) {
  const inFlight = new Map<string, Promise<unknown>>();
  const fresh = new Map<string, { at: number; value: unknown }>();
  const waiting: Array<() => void> = [];
  let running = 0;
  let generation = 0;
  let busyUntil = 0;
  let streak = 0;

  const release = () => {
    running -= 1;
    waiting.shift()?.();
  };
  const slot = () =>
    running < MAX_CONCURRENT_READS
      ? ((running += 1), Promise.resolve())
      : new Promise<void>((resolve) => waiting.push(() => ((running += 1), resolve())));

  return {
    coolingDown: () => now() < busyUntil,

    /** The cloud answered 429 after its retries. */
    throttled(): void {
      streak += 1;
      busyUntil = now() + busyDelayMs(streak, random);
    },

    /** The cloud answered anything else, so it has capacity again. */
    answered(): void {
      streak = 0;
      busyUntil = 0;
    },

    /** Something changed, so a remembered answer may be out of date. */
    wrote(): void {
      generation += 1;
      fresh.clear();
    },

    read<T>(key: string, send: () => Promise<T>): Promise<T> {
      const known = fresh.get(key);
      if (known && now() - known.at < READ_CACHE_MS) return Promise.resolve(known.value as T);
      const sharing = inFlight.get(key);
      if (sharing) return sharing as Promise<T>;
      const started = generation;
      const job = slot().then(async () => {
        try {
          const value = await send();
          // A write during this read may not be in the answer, so it is not remembered.
          if (started === generation) fresh.set(key, { at: now(), value });
          return value;
        } finally {
          release();
          inFlight.delete(key);
        }
      });
      inFlight.set(key, job);
      return job;
    },
  };
}
