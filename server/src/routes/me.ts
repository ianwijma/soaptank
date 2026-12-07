import { Hono } from 'hono';
import type { Connection } from '../db';
import { readSession, requireSession, type SessionEnv } from './session';

/**
 * What a logged-in player may ask about their own account (`/me/`, never cached: the guard of
 * `./private.ts` sees to it). The account is the one in the session and nothing in the request
 * names another.
 */
export interface MeRoutesOptions {
  now?: () => number;
}

export function meRoutes(connection: Connection, options: MeRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono<SessionEnv>();
  routes.use('/me/*', readSession(connection, now), requireSession);

  // Who am I. The Discord id and the Discord name are not in it: they are not for the game.
  routes.get('/me/account', (c) => {
    const { account, loggedInAt, twoStep } = c.get('session')!;
    return c.json({
      account: {
        id: account.id,
        handle: account.handle,
        banned: account.bannedAt !== null,
        loggedInAt,
        twoStep,
      },
    });
  });

  return routes;
}
