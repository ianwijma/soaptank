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
}

/** The default: nothing is purged. */
export const noCachePurge: CachePurge = { purge: async () => {} };

/**
 * Purges and never throws: the change that asked for it is already made, and a failed purge is
 * written to the error log and handed to the error-report hook (`monitoring.ts`). A job that
 * retries it does not exist; the short cache time is the fallback. Returns whether the purge went
 * through.
 */
export async function purgeQuietly(
  cache: CachePurge,
  paths: readonly string[],
  timeoutMs = PURGE_TIMEOUT_MS,
): Promise<boolean> {
  if (paths.length === 0) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // A slow cache must not hold the moderator's answer: give up after a few seconds.
    await Promise.race([
      cache.purge(paths),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('cache purge timed out')), timeoutMs);
      }),
    ]);
    return true;
  } catch (error) {
    reportError('cache_purge_failed', error, { paths: paths.length });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** How long a purge may take before it is given up on. UNCONFIRMED starting value. */
export const PURGE_TIMEOUT_MS = 5000;
