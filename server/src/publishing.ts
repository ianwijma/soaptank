import { and, eq, gte, sql } from 'drizzle-orm';
import type { Connection, Db } from './db';
import { newId } from './ids';
import { putCreditBack } from './accounts';
import { tanks, tankVersions, users } from './schema';
import { versionFieldsOf, type CheckedTank } from './tank-submission';

/**
 * Publishing: the one place that writes a tank or a new version (plan G, "Publishing and versions";
 * decisions 120 to 126). A plain function on the database, called by `routes/publish.ts`. It decides
 * nothing about who may publish: the route has checked the permission and the text. It does check
 * what only the database can say, in one transaction, so two requests cannot both pass:
 *
 * - the daily cap (decision 125): publishes of the account in the UTC day so far, counted from the
 *   versions themselves, so nothing can drift from what was really published;
 * - the handle: picked with the first publish, unique whatever the case (decision 121);
 * - that a new version goes to a tank the account owns and that is not removed.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The start of the UTC day a moment is in. */
export const dayStart = (now: number) => Math.floor(now / DAY_MS) * DAY_MS;

/** How many tanks and versions the account has published so far in this UTC day. */
export function publishesToday(db: Pick<Db, 'select'>, ownerId: string, now: number): number {
  return (
    db
      .select({ n: sql<number>`count(*)` })
      .from(tankVersions)
      .innerJoin(tanks, eq(tanks.id, tankVersions.tankId))
      .where(and(eq(tanks.ownerId, ownerId), gte(tankVersions.publishedAt, dayStart(now))))
      .get()?.n ?? 0
  );
}

export type PublishFailure =
  /** The cap is used up; `retryAfterSeconds` runs to the next UTC midnight. */
  | { ok: false; error: 'daily_cap'; retryAfterSeconds: number }
  | { ok: false; error: 'handle_required' | 'handle_already_set' | 'handle_taken' }
  | { ok: false; error: 'not_found' | 'not_yours' | 'removed' };

export interface Published {
  ok: true;
  id: string;
  name: string;
  version: number;
  publishedAt: number;
  publisherHandle: string;
  /** What is left of today's cap. */
  publishesLeftToday: number;
}

export interface PublishInput {
  ownerId: string;
  tank: CheckedTank;
  changeNote: string | null;
  now: number;
  /** The cap now in force (the `publishes-per-day` setting). */
  perDay: number;
}

/** Whole seconds from a moment to the next midnight UTC, at least one. */
export const secondsToMidnight = (now: number) =>
  Math.max(1, Math.ceil((dayStart(now) + DAY_MS - now) / 1000));

const capRefusal = (now: number, perDay: number, used: number): PublishFailure | null =>
  used >= perDay
    ? { ok: false, error: 'daily_cap', retryAfterSeconds: secondsToMidnight(now) }
    : null;

/** Whether an error is the database refusing a second account with the same handle. */
const isUniqueViolation = (error: unknown) =>
  error instanceof Error && /UNIQUE constraint failed: users\.handle/i.test(error.message);

/**
 * Publishes a new tank: the tank, its first version and, for an account without one, its handle.
 * `handle` is what the request named (already through the text rules), or undefined.
 */
export function publishNewTank(
  connection: Pick<Connection, 'db'>,
  input: PublishInput & { name: string; handle: string | undefined },
): PublishFailure | Published {
  const { ownerId, tank, changeNote, now, perDay, name, handle } = input;
  try {
    return connection.db.transaction((tx): PublishFailure | Published => {
      const owner = tx.select().from(users).where(eq(users.id, ownerId)).get();
      if (!owner || owner.deletedAt !== null) return { ok: false, error: 'not_found' };
      const used = publishesToday(tx, ownerId, now);
      const capped = capRefusal(now, perDay, used);
      if (capped) return capped;

      let publisherHandle = owner.handle;
      if (publisherHandle === null) {
        if (handle === undefined) return { ok: false, error: 'handle_required' };
        const taken = tx.select({ id: users.id }).from(users).where(eq(users.handle, handle)).get();
        if (taken) return { ok: false, error: 'handle_taken' };
        tx.update(users).set({ handle }).where(eq(users.id, ownerId)).run();
        // A pack copy of this account's tanks that lost its credit when the account was deleted.
        putCreditBack(tx, ownerId, handle);
        publisherHandle = handle;
      } else if (handle !== undefined) {
        return { ok: false, error: 'handle_already_set' };
      }

      const id = newId();
      // The tank's pointer to its latest version is checked at the commit, so the order is free.
      tx.insert(tanks)
        .values({ id, ownerId, name, latestVersion: 1, createdAt: now, updatedAt: now })
        .run();
      tx.insert(tankVersions)
        .values({ tankId: id, version: 1, changeNote, publishedAt: now, ...versionFieldsOf(tank) })
        .run();
      return {
        ok: true,
        id,
        name,
        version: 1,
        publishedAt: now,
        publisherHandle,
        publishesLeftToday: perDay - used - 1,
      };
    });
  } catch (error) {
    // Two accounts picking the same handle at once: the unique index has the last word.
    if (isUniqueViolation(error)) return { ok: false, error: 'handle_taken' };
    throw error;
  }
}

/** Publishes a new version of a tank of the account (decision: the name never changes, 109). */
export function publishNewVersion(
  connection: Pick<Connection, 'db'>,
  input: PublishInput & { tankId: string },
): PublishFailure | Published {
  const { ownerId, tank, changeNote, now, perDay, tankId } = input;
  return connection.db.transaction((tx): PublishFailure | Published => {
    const row = tx
      .select({ tank: tanks, handle: users.handle })
      .from(tanks)
      .innerJoin(users, eq(users.id, tanks.ownerId))
      .where(eq(tanks.id, tankId))
      .get();
    if (!row) return { ok: false, error: 'not_found' };
    if (row.tank.ownerId !== ownerId) return { ok: false, error: 'not_yours' };
    if (row.tank.removedAt !== null) return { ok: false, error: 'removed' };
    // Having published a tank, the account has a handle; a missing one cannot be credited.
    if (row.handle === null) return { ok: false, error: 'handle_required' };
    const used = publishesToday(tx, ownerId, now);
    const capped = capRefusal(now, perDay, used);
    if (capped) return capped;

    const version = row.tank.latestVersion + 1;
    tx.insert(tankVersions)
      .values({ tankId, version, changeNote, publishedAt: now, ...versionFieldsOf(tank) })
      .run();
    tx.update(tanks)
      .set({ latestVersion: version, updatedAt: now })
      .where(eq(tanks.id, tankId))
      .run();
    return {
      ok: true,
      id: tankId,
      name: row.tank.name,
      version,
      publishedAt: now,
      publisherHandle: row.handle,
      publishesLeftToday: perDay - used - 1,
    };
  });
}
