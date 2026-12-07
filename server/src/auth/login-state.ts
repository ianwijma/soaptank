import { and, eq, gt, lte } from 'drizzle-orm';
import { randomToken, sha256Hex } from '../crypto';
import type { Connection } from '../db';
import { loginStates } from '../schema';

/**
 * A login under way (docs/backend-security.md, section 1). The random `state` is the proof that the
 * player who comes back from Discord is the browser that started the login: it is kept in a cookie
 * of that browser and, hashed, in this table with its 10-minute end, the area to return to and the
 * PKCE verifier. It is used once.
 */

/** How long a login may take, from the start to the callback: 10 minutes. */
export const LOGIN_LIFETIME_MS = 10 * 60 * 1000;

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** Whether a value looks like a `state` we made, before it is looked up. */
export function isStateShape(value: string | undefined): value is string {
  return value !== undefined && TOKEN_SHAPE.test(value);
}

/** Starts a login: a new `state` (32 random bytes) and PKCE verifier, kept until used or ended. */
export function startLogin(
  connection: Pick<Connection, 'db'>,
  returnPath: string,
  now: number,
): { state: string; verifier: string } {
  const state = randomToken(32);
  const verifier = randomToken(32);
  connection.db
    .insert(loginStates)
    .values({
      stateHash: sha256Hex(state),
      returnPath,
      codeVerifier: verifier,
      createdAt: now,
      expiresAt: now + LOGIN_LIFETIME_MS,
    })
    .run();
  return { state, verifier };
}

/**
 * Takes a login out of the table: it is found only once, and only while it has not ended. The row
 * is deleted by the same statement that reads it, so two callbacks with one `state` cannot both
 * win.
 */
export function consumeLogin(
  connection: Pick<Connection, 'db'>,
  state: string,
  now: number,
): { returnPath: string; verifier: string } | null {
  if (!isStateShape(state)) return null;
  const [row] = connection.db
    .delete(loginStates)
    .where(and(eq(loginStates.stateHash, sha256Hex(state)), gt(loginStates.expiresAt, now)))
    .returning()
    .all();
  return row ? { returnPath: row.returnPath, verifier: row.codeVerifier } : null;
}

/** Drops the logins that have ended. Called when a login starts: no job is needed for it. */
export function purgeExpiredLogins(connection: Pick<Connection, 'db'>, now: number): void {
  connection.db.delete(loginStates).where(lte(loginStates.expiresAt, now)).run();
}
