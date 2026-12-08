import { MAX_CODE_LENGTH } from './tank-code-v2';

/**
 * What the account side of the API says and how the game reads it (plan, workstream G, "Library",
 * "Moderation and removal"; the server is `server/src/routes/me.ts`, `library.ts`, `auth.ts`,
 * `account.ts`). Pure: it builds the addresses and reads an answer into these types or refuses it
 * with `AccountAnswerError`. An answer from outside is never trusted by its shape.
 */

export class AccountAnswerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountAnswerError';
  }
}

/** The game's roles as the server tells them. */
export type AccountRole = 'player' | 'moderator' | 'owner';

/** Who the player is logged in as. Nothing about Discord is in it: the server does not give it. */
export interface AccountInfo {
  id: string;
  /** The public name picked at the first publish; null until then. */
  handle: string | null;
  /** When the account was made (milliseconds). */
  createdAt: number;
  /** A ban stops publishing and reporting, not playing or browsing (decision 15). */
  banned: boolean;
  /** Where to appeal a ban (the Discord server), only for a banned account that has one set up. */
  appealUrl: string | null;
  role: AccountRole;
}

/** One tank of the account library: private, a name and a code. */
export interface LibraryTank {
  id: string;
  name: string;
  code: string;
  createdAt: number;
}

const ROLES: readonly AccountRole[] = ['player', 'moderator', 'owner'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function object(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new AccountAnswerError(`${what} is not an object`);
  return value as Record<string, unknown>;
}

const time = (value: unknown, what: string): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new AccountAnswerError(`${what} is not a time`);
  return value;
};

/**
 * Where a banned player appeals when the server gives no link of its own (decision 162): the
 * invite to the Soap Tank Discord server. The server's setting (`SOAPTANK_APPEAL_URL`, held to
 * `APPEAL_HOST` too) wins over it.
 */
export const APPEAL_URL = 'https://discord.gg/TVqJdFJNE9';

/** The only host an appeal link may point to: a Discord invite. */
export const APPEAL_HOST = 'discord.gg';

/**
 * An appeal link is shown as a link only when it is a plain https address on `APPEAL_HOST`: the
 * server sends it, and a wrong or hostile setting must not send a banned player anywhere else.
 */
export function safeAppealUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 300) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.hostname === APPEAL_HOST &&
      !url.port &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** `GET /me/account`. */
export function readAccount(answer: unknown): AccountInfo {
  const account = object(object(answer, 'the answer').account, 'account');
  const { id, handle, banned, role, appealUrl } = account;
  if (typeof id !== 'string' || !ID.test(id)) throw new AccountAnswerError('bad account id');
  if (handle !== null && (typeof handle !== 'string' || handle.length > 200))
    throw new AccountAnswerError('bad handle');
  if (typeof banned !== 'boolean') throw new AccountAnswerError('bad ban flag');
  if (typeof role !== 'string' || !ROLES.includes(role as AccountRole))
    throw new AccountAnswerError('bad role');
  return {
    id,
    handle: handle as string | null,
    createdAt: time(account.createdAt, 'createdAt'),
    banned,
    // A banned player always has somewhere to appeal: the server's link, else the default.
    appealUrl: banned ? (safeAppealUrl(appealUrl) ?? APPEAL_URL) : null,
    role: role as AccountRole,
  };
}

function libraryTank(value: unknown): LibraryTank {
  const tank = object(value, 'a library tank');
  const { id, name, code } = tank;
  if (typeof id !== 'string' || !ID.test(id)) throw new AccountAnswerError('bad tank id');
  if (typeof name !== 'string' || name === '' || name.length > 400)
    throw new AccountAnswerError('bad tank name');
  if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH)
    throw new AccountAnswerError('bad tank code');
  return { id, name, code, createdAt: time(tank.createdAt, 'createdAt') };
}

/** `GET /me/library`. */
export function readLibrary(answer: unknown): LibraryTank[] {
  const { tanks } = object(answer, 'the answer');
  if (!Array.isArray(tanks) || tanks.length > 1000) throw new AccountAnswerError('bad tank list');
  return tanks.map(libraryTank);
}

/** `POST /me/library`: the tank as it was kept. */
export function readLibraryTank(answer: unknown): LibraryTank {
  return libraryTank(answer);
}

/** The path that starts a login, with the area to come back to (the server checks it again). */
export function loginStartPath(returnPath: string): string {
  return `/auth/discord/start?return=${encodeURIComponent(returnPath)}`;
}

export const ACCOUNT_PATHS = {
  account: '/me/account',
  library: '/me/library',
  logout: '/auth/logout',
  deleteAccount: '/me/delete-account',
} as const;

export function libraryTankPath(id: string): string {
  if (!ID.test(id)) throw new AccountAnswerError('not a library tank id');
  return `/me/library/${id}`;
}
