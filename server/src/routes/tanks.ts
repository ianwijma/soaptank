import { and, asc, desc, eq, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { Hono } from 'hono';
import { designPartsFromBuild } from '../../../src/game/core/tank-build';
import { decodeBuildCode } from '../../../src/game/core/tank-code-v2';
import { TIER_COUNT } from '../../../src/game/core/tiers';
import { MAX_SEARCH_LENGTH, normalSearch } from '../../../src/game/core/workshop-api';
import { usableFromLevel } from '../../../src/game/simulation/tank-stats';
import type { Connection } from '../db';
import { tanks, tankVersions, useCounts, users } from '../schema';
import { LIST_CACHE_SECONDS, openToAnySite, publicRead } from './public';

/**
 * The workshop's public reads of tanks (plan, workstream G, "Browse", "Tank page"):
 *
 * | Address | Answer |
 * | --- | --- |
 * | `GET /tanks[?tier=<n>][&type=player\|enemy\|both][&q=<text>][&publisher=<id>][&sort=<sort>][&page=<n>]` | One page of cards |
 * | `GET /tanks/<id>` | One tank: latest version, every version's note |
 * | `GET /tanks/<id>/versions/<n>` | The same tank, with that version |
 *
 * They are public: no login is read, the answer is the same for everyone, Cloudflare may keep it
 * for a short time and any site may read it (`./public.ts`). A removed tank is not here for
 * anyone: nothing is erased, but the public routes answer as if it did not exist.
 *
 * The API's own addresses are not the game's page addresses (`/workshop/tank/<id>`): the pages
 * are on the game's host. The names `tanks`, `versions`, `sort` values and the page size below are
 * UNCONFIRMED starting choices; the plan fixes the page addresses, not the API's.
 */

/** Cards on one page. UNCONFIRMED starting value. */
export const PAGE_SIZE = 20;
/** The furthest page that is answered, so no one asks for an offset the table cannot use. */
export const MAX_PAGE = 1000;
// The longest search text, and its one spelling, are the game client's too (`core/workshop-api.ts`).
export { MAX_SEARCH_LENGTH };
/** "Recent" use is the past 30 days, today included. */
export const RECENT_DAYS = 30;

/** The sorts of the plan: newest, latest updated, most used overall, most used recently. */
export const SORTS = ['newest', 'updated', 'most-used', 'most-used-recent'] as const;
export type Sort = (typeof SORTS)[number];
export const DEFAULT_SORT: Sort = 'newest';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/**
 * A whole number in its one spelling: no sign, no leading zero. `01` and `1` would be two cached
 * addresses for one answer, and a purge by address would only clear one of them.
 */
const WHOLE_NUMBER = /^[1-9]\d{0,8}$/;

/** The day (`YYYY-MM-DD`, UTC) the recent window starts on. */
export function recentFromDay(now: number): string {
  return new Date(now - (RECENT_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
}

/** Today (`YYYY-MM-DD`, UTC): a count dated after it is not use so far. */
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

class BadQuery extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

/** What a list address asks for, read strictly: a wrong or unknown part is refused, not ignored. */
interface ListQuery {
  /** Absent: every tier (decision 107, the "All" choice). */
  tier: number | undefined;
  /**
   * `player` and `enemy` keep a tank marked for that role, one marked for both included; `both`
   * keeps only tanks marked for both (decision 99). UNCONFIRMED reading: the decision does not say
   * whether "Player" leaves out the tanks that are also for enemies.
   */
  type: 'player' | 'enemy' | 'both' | undefined;
  /** What the search box typed (decision 98): a part of a tank's name or of its publisher's handle. */
  q: string | undefined;
  /** The publisher's id (decision 122). */
  publisher: string | undefined;
  sort: Sort;
  page: number;
}

/**
 * Reads the address of a list. Unknown and repeated parts are refused: they could only be a typo
 * or a way to make endless distinct addresses that the cache cannot help with.
 */
export function readListQuery(queries: Record<string, string[]>): ListQuery {
  const known = ['tier', 'type', 'q', 'publisher', 'sort', 'page'];
  for (const [name, values] of Object.entries(queries)) {
    if (!known.includes(name)) throw new BadQuery(name, `"${name}" is not a part of this address.`);
    if (values.length !== 1) throw new BadQuery(name, `"${name}" is given more than once.`);
  }
  const one = (name: string) => queries[name]?.[0];

  const rawTier = one('tier');
  let tier: number | undefined;
  if (rawTier !== undefined) {
    tier = WHOLE_NUMBER.test(rawTier) ? Number(rawTier) : Number.NaN;
    if (!(tier >= 1 && tier <= TIER_COUNT))
      throw new BadQuery('tier', `The tier is a whole number from 1 to ${TIER_COUNT}.`);
  }

  const rawType = one('type');
  if (rawType !== undefined && rawType !== 'player' && rawType !== 'enemy' && rawType !== 'both')
    throw new BadQuery('type', 'The type is "player", "enemy" or "both".');

  const q = one('q');
  if (q !== undefined && (q === '' || q.length > MAX_SEARCH_LENGTH))
    throw new BadQuery('q', `The search is 1 to ${MAX_SEARCH_LENGTH} characters.`);
  // One spelling for one answer, so the cache and a purge by address see one address: the text
  // is already what `normalSearch` makes of it.
  if (q !== undefined && q !== normalSearch(q))
    throw new BadQuery(
      'q',
      'The search is in its one spelling: trimmed, one space, A to Z in lower case.',
    );

  const publisher = one('publisher');
  if (publisher !== undefined && !ID.test(publisher))
    throw new BadQuery('publisher', 'The publisher is an id.');

  const rawSort = one('sort') ?? DEFAULT_SORT;
  if (!(SORTS as readonly string[]).includes(rawSort))
    throw new BadQuery('sort', `The sort is one of ${SORTS.join(', ')}.`);

  const rawPage = one('page') ?? '1';
  const page = WHOLE_NUMBER.test(rawPage) ? Number(rawPage) : Number.NaN;
  if (!(page >= 1 && page <= MAX_PAGE))
    throw new BadQuery('page', `The page is a whole number from 1 to ${MAX_PAGE}.`);

  return { tier, type: rawType, q, publisher, sort: rawSort as Sort, page };
}

/** The level from which a player can use the tank, or null (an enemy-only tank, or no level fits). */
function fromLevel(code: string, tier: number, player: boolean): number | null {
  if (!player) return null;
  try {
    // The first level a player can use it, once the first boss is beaten: tier 7 is usable at level 6.
    return usableFromLevel(tier, designPartsFromBuild(decodeBuildCode(code)), true);
  } catch {
    return null;
  }
}

/** The stored stats, as the object they were made from; nothing when the text is not JSON. */
function parseStats(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Overall and recent use of a tank, all versions and both kinds together. */
function useFigures(now: number) {
  const from = recentFromDay(now);
  const to = dayOf(now);
  return {
    total: sql<number>`coalesce((select sum(${useCounts.count}) from ${useCounts} where ${useCounts.tankId} = ${tanks.id}), 0)`,
    recent: sql<number>`coalesce((select sum(${useCounts.count}) from ${useCounts} where ${useCounts.tankId} = ${tanks.id} and ${useCounts.day} >= ${from} and ${useCounts.day} <= ${to}), 0)`,
  };
}

/**
 * The publisher as the public sees it: the id the publisher's page is addressed by (decision 122)
 * and the handle. A deleted account has neither: it shows as "deleted user", with no page to go
 * to (decision 73).
 */
const publisherOf = (id: string, handle: string | null) =>
  handle === null ? { id: null, handle: null } : { id, handle };

/** The tank a remix was made from, as its row has it joined to the original's row (`original`). */
const original = alias(tanks, 'original');
const remixColumns = {
  remixTankId: tanks.remixOfTankId,
  remixVersion: tanks.remixOfVersion,
  remixBuiltin: tanks.remixOfBuiltin,
  remixName: original.name,
  remixRemovedAt: original.removedAt,
};
const withOriginal = eq(original.id, tanks.remixOfTankId);

/**
 * The remix mark as the public sees it (decisions 71, 80, 81, 83): a built-in by its id (its name is
 * the game's catalog's); a workshop tank by its id, the exact version, and its name (names never
 * change, decision 109, and the row stays when the tank is removed) with `removed: true` once it is.
 * Absent for a tank that is no remix.
 */
function remixOfOf(row: {
  remixTankId: string | null;
  remixVersion: number | null;
  remixBuiltin: string | null;
  remixName: string | null;
  remixRemovedAt: number | null;
}) {
  if (row.remixBuiltin !== null) return { remixOf: { kind: 'builtin', id: row.remixBuiltin } };
  if (row.remixTankId === null || row.remixVersion === null || row.remixName === null) return {};
  return {
    remixOf: {
      kind: 'workshop',
      id: row.remixTankId,
      version: row.remixVersion,
      name: row.remixName,
      ...(row.remixRemovedAt !== null ? { removed: true } : {}),
    },
  };
}

export interface TankRoutesOptions {
  /** The clock, in milliseconds. A test hands in a fixed one. */
  now?: () => number;
}

export function tankRoutes(connection: Connection, options: TankRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const { db } = connection;
  const routes = new Hono();
  // The headers first, so an answer the CORS layer gives on its own (a preflight) carries them too.
  routes.use('/tanks', publicRead(LIST_CACHE_SECONDS), openToAnySite);
  routes.use('/tanks/*', publicRead(LIST_CACHE_SECONDS), openToAnySite);

  const notFound = (c: { json: (body: unknown, status: 404) => Response }) =>
    c.json({ error: 'not_found' }, 404);

  routes.get('/tanks', (c) => {
    let query: ListQuery;
    try {
      query = readListQuery(c.req.queries());
    } catch (error) {
      if (!(error instanceof BadQuery)) throw error;
      return c.json({ error: 'bad_query', field: error.field, message: error.message }, 400);
    }

    const uses = useFigures(now());
    // Case is not told apart, so "foam" finds "Foam Fortress". SQLite folds only the letters A to
    // Z, so the needle is folded the same way (`normalSearch`), and no other letter is.
    const needle = query.q;
    const conditions: (SQL | undefined)[] = [
      isNull(tanks.removedAt),
      // A tank its publisher hid is in no list and no search, whoever asks: it is reached by its
      // own address only (decision 110).
      eq(tanks.hiddenFromPublisherPage, false),
      query.tier === undefined ? undefined : eq(tankVersions.tier, query.tier),
      query.type === 'player' || query.type === 'both'
        ? eq(tankVersions.usableByPlayer, true)
        : undefined,
      query.type === 'enemy' || query.type === 'both'
        ? eq(tankVersions.usableAsEnemy, true)
        : undefined,
      // A deleted account has no page: its tanks are named by no publisher id (decision 73).
      query.publisher === undefined
        ? undefined
        : and(eq(users.id, query.publisher), isNotNull(users.handle)),
      // One search box over tank names and publisher handles (decision 98).
      needle === undefined
        ? undefined
        : or(
            sql`instr(lower(${tanks.name}), ${needle}) > 0`,
            sql`instr(lower(${users.handle}), ${needle}) > 0`,
          ),
    ];
    const where = and(...conditions);
    const order = {
      newest: [desc(tanks.createdAt)],
      updated: [desc(tanks.updatedAt)],
      'most-used': [desc(uses.total)],
      'most-used-recent': [desc(uses.recent)],
    }[query.sort];

    const total =
      db
        .select({ n: sql<number>`count(*)` })
        .from(tanks)
        .innerJoin(
          tankVersions,
          and(eq(tankVersions.tankId, tanks.id), eq(tankVersions.version, tanks.latestVersion)),
        )
        .innerJoin(users, eq(users.id, tanks.ownerId))
        .where(where)
        .get()?.n ?? 0;
    const rows = db
      .select({
        id: tanks.id,
        name: tanks.name,
        publisherId: users.id,
        handle: users.handle,
        version: tankVersions.version,
        code: tankVersions.code,
        tier: tankVersions.tier,
        enemy: tankVersions.usableAsEnemy,
        player: tankVersions.usableByPlayer,
        createdAt: tanks.createdAt,
        updatedAt: tanks.updatedAt,
        usesTotal: uses.total,
        usesRecent: uses.recent,
        ...remixColumns,
      })
      .from(tanks)
      .innerJoin(
        tankVersions,
        and(eq(tankVersions.tankId, tanks.id), eq(tankVersions.version, tanks.latestVersion)),
      )
      .innerJoin(users, eq(users.id, tanks.ownerId))
      .leftJoin(original, withOriginal)
      .where(where)
      // Equal figures keep one order: the newest first, then the id.
      .orderBy(...order, desc(tanks.createdAt), asc(tanks.id))
      .limit(PAGE_SIZE)
      .offset((query.page - 1) * PAGE_SIZE)
      .all();

    return c.json({
      page: query.page,
      pageSize: PAGE_SIZE,
      total,
      // Never says "more" past the last page that is answered.
      hasMore: query.page < MAX_PAGE && query.page * PAGE_SIZE < total,
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        publisher: publisherOf(row.publisherId, row.handle),
        version: row.version,
        code: row.code,
        tier: row.tier,
        fromLevel: fromLevel(row.code, row.tier, row.player),
        usableAsEnemy: row.enemy,
        usableByPlayer: row.player,
        uses: { total: row.usesTotal, recent: row.usesRecent },
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        ...remixOfOf(row),
      })),
    });
  });

  /** One tank with the version asked for (the latest when none is), or null if it is not public. */
  function tankPage(id: string, wanted?: number) {
    if (!ID.test(id)) return null;
    const uses = useFigures(now());
    const tank = db
      .select({
        id: tanks.id,
        name: tanks.name,
        publisherId: users.id,
        handle: users.handle,
        latestVersion: tanks.latestVersion,
        createdAt: tanks.createdAt,
        updatedAt: tanks.updatedAt,
        usesTotal: uses.total,
        usesRecent: uses.recent,
        ...remixColumns,
      })
      .from(tanks)
      .innerJoin(users, eq(users.id, tanks.ownerId))
      .leftJoin(original, withOriginal)
      .where(and(eq(tanks.id, id), isNull(tanks.removedAt)))
      .get();
    if (!tank) return null;
    const versions = db
      .select()
      .from(tankVersions)
      .where(eq(tankVersions.tankId, id))
      .orderBy(asc(tankVersions.version))
      .all();
    const shown = versions.find((v) => v.version === (wanted ?? tank.latestVersion));
    if (!shown) return null;
    return {
      id: tank.id,
      name: tank.name,
      publisher: publisherOf(tank.publisherId, tank.handle),
      latestVersion: tank.latestVersion,
      uses: { total: tank.usesTotal, recent: tank.usesRecent },
      createdAt: tank.createdAt,
      updatedAt: tank.updatedAt,
      ...remixOfOf(tank),
      version: {
        version: shown.version,
        code: shown.code,
        tier: shown.tier,
        fromLevel: fromLevel(shown.code, shown.tier, shown.usableByPlayer),
        usableAsEnemy: shown.usableAsEnemy,
        usableByPlayer: shown.usableByPlayer,
        changeNote: shown.changeNote,
        publishedAt: shown.publishedAt,
        stats: parseStats(shown.stats),
        statsVersion: shown.statsVersion,
      },
      versions: versions.map((v) => ({
        version: v.version,
        changeNote: v.changeNote,
        publishedAt: v.publishedAt,
        tier: v.tier,
        usableAsEnemy: v.usableAsEnemy,
        usableByPlayer: v.usableByPlayer,
      })),
    };
  }

  // A tank's address has one spelling: any query part would be another cached copy of the same
  // answer that a purge by address misses, so it is refused.
  const withQuery = (c: { req: { url: string } }) => new URL(c.req.url).search !== '';
  const noQuery = (c: { json: (body: unknown, status: 400) => Response }) =>
    c.json({ error: 'bad_query', field: '', message: 'This address takes no query.' }, 400);

  routes.get('/tanks/:id', (c) => {
    if (withQuery(c)) return noQuery(c);
    const page = tankPage(c.req.param('id'));
    return page ? c.json(page) : notFound(c);
  });

  routes.get('/tanks/:id/versions/:n', (c) => {
    if (withQuery(c)) return noQuery(c);
    const raw = c.req.param('n');
    const wanted = WHOLE_NUMBER.test(raw) ? Number(raw) : Number.NaN;
    const page = wanted >= 1 ? tankPage(c.req.param('id'), wanted) : null;
    return page ? c.json(page) : notFound(c);
  });

  return routes;
}
