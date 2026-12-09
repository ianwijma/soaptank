import { Hono } from 'hono';
import type { Connection } from '../db';
import { noteAccount } from '../request-log';
import { endAllSessions, endSession, useSession } from '../sessions';
import { clearSessionCookie, sessionIdOf } from './session';

/**
 * Ending sessions (docs/backend-security.md, section 2, "Revocation"). Both are `POST`s, so the
 * guard of `./private.ts` has already checked the origin and the JSON body by the time they run.
 * They answer the same whether or not a session existed: nothing to learn from the difference.
 * Neither extends a session or sends it again: the cookie is cleared.
 */
export interface AuthRoutesOptions {
  now?: () => number;
}

export function authRoutes(connection: Connection, options: AuthRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono();

  // Log out: the session of this browser ends.
  routes.post('/auth/logout', (c) => {
    const id = sessionIdOf(c);
    if (id !== undefined) {
      // A lookup first, only so the request log knows whose it is; not a use, the session ends.
      const session = useSession(connection, id, now(), false);
      if (session) noteAccount(c, session.account.id);
      endSession(connection, id);
    }
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  // Log out everywhere: every session of the account ends, this one too.
  routes.post('/auth/logout-all', (c) => {
    const id = sessionIdOf(c);
    // A lookup, not a use: the session is about to end, so it is not extended first.
    const session = id === undefined ? null : useSession(connection, id, now(), false);
    if (session) {
      noteAccount(c, session.account.id);
      endAllSessions(connection, session.account.id);
    }
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  return routes;
}
