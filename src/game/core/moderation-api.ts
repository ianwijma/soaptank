/**
 * What the moderation API says and how the moderation page reads it (plan, workstream G,
 * "Moderation and removal"; the server side is `server/src/routes/moderation*.ts` and
 * `routes/me.ts`). Pure: it reads an answer into these types or refuses it. An answer from outside
 * is never trusted by its shape; a part that is missing or of the wrong kind makes the whole answer
 * unusable (`ModerationAnswerError`).
 */

/** An answer that does not say what the API says: the page treats the server as unusable. */
export class ModerationAnswerError extends Error {
  constructor(what: string) {
    super(`The server's answer is not usable: ${what}.`);
    this.name = 'ModerationAnswerError';
  }
}

/** Why a call to the server failed, in the few ways the page tells apart. */
export type ModerationFailure =
  /** No API address is configured, or the server has no login set up. No cookie can be used. */
  | 'off'
  /** No network, a refused connection, a redirect, or too slow. */
  | 'unreachable'
  /** 401: no session, or it ended. */
  | 'logged-out'
  /** 403 `banned`. */
  | 'banned'
  /** 403 `powers_paused`: two-step login is off or the login is over 7 days old. */
  | 'paused'
  /** Any other 403: the account may not do this. */
  | 'forbidden'
  | 'not-found'
  /** 409: the thing is already so, or is not so any more (the error word says which). */
  | 'conflict'
  /** 400 and other 4xx: the server refused what was sent. */
  | 'bad-request'
  /** 429: too many calls. */
  | 'busy'
  /** 5xx. */
  | 'server'
  /** The server answered, but not with what it promises. */
  | 'bad-answer';

type Json = Record<string, unknown>;

export const record = (value: unknown, what: string): Json => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new ModerationAnswerError(`${what} is not an object`);
  return value as Json;
};
export const text = (value: unknown, what: string, max = 10_000): string => {
  if (typeof value !== 'string' || value.length > max)
    throw new ModerationAnswerError(`${what} is not text`);
  return value;
};
export const whole = (value: unknown, what: string, min = 0): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min)
    throw new ModerationAnswerError(`${what} is not a whole number`);
  return value;
};
export const flag = (value: unknown, what: string): boolean => {
  if (typeof value !== 'boolean') throw new ModerationAnswerError(`${what} is not true or false`);
  return value;
};
export const orNull = <T>(value: unknown, read: (v: unknown) => T): T | null =>
  value === null || value === undefined ? null : read(value);

// ---- Who is asking -----------------------------------------------------------------------------

export type ModerationRole = 'player' | 'moderator' | 'owner';
const ROLES: readonly ModerationRole[] = ['player', 'moderator', 'owner'];

/** Why the powers of a moderator or the owner are paused (decisions 79 and 83). */
export type PowersPausedBecause = 'two_step_off' | 'login_too_old';
const PAUSES: readonly PowersPausedBecause[] = ['two_step_off', 'login_too_old'];

/**
 * The account of the session (`GET /me/account`). `role` is what the account acts as now,
 * `grantedRole` the role it has; they differ while the powers are paused.
 */
export interface ModerationAccount {
  id: string;
  handle: string | null;
  banned: boolean;
  role: ModerationRole;
  grantedRole: ModerationRole;
  pausedBecause: PowersPausedBecause | null;
  /** When the powers of this login end (milliseconds), or null when there are none. */
  powersUntil: number | null;
}

function readRole(value: unknown, what: string): ModerationRole {
  if (!ROLES.includes(value as ModerationRole))
    throw new ModerationAnswerError(`${what} is not a role`);
  return value as ModerationRole;
}

export function readAccount(value: unknown): ModerationAccount {
  const o = record(record(value, 'the answer').account, 'the account');
  const paused = orNull(o.powersPausedBecause, (v) => {
    if (!PAUSES.includes(v as PowersPausedBecause))
      throw new ModerationAnswerError('a pause reason is not known');
    return v as PowersPausedBecause;
  });
  return {
    id: text(o.id, 'the account id', 64),
    handle: orNull(o.handle, (v) => text(v, 'the handle', 1000)),
    banned: flag(o.banned, 'the ban mark'),
    role: readRole(o.role, 'the role'),
    grantedRole: readRole(o.grantedRole, 'the granted role'),
    pausedBecause: paused,
    powersUntil: orNull(o.powersUntil, (v) => whole(v, 'the end of the powers')),
  };
}

// ---- The page's door ---------------------------------------------------------------------------

/**
 * What the moderation page shows an account at its door. The server decides: `role` and the pause
 * come from it (`GET /me/account`), and every moderation call checks them again, so this is only
 * what to say, never what is allowed.
 *
 * - `allowed`: a moderator or the owner with their powers.
 * - `paused`: they have the role but the powers are paused (two-step login off, or a login over 7
 *   days old): the page says which and offers the login again.
 * - `not-for-you`: anyone else, a banned account too: a plain message that says nothing more.
 */
export type ModerationDoor =
  | { door: 'allowed'; role: 'moderator' | 'owner'; account: ModerationAccount }
  | { door: 'paused'; because: PowersPausedBecause }
  | { door: 'not-for-you' };

export function doorOf(account: ModerationAccount): ModerationDoor {
  // A banned account has no powers, whatever role it had: nothing to explain.
  if (account.banned) return { door: 'not-for-you' };
  if (account.role === 'moderator' || account.role === 'owner')
    return { door: 'allowed', role: account.role, account };
  if (account.grantedRole !== 'player' && account.pausedBecause !== null)
    return { door: 'paused', because: account.pausedBecause };
  return { door: 'not-for-you' };
}
