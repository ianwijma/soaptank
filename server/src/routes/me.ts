import { Hono } from 'hono';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { actorOf } from '../permissions';
import { readSession, requireSession, type SessionEnv } from './session';

/**
 * What a logged-in player may ask about their own account (`/me/`, never cached: the guard of
 * `./private.ts` sees to it). The account is the one in the session and nothing in the request
 * names another.
 */
export interface MeRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

export function meRoutes(connection: Connection, options: MeRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono<SessionEnv>();
  routes.use(
    '/me/*',
    readSession(connection, now, options.auth?.gameOrigin ?? null),
    requireSession,
  );

  // Who am I. The Discord id and the Discord name are not in it: they are not for the game.
  // `role` is the role the account acts as now; `grantedRole` the one it has. They differ when the
  // powers of a moderator or the owner are paused (`powersPausedBecause`: `two_step_off` or
  // `login_too_old`), so the game can offer the login again. `powersUntil` is when the powers of
  // this login end. UNCONFIRMED: the names of these four fields.
  routes.get('/me/account', (c) => {
    const session = c.get('session')!;
    const { account, loggedInAt, twoStep } = session;
    const actor = actorOf(session, options.auth?.ownerDiscordId ?? '', now());
    return c.json({
      account: {
        id: account.id,
        handle: account.handle,
        // When the account was made, so the game can tell a login that made it (the guest library
        // is offered for import then) from a later one. UNCONFIRMED: the name of this field.
        createdAt: account.createdAt,
        banned: actor.banned,
        // A banned player's way back is a link to the Discord server, nothing more (decision 15):
        // only a banned account is told (`null`: no link is set up).
        ...(actor.banned ? { appealUrl: options.auth?.appealUrl ?? null } : {}),
        role: actor.role,
        grantedRole: actor.grantedRole,
        powersPausedBecause: actor.pausedBecause,
        powersUntil: actor.powersUntil,
        loggedInAt,
        twoStep,
      },
    });
  });

  return routes;
}
