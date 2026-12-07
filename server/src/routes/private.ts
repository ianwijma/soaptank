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
export const PRIVATE_PREFIXES = ['/auth', '/me', '/moderation', '/uses'] as const;

/** Only these never change anything: every other method, known or not, passes the checks. */
const READING_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** What the game uses from a page of its own: the methods and the one header of a JSON body. */
const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE';
const ALLOWED_HEADERS = 'Content-Type';
/** How long a browser may keep a preflight answer, in seconds. UNCONFIRMED starting value. */
const PREFLIGHT_SECONDS = 600;

export function privateGuard(auth: AuthConfig | null) {
  return createMiddleware(async (c, next) => {
    const fromGame = auth !== null && c.req.header('Origin') === auth.gameOrigin;
    const headers: [string, string][] = [
      ['Cache-Control', 'private, no-store'],
      ['X-Content-Type-Options', 'nosniff'],
      ['Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'"],
      ['Vary', 'Origin'],
    ];
    if (fromGame) {
      headers.push(['Access-Control-Allow-Origin', auth.gameOrigin]);
      headers.push(['Access-Control-Allow-Credentials', 'true']);
    }
    // Set before anything else, so a refusal made below carries them; set again once the route has
    // answered, so they hold even for an answer a route built by hand (`new Response`, a redirect)
    // and over anything the route said itself.
    for (const [name, value] of headers) c.header(name, value);

    if (!auth) return c.json({ error: 'login_unavailable' }, 503);

    if (c.req.method === 'OPTIONS') {
      // A preflight from anybody else gets no CORS headers at all, so the browser refuses the call.
      if (!fromGame) return c.json({ error: 'origin_not_allowed' }, 403);
      c.header('Access-Control-Allow-Methods', ALLOWED_METHODS);
      c.header('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      c.header('Access-Control-Max-Age', String(PREFLIGHT_SECONDS));
      return c.body(null, 204);
    }

    if (!READING_METHODS.has(c.req.method)) {
      if (!fromGame) return c.json({ error: 'origin_not_allowed' }, 403);
      const type = (c.req.header('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (type !== 'application/json') return c.json({ error: 'json_only' }, 415);
    }
    await next();
    for (const [name, value] of headers) c.res.headers.set(name, value);
  });
}
