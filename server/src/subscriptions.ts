import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { SUBSCRIPTIONS_MAX } from '../../src/game/core/subscriptions';
import { writeTransaction, type Connection } from './db';
import { librarySubscriptions, tanks, tankVersions } from './schema';

/**
 * The account's subscriptions (workstream G, "Library"; decisions 102, 114, 166, 185): the
 * workshop tanks a player is subscribed to, which follow the account to other devices like the
 * private library does (decision 168). A subscription is a reference: the tank, the version the
 * player holds, the newest version they have seen and, for a tank that came in with the weekly
 * pack, the pack's date. The code, the name and the figures are read from the workshop, never
 * kept here. The held weekly pack is not a record of its own: it is the tanks that carry a pack
 * date, as on the device (`installedWeek`); the "keep" ticks of a switch are not kept, only their
 * effect (a kept tank loses its pack date, so it is a change to that tank).
 *
 * - **The most** an account holds is `SUBSCRIPTIONS_MAX`, the number a device keeps.
 *   UNCONFIRMED: no decision names a limit.
 * - **A tank** can be subscribed to when it is published and not removed, at a version it has. A
 *   tank its publisher hid still can (decision 110: subscribers keep it). A tank that moderation
 *   removed is the same as one that never was: nothing says which of the two.
 * - **A subscription that is there already** is replaced in place (a picked version, a version seen,
 *   the pack date taken off); `changedAt` moves only when something changed.
 */
export { SUBSCRIPTIONS_MAX };

export interface AccountSubscription {
  /** The workshop's id of the tank. */
  id: string;
  version: number;
  seenVersion: number;
  /** The date of the weekly pack it came in with, or null for a tank the player chose. */
  pack: string | null;
  /** When it was last changed (milliseconds): the game's sync reads it as the time of the change. */
  changedAt: number;
}

const columns = {
  id: librarySubscriptions.tankId,
  version: librarySubscriptions.version,
  seenVersion: librarySubscriptions.seenVersion,
  pack: librarySubscriptions.pack,
  changedAt: librarySubscriptions.changedAt,
};

/** The account's subscriptions, in the order they were subscribed to (the order of the library). */
export function listSubscriptions(
  connection: Pick<Connection, 'db'>,
  userId: string,
): AccountSubscription[] {
  return connection.db
    .select(columns)
    .from(librarySubscriptions)
    .where(eq(librarySubscriptions.userId, userId))
    .orderBy(asc(librarySubscriptions.createdAt), asc(librarySubscriptions.tankId))
    .all();
}

export interface SubscriptionInput {
  version: number;
  seenVersion: number;
  pack: string | null;
}

export type PutResult =
  | { ok: true; created: boolean; subscription: AccountSubscription }
  /** No such tank (or removed), or the tank has no such version. */
  | { ok: false; error: 'not_found' }
  /** The newest version seen is higher than the tank's newest. */
  | { ok: false; error: 'bad_seen' }
  | { ok: false; error: 'subscriptions_full' }
  /** A new subscription to the account's own tank (docs/decisions.md 178). */
  | { ok: false; error: 'own_tank' };

/**
 * Subscribes the account to a tank, or replaces what it holds of it (already checked for shape).
 * One transaction: the cap, the tank's state and the write cannot drift apart.
 */
export function putSubscription(
  connection: Pick<Connection, 'db'>,
  userId: string,
  tankId: string,
  input: SubscriptionInput,
  now: number,
): PutResult {
  return writeTransaction(connection, (tx): PutResult => {
    const tank = tx
      .select({ latest: tanks.latestVersion, ownerId: tanks.ownerId })
      .from(tanks)
      .where(and(eq(tanks.id, tankId), isNull(tanks.removedAt)))
      .get();
    if (!tank) return { ok: false, error: 'not_found' };
    const version = tx
      .select({ version: tankVersions.version })
      .from(tankVersions)
      .where(and(eq(tankVersions.tankId, tankId), eq(tankVersions.version, input.version)))
      .get();
    if (!version) return { ok: false, error: 'not_found' };
    if (input.seenVersion > tank.latest) return { ok: false, error: 'bad_seen' };

    const held = tx
      .select({ ...columns, createdAt: librarySubscriptions.createdAt })
      .from(librarySubscriptions)
      .where(and(eq(librarySubscriptions.userId, userId), eq(librarySubscriptions.tankId, tankId)))
      .get();
    if (held) {
      const same =
        held.version === input.version &&
        held.seenVersion === input.seenVersion &&
        held.pack === input.pack;
      if (same) return { ok: true, created: false, subscription: pick(held) };
      tx.update(librarySubscriptions)
        .set({
          version: input.version,
          seenVersion: input.seenVersion,
          pack: input.pack,
          changedAt: now,
        })
        .where(
          and(eq(librarySubscriptions.userId, userId), eq(librarySubscriptions.tankId, tankId)),
        )
        .run();
      return {
        ok: true,
        created: false,
        subscription: { ...pick(held), ...input, changedAt: now },
      };
    }

    // An old self-subscription (above) keeps syncing; a new one is refused (docs/decisions.md 178).
    if (tank.ownerId === userId) return { ok: false, error: 'own_tank' };

    const heldCount = tx
      .select({ n: count() })
      .from(librarySubscriptions)
      .where(eq(librarySubscriptions.userId, userId))
      .get()!.n;
    if (heldCount >= SUBSCRIPTIONS_MAX) return { ok: false, error: 'subscriptions_full' };
    tx.insert(librarySubscriptions)
      .values({ userId, tankId, ...input, createdAt: now, changedAt: now })
      .run();
    return {
      ok: true,
      created: true,
      subscription: { id: tankId, ...input, changedAt: now },
    };
  });
}

const pick = (row: AccountSubscription): AccountSubscription => ({
  id: row.id,
  version: row.version,
  seenVersion: row.seenVersion,
  pack: row.pack,
  changedAt: row.changedAt,
});

/** Removes one subscription of the account. False: it holds no such tank. */
export function removeSubscription(
  connection: Pick<Connection, 'db'>,
  userId: string,
  tankId: string,
): boolean {
  return (
    connection.db
      .delete(librarySubscriptions)
      .where(and(eq(librarySubscriptions.userId, userId), eq(librarySubscriptions.tankId, tankId)))
      .returning({ id: librarySubscriptions.tankId })
      .all().length > 0
  );
}
