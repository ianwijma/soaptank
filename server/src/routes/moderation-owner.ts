import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Connection } from '../db';
import { readJsonObject } from '../json-body';
import { smallBodyLimit } from '../limits';
import { LOG_PAGE_MAX, readLog, type LogQuery } from '../moderation-log';
import { deriveKeys } from '../crypto';
import { readWrittenReason } from '../moderation-actions';
import {
  appointModerator,
  eraseWithLog,
  findAccountIdByDiscordId,
  listModerators,
  removeModerator,
  restoreTank,
  undoPeriod,
} from '../owner-actions';
import { mayActOn } from '../permissions';
import { noCachePurge, purgeQuietly } from '../purge';
import { purgePathsOfAccount, purgePathsOfTank } from '../removal';
import { tanks, users } from '../schema';
import type { ModerationRoutesOptions } from './moderation';
import { requireAction, type ActorEnv } from './permission';

/**
 * The moderation log and what only the owner does (`/moderation/`, behind the session that
 * `./moderation.ts` puts in front of every address there; never cached).
 *
 * | Address | What |
 * | --- | --- |
 * | `GET /moderation/log[?tank=&publisher=&actor=&before=&limit=]` | The log, newest first; moderators and the owner |
 * | `GET /moderation/moderators` | The moderators and when they were appointed; the owner |
 * | `POST /moderation/accounts/<id>/appoint-moderator` `{}` | The owner appoints a moderator |
 * | `POST /moderation/accounts/<id>/remove-moderator` `{}` | The owner takes the role away |
 * | `POST /moderation/accounts/find-by-discord-id` `{discordId}` | The owner finds the internal id of an account by its Discord id (`{id}`) |
 * | `POST /moderation/accounts/<id>/erase` `{reason?}` | The owner erases an account on the person's request |
 * | `POST /moderation/tanks/<id>/restore` `{}` | The owner restores one removed tank |
 * | `POST /moderation/accounts/<id>/undo-period` `{from, to}` | The owner undoes what one moderator did between two times (milliseconds) |
 */

const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;
const WHOLE_NUMBER = /^[1-9]\d{0,15}$/;
/** A Discord user id as the login reads it (`auth/discord.ts`): digits, 32 at most. */
const DISCORD_ID_SHAPE = /^\d{1,32}$/;

export function moderationOwnerRoutes(
  connection: Connection,
  options: ModerationRoutesOptions = {},
) {
  const now = options.now ?? Date.now;
  const purge = options.purge ?? noCachePurge;
  const routes = new Hono<ActorEnv>();
  const auth = options.auth;
  if (!auth) return routes;
  const { db } = connection;
  const keys = deriveKeys(auth.secret);

  const seeLog = requireAction('view_and_confirm_reports', auth.ownerDiscordId, now);
  const appointing = requireAction('appoint_moderators', auth.ownerDiscordId, now);
  const restoring = requireAction('restore_and_undo', auth.ownerDiscordId, now);

  routes.get('/moderation/log', seeLog, (c) => {
    // Read strictly: an unknown or repeated part is refused, a wrong value too.
    const queries = c.req.queries();
    const known = ['tank', 'publisher', 'actor', 'before', 'limit'];
    for (const [name, values] of Object.entries(queries))
      if (!known.includes(name) || values.length !== 1)
        return c.json({ error: 'bad_query', field: name }, 400);
    const one = (name: string) => queries[name]?.[0];
    const query: LogQuery = {};
    for (const name of ['tank', 'publisher', 'actor'] as const) {
      const value = one(name);
      if (value === undefined) continue;
      if (!ID_SHAPE.test(value)) return c.json({ error: 'bad_query', field: name }, 400);
      query[name] = value;
    }
    const before = one('before');
    if (before !== undefined) {
      if (!WHOLE_NUMBER.test(before)) return c.json({ error: 'bad_query', field: 'before' }, 400);
      query.before = Number(before);
    }
    const limit = one('limit');
    if (limit !== undefined) {
      if (!WHOLE_NUMBER.test(limit) || Number(limit) > LOG_PAGE_MAX)
        return c.json({ error: 'bad_query', field: 'limit' }, 400);
      query.limit = Number(limit);
    }
    return c.json(readLog(connection, query));
  });

  routes.get('/moderation/moderators', appointing, (c) =>
    c.json({ items: listModerators(connection) }),
  );

  /** The account a route works on, or the answer to send: the owner may act on any but their own. */
  const target = (id: string, actor: ActorEnv['Variables']['actor']) => {
    if (!ID_SHAPE.test(id)) return 'not_found' as const;
    const account = db.select().from(users).where(eq(users.id, id)).get();
    if (!account) return 'not_found' as const;
    return mayActOn(actor, account, auth.ownerDiscordId) ? account : ('forbidden' as const);
  };
  const refuse = (error: string) => (error === 'not_found' ? 404 : 409);

  routes.post(
    '/moderation/accounts/:id/appoint-moderator',
    smallBodyLimit,
    appointing,
    async (c) => {
      const read = await readJsonObject(c, []);
      if (!read.ok) return read.response;
      const actor = c.get('actor');
      const account = target(c.req.param('id'), actor);
      if (account === 'not_found') return c.json({ error: 'not_found' }, 404);
      if (account === 'forbidden') return c.json({ error: 'forbidden' }, 403);
      const result = appointModerator(connection, {
        userId: account.id,
        actorId: actor.accountId,
        now: now(),
      });
      return result.ok
        ? c.json({ ok: true })
        : c.json({ error: result.error }, refuse(result.error));
    },
  );

  routes.post(
    '/moderation/accounts/:id/remove-moderator',
    smallBodyLimit,
    appointing,
    async (c) => {
      const read = await readJsonObject(c, []);
      if (!read.ok) return read.response;
      const actor = c.get('actor');
      const account = target(c.req.param('id'), actor);
      if (account === 'not_found') return c.json({ error: 'not_found' }, 404);
      if (account === 'forbidden') return c.json({ error: 'forbidden' }, 403);
      const result = removeModerator(connection, {
        userId: account.id,
        actorId: actor.accountId,
        now: now(),
      });
      return result.ok
        ? c.json({ ok: true })
        : c.json({ error: result.error }, refuse(result.error));
    },
  );

  routes.post('/moderation/tanks/:id/restore', smallBodyLimit, restoring, async (c) => {
    const read = await readJsonObject(c, []);
    if (!read.ok) return read.response;
    const id = c.req.param('id');
    if (
      !ID_SHAPE.test(id) ||
      !db.select({ id: tanks.id }).from(tanks).where(eq(tanks.id, id)).get()
    )
      return c.json({ error: 'not_found' }, 404);
    const result = restoreTank(connection, {
      tankId: id,
      actorId: c.get('actor').accountId,
      now: now(),
    });
    if (!result.ok)
      return c.json({ error: result.error }, result.error === 'not_found' ? 404 : 409);
    await purgeQuietly(purge, purgePathsOfTank(connection, id));
    return c.json({ ok: true });
  });

  // Finding the account of a person who asks for erasure through Discord (decision 152): the owner
  // names the Discord id, the answer is the internal id the user view and the erase address take,
  // nothing more. A POST with the id in the body, so the Discord id never lands in an address.
  // Nobody else may ask (the same action as the erasure); it changes nothing, so it is not logged.
  routes.post(
    '/moderation/accounts/find-by-discord-id',
    smallBodyLimit,
    requireAction('erase_account', auth.ownerDiscordId, now),
    async (c) => {
      const read = await readJsonObject(c, ['discordId']);
      if (!read.ok) return read.response;
      const given = read.body.discordId;
      if (typeof given !== 'string' || !DISCORD_ID_SHAPE.test(given))
        return c.json(
          { error: 'bad_body', message: '"discordId" is the Discord user id: digits only.' },
          400,
        );
      const id = findAccountIdByDiscordId(connection, given);
      return id === null ? c.json({ error: 'not_found' }, 404) : c.json({ id });
    },
  );

  // Erasure on request (decision 74): the owner wipes the Discord id of an account, after the
  // person asked through Discord. The account is soft-deleted first if it is not yet, and cannot
  // be returned to. Its tanks stay under "deleted user"; the owner's own account cannot be erased.
  routes.post(
    '/moderation/accounts/:id/erase',
    smallBodyLimit,
    requireAction('erase_account', auth.ownerDiscordId, now),
    async (c) => {
      const read = await readJsonObject(c, ['reason']);
      if (!read.ok) return read.response;
      const given = read.body.reason;
      const reason = given === undefined || given === null ? null : readWrittenReason(given);
      if (given !== undefined && given !== null && reason === null)
        return c.json({ error: 'bad_body', message: '"reason" is a short plain text.' }, 400);
      const actor = c.get('actor');
      const account = target(c.req.param('id'), actor);
      if (account === 'not_found') return c.json({ error: 'not_found' }, 404);
      if (account === 'forbidden') return c.json({ error: 'forbidden' }, 403);
      const changed = eraseWithLog(connection, keys, {
        userId: account.id,
        actorId: actor.accountId,
        reason,
        now: now(),
      });
      if (!changed) return c.json({ error: 'already_erased' }, 409);
      await purgeQuietly(purge, purgePathsOfAccount(connection, account.id));
      return c.json({ ok: true });
    },
  );

  routes.post('/moderation/accounts/:id/undo-period', smallBodyLimit, restoring, async (c) => {
    // (The two names are not written as a list of strings: the import check of the tests would read
    // a quoted word after the first of them as the start of an import.)
    const read = await readJsonObject(c, Object.keys({ from: 0, to: 0 }));
    if (!read.ok) return read.response;
    const { from, to } = read.body;
    const isTime = (v: unknown): v is number =>
      Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 8.64e15;
    if (!isTime(from) || !isTime(to) || from > to)
      return c.json(
        {
          error: 'bad_body',
          message:
            'The period is a start and an end time in milliseconds, the start not after the end.',
        },
        400,
      );
    const actor = c.get('actor');
    const account = target(c.req.param('id'), actor);
    if (account === 'not_found') return c.json({ error: 'not_found' }, 404);
    if (account === 'forbidden') return c.json({ error: 'forbidden' }, 403);
    const result = undoPeriod(connection, {
      moderatorId: account.id,
      actorId: actor.accountId,
      from,
      to,
      now: now(),
    });
    if (!result.ok) return c.json({ error: result.error }, 404);
    for (const tankId of result.restoredTanks)
      await purgeQuietly(purge, purgePathsOfTank(connection, tankId));
    return c.json({ ok: true, undone: result.undone, restoredTanks: result.restoredTanks.length });
  });

  return routes;
}
