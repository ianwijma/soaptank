import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Connection } from '../db';
import { tanks, useCounts, users } from '../schema';
import { LIST_CACHE_SECONDS, openToAnySite, publicRead } from './public';

/**
 * The publisher page's own data (plan G, "Publisher page"; decisions 107, 108, 122). Public, like
 * the tank reads: no login, the same for everyone, cacheable, open to any site.
 *
 * | Address | Answer |
 * | --- | --- |
 * | `GET /publishers/<id>[?name=<text>]` | The publisher: id, handle, totals |
 * | `GET /tanks?publisher=<id>` | The publisher's tanks, with the same sorts, filters and "All" tier (`./tanks.ts`) |
 *
 * - **Addressed by the account's id** (decision 122): a handle can be changed freely, so it cannot
 *   address anything. The name may sit in a query part, `name`, which is ignored: it is for the
 *   person reading the link. Any other query part is refused (it would only be another cached
 *   copy of the same answer).
 * - **Totals** (decision 108): the number of tanks and the uses of them since they were published,
 *   all versions and both kinds. No 30-day figure. UNCONFIRMED reading: the totals count what the
 *   page lists, so a tank its publisher hid (decision 110) or that was removed is in neither.
 * - **Who has a page.** An account that owns at least one tank, in any state. Anyone else, and an
 *   id that is not an id, is 404: the route does not tell whether an account exists.
 */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function publisherRoutes(connection: Connection) {
  const { db } = connection;
  const routes = new Hono();
  routes.use('/publishers/*', publicRead(LIST_CACHE_SECONDS), openToAnySite);

  routes.get('/publishers/:id', (c) => {
    const id = c.req.param('id');
    const queries = c.req.queries();
    for (const [name, values] of Object.entries(queries)) {
      if (name !== 'name' || values.length !== 1)
        return c.json(
          { error: 'bad_query', field: name, message: `"${name}" is not a part of this address.` },
          400,
        );
    }
    if (!ID.test(id)) return c.json({ error: 'not_found' }, 404);

    const publisher = db
      .select({ id: users.id, handle: users.handle })
      .from(users)
      .where(
        and(
          eq(users.id, id),
          // A deleted account has no page (decision 73; the list gives it no id either).
          isNotNull(users.handle),
          sql`exists (select 1 from ${tanks} where ${tanks.ownerId} = ${users.id})`,
        ),
      )
      .get();
    if (!publisher) return c.json({ error: 'not_found' }, 404);

    // What the page lists: not removed, not hidden by the publisher.
    const listed = and(
      eq(tanks.ownerId, id),
      isNull(tanks.removedAt),
      eq(tanks.hiddenFromPublisherPage, false),
    );
    const tankCount =
      db
        .select({ n: sql<number>`count(*)` })
        .from(tanks)
        .where(listed)
        .get()?.n ?? 0;
    const useCount =
      db
        .select({ n: sql<number>`coalesce(sum(${useCounts.count}), 0)` })
        .from(useCounts)
        .innerJoin(tanks, eq(tanks.id, useCounts.tankId))
        .where(listed)
        .get()?.n ?? 0;

    return c.json({
      id: publisher.id,
      handle: publisher.handle,
      totals: { tanks: tankCount, uses: useCount },
    });
  });

  return routes;
}
