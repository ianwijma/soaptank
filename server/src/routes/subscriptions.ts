import { Hono } from 'hono';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { readJsonObject } from '../json-body';
import { smallBodyLimit } from '../limits';
import { listSubscriptions, putSubscription, removeSubscription } from '../subscriptions';
import { requireAction, type ActorEnv } from './permission';
import { readSession, requireSession } from './session';

/**
 * The account's subscriptions (`/me/subscriptions`, behind a login, never cached; plan G,
 * "Library"; decision 185). The game keeps its subscriptions and these in step by itself while a
 * player is logged in, as it does the private library (decision 168).
 *
 * | Address | Body | Does |
 * | --- | --- | --- |
 * | `GET /me/subscriptions` | | The account's subscriptions, in the order they were made |
 * | `PUT /me/subscriptions/<tank id>` | `{ version, seenVersion, pack }` | Subscribes to the tank, or replaces what the account holds of it; `201` when new, `200` otherwise; `404` for a tank that is not public or has no such version, `409 subscriptions_full` at the limit, `409 own_tank` for a new subscription to the account's own tank (decision 178; one held already still updates) |
 * | `DELETE /me/subscriptions/<tank id>` | | Unsubscribes; `404` when the account holds no such tank |
 *
 * A tank is named by its workshop id (the id of the public routes), never by a name. The body is
 * three small fields (`pack` is the weekly pack's date or `null`), so a request weighs what any
 * small request weighs. The account is the one in the session, never a field of the request. A
 * banned account may use all of them (the matrix: it may own a library).
 */
export interface SubscriptionRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const PACK_WEEK = /^\d{4}-\d{2}-\d{2}$/;
const MAX_VERSION = 999_999_999;

/** A real calendar day as `YYYY-MM-DD`: the date of a weekly pack. */
const isDay = (value: string): boolean => {
  if (!PACK_WEEK.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
};

const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_VERSION;

export function subscriptionRoutes(
  connection: Connection,
  options: SubscriptionRoutesOptions = {},
) {
  const now = options.now ?? Date.now;
  const routes = new Hono<ActorEnv>();
  // Without a login configured the guard answers 503 before these run.
  const auth = options.auth;
  if (!auth) return routes;

  routes.use('/me/subscriptions/*', readSession(connection, now, auth.gameOrigin), requireSession);
  const mayUse = requireAction('own_library', auth.ownerDiscordId, now);

  routes.get('/me/subscriptions', mayUse, (c) =>
    c.json({ subscriptions: listSubscriptions(connection, c.get('actor').accountId) }),
  );

  routes.put('/me/subscriptions/:id', mayUse, smallBodyLimit, async (c) => {
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'not_found' }, 404);
    const read = await readJsonObject(c, ['version', 'seenVersion', 'pack']);
    if (!read.ok) return read.response;
    const { version, seenVersion, pack } = read.body;
    if (!whole(version))
      return c.json(
        { error: 'bad_version', field: 'version', message: 'A version is a whole number.' },
        400,
      );
    if (!whole(seenVersion) || seenVersion < version)
      return c.json(
        {
          error: 'bad_seen',
          field: 'seenVersion',
          message: 'The newest version seen is a whole number, not below the version held.',
        },
        400,
      );
    if (pack !== null && !(typeof pack === 'string' && isDay(pack)))
      return c.json(
        { error: 'bad_pack', field: 'pack', message: 'A pack is named by its date, or null.' },
        400,
      );
    const result = putSubscription(
      connection,
      c.get('actor').accountId,
      id,
      { version, seenVersion, pack },
      now(),
    );
    if (!result.ok) {
      if (result.error === 'subscriptions_full')
        return c.json(
          {
            error: 'subscriptions_full',
            message: 'The account holds as many subscriptions as it can.',
          },
          409,
        );
      if (result.error === 'own_tank')
        return c.json(
          { error: 'own_tank', message: 'You cannot subscribe to your own tank.' },
          409,
        );
      if (result.error === 'bad_seen')
        return c.json(
          {
            error: 'bad_seen',
            field: 'seenVersion',
            message: 'That version is newer than the tank has.',
          },
          400,
        );
      return c.json({ error: 'not_found' }, 404);
    }
    return c.json(result.subscription, result.created ? 201 : 200);
  });

  routes.delete('/me/subscriptions/:id', mayUse, (c) => {
    const id = c.req.param('id');
    if (!ID.test(id) || !removeSubscription(connection, c.get('actor').accountId, id))
      return c.json({ error: 'not_found' }, 404);
    return c.json({ ok: true });
  });

  return routes;
}
