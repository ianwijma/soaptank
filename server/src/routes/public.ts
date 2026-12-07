import { cors } from 'hono/cors';
import { createMiddleware } from 'hono/factory';

/**
 * What every public read has in common (docs/backend-security.md, sections 3 and 7). A public
 * read is the same for everyone, so Cloudflare may keep it for a short time:
 *
 * - **Open to any site, without a cookie.** `Access-Control-Allow-Origin: *`, never
 *   `Allow-Credentials` (decision 68). The game fetches these routes without credentials. A
 *   fixed `*` is also the only kind of answer that is safe behind a cache that ignores `Vary`.
 * - **Cacheable for `seconds`.** `Cache-Control: public, s-maxage=<n>` on a `200`. Anything else
 *   (an error, a refusal) is `no-store`: errors are never cached.
 * - **No session.** These routes never read a cookie or a login, so the answer cannot depend on
 *   who asks. The middleware drops any `Set-Cookie` a later layer might add.
 * - **Plain data.** `nosniff` and a policy that lets nothing run, as the security design asks of
 *   every answer of the API.
 */

/** UNCONFIRMED starting value: 60 seconds for lists and tank data (security design, section 7). */
export const LIST_CACHE_SECONDS = 60;

const methods = ['GET', 'HEAD', 'OPTIONS'];

/** The CORS answer of a public read: any origin, no credentials, only reading methods. */
export const openToAnySite = cors({ origin: '*', allowMethods: methods, maxAge: 86400 });

/** The headers of a public read, set once the route has answered. */
export function publicRead(seconds: number) {
  return createMiddleware(async (c, next) => {
    await next();
    c.res.headers.delete('Set-Cookie');
    c.header('Cache-Control', c.res.status === 200 ? `public, s-maxage=${seconds}` : 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  });
}
