import { MAX_CODE_LENGTH } from './tank-code-v2';
import { isRemixMark } from './remix-mark';
import type { KeptMark, RemixMark } from './types';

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

/** The mark of a kept tank (decisions 208, 210) is the tank's own (`TankDesign.keptFrom`); the account carries it. */
export type { KeptMark };

/** One tank of the account library: private, a name and a code (and the kept mark, if it has one). */
export interface LibraryTank {
  id: string;
  name: string;
  code: string;
  createdAt: number;
  kept?: KeptMark;
  /** The remix mark (decisions 62 to 78): the direct parent the tank was remixed from. */
  remixOf?: RemixMark;
}

/** A build identity: 128 bits in hex. */
const BUILD_IDENTITY = /^[0-9a-f]{32}$/;

/**
 * The kept mark of an answer. A server that does not know the mark sends none; one that sends a
 * mark this game cannot read is taken as sending none (the tank itself is not in doubt).
 */
export function readKeptMark(value: unknown): KeptMark | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const { maker, build } = value as Record<string, unknown>;
  return typeof maker === 'string' &&
    maker !== '' &&
    maker.length <= 400 &&
    typeof build === 'string' &&
    BUILD_IDENTITY.test(build)
    ? { maker, build }
    : undefined;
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
  const kept = readKeptMark(tank.kept);
  // Like the kept mark: a mark this game cannot read is taken as none (the tank is not in doubt).
  const remixOf = isRemixMark(tank.remixOf) ? tank.remixOf : undefined;
  return {
    id,
    name,
    code,
    createdAt: time(tank.createdAt, 'createdAt'),
    ...(kept ? { kept } : {}),
    ...(remixOf ? { remixOf } : {}),
  };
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

/**
 * One subscription of the account (decision 185): a reference to a workshop tank. The code and the
 * name are not in it; the game reads them from the workshop.
 */
export interface AccountSubscription {
  /** The workshop's id of the tank. */
  id: string;
  version: number;
  seenVersion: number;
  /** The date of the weekly pack it came in with, or null for a tank the player chose. */
  pack: string | null;
  /** When it was last changed (milliseconds). */
  changedAt: number;
}

const MAX_VERSION = 999_999_999;
const PACK_DAY = /^\d{4}-\d{2}-\d{2}$/;

function accountSubscription(value: unknown): AccountSubscription {
  const held = object(value, 'a subscription');
  const { id, version, seenVersion, pack } = held;
  if (typeof id !== 'string' || !ID.test(id)) throw new AccountAnswerError('bad tank id');
  const whole = (n: unknown): n is number =>
    typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_VERSION;
  if (!whole(version)) throw new AccountAnswerError('bad version');
  if (!whole(seenVersion) || seenVersion < version)
    throw new AccountAnswerError('bad seen version');
  if (pack !== null && !(typeof pack === 'string' && PACK_DAY.test(pack)))
    throw new AccountAnswerError('bad pack');
  return { id, version, seenVersion, pack, changedAt: time(held.changedAt, 'changedAt') };
}

/** `GET /me/subscriptions`. */
export function readSubscriptions(answer: unknown): AccountSubscription[] {
  const { subscriptions } = object(answer, 'the answer');
  if (!Array.isArray(subscriptions) || subscriptions.length > 1000)
    throw new AccountAnswerError('bad subscription list');
  return subscriptions.map(accountSubscription);
}

/** `PUT /me/subscriptions/<id>`: the subscription as it was kept. */
export function readSubscription(answer: unknown): AccountSubscription {
  return accountSubscription(answer);
}

/** The path that starts a login, with the area to come back to (the server checks it again). */
export function loginStartPath(returnPath: string): string {
  return `/auth/discord/start?return=${encodeURIComponent(returnPath)}`;
}

export const ACCOUNT_PATHS = {
  account: '/me/account',
  library: '/me/library',
  subscriptions: '/me/subscriptions',
  logout: '/auth/logout',
  deleteAccount: '/me/delete-account',
} as const;

export function subscriptionPath(id: string): string {
  if (!ID.test(id)) throw new AccountAnswerError('not a subscribed tank id');
  return `/me/subscriptions/${id}`;
}

export function libraryTankPath(id: string): string {
  if (!ID.test(id)) throw new AccountAnswerError('not a library tank id');
  return `/me/library/${id}`;
}
