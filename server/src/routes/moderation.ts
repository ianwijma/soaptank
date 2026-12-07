import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { mayActOn } from '../permissions';
import { users } from '../schema';
import { endAllSessions } from '../sessions';
import { requireAction, type ActorEnv } from './permission';
import { readSession, requireSession } from './session';

/**
 * What moderators and the owner do (`/moderation/`, never cached, from the game's origin only: the
 * guard of `./private.ts` sees to that). Behind a login like `/me/`: every address here needs a
 * session, and each route names the action of the matrix (docs/backend-security.md, section 4)
 * that it needs. The reports queue, bans and removals come with the reports step (G14, G15); this
 * file holds what BE6 itself owes.
 */
export interface ModerationRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

/** The shape of an account id as `newId` makes it (and a little wider). */
const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

export function moderationRoutes(connection: Connection, options: ModerationRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono<ActorEnv>();
  // Without a login configured the guard answers 503 before these run.
  const auth = options.auth;
  if (!auth) return routes;

  routes.use('/moderation/*', readSession(connection, now, auth.gameOrigin), requireSession);

  // End every session of another account: the owner's answer to an account that is taken over.
  // The owner only, never on themselves (they have "log out everywhere"), and the answer says only
  // how many sessions ended. It does not touch the account, so it leaves no mark on it.
  // UNCONFIRMED: the moderation log has no entry kind for this yet (its kinds are fixed by the
  // data schema, BE3), so it is not written there; see the report of BE6.
  routes.post(
    '/moderation/accounts/:id/end-sessions',
    requireAction('end_sessions_of_other_account', auth.ownerDiscordId, now),
    (c) => {
      const id = c.req.param('id');
      if (!ID_SHAPE.test(id)) return c.json({ error: 'not_found' }, 404);
      const target = connection.db.select().from(users).where(eq(users.id, id)).get();
      if (!target) return c.json({ error: 'not_found' }, 404);
      if (!mayActOn(c.get('actor'), target, auth.ownerDiscordId))
        return c.json({ error: 'forbidden' }, 403);
      return c.json({ ok: true, ended: endAllSessions(connection, target.id) });
    },
  );

  return routes;
}
