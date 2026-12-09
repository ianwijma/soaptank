import { and, eq, inArray, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Connection } from '../db';
import { tanks, users } from '../schema';
import { LIST_CACHE_SECONDS, openToAnySite, publicRead } from './public';

/**
 * Which of these tanks are still there (client work G19: the game drops a removed tank from what a
 * player holds). One request for many ids. Public, like the tank reads: no login, the same for
 * everyone, cacheable, open to any site.
 *
 * `GET /exists?tanks=<id>,<id>,...` answers
 * `{ exist: [<id>, ...], latest: { <id>: <n>, ... }, publisher: { <id>: <publisher id>, ... } }`:
 * the ids that name a tank that is published and not removed, in the order asked, each once, and
 * the newest version number of each of them (the number the tank's own page calls
 * `latestVersion`; the game notes it so a subscription can read "Upgrade" with no look at the
 * version picker, decisions 102 and 103), and the id of each one's publisher (the id the tank's own
 * page calls `publisher.id`, which a subscription made before the game kept it fills in; a tank of
 * a deleted account has none and is left out of `publisher`). `latest` and `publisher` hold only
 * tanks named in `exist`, nothing else about them, and are the same for everyone. A tank its publisher hid still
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

    // The newest version of each is the tank's own `latestVersion`, as its page gives it (the
    // data file's foreign key makes that version a row of the tank). Versions are never removed or
    // hidden one by one (a removal takes the whole tank out, above), so the version list and this
    // number cannot disagree.
    // The publisher's id is the one the tank's page gives (`publisher.id`): a deleted account has
    // none, so such a tank is named by no publisher (decision 73), as on its page.
    const rows = db
      .select({
        id: tanks.id,
        latest: tanks.latestVersion,
        publisherId: users.id,
        handle: users.handle,
      })
      .from(tanks)
      .innerJoin(users, eq(users.id, tanks.ownerId))
      .where(and(inArray(tanks.id, asked), isNull(tanks.removedAt)))
      .all();
    const newest = new Map(rows.map((row) => [row.id, row.latest]));
    const owners = new Map(
      rows.map((row) => [row.id, row.handle === null ? null : row.publisherId]),
    );
    const latest: Record<string, number> = {};
    const publisher: Record<string, string> = {};
    for (const id of asked) {
      const version = newest.get(id);
      if (version !== undefined) latest[id] = version;
      const owner = owners.get(id);
      if (owner) publisher[id] = owner;
    }
    return c.json({ exist: asked.filter((id) => newest.has(id)), latest, publisher });
  });

  return routes;
}
