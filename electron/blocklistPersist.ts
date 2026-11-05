/**
 * An approved block is done only once the cloud holds the domain: student PCs read the blocklist from
 * the cloud, so a domain saved on the admin PC alone is never enforced anywhere. The earlier code fired
 * the write without waiting and reported success either way (pilot audit, issue B).
 *
 * Pure, so it is tested without Electron (blocklistPersist.test.mjs).
 */
export type CloudWriteAnswer = { ok?: boolean; error?: string } | null | undefined;

export type PersistResult = { ok: true } | { ok: false; error: string };

export async function persistBlockedDomain(
  domain: string,
  write: (domain: string) => Promise<CloudWriteAnswer>,
): Promise<PersistResult> {
  try {
    const res = await write(domain);
    // The policy Lambda answers some refusals (invalid_domain, not_authorized) with ok:false.
    if (res && res.ok === false) return { ok: false, error: res.error || "refused" };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
