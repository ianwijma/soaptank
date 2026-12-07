import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Connection } from '../db';
import { readJsonObject } from '../json-body';
import { smallBodyLimit } from '../limits';
import { readWrittenReason } from '../moderation-actions';
import { grantedRoleOf, mayActOn, mayModerateTankOf } from '../permissions';
import { users } from '../schema';
import { dismissAllReportsBy, removeBan, setReportBlock, userView } from '../user-moderation';
import type { ModerationRoutesOptions } from './moderation';
import { requireAction, type ActorEnv } from './permission';

/**
 * What moderators do about one account besides banning it (`/moderation/`, behind the session that
 * `./moderation.ts` puts in front of every address there; never cached).
 *
 * | Address | What |
 * | --- | --- |
 * | `GET /moderation/users/<id>` | One user: removed tanks, past reports, bans, the chips |
 * | `POST /moderation/accounts/<id>/dismiss-reports` `{}` | Dismisses every open report the user filed |
 * | `POST /moderation/accounts/<id>/block-reports` `{reason?}` | Takes away the ability to report, without a ban |
 * | `POST /moderation/accounts/<id>/unblock-reports` `{reason?}` | Gives it back |
 * | `POST /moderation/bans/<id>/remove` `{reason?}` | The owner removes an unjustified ban from every view |
 */

const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;
const WHOLE_NUMBER = /^[1-9]\d{0,15}$/;

export function moderationUserRoutes(
  connection: Connection,
  options: ModerationRoutesOptions = {},
) {
  const now = options.now ?? Date.now;
  const routes = new Hono<ActorEnv>();
  const auth = options.auth;
  if (!auth) return routes;
  const { db } = connection;

  const seeReports = requireAction('view_and_confirm_reports', auth.ownerDiscordId, now);
  const restoring = requireAction('restore_and_undo', auth.ownerDiscordId, now);

  /** The account an id names, or null. */
  const find = (id: string) =>
    ID_SHAPE.test(id) ? db.select().from(users).where(eq(users.id, id)).get() : undefined;

  /** The optional written reason of a body: absent, or plain text (else false). */
  const optionalReason = (given: unknown) => {
    if (given === undefined || given === null) return null;
    const reason = readWrittenReason(given);
    return reason === null ? false : reason;
  };
  const badReason = { error: 'bad_body', message: '"reason" is a short plain text.' } as const;

  /** Whether the actor may handle reports on the tanks of this publisher (as in the inbox). */
  const handler = (actor: ActorEnv['Variables']['actor']) => {
    const known = new Map<string, boolean>();
    return (publisherId: string) => {
      let allowed = known.get(publisherId);
      if (allowed === undefined) {
        const publisher = find(publisherId);
        allowed =
          publisher !== undefined && mayModerateTankOf(actor, publisher, auth.ownerDiscordId);
        known.set(publisherId, allowed);
      }
      return allowed;
    };
  };

  routes.get('/moderation/users/:id', seeReports, (c) => {
    const actor = c.get('actor');
    const account = find(c.req.param('id'));
    if (!account) return c.json({ error: 'not_found' }, 404);
    // A moderator sees players only (the owner and the moderators are the owner's business).
    if (actor.role !== 'owner' && grantedRoleOf(account, auth.ownerDiscordId) !== 'player')
      return c.json({ error: 'forbidden' }, 403);
    const view = userView(connection, account.id, handler(actor));
    return view ? c.json(view) : c.json({ error: 'not_found' }, 404);
  });

  routes.post('/moderation/accounts/:id/dismiss-reports', smallBodyLimit, seeReports, async (c) => {
    const read = await readJsonObject(c, []);
    if (!read.ok) return read.response;
    const actor = c.get('actor');
    const account = find(c.req.param('id'));
    if (!account) return c.json({ error: 'not_found' }, 404);
    if (!mayActOn(actor, account, auth.ownerDiscordId)) return c.json({ error: 'forbidden' }, 403);
    const result = dismissAllReportsBy(connection, {
      reporterId: account.id,
      actorId: actor.accountId,
      now: now(),
      allowed: handler(actor),
    });
    if (!result.ok) return c.json({ error: result.error }, 409);
    return c.json({ ok: true, dismissed: result.dismissed, left: result.left });
  });

  for (const blocked of [true, false]) {
    const word = blocked ? 'block-reports' : 'unblock-reports';
    routes.post(`/moderation/accounts/:id/${word}`, smallBodyLimit, seeReports, async (c) => {
      const read = await readJsonObject(c, ['reason']);
      if (!read.ok) return read.response;
      const reason = optionalReason(read.body.reason);
      if (reason === false) return c.json(badReason, 400);
      const actor = c.get('actor');
      const account = find(c.req.param('id'));
      if (!account) return c.json({ error: 'not_found' }, 404);
      if (!mayActOn(actor, account, auth.ownerDiscordId))
        return c.json({ error: 'forbidden' }, 403);
      const changed = setReportBlock(connection, {
        userId: account.id,
        actorId: actor.accountId,
        blocked,
        reason,
        now: now(),
      });
      if (changed) return c.json({ ok: true });
      return c.json({ error: blocked ? 'already_blocked' : 'not_blocked' }, 409);
    });
  }

  routes.post('/moderation/bans/:id/remove', smallBodyLimit, restoring, async (c) => {
    const read = await readJsonObject(c, ['reason']);
    if (!read.ok) return read.response;
    const reason = optionalReason(read.body.reason);
    if (reason === false) return c.json(badReason, 400);
    const id = c.req.param('id');
    if (!WHOLE_NUMBER.test(id)) return c.json({ error: 'not_found' }, 404);
    const result = removeBan(connection, {
      banId: Number(id),
      actorId: c.get('actor').accountId,
      reason,
      now: now(),
    });
    if (!result.ok)
      return c.json({ error: result.error }, result.error === 'not_found' ? 404 : 409);
    return c.json({ ok: true, lifted: result.lifted });
  });

  return routes;
}
