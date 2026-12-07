import { and, eq, isNull, ne, or } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AuthConfig } from '../config';
import { writeTransaction, type Connection } from '../db';
import {
  banWithLog,
  dismissReportsOf,
  logAction,
  readWrittenReason,
  removeTank,
  unbanWithLog,
} from '../moderation-actions';
import { can, mayActOn, mayModerateTankOf } from '../permissions';
import { noCachePurge, purgeQuietly, type CachePurge } from '../purge';
import { purgePathsOfTank } from '../removal';
import { inbox, tankForModeration } from '../reports';
import { sessions, tanks, users } from '../schema';
import { readJsonObject } from '../json-body';
import { smallBodyLimit } from '../limits';
import { requireAction, type ActorEnv } from './permission';
import { readSession, requireSession } from './session';

/**
 * What moderators and the owner do (`/moderation/`, never cached, from the game's origin only: the
 * guard of `./private.ts` sees to that). Behind a login like `/me/`: every address here needs a
 * session, and each route names the action of the matrix (docs/backend-security.md, section 4)
 * that it needs.
 *
 * | Address | What |
 * | --- | --- |
 * | `GET /moderation/reports` | The inbox: tanks with open reports, the newest report first |
 * | `GET /moderation/tanks/<id>` | Everything about one tank: versions, open reports with who filed them |
 * | `POST /moderation/tanks/<id>/remove` `{reason}` | Confirms the open reports and removes the tank |
 * | `POST /moderation/tanks/<id>/dismiss` `{}` | Dismisses the open reports; the tank stays |
 * | `POST /moderation/accounts/<id>/ban` `{reason}` | Bans an account |
 * | `POST /moderation/accounts/<id>/unban` `{reason?}` | Lifts a ban |
 * | `POST /moderation/accounts/<id>/end-sessions` | The owner ends every session of an account |
 *
 * A removal and a ban need a written reason (decision 133). Every action is written to the
 * moderation log in the same transaction as the change (`../moderation-actions.ts`).
 */
export interface ModerationRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
  /** Forgets cached addresses after a removal. Left out: nothing is purged (`../purge.ts`). */
  purge?: CachePurge;
}

/** The shape of an account id as `newId` makes it (and a little wider). */
const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

export function moderationRoutes(connection: Connection, options: ModerationRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const purge = options.purge ?? noCachePurge;
  const routes = new Hono<ActorEnv>();
  // Without a login configured the guard answers 503 before these run.
  const auth = options.auth;
  if (!auth) return routes;
  const { db } = connection;

  routes.use('/moderation/*', readSession(connection, now, auth.gameOrigin), requireSession);

  const seeReports = requireAction('view_and_confirm_reports', auth.ownerDiscordId, now);
  const banning = requireAction('ban_and_unban', auth.ownerDiscordId, now);

  // A moderator sees only the tanks they may handle: a report on the tank of the owner, of another
  // moderator or of their own would show who filed it to someone who may do nothing about it.
  routes.get('/moderation/reports', seeReports, (c) => {
    const actor = c.get('actor');
    if (actor.role === 'owner') return c.json(inbox(connection));
    return c.json(
      inbox(
        connection,
        and(
          ne(users.role, 'moderator'),
          ne(users.id, actor.accountId),
          or(isNull(users.discordId), ne(users.discordId, auth.ownerDiscordId)),
        ),
      ),
    );
  });

  /**
   * The tank a route works on, with its publisher, or null. A removed tank is seen by the owner
   * alone (the matrix, "See a removed tank"); to a moderator it is as good as missing.
   */
  const find = (id: string, actor: ActorEnv['Variables']['actor']) => {
    if (!ID_SHAPE.test(id)) return null;
    const tank = db.select().from(tanks).where(eq(tanks.id, id)).get();
    if (!tank) return null;
    if (tank.removedAt !== null && !can(actor, 'see_removed_tank')) return null;
    const publisher = db.select().from(users).where(eq(users.id, tank.ownerId)).get();
    return publisher ? { tank, publisher } : null;
  };

  routes.get('/moderation/tanks/:id', seeReports, (c) => {
    const actor = c.get('actor');
    const found = find(c.req.param('id'), actor);
    if (!found) return c.json({ error: 'not_found' }, 404);
    if (!mayModerateTankOf(actor, found.publisher, auth.ownerDiscordId))
      return c.json({ error: 'forbidden' }, 403);
    const page = tankForModeration(connection, found.tank.id);
    return page ? c.json(page) : c.json({ error: 'not_found' }, 404);
  });

  routes.post('/moderation/tanks/:id/remove', smallBodyLimit, seeReports, async (c) => {
    const read = await readJsonObject(c, ['reason']);
    if (!read.ok) return read.response;
    const reason = readWrittenReason(read.body.reason);
    if (reason === null)
      return c.json({ error: 'reason_needed', message: 'A removal needs a written reason.' }, 400);
    const actor = c.get('actor');
    const found = find(c.req.param('id'), actor);
    if (!found) return c.json({ error: 'not_found' }, 404);
    if (!mayModerateTankOf(actor, found.publisher, auth.ownerDiscordId))
      return c.json({ error: 'forbidden' }, 403);

    const result = removeTank(connection, {
      tankId: found.tank.id,
      actorId: actor.accountId,
      reason,
      now: now(),
    });
    if (!result.ok)
      return c.json({ error: result.error }, result.error === 'not_found' ? 404 : 409);
    await purgeQuietly(purge, purgePathsOfTank(connection, found.tank.id));
    return c.json({ ok: true, confirmed: result.reports });
  });

  routes.post('/moderation/tanks/:id/dismiss', smallBodyLimit, seeReports, async (c) => {
    const read = await readJsonObject(c, []);
    if (!read.ok) return read.response;
    const actor = c.get('actor');
    const found = find(c.req.param('id'), actor);
    if (!found) return c.json({ error: 'not_found' }, 404);
    if (!mayModerateTankOf(actor, found.publisher, auth.ownerDiscordId))
      return c.json({ error: 'forbidden' }, 403);
    const result = dismissReportsOf(connection, {
      tankId: found.tank.id,
      actorId: actor.accountId,
      now: now(),
    });
    if (!result.ok)
      return c.json({ error: result.error }, result.error === 'not_found' ? 404 : 409);
    return c.json({ ok: true, dismissed: result.reports });
  });

  /** The account a ban route works on, or the answer to send. */
  const target = (id: string, actor: ActorEnv['Variables']['actor']) => {
    if (!ID_SHAPE.test(id)) return 'not_found' as const;
    const account = db.select().from(users).where(eq(users.id, id)).get();
    if (!account) return 'not_found' as const;
    return mayActOn(actor, account, auth.ownerDiscordId) ? account : ('forbidden' as const);
  };

  routes.post('/moderation/accounts/:id/ban', smallBodyLimit, banning, async (c) => {
    const read = await readJsonObject(c, ['reason']);
    if (!read.ok) return read.response;
    const reason = readWrittenReason(read.body.reason);
    if (reason === null)
      return c.json({ error: 'reason_needed', message: 'A ban needs a written reason.' }, 400);
    const actor = c.get('actor');
    const account = target(c.req.param('id'), actor);
    if (account === 'not_found') return c.json({ error: 'not_found' }, 404);
    if (account === 'forbidden') return c.json({ error: 'forbidden' }, 403);
    const changed = banWithLog(connection, {
      userId: account.id,
      actorId: actor.accountId,
      reason,
      now: now(),
    });
    return changed ? c.json({ ok: true }) : c.json({ error: 'already_banned' }, 409);
  });

  routes.post('/moderation/accounts/:id/unban', smallBodyLimit, banning, async (c) => {
    const read = await readJsonObject(c, ['reason']);
    if (!read.ok) return read.response;
    // The reason of a ban is required, the one of an unban is not: but if there is one it is text.
    const given = read.body.reason;
    const reason = given === undefined || given === null ? null : readWrittenReason(given);
    if (given !== undefined && given !== null && reason === null)
      return c.json({ error: 'bad_body', message: '"reason" is a short plain text.' }, 400);
    const actor = c.get('actor');
    const account = target(c.req.param('id'), actor);
    if (account === 'not_found') return c.json({ error: 'not_found' }, 404);
    if (account === 'forbidden') return c.json({ error: 'forbidden' }, 403);
    const changed = unbanWithLog(connection, {
      userId: account.id,
      actorId: actor.accountId,
      reason,
      now: now(),
    });
    return changed ? c.json({ ok: true }) : c.json({ error: 'not_banned' }, 409);
  });

  // End every session of another account: the owner's answer to an account that is taken over.
  // The owner only, never on themselves (they have "log out everywhere"), and the answer says only
  // how many sessions ended. It does not touch the account, so it leaves no mark on it, but the
  // moderation log records it (`sessions_ended`, with the number in the note).
  routes.post(
    '/moderation/accounts/:id/end-sessions',
    requireAction('end_sessions_of_other_account', auth.ownerDiscordId, now),
    (c) => {
      const id = c.req.param('id');
      if (!ID_SHAPE.test(id)) return c.json({ error: 'not_found' }, 404);
      const account = db.select().from(users).where(eq(users.id, id)).get();
      if (!account) return c.json({ error: 'not_found' }, 404);
      if (!mayActOn(c.get('actor'), account, auth.ownerDiscordId))
        return c.json({ error: 'forbidden' }, 403);
      const ended = writeTransaction(connection, (tx) => {
        const count = tx
          .delete(sessions)
          .where(eq(sessions.userId, account.id))
          .returning({ idHash: sessions.idHash })
          .all().length;
        logAction(tx, {
          actorId: c.get('actor').accountId,
          action: 'sessions_ended',
          targetType: 'user',
          targetId: account.id,
          note: `${count} ${count === 1 ? 'session' : 'sessions'}`,
          createdAt: now(),
        });
        return count;
      });
      return c.json({ ok: true, ended });
    },
  );

  return routes;
}
