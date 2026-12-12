import { and, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { writeTransaction, type Connection, type Db } from './db';
import { foldHandle, holderOfHandle } from './handle-key';
import { newId } from './ids';
import type { RemixMark } from './library';
import { packEntries, tanks, tankVersions, users } from './schema';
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
  /** The workshop tank (and version) a remix names is not there. */
  | { ok: false; error: 'bad_remix' }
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
  /** The terms version the publisher saw (decision 95); null when the game sent none. */
  termsVersion: string | null;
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
  input: PublishInput & { name: string; handle: string | undefined; remixOf?: RemixMark },
): PublishFailure | Published {
  const { ownerId, tank, changeNote, termsVersion, now, perDay, name, handle, remixOf } = input;
  try {
    return writeTransaction(connection, (tx): PublishFailure | Published => {
      const owner = tx.select().from(users).where(eq(users.id, ownerId)).get();
      if (!owner || owner.deletedAt !== null) return { ok: false, error: 'not_found' };
      // A workshop original has to be there, with that version; a removed one still is (its row stays).
      if (
        remixOf?.kind === 'workshop' &&
        !tx
          .select({ n: sql<number>`1` })
          .from(tankVersions)
          .where(
            and(eq(tankVersions.tankId, remixOf.id), eq(tankVersions.version, remixOf.version)),
          )
          .get()
      )
        return { ok: false, error: 'bad_remix' };
      const used = publishesToday(tx, ownerId, now);
      const capped = capRefusal(now, perDay, used);
      if (capped) return capped;

      let publisherHandle = owner.handle;
      if (publisherHandle === null) {
        if (handle === undefined) return { ok: false, error: 'handle_required' };
        if (holderOfHandle(tx, handle)) return { ok: false, error: 'handle_taken' };
        tx.update(users)
          .set({ handle, handleKey: foldHandle(handle) })
          .where(eq(users.id, ownerId))
          .run();
        creditBlankPackEntries(tx, ownerId, handle);
        publisherHandle = handle;
      } else if (handle !== undefined) {
        return { ok: false, error: 'handle_already_set' };
      }

      const id = newId();
      // The tank's pointer to its latest version is checked at the commit, so the order is free.
      tx.insert(tanks)
        .values({
          id,
          ownerId,
          name,
          latestVersion: 1,
          createdAt: now,
          updatedAt: now,
          remixOfTankId: remixOf?.kind === 'workshop' ? remixOf.id : null,
          remixOfVersion: remixOf?.kind === 'workshop' ? remixOf.version : null,
          remixOfBuiltin: remixOf?.kind === 'builtin' ? remixOf.id : null,
        })
        .run();
      tx.insert(tankVersions)
        .values({
          tankId: id,
          version: 1,
          changeNote,
          termsVersion,
          publishedAt: now,
          ...versionFieldsOf(tank),
        })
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
  const { ownerId, tank, changeNote, termsVersion, now, perDay, tankId } = input;
  return writeTransaction(connection, (tx): PublishFailure | Published => {
    const row = tx
      .select({ tank: tanks, handle: users.handle })
      .from(tanks)
      .innerJoin(users, eq(users.id, tanks.ownerId))
      .where(eq(tanks.id, tankId))
      .get();
    if (!row) return { ok: false, error: 'not_found' };
    // Only the owner may know a removed tank is there: to anyone else it is not found.
    if (row.tank.ownerId !== ownerId)
      return { ok: false, error: row.tank.removedAt === null ? 'not_yours' : 'not_found' };
    if (row.tank.removedAt !== null) return { ok: false, error: 'removed' };
    // Having published a tank, the account has a handle; a missing one cannot be credited.
    if (row.handle === null) return { ok: false, error: 'handle_required' };
    const used = publishesToday(tx, ownerId, now);
    const capped = capRefusal(now, perDay, used);
    if (capped) return capped;

    const version = row.tank.latestVersion + 1;
    tx.insert(tankVersions)
      .values({
        tankId,
        version,
        changeNote,
        termsVersion,
        publishedAt: now,
        ...versionFieldsOf(tank),
      })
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

/**
 * Gives the account's handle to the pack copies of its tanks that have none: the ones that lost
 * their credit when the account was deleted (decision 81). A copy that has a handle keeps the one
 * it was built with: a pack says who published a tank as it was that week.
 */
export function creditBlankPackEntries(
  tx: Pick<Db, 'update'>,
  userId: string,
  handle: string,
): void {
  tx.update(packEntries)
    .set({ publisherHandle: handle })
    .where(
      and(
        isNull(packEntries.publisherHandle),
        inArray(
          packEntries.tankId,
          sql`(select ${tanks.id} from ${tanks} where ${tanks.ownerId} = ${userId})`,
        ),
      ),
    )
    .run();
}

/**
 * Changes the handle of an account to another (decision 121: freely, still unique whatever the
 * case). The same text in another case is a change too, and the account's own handle is not
 * "taken" by the account itself. Returns the handle now held, or `handle_taken`.
 */
export function changeHandle(
  connection: Pick<Connection, 'db'>,
  userId: string,
  handle: string,
): { ok: true; handle: string } | { ok: false; error: 'handle_taken' | 'not_found' } {
  try {
    return writeTransaction(connection, (tx) => {
      const account = tx.select().from(users).where(eq(users.id, userId)).get();
      if (!account || account.deletedAt !== null)
        return { ok: false as const, error: 'not_found' as const };
      const other = holderOfHandle(tx, handle);
      if (other && other.id !== userId)
        return { ok: false as const, error: 'handle_taken' as const };
      tx.update(users)
        .set({ handle, handleKey: foldHandle(handle) })
        .where(eq(users.id, userId))
        .run();
      creditBlankPackEntries(tx, userId, handle);
      return { ok: true as const, handle };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: 'handle_taken' };
    throw error;
  }
}

/** Hides or shows a tank on its publisher's page (decision 110). Returns false when it is not theirs. */
export function setHidden(
  connection: Pick<Connection, 'db'>,
  ownerId: string,
  tankId: string,
  hidden: boolean,
): 'ok' | 'not_found' | 'not_yours' | 'removed' {
  return writeTransaction(connection, (tx) => {
    const row = tx.select().from(tanks).where(eq(tanks.id, tankId)).get();
    if (!row) return 'not_found';
    // Only the owner may know a removed tank is there: to anyone else it is not found.
    if (row.ownerId !== ownerId) return row.removedAt === null ? 'not_yours' : 'not_found';
    if (row.removedAt !== null) return 'removed';
    tx.update(tanks).set({ hiddenFromPublisherPage: hidden }).where(eq(tanks.id, tankId)).run();
    return 'ok';
  });
}
