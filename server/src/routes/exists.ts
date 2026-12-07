import { and, inArray, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Connection } from '../db';
import { tanks } from '../schema';
import { LIST_CACHE_SECONDS, openToAnySite, publicRead } from './public';

/**
 * Which of these tanks are still there (client work G19: the game drops a removed tank from what a
 * player holds). One request for many ids. Public, like the tank reads: no login, the same for
 * everyone, cacheable, open to any site.
 *
 * `GET /exists?tanks=<id>,<id>,...` answers `{ exist: [<id>, ...] }`: the ids that name a tank
 * that is published and not removed, in the order asked, each once. A tank its publisher hid still
 * exists (it is reachable by its link, and subscribers keep it, decision 110); a tank whose
 * publisher deleted the account still exists (it shows as "deleted user", decision 73). An id that
 * names no tank, or a tank moderation removed, is left out, and the answer does not tell which of
 * the two it was.
 *
 * UNCONFIRMED: the address; at most `MAX_EXISTS_IDS` ids a request; the answer is cached for the
 * time of the other lists (so a removal shows within a minute).
 */
export const MAX_EXISTS_IDS = 100;

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function existsRoutes(connection: Connection) {
  const { db } = connection;
  const routes = new Hono();
  routes.use('/exists', publicRead(LIST_CACHE_SECONDS), openToAnySite);

  routes.get('/exists', (c) => {
    const queries = c.req.queries();
    for (const [name, values] of Object.entries(queries)) {
      if (name !== 'tanks' || values.length !== 1)
        return c.json(
          { error: 'bad_query', field: name, message: `"${name}" is not a part of this address.` },
          400,
        );
    }
    const raw = queries.tanks?.[0];
    if (raw === undefined)
      return c.json(
        { error: 'bad_query', field: 'tanks', message: 'Name the tanks to look up.' },
        400,
      );
    const asked = [...new Set(raw.split(','))];
    if (asked.length > MAX_EXISTS_IDS)
      return c.json(
        { error: 'bad_query', field: 'tanks', message: `At most ${MAX_EXISTS_IDS} tanks at once.` },
        400,
      );
    if (!asked.every((id) => ID.test(id)))
      return c.json(
        { error: 'bad_query', field: 'tanks', message: 'A tank is named by its id.' },
        400,
      );

    const found = new Set(
      db
        .select({ id: tanks.id })
        .from(tanks)
        .where(and(inArray(tanks.id, asked), isNull(tanks.removedAt)))
        .all()
        .map((row) => row.id),
    );
    return c.json({ exist: asked.filter((id) => found.has(id)) });
  });

  return routes;
}
