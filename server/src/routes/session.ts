import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { Connection } from '../db';
import { SESSION_LIFETIME_MS, useSession, type SessionContext } from '../sessions';

/**
 * The session cookie (docs/backend-security.md, section 2). One cookie, set by the API host and
 * bound to it alone: `__Host-soaptank_session` (the `__Host-` prefix makes a browser refuse it
 * unless it is `Secure`, has `Path=/` and no `Domain`, so no sibling `*.wijma.cloud` host can set
 * or overwrite it), `HttpOnly`, `Secure`, `SameSite=Lax` (not `Strict`: the login ends a redirect
 * chain that began on discord.com, and forged requests are stopped by the checks of
 * `routes/private.ts`, not by `SameSite`).
 */
export const SESSION_COOKIE = 'soaptank_session';
export const SESSION_COOKIE_FULL_NAME = `__Host-${SESSION_COOKIE}`;

/** What a route behind a login can read from its context. */
export interface SessionVariables {
  /** The session of the request, or null when there is none (or it ran out). */
  session: SessionContext | null;
}
export type SessionEnv = { Variables: SessionVariables };

export function setSessionCookie(c: Context, id: string): void {
  setCookie(c, SESSION_COOKIE, id, {
    prefix: 'host',
    httpOnly: true,
    sameSite: 'Lax',
    maxAge: Math.floor(SESSION_LIFETIME_MS / 1000),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { prefix: 'host', httpOnly: true, sameSite: 'Lax' });
}

/** The session id the request carries, if any. */
export function sessionIdOf(c: Context): string | undefined {
  return getCookie(c, SESSION_COOKIE, 'host');
}

/**
 * Looks the session up for the routes after it. A session used by the game itself (the request's
 * `Origin` is the game's origin: the game's calls always carry it) is used: its end moves 30 days
 * on and the cookie is sent again with a fresh `Max-Age`, so the browser keeps it as long as the
 * server does. A request from anywhere else that carries the cookie (a page on a sibling
 * `*.wijma.cloud` host, a link followed) is let through as that account's own but does not extend
 * anything: such a page could otherwise keep an abandoned session alive for good. Public routes
 * never use this: their answer must not depend on who asks.
 */
export function readSession(
  connection: Pick<Connection, 'db'>,
  now: () => number,
  gameOrigin: string | null,
) {
  return createMiddleware<SessionEnv>(async (c, next) => {
    const id = sessionIdOf(c);
    const fromGame = gameOrigin !== null && c.req.header('Origin') === gameOrigin;
    const found = id === undefined ? null : useSession(connection, id, now(), fromGame);
    c.set('session', found);
    if (found && id !== undefined && fromGame) setSessionCookie(c, id);
    await next();
  });
}

/** Refuses a request that has no session. Put after `readSession`. */
export const requireSession = createMiddleware<SessionEnv>(async (c, next) => {
  if (!c.get('session')) return c.json({ error: 'not_logged_in' }, 401);
  await next();
});
