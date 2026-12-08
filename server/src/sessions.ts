import { eq, lte } from 'drizzle-orm';
import { randomToken, sha256Hex } from './crypto';
import { writeTransaction, type Connection } from './db';
import { sessions, users } from './schema';

/**
 * Login sessions (docs/backend-security.md, section 2). The browser holds a random id in a cookie;
 * the database holds only its SHA-256 hash, so a copied database or backup holds no usable session.
 * Removing the row ends the session at once, because every request looks it up.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * How long a session lasts after its last use: 30 days, moved on with every use (decision 67).
 * There is no hard upper limit. UNCONFIRMED: the maintainer was unsure about one; this reads
 * "maybe with no limit" as none.
 */
export const SESSION_LIFETIME_MS = 30 * DAY_MS;

/** What a request with a valid session knows: whose it is and how the session came to be. */
export interface SessionContext {
  /** The account row as it is now (the role is read from the database on every request). */
  account: typeof users.$inferSelect;
  /** The hash of the session id: the key of its row. */
  idHash: string;
  /** When this login happened. It never moves. */
  loggedInAt: number;
  /** The Discord two-step flag as read at that login. */
  twoStep: boolean;
}

/**
 * Starts a session for an account at a login. Returns the id for the cookie: this is the only time
 * it exists in the clear on the server.
 */
export function startSession(
  connection: Pick<Connection, 'db'>,
  userId: string,
  twoStep: boolean,
  now: number,
): { id: string; expiresAt: number } {
  const id = randomToken(32);
  const expiresAt = now + SESSION_LIFETIME_MS;
  connection.db
    .insert(sessions)
    .values({
      idHash: sha256Hex(id),
      userId,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      twoStep,
    })
    .run();
  return { id, expiresAt };
}

/**
 * The session a cookie value stands for, or null: no such session, it has run out, or its account
 * is deleted (a deletion ends every session, so this is only a second lock). A session that is
 * found is used: its end moves 30 days on from now, unless `extend` is false (a lookup that is not
 * a use: a request that did not come from the game itself, or an ending). Never throws for a
 * malformed value.
 */
export function useSession(
  connection: Pick<Connection, 'db'>,
  id: string,
  now: number,
  extend = true,
): (SessionContext & { expiresAt: number }) | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(id)) return null;
  const idHash = sha256Hex(id);
  return writeTransaction(connection, (tx) => {
    const row = tx
      .select({ session: sessions, account: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.idHash, idHash))
      .get();
    if (!row) return null;
    if (row.session.expiresAt <= now || row.account.deletedAt !== null) {
      tx.delete(sessions).where(eq(sessions.idHash, idHash)).run();
      return null;
    }
    const expiresAt = extend ? now + SESSION_LIFETIME_MS : row.session.expiresAt;
    if (extend)
      tx.update(sessions)
        .set({ lastSeenAt: now, expiresAt })
        .where(eq(sessions.idHash, idHash))
        .run();
    return {
      account: row.account,
      idHash,
      loggedInAt: row.session.createdAt,
      twoStep: row.session.twoStep,
      expiresAt,
    };
  });
}

/** Ends one session (log out). True if there was one. */
export function endSession(connection: Pick<Connection, 'db'>, id: string): boolean {
  const ended = connection.db
    .delete(sessions)
    .where(eq(sessions.idHash, sha256Hex(id)))
    .returning({ idHash: sessions.idHash })
    .all();
  return ended.length > 0;
}

/** Ends every session of an account (log out everywhere, an account taken over). The count. */
export function endAllSessions(connection: Pick<Connection, 'db'>, userId: string): number {
  return connection.db
    .delete(sessions)
    .where(eq(sessions.userId, userId))
    .returning({ idHash: sessions.idHash })
    .all().length;
}

/** Drops the sessions that have run out. Called when a login starts: no job is needed for it. */
export function purgeExpiredSessions(connection: Pick<Connection, 'db'>, now: number): void {
  connection.db.delete(sessions).where(lte(sessions.expiresAt, now)).run();
}
