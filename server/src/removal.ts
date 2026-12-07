import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Connection } from './db';
import { packEntries, tanks, tankVersions } from './schema';

/**
 * What a removed tank leaves behind (plan, workstream G, "Removal hides, it never erases"): the rows
 * stay, every public answer leaves the tank out, and the addresses that held it are purged.
 */

/**
 * The paths of the API that hold a tank, to purge when it is removed or restored: the tank and each
 * of its versions. The publisher page, the packs that hold it and the list addresses are not here:
 * the lists rely on their short cache time (they come in too many variants to name), and the
 * publisher and pack routes add their own paths when they exist (G7, G11, G12).
 */
export function purgePathsOfTank(connection: Pick<Connection, 'db'>, tankId: string): string[] {
  const versions = connection.db
    .select({ version: tankVersions.version })
    .from(tankVersions)
    .where(eq(tankVersions.tankId, tankId))
    .orderBy(asc(tankVersions.version))
    .all();
  return [`/tanks/${tankId}`, ...versions.map((v) => `/tanks/${tankId}/versions/${v.version}`)];
}

/**
 * The paths to purge when an account is deleted, returns or is erased: its handle is hidden or put
 * back on every tank it published, so each tank's addresses change. (The publisher page and the
 * packs add their own paths when they exist, as for a removal.)
 */
export function purgePathsOfAccount(connection: Pick<Connection, 'db'>, userId: string): string[] {
  const owned = connection.db
    .select({ id: tanks.id })
    .from(tanks)
    .where(eq(tanks.ownerId, userId))
    .orderBy(asc(tanks.id))
    .all();
  return owned.flatMap((tank) => purgePathsOfTank(connection, tank.id));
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
