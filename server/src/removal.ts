import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Connection } from './db';
import { packEntries, packs, tanks, tankVersions } from './schema';

/**
 * What a removed tank leaves behind (plan, workstream G, "Removal hides, it never erases"): the rows
 * stay, every public answer leaves the tank out, and the addresses that held it are purged.
 */

/**
 * The paths of the API that hold a tank, to purge when it is removed or restored: the tank and each
 * of its versions, the page of its publisher (`/publishers/<id>`: its totals and, through the list
 * query, nothing else a path can name), and the weekly packs that hold a copy of it (`/packs` and
 * `/packs/<week>`; a pack is cached for a day, so without this a removed tank would stay in a
 * cached pack for up to a day). The list addresses (`/tanks?...`) and `/exists?...` are not here:
 * they come in too many variants to name, and rely on their short cache time (60 seconds).
 */
export function purgePathsOfTank(connection: Pick<Connection, 'db'>, tankId: string): string[] {
  const versions = connection.db
    .select({ version: tankVersions.version })
    .from(tankVersions)
    .where(eq(tankVersions.tankId, tankId))
    .orderBy(asc(tankVersions.version))
    .all();
  const owner = connection.db
    .select({ id: tanks.ownerId })
    .from(tanks)
    .where(eq(tanks.id, tankId))
    .get();
  const weeks = connection.db
    .selectDistinct({ week: packs.week })
    .from(packEntries)
    .innerJoin(packs, eq(packs.id, packEntries.packId))
    .where(eq(packEntries.tankId, tankId))
    .orderBy(asc(packs.week))
    .all();
  return [
    `/tanks/${tankId}`,
    ...versions.map((v) => `/tanks/${tankId}/versions/${v.version}`),
    ...(owner ? [`/publishers/${owner.id}`] : []),
    ...(weeks.length > 0 ? ['/packs', ...weeks.map((w) => `/packs/${w.week}`)] : []),
  ];
}

/**
 * The paths to purge when an account is deleted, returns or is erased: its handle is hidden or put
 * back on every tank it published, so each tank's addresses change, and so does its own page. Each
 * path once.
 */
export function purgePathsOfAccount(connection: Pick<Connection, 'db'>, userId: string): string[] {
  const owned = connection.db
    .select({ id: tanks.id })
    .from(tanks)
    .where(eq(tanks.ownerId, userId))
    .orderBy(asc(tanks.id))
    .all();
  return [
    ...new Set([
      `/publishers/${userId}`,
      ...owned.flatMap((tank) => purgePathsOfTank(connection, tank.id)),
    ]),
  ];
}

/**
 * The entries of a built pack that may be shown: those whose tank is not removed. A pack keeps its
 * own copy of each tank for good (its rows never change), so removal cannot work by editing the
 * pack; every route that serves a pack reads its entries through this, so a removed tank "leaves
 * every pack" at once and comes back with a restore, in the same place and rank it had.
 */
export function livePackEntries(connection: Pick<Connection, 'db'>, packId: string) {
  return connection.db
    .select({
      tier: packEntries.tier,
      rank: packEntries.rank,
      tankId: packEntries.tankId,
      version: packEntries.version,
      name: packEntries.name,
      publisherHandle: packEntries.publisherHandle,
      code: packEntries.code,
    })
    .from(packEntries)
    .innerJoin(tanks, eq(tanks.id, packEntries.tankId))
    .where(and(eq(packEntries.packId, packId), isNull(tanks.removedAt)))
    .orderBy(asc(packEntries.tier), asc(packEntries.rank))
    .all();
}
