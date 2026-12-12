import {
  ACCOUNT_PATHS,
  AccountAnswerError,
  libraryTankPath,
  loginStartPath,
  readAccount,
  readLibrary,
  readLibraryTank,
  readSubscription,
  readSubscriptions,
  subscriptionPath,
  type AccountInfo,
  type AccountSubscription,
  type KeptMark,
  type LibraryTank,
} from '../core/account-api';
import type { RemixMark } from '../core/types';
import {
  WORKSHOP_MAX_BYTES,
  WORKSHOP_TIMEOUT_MS,
  readLimited,
  workshopBaseUrl,
  workshopOrigin,
} from './workshop-client';

/**
 * The game's way to the account side of the API: who is logged in, log out, delete the account,
 * the account library, and (in `account-publish.ts`) publishing. Like the workshop client it
 * speaks only when something asks, never throws anything but an `AccountError`, and a call ends
 * within the time limit. Unlike it, it sends the login cookie (`credentials: 'include'`): these
 * addresses are the API's private ones, readable cross-origin by the game's origin alone, and a
 * change carries `Content-Type: application/json` (the server refuses it otherwise, docs/
 * backend-security.md, section 3). A game that never logs in, or whose API is down, never calls
 * any of this and plays as before.
 */

export type AccountFailure =
  /** No API address is configured. No request was made. */
  | 'off'
  /** No network, a refused connection, a redirect, or too slow. */
  | 'unreachable'
  /** Not logged in (401), or the session ended. */
  | 'not-logged-in'
  /** A banned account asked for something a ban stops (403 `banned`). */
  | 'banned'
  /** The server refused the request and said why (4xx): `message` is its words. */
  | 'refused'
  /** The API failed or is too busy (5xx, 429 without a daily-cap message). */
  | 'server'
  /** The API answered, but not with what it promises. */
  | 'bad-answer';

export class AccountError extends Error {
  constructor(
    readonly kind: AccountFailure,
    message: string,
    /** The HTTP status, when the server answered. */
    readonly status?: number,
    /** The server's short error code (`handle_taken`, `daily_cap`, ...). */
    readonly code?: string,
    /** The field the server blames (`name`, `handle`, ...). */
    readonly field?: string,
    /** Seconds until a refused call may be tried again, from `Retry-After`. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'AccountError';
  }
}

export interface AccountClientOptions {
  /** The API's address, or null for no workshop. */
  baseUrl: string | null;
  /** Replaced by a test; the browser's `fetch` otherwise. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface AccountClient {
  /** Where a login starts, to navigate the page to; null when no API is configured. */
  loginUrl(returnPath: string): string | null;
  /** Who is logged in, or null for nobody (no session, or no API to ask). */
  me(): Promise<AccountInfo | null>;
  /** Ends this browser's session. */
  logout(): Promise<void>;
  /** A soft delete of the account (decision 73). The session ends with it. */
  deleteAccount(): Promise<void>;
  library: {
    list(): Promise<LibraryTank[]>;
    add(tank: {
      name: string;
      code: string;
      kept?: KeptMark;
      remixOf?: RemixMark;
    }): Promise<LibraryTank>;
    /**
     * Replaces the name and the code of a tank, keeping its id (the sync, decision 168). The kept
     * mark (decisions 208, 210) and the remix mark (decisions 69 to 85) are stored when sent; left
     * out, the account's stays.
     */
    replace(
      id: string,
      tank: { name: string; code: string; kept?: KeptMark; remixOf?: RemixMark },
    ): Promise<LibraryTank>;
    remove(id: string): Promise<void>;
  };
  /** The account's subscriptions (decision 185): the sync's three calls. */
  subscriptions: {
    list(): Promise<AccountSubscription[]>;
    /** Subscribes to the tank, or replaces what the account holds of it. */
    put(
      id: string,
      state: { version: number; seenVersion: number; pack: string | null },
    ): Promise<AccountSubscription>;
    remove(id: string): Promise<void>;
  };
  /** One call, for the pieces that read their own answer (publishing). */
  request(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<unknown>;
}

const SERVER_WORDS = /^[\p{L}\p{N}\p{P}\p{S} ]{1,300}$/u;

/** The server's own message, only when it is plain text of a sensible size. */
function wordsOf(answer: unknown): { code?: string; message?: string; field?: string } {
  if (typeof answer !== 'object' || answer === null) return {};
  const { error, message, field } = answer as Record<string, unknown>;
  return {
    code: typeof error === 'string' && error.length <= 60 ? error : undefined,
    message: typeof message === 'string' && SERVER_WORDS.test(message) ? message : undefined,
    field: typeof field === 'string' && field.length <= 30 ? field : undefined,
  };
}

export function createAccountClient(options: AccountClientOptions): AccountClient {
  const origin = workshopOrigin(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? WORKSHOP_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? WORKSHOP_MAX_BYTES;

  async function request(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<unknown> {
    if (origin === null) throw new AccountError('off', 'The workshop is not configured.');
    const doFetch = options.fetch ?? globalThis.fetch;
    if (typeof doFetch !== 'function')
      throw new AccountError('unreachable', 'This browser cannot reach the workshop.');
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooSlow = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new AccountError('unreachable', 'The workshop took too long to answer.'));
      }, timeoutMs);
    });
    tooSlow.catch(() => {});
    const run = async (): Promise<unknown> => {
      let response: Response;
      try {
        response = await doFetch(new URL(path, origin).href, {
          method,
          credentials: 'include',
          mode: 'cors',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
          // A change is JSON, even with no body: the server's guard asks for the type.
          ...(method === 'GET'
            ? {}
            : {
                headers: { 'Content-Type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
              }),
        });
      } catch {
        throw new AccountError('unreachable', 'The workshop could not be reached.');
      }
      let text: string;
      try {
        const declared = Number(response.headers.get('content-length'));
        if (declared > maxBytes) throw new AccountError('bad-answer', 'The answer is too large.');
        text = await readLimited(response, maxBytes);
      } catch (error) {
        if (error instanceof AccountError) throw error;
        if (error instanceof Error && error.name === 'WorkshopError')
          throw new AccountError('bad-answer', 'The answer is too large.');
        throw new AccountError('unreachable', 'The workshop could not be reached.');
      }
      let answer: unknown;
      try {
        answer = text === '' ? null : JSON.parse(text);
      } catch {
        answer = undefined;
      }
      if (response.ok) {
        if (answer === undefined)
          throw new AccountError('bad-answer', 'The workshop sent an answer that cannot be read.');
        return answer;
      }
      const words = answer === undefined ? {} : wordsOf(answer);
      const retry = Number(response.headers.get('retry-after'));
      const retryAfterSeconds = Number.isFinite(retry) && retry > 0 ? retry : undefined;
      const fail = (kind: AccountFailure, fallback: string) =>
        new AccountError(
          kind,
          words.message ?? fallback,
          response.status,
          words.code,
          words.field,
          retryAfterSeconds,
        );
      if (response.status === 401) throw fail('not-logged-in', 'You are not logged in.');
      if (response.status === 403 && words.code === 'banned')
        throw fail('banned', 'This account is banned from this.');
      // A daily cap is a 429 with a message of its own: the player reads it, it is not "busy".
      if (response.status === 429 && words.code === 'daily_cap')
        throw fail('refused', 'You have published as much as is allowed today.');
      if (response.status === 429 || response.status >= 500)
        throw fail('server', 'The workshop is not answering well. Try again later.');
      throw fail('refused', 'The workshop refused the request.');
    };
    try {
      return await Promise.race([
        run().catch((error: unknown) => {
          throw error instanceof AccountError
            ? error
            : new AccountError('unreachable', 'The workshop could not be reached.');
        }),
        tooSlow,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The address of one subscription; an id that is not one never makes a request. */
  function subscriptionAddress(id: string): string {
    try {
      return subscriptionPath(id);
    } catch {
      throw new AccountError('refused', 'This is not a subscribed tank.');
    }
  }

  /** Reads an answer; a bad one is `bad-answer`, never a raw error. */
  function read<T>(answer: unknown, reader: (value: unknown) => T): T {
    try {
      return reader(answer);
    } catch (error) {
      if (error instanceof AccountAnswerError) throw new AccountError('bad-answer', error.message);
      throw error;
    }
  }

  return {
    request,
    loginUrl: (returnPath) =>
      origin === null ? null : new URL(loginStartPath(returnPath), origin).href,
    me: async () => {
      try {
        return read(await request('GET', ACCOUNT_PATHS.account), readAccount);
      } catch (error) {
        if (error instanceof AccountError && error.kind === 'not-logged-in') return null;
        throw error;
      }
    },
    logout: async () => {
      await request('POST', ACCOUNT_PATHS.logout, {});
    },
    deleteAccount: async () => {
      await request('POST', ACCOUNT_PATHS.deleteAccount, {});
    },
    library: {
      list: async () => read(await request('GET', ACCOUNT_PATHS.library), readLibrary),
      add: async (tank) =>
        read(await request('POST', ACCOUNT_PATHS.library, tank), readLibraryTank),
      replace: async (id, tank) => {
        let path: string;
        try {
          path = libraryTankPath(id);
        } catch {
          throw new AccountError('refused', 'This is not a tank of the account library.');
        }
        return read(await request('PUT', path, tank), readLibraryTank);
      },
      remove: async (id) => {
        let path: string;
        try {
          path = libraryTankPath(id);
        } catch {
          throw new AccountError('refused', 'This is not a tank of the account library.');
        }
        await request('DELETE', path);
      },
    },
    subscriptions: {
      list: async () => read(await request('GET', ACCOUNT_PATHS.subscriptions), readSubscriptions),
      put: async (id, state) =>
        read(await request('PUT', subscriptionAddress(id), state), readSubscription),
      remove: async (id) => {
        await request('DELETE', subscriptionAddress(id));
      },
    },
  };
}

/** The client of this build, made on first use so reading this module does nothing. */
let shared: AccountClient | undefined;
export function account(): AccountClient {
  return (shared ??= createAccountClient({ baseUrl: workshopBaseUrl() }));
}
