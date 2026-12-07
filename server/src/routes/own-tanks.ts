import { and, asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { readJsonObject } from '../json-body';
import { changeHandle, setHidden } from '../publishing';
import { tanks, tankVersions } from '../schema';
import { checkHandle } from '../text-rules';
import { requireAction, type ActorEnv } from './permission';
import { readSession, requireSession } from './session';

/**
 * What a publisher does with their own published tanks and their handle (plan G; decisions 109,
 * 110, 121, 122). Behind a login, from the game's origin only, never cached (`/me/`):
 *
 * | Address | Body | Does |
 * | --- | --- | --- |
 * | `GET /me/tanks` | | The account's own tanks, newest first, with whether each is hidden or removed |
 * | `PATCH /me/tanks/<id>` | `{ hidden: true\|false }` | Hides a tank from Browse, search and the publisher page, or shows it again |
 * | `PUT /me/handle` | `{ handle }` | Changes the handle |
 *
 * - **Hiding** (decision 110) leaves the tank reachable by its link alone; subscribers keep it. It
 *   takes no other field: a published name is permanent (decision 109), so there is no rename.
 * - **The handle** follows the same rules as at the first publish (`text-rules.ts`) and may be
 *   changed freely (decision 121). A weekly pack keeps the handle it was built with.
 * - **Who.** "Own" is the account of the session, never an id in the request. A banned account may
 *   do none of these three except read its list (the matrix, decision 86).
 */
export interface OwnTankRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function ownTankRoutes(connection: Connection, options: OwnTankRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono<ActorEnv>();
  // Without a login configured the guard answers 503 before these run.
  const auth = options.auth;
  if (!auth) return routes;

  for (const path of ['/me/handle', '/me/tanks', '/me/tanks/*'])
    routes.use(path, readSession(connection, now, auth.gameOrigin), requireSession);

  routes.get('/me/tanks', requireAction('own_library', auth.ownerDiscordId, now), (c) => {
    const rows = connection.db
      .select({
        id: tanks.id,
        name: tanks.name,
        latestVersion: tanks.latestVersion,
        tier: tankVersions.tier,
        usableAsEnemy: tankVersions.usableAsEnemy,
        usableByPlayer: tankVersions.usableByPlayer,
        hidden: tanks.hiddenFromPublisherPage,
        removedAt: tanks.removedAt,
        createdAt: tanks.createdAt,
        updatedAt: tanks.updatedAt,
      })
      .from(tanks)
      .innerJoin(
        tankVersions,
        and(eq(tankVersions.tankId, tanks.id), eq(tankVersions.version, tanks.latestVersion)),
      )
      .where(eq(tanks.ownerId, c.get('actor').accountId))
      .orderBy(desc(tanks.createdAt), asc(tanks.id))
      .all();
    return c.json({
      tanks: rows.map(({ removedAt, ...row }) => ({ ...row, removed: removedAt !== null })),
    });
  });

  routes.patch(
    '/me/tanks/:id',
    requireAction('edit_own_tank', auth.ownerDiscordId, now),
    async (c) => {
      const id = c.req.param('id');
      if (!ID.test(id)) return c.json({ error: 'not_found' }, 404);
      const read = await readJsonObject(c, ['hidden']);
      if (!read.ok) return read.response;
      const { hidden } = read.body;
      if (typeof hidden !== 'boolean')
        return c.json(
          { error: 'bad_value', field: 'hidden', message: 'hidden is true or false.' },
          400,
        );
      const result = setHidden(connection, c.get('actor').accountId, id, hidden);
      if (result === 'not_found') return c.json({ error: 'not_found' }, 404);
      if (result === 'not_yours') return c.json({ error: 'forbidden' }, 403);
      if (result === 'removed') return c.json({ error: 'removed' }, 403);
      return c.json({ id, hidden });
    },
  );

  routes.put('/me/handle', requireAction('pick_handle', auth.ownerDiscordId, now), async (c) => {
    const read = await readJsonObject(c, ['handle']);
    if (!read.ok) return read.response;
    const checked = checkHandle(read.body.handle);
    if (!checked.ok)
      return c.json({ error: checked.error, field: 'handle', message: checked.message }, 400);
    const result = changeHandle(connection, c.get('actor').accountId, checked.value);
    if (!result.ok) {
      return result.error === 'handle_taken'
        ? c.json(
            { error: 'handle_taken', field: 'handle', message: 'Someone else has this handle.' },
            409,
          )
        : c.json({ error: 'not_found' }, 404);
    }
    return c.json({ handle: result.handle });
  });

  return routes;
}
