import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { scramble, unscramble, type SecretKeys } from './crypto';
import { writeTransaction, type Connection, type Db } from './db';
import { foldHandle, holderOfHandle } from './handle-key';
import { newId } from './ids';
import { bans, libraryTanks, packEntries, sessions, tanks, users } from './schema';

/**
 * The life of an account (docs/backend-security.md section 9, decisions 73 to 75, 81, 82, 86): found
 * or made at login, deleted softly, returned to, erased on request, banned and unbanned. These are
 * plain functions on the database, called by the routes; they decide nothing about who may call
 * them (that is the permission layer, `permissions.ts`).
 *
 * What a soft delete keeps, and where: the Discord id in `kept_discord_id`, the old username
 * scrambled in `kept_handle` (never returned by any route), the library and the tanks with the
 * account. The live columns are emptied, so the username is free for anybody at once.
 */

export type Account = typeof users.$inferSelect;

/** A transaction handle or the database: what the helpers below run on. */
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface LoginResult {
  /** The internal account id the session is for. */
  userId: string;
  /** Made by this login (no account had this Discord id). */
  created: boolean;
  /** A soft-deleted account that this login brought back. */
  returned: boolean;
}

/**
 * The account for a Discord id at login, made if there is none:
 * 1. A live account with that Discord id is the account.
 * 2. A soft-deleted account that kept that id is brought back (decision 81): the id, the username
 *    (if nobody took it meanwhile, otherwise the person picks a new one later), and the name on
 *    every tank and pack copy it published. The library and the ban were never touched.
 * 3. Otherwise a new account. If this Discord id is kept from an account that was erased while it
 *    had a ban (decision 167), the new account starts banned and carries that id, so unbanning
 *    clears it.
 * An erased account that had no ban kept nothing of its Discord id, so a person it belonged to gets
 * a new account.
 */
export function loginAccount(
  connection: Pick<Connection, 'db'>,
  keys: SecretKeys,
  discordId: string,
  now: number,
): LoginResult {
  return writeTransaction(connection, (tx) => {
    const live = tx.select().from(users).where(eq(users.discordId, discordId)).get();
    if (live) return { userId: live.id, created: false, returned: false };

    const kept = tx
      .select()
      .from(users)
      .where(and(eq(users.keptDiscordId, discordId), isNull(users.erasedAt)))
      .get();
    if (kept) {
      restore(tx, keys, kept);
      return { userId: kept.id, created: false, returned: true };
    }

    const keptBan = tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.banDiscordId, discordId))
      .get();
    const id = newId();
    tx.insert(users)
      .values({
        id,
        discordId,
        createdAt: now,
        bannedAt: keptBan ? now : null,
        banDiscordId: keptBan ? discordId : null,
      })
      .run();
    // Banned from the start by the kept id: its ban row has no giver and no written reason.
    if (keptBan) tx.insert(bans).values({ userId: id, givenAt: now }).run();
    return { userId: id, created: true, returned: false };
  });
}

/** Puts a soft-deleted account back: see `loginAccount`. */
function restore(tx: Tx, keys: SecretKeys, account: Account): void {
  const old = account.keptHandle === null ? null : unscramble(keys, account.keptHandle, account.id);
  const oldKey = old === null ? null : foldHandle(old);
  const taken = old === null ? true : holderOfHandle(tx, old) !== undefined;
  const handle = taken ? null : old;
  tx.update(users)
    .set({
      deletedAt: null,
      discordId: account.keptDiscordId,
      keptDiscordId: null,
      keptHandle: null,
      handle,
      handleKey: taken ? null : oldKey,
    })
    .where(eq(users.id, account.id))
    .run();
  if (handle !== null) putCreditBack(tx, account.id, handle);
}

/**
 * Sets the publisher name on every pack copy of the account's tanks: `null` when the account is
 * deleted, its handle when it returns or picks one (the database refuses any other text). The
 * route that picks a handle after a return calls this too.
 */
export function putCreditBack(tx: Pick<Db, 'update'>, userId: string, handle: string | null): void {
  tx.update(packEntries)
    .set({ publisherHandle: handle })
    .where(
      inArray(
        packEntries.tankId,
        sql`(select ${tanks.id} from ${tanks} where ${tanks.ownerId} = ${userId})`,
      ),
    )
    .run();
}

/**
 * Deletes an account softly (decision 73), for any account, banned or not. Its username is free at
 * once and the pack copies lose the credit; every session ends; the Discord id, the scrambled old
 * username, the library, the tanks, the reports and the ban stay. Returns false for an account that
 * does not exist or is already deleted.
 */
export function softDeleteAccount(
  connection: Pick<Connection, 'db'>,
  keys: SecretKeys,
  userId: string,
  now: number,
): boolean {
  return writeTransaction(connection, (tx) => softDelete(tx, keys, userId, now));
}

function softDelete(tx: Tx, keys: SecretKeys, userId: string, now: number): boolean {
  const account = tx.select().from(users).where(eq(users.id, userId)).get();
  if (!account || account.deletedAt !== null) return false;
  tx.update(users)
    .set({
      deletedAt: now,
      discordId: null,
      keptDiscordId: account.discordId,
      handle: null,
      handleKey: null,
      keptHandle: account.handle === null ? null : scramble(keys, account.handle, userId),
    })
    .where(eq(users.id, userId))
    .run();
  tx.delete(sessions).where(eq(sessions.userId, userId)).run();
  putCreditBack(tx, userId, null);
  return true;
}

/**
 * Erases an account on request (decisions 74 and 82), done by the owner: the Discord id and the
 * old username are wiped, so the person cannot return to it. An account that is not deleted yet is
 * deleted first. An account with a ban in force keeps its plain Discord id, in `ban_discord_id`
 * and nowhere else, so the ban still holds when the person logs in again (decision 167, which
 * replaced the keyed hash of decision 75). Any other account loses its Discord id.
 * Published tanks and filed reports stay (under "deleted user", without a name); the account row
 * stays as an empty shell. Returns false for an account that does not exist or is already erased.
 *
 * The private library goes too (decision 82): its tanks are deleted in the same transaction.
 */
export function eraseAccount(
  connection: Pick<Connection, 'db'>,
  keys: SecretKeys,
  userId: string,
  now: number,
): boolean {
  return writeTransaction(connection, (tx) => eraseAccountIn(tx, keys, userId, now));
}

/** `eraseAccount` on a transaction, so a caller can log the erasure with it. */
export function eraseAccountIn(tx: Tx, keys: SecretKeys, userId: string, now: number): boolean {
  const account = tx.select().from(users).where(eq(users.id, userId)).get();
  if (!account || account.erasedAt !== null) return false;
  if (account.deletedAt === null) softDelete(tx, keys, userId, now);
  tx.delete(libraryTanks).where(eq(libraryTanks.userId, userId)).run();
  const deleted = tx.select().from(users).where(eq(users.id, userId)).get()!;
  const discordId = deleted.keptDiscordId;
  tx.update(users)
    .set({
      keptDiscordId: null,
      keptHandle: null,
      erasedAt: now,
      // An empty shell is nobody's moderator: it could never be returned to and the role would
      // stay in the owner's list for good.
      role: 'player',
      banDiscordId:
        deleted.bannedAt !== null && discordId !== null ? discordId : deleted.banDiscordId,
    })
    .where(eq(users.id, userId))
    .run();
  return true;
}

/**
 * Marks an account banned (decisions 71 and 86). The log entry is the caller's; the answer is
 * whether anything changed (false for an account that does not exist or is banned already), so a
 * caller writes no second entry.
 */
export function banAccount(
  connection: Pick<Connection, 'db'>,
  userId: string,
  now: number,
  given: BanGiven = {},
): boolean {
  return banAccountIn(connection.db, userId, now, given);
}

/** Who gave a ban and why, as the ban history keeps it (both may be empty). */
export interface BanGiven {
  by?: string | null;
  reason?: string | null;
}

/** `banAccount` on a handle that may be a transaction, so a caller can log the ban with it. */
export function banAccountIn(
  db: Pick<Db, 'update' | 'insert'>,
  userId: string,
  now: number,
  given: BanGiven = {},
): boolean {
  const changed = db
    .update(users)
    .set({ bannedAt: now })
    .where(and(eq(users.id, userId), isNull(users.bannedAt)))
    .returning({ id: users.id })
    .all();
  if (changed.length === 0) return false;
  // The ban history (decision 141): one row for this ban, active until it is ended.
  db.insert(bans)
    .values({ userId, givenAt: now, givenBy: given.by ?? null, reason: given.reason ?? null })
    .run();
  return true;
}

/**
 * Lifts a ban. The kept Discord id goes with it, on this account and on any other that carries the
 * same one (an account made after an erasure started banned from it), so nobody stays banned by an
 * id nobody can lift, and an ended ban never keeps the id (decision 167, UNCONFIRMED reading). The
 * answer is whether there was a ban to lift.
 */
export function unbanAccount(
  connection: Pick<Connection, 'db'>,
  userId: string,
  ended: BanEnded = {},
): boolean {
  return writeTransaction(connection, (tx) => unbanAccountIn(tx, userId, ended));
}

/** When a ban ended and by whom, for the ban history. The time is the clock's when left out. */
export interface BanEnded {
  now?: number;
  by?: string | null;
}

/** `unbanAccount` on a handle that may be a transaction, so a caller can log the unban with it. */
export function unbanAccountIn(
  tx: Pick<Db, 'select' | 'update'>,
  userId: string,
  ended: BanEnded = {},
): boolean {
  const account = tx.select().from(users).where(eq(users.id, userId)).get();
  if (!account || (account.bannedAt === null && account.banDiscordId === null)) return false;
  const at = ended.now ?? Date.now();
  const lifted = [userId];
  tx.update(users).set({ bannedAt: null }).where(eq(users.id, userId)).run();
  // Every account that carries the same id is the same ban (the erased shell and the account
  // that started banned from it): lift it on all of them, whichever one was unbanned.
  if (account.banDiscordId !== null) {
    const same = tx
      .update(users)
      .set({ banDiscordId: null, bannedAt: null })
      .where(and(eq(users.banDiscordId, account.banDiscordId), isNotNull(users.banDiscordId)))
      .returning({ id: users.id })
      .all();
    for (const other of same) if (other.id !== userId) lifted.push(other.id);
  }
  // Their ban rows end (and stay as history).
  tx.update(bans)
    .set({ endedAt: at, endedBy: ended.by ?? null })
    .where(and(inArray(bans.userId, lifted), isNull(bans.endedAt)))
    .run();
  return true;
}
