import { reportError } from './monitoring';

/**
 * Asking the cache in front of the API to forget addresses (docs/backend-security.md, section 7,
 * "Purge on removal and deletion"). The program only knows this interface; the real one, which
 * calls Cloudflare's purge API with a token that has "Cache Purge" on the one zone, is
 * `cloudflare-purge.ts` (the token is a secret that is set up in person, docs/deployment.md). Without
 * it the default does nothing, so a removal works the same with or without it: the answers of
 * removed tanks are also gone from the API itself, and the short cache time (60 seconds) is the
 * fallback.
 */
export interface CachePurge {
  /** Paths of the API (`/tanks/<id>`), not full addresses: the real purge adds the API's origin. */
  purge(paths: readonly string[]): Promise<void>;
  /**
   * Told when a purge did not go through (it threw, or took too long), so that it can be tried
   * again later: `recordingPurge` (`jobs/purge-retry.ts`) writes it to the data file for the
   * `purge-retry` job. Left out: nothing is kept. Called once per failed purge, never for a retry's
   * own failure (the job keeps its own count).
   */
  failed?(paths: readonly string[]): void;
}

/** The default: nothing is purged. */
export const noCachePurge: CachePurge = { purge: async () => {} };

/** How a purge went: through, or the error it ended with. */
export type PurgeOutcome = { ok: true } | { ok: false; error: unknown };

/**
 * One purge call, given up on after `timeoutMs`. Never throws, writes nothing to the log: the
 * callers say what a failure means (`purgeQuietly`, `retryFailedPurges`).
 */
export async function attemptPurge(
  cache: CachePurge,
  paths: readonly string[],
  timeoutMs = PURGE_TIMEOUT_MS,
): Promise<PurgeOutcome> {
  if (paths.length === 0) return { ok: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // A slow cache must not hold the moderator's answer: give up after a few seconds.
    await Promise.race([
      cache.purge(paths),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('cache purge timed out')), timeoutMs);
      }),
    ]);
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Purges and never throws: the change that asked for it is already made. A failed purge is written
 * to the error log and handed to the error-report hook (`monitoring.ts`), and, when the cache can
 * keep it (`failed`), recorded for the `purge-retry` job, which tries it again with a growing wait
 * (`jobs/purge-retry.ts`). The short cache time is the fallback while it is not through. Returns whether
 * the purge went through.
 */
export async function purgeQuietly(
  cache: CachePurge,
  paths: readonly string[],
  timeoutMs = PURGE_TIMEOUT_MS,
): Promise<boolean> {
  const outcome = await attemptPurge(cache, paths, timeoutMs);
  if (outcome.ok) return true;
  reportError('cache_purge_failed', outcome.error, { paths: paths.length });
  try {
    cache.failed?.(paths);
  } catch (error) {
    // The retry could not be kept: say so, once, and go on. The answer must not fail for it.
    reportError('cache_purge_not_recorded', error, { paths: paths.length });
  }
  return false;
}

/** How long a purge may take before it is given up on. UNCONFIRMED starting value. */
export const PURGE_TIMEOUT_MS = 5000;
