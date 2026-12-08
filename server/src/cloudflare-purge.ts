import type { CachePurge } from './purge';

/**
 * The real cache purge: Cloudflare's "purge cache by URL" call (decisions 9b and 72). It sends the
 * full address of every path (`<api origin><path>`) to
 * `POST /client/v4/zones/<zone>/purge_cache` with a token that has "Cache Purge" on that one zone
 * and nothing else. Nothing here runs unless `SOAPTANK_CLOUDFLARE_ZONE_ID` and
 * `SOAPTANK_CLOUDFLARE_PURGE_TOKEN` are set (`config.ts`); the token is a secret and is never
 * logged or put in an error.
 *
 * Purging by address forgets exactly the addresses given. A list with a query string
 * (`/tanks?tier=3`) is a different address in the cache and cannot be listed from here: lists are
 * left to their short cache time (60 seconds), which is the fallback the design already counts on.
 */

/** Cloudflare accepts at most this many addresses in one purge call (the free plan's limit). */
export const PURGE_BATCH_SIZE = 30;

export const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';

export interface CloudflarePurgeOptions {
  zoneId: string;
  /** The API token with "Cache Purge" on the zone. A secret. */
  token: string;
  /** The API's own origin, without a slash at the end (`https://api-soaptank.wijma.cloud`). */
  origin: string;
  /** Replaceable for a test: nothing in the tests reaches the real service. */
  fetch?: typeof fetch;
}

export function cloudflarePurge(options: CloudflarePurgeOptions): CachePurge {
  const send = options.fetch ?? fetch;
  const url = `${CLOUDFLARE_API}/zones/${options.zoneId}/purge_cache`;
  async function purgeBatch(files: string[]): Promise<void> {
    const response = await send(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ files }),
    });
    // Only the status and Cloudflare's own error codes go into the message.
    let body: { success?: boolean; errors?: { code?: number }[] } = {};
    try {
      body = (await response.json()) as typeof body;
    } catch {
      // An answer that is not JSON counts as a failure through the status below.
    }
    if (!response.ok || body.success !== true) {
      const codes = (body.errors ?? []).map((e) => e.code).filter((c) => c !== undefined);
      throw new Error(
        `Cloudflare refused the purge (${response.status}${codes.length ? `, error ${codes.join(', ')}` : ''})`,
      );
    }
  }
  return {
    async purge(paths) {
      const files = [...new Set(paths)].map((path) => `${options.origin}${path}`);
      // A call that fails does not stop the ones after it: each holds other addresses, and the ones
      // that can be forgotten should be. The first failure is thrown at the end, with a count.
      let first: unknown;
      let failures = 0;
      for (let at = 0; at < files.length; at += PURGE_BATCH_SIZE) {
        try {
          await purgeBatch(files.slice(at, at + PURGE_BATCH_SIZE));
        } catch (error) {
          if (failures === 0) first = error;
          failures += 1;
        }
      }
      if (failures === 1) throw first;
      if (failures > 1)
        throw new Error(
          `${(first as Error).message} (${failures} of ${Math.ceil(files.length / PURGE_BATCH_SIZE)} calls failed)`,
        );
    },
  };
}
