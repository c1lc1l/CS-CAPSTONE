/**
 * Reads audit history further back than one request allows. The cloud returns at most 1,000 rows per
 * call, newest first; heartbeats alone are about 12 rows per student per hour, so a lab day or a large
 * class goes past that quickly. This walks back in time, one page per call, until it reaches `since`.
 *
 * Pages overlap by one timestamp (the cursor is inclusive) so rows sharing the boundary time are not
 * skipped; duplicates are removed by id. Pure, so it is tested without Electron.
 */

export interface PageableRow {
  id: number | string;
  createdAt: number;
}

export interface PagingOptions {
  /** Oldest time wanted, epoch ms. */
  since: number;
  pageSize: number;
  /** Safety stop. */
  maxPages: number;
}

export async function pageBackInTime<T extends PageableRow>(
  fetchPage: (beforeMs: number | null) => Promise<T[]>,
  opts: PagingOptions,
): Promise<{ rows: T[]; complete: boolean }> {
  const seen = new Map<string, T>();
  let before: number | null = null;
  for (let page = 0; page < opts.maxPages; page++) {
    const rows = await fetchPage(before);
    let added = 0;
    let oldest = Infinity;
    for (const r of rows) {
      oldest = Math.min(oldest, r.createdAt);
      const key = String(r.id);
      if (r.createdAt >= opts.since && !seen.has(key)) {
        seen.set(key, r);
        added += 1;
      }
    }
    // Done: the last page was short, we reached `since`, or a whole page added nothing new
    // (more than a page of rows share one timestamp, which cannot be paged past).
    if (rows.length < opts.pageSize || oldest < opts.since || added === 0) {
      return { rows: [...seen.values()].sort((a, b) => b.createdAt - a.createdAt), complete: true };
    }
    // One millisecond past the oldest row: the database keeps microseconds, the app milliseconds,
    // so a row a fraction of a millisecond after `oldest` must not fall outside the next page.
    before = oldest + 1;
  }
  return { rows: [...seen.values()].sort((a, b) => b.createdAt - a.createdAt), complete: false };
}
