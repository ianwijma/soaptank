import { createMiddleware } from 'hono/factory';
import type { AuthConfig } from '../config';

/**
 * What every route behind a login has in common (docs/backend-security.md, sections 3 and 7). The
 * public reads (`./public.ts`) are the opposite: open to any site, no cookie, cacheable.
 *
 * The private addresses are the three prefixes of the cache rule's "never cached" column. Every
 * answer there:
 * - is `Cache-Control: private, no-store`, with `nosniff` and a policy that lets nothing run;
 * - is readable cross-origin by the game's origin alone (`Access-Control-Allow-Origin` is that one
 *   origin, exactly, with `Allow-Credentials`; never `*`, never the caller's `Origin` repeated back
 *   unless it equals the configured one, never a pattern), and carries `Vary: Origin`;
 * - for a request that changes something (`POST`, `PUT`, `PATCH`, `DELETE`) passes the two checks
 *   that stop forged requests from a sibling `*.wijma.cloud` host or a preview: the `Origin` header
 *   equals the game's origin (a missing one is refused) and the body is `application/json`, which
 *   makes a browser ask first (a preflight) that the rule above refuses to every other origin. A
 *   `GET` never changes anything.
 *
 * Without a login configured (`auth` null) these addresses answer 503.
 */
export const PRIVATE_PREFIXES = ['/auth', '/me', '/moderation'] as const;

const CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** What the game uses from a page of its own: the methods and the one header of a JSON body. */
const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE';
const ALLOWED_HEADERS = 'Content-Type';
/** How long a browser may keep a preflight answer, in seconds. UNCONFIRMED starting value. */
const PREFLIGHT_SECONDS = 600;

export function privateGuard(auth: AuthConfig | null) {
  return createMiddleware(async (c, next) => {
    // Set before anything else: a refusal made below carries them too.
    c.header('Cache-Control', 'private, no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    c.header('Vary', 'Origin');

    if (!auth) return c.json({ error: 'login_unavailable' }, 503);

    const origin = c.req.header('Origin');
    const fromGame = origin === auth.gameOrigin;
    if (fromGame) {
      c.header('Access-Control-Allow-Origin', auth.gameOrigin);
      c.header('Access-Control-Allow-Credentials', 'true');
    }

    if (c.req.method === 'OPTIONS') {
      // A preflight from anybody else gets no CORS headers at all, so the browser refuses the call.
      if (!fromGame) return c.json({ error: 'origin_not_allowed' }, 403);
      c.header('Access-Control-Allow-Methods', ALLOWED_METHODS);
      c.header('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      c.header('Access-Control-Max-Age', String(PREFLIGHT_SECONDS));
      return c.body(null, 204);
    }

    if (CHANGING_METHODS.has(c.req.method)) {
      if (!fromGame) return c.json({ error: 'origin_not_allowed' }, 403);
      const type = (c.req.header('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (type !== 'application/json') return c.json({ error: 'json_only' }, 415);
    }
    await next();
    // Whatever the route said, a private answer is never kept by a cache.
    c.res.headers.set('Cache-Control', 'private, no-store');
  });
}
