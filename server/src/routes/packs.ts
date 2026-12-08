import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Connection } from '../db';
import { WEEKLY_PACK_KIND } from '../jobs/weekly-pack';
import { livePackEntries } from '../removal';
import { packEntries, packs, tanks } from '../schema';
import { LIST_CACHE_SECONDS, openToAnySite, publicRead } from './public';

/**
 * The weekly packs, read (plan G, "Packs"; decisions 111 and 112). Public, like the tank reads: no
 * login, the same for everyone, open to any site.
 *
 * | Address | Answer |
 * | --- | --- |
 * | `GET /packs` | The weeks that have a pack, the newest first: week, tanks per tier, when built, tank count |
 * | `GET /packs/<week>` | One pack, by the date of its Friday (`2026-12-11`): the tiers, each with its ranked tanks |
 *
 * - **Addressed by date** (decision 111). Not a date, or a date with no pack, is 400 and 404. No
 *   query part is taken: it would only be another cached copy of the same answer.
 * - **The pack's own copy.** Each tank is shown as the pack froze it: the version, name, publisher
 *   handle (null for a deleted account) and code. A tank removed by moderation is left out at
 *   read time ("a removed tank also leaves every pack") and comes back when it is restored; the
 *   ranks of the others do not move, so a gap shows where it was.
 * - **Cache.** A pack never changes, so one day (UNCONFIRMED, security design section 7). The list
 *   gains a week every Friday and shares the short time of the other lists.
 */
export const PACK_CACHE_SECONDS = 24 * 60 * 60;

const WEEK = /^\d{4}-\d{2}-\d{2}$/;

const refuseQuery = (c: { req: { url: string } }) => new URL(c.req.url).search !== '';

export function packRoutes(connection: Connection) {
  const { db } = connection;
  const routes = new Hono();
  routes.use('/packs', publicRead(LIST_CACHE_SECONDS), openToAnySite);
  routes.use('/packs/*', publicRead(PACK_CACHE_SECONDS), openToAnySite);

  const badQuery = () => ({
    error: 'bad_query' as const,
    message: 'These addresses take no query part.',
  });

  routes.get('/packs', (c) => {
    if (refuseQuery(c)) return c.json(badQuery(), 400);
    const rows = db
      .select({
        week: packs.week,
        perTier: packs.perTier,
        builtAt: packs.builtAt,
        tanks: sql<number>`count(${tanks.id})`,
      })
      .from(packs)
      .leftJoin(packEntries, eq(packEntries.packId, packs.id))
      .leftJoin(tanks, and(eq(tanks.id, packEntries.tankId), isNull(tanks.removedAt)))
      .where(eq(packs.kind, WEEKLY_PACK_KIND))
      .groupBy(packs.id)
      .orderBy(desc(packs.week))
      .all();
    return c.json({ items: rows });
  });

  routes.get('/packs/:week', (c) => {
    if (refuseQuery(c)) return c.json(badQuery(), 400);
    const week = c.req.param('week');
    // A real calendar date: 2026-02-31 reads as 2026-03-03, which is not the date that was asked.
    const asked = WEEK.test(week) ? new Date(`${week}T00:00:00Z`) : null;
    if (
      asked === null ||
      Number.isNaN(asked.getTime()) ||
      asked.toISOString().slice(0, 10) !== week
    )
      return c.json(
        { error: 'bad_week', message: 'A pack is addressed by a date: 2026-12-11.' },
        400,
      );
    const pack = db
      .select()
      .from(packs)
      .where(and(eq(packs.kind, WEEKLY_PACK_KIND), eq(packs.week, week)))
      .get();
    if (!pack) return c.json({ error: 'not_found', message: 'No pack for that week.' }, 404);

    // The entries that may be shown (a removed tank is left out), as the one place that knows.
    const rows = livePackEntries(connection, pack.id);
    const owners = new Map(
      rows.length === 0
        ? []
        : db
            .select({ id: tanks.id, ownerId: tanks.ownerId })
            .from(tanks)
            .where(
              inArray(
                tanks.id,
                rows.map((row) => row.tankId),
              ),
            )
            .all()
            .map((row) => [row.id, row.ownerId]),
    );

    const tiers: { tier: number; tanks: unknown[] }[] = [];
    for (const row of rows) {
      let tier = tiers.at(-1);
      if (tier?.tier !== row.tier) {
        tier = { tier: row.tier, tanks: [] };
        tiers.push(tier);
      }
      tier.tanks.push({
        rank: row.rank,
        id: row.tankId,
        version: row.version,
        name: row.name,
        // As the tank reads do it: a deleted account has neither an id nor a handle (decision 73).
        publisher:
          row.publisherHandle === null
            ? { id: null, handle: null }
            : { id: owners.get(row.tankId) ?? null, handle: row.publisherHandle },
        code: row.code,
      });
    }
    return c.json({ week: pack.week, perTier: pack.perTier, builtAt: pack.builtAt, tiers });
  });

  return routes;
}
