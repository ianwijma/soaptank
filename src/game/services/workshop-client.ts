import {
  WORKSHOP_PACKS_PATH,
  WorkshopAnswerError,
  readWorkshopExists,
  readWorkshopPack,
  readWorkshopPackList,
  readWorkshopPage,
  readWorkshopPublisher,
  readWorkshopTank,
  workshopExistsPath,
  workshopListPath,
  workshopPackPath,
  workshopPublisherPath,
  workshopTankPath,
  type WorkshopExistence,
  type WorkshopPack,
  type WorkshopPackSummary,
  type WorkshopPage,
  type WorkshopPublisherPage,
  type WorkshopQuery,
  type WorkshopTank,
} from '../core/workshop-api';

/**
 * The game's one way to talk to the workshop's public API (plan, workstream G, "Workshop
 * client"). The game is fully playable without it, so this client:
 *
 * - **Speaks only when something asks.** Nothing here runs by itself. A call happens when a
 *   workshop page, the version picker or an address asks, and once per game start, for a player
 *   who holds subscribed tanks, to learn which of them were removed (`exists`, G19; the game
 *   drops them "the next time it is online"); `community` in `extensions.ts` and the game's
 *   menus make none.
 * - **Reads only.** `GET`, no cookie and no credentials (`credentials: 'omit'`), no custom header
 *   (so the browser never has to ask first), no referrer, no redirect followed. The public
 *   routes are open to any site and the same for everyone (docs/backend-security.md, section 3).
 * - **Fails in one way.** Whatever goes wrong (not configured, no network, too slow, an error, an
 *   answer that is not what the API says) is a `WorkshopError` with a `kind`. It never throws
 *   anything else and never leaves a request pending: a call ends within `timeoutMs`.
 * - **Trusts no answer.** The text is size-limited and read through `core/workshop-api.ts`.
 *
 * Where the API is comes from the build: `NEXT_PUBLIC_WORKSHOP_API_URL` (an empty value turns the
 * workshop off), else the decided API host (decision 70). It is config, not code: moving the API
 * changes the variable.
 */

/** The API host decided on 2026-12-07 (decision 70). */
export const DEFAULT_WORKSHOP_API_URL = 'https://api-soaptank.wijma.cloud';
/** UNCONFIRMED starting values: how long a call may take, and how large an answer may be. */
export const WORKSHOP_TIMEOUT_MS = 8000;
export const WORKSHOP_MAX_BYTES = 4 * 1024 * 1024;

export type WorkshopFailure =
  /** No API address is configured. No request was made. */
  | 'off'
  /** No network, a refused connection, a redirect, or too slow. */
  | 'unreachable'
  /** The API says there is no such tank (it was never there, or it was removed). */
  | 'not-found'
  /** The API refused the request (a 4xx other than not found): a call the game should not make. */
  | 'refused'
  /** The API failed or is too busy (5xx, 429). */
  | 'server'
  /** The API answered, but not with what it promises. */
  | 'bad-answer';

export class WorkshopError extends Error {
  constructor(
    readonly kind: WorkshopFailure,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopError';
  }
}

export interface WorkshopClient {
  /** One page of cards. */
  list(query: WorkshopQuery): Promise<WorkshopPage>;
  /** A tank with its latest version, or the version asked for. */
  tank(id: string, version?: number): Promise<WorkshopTank>;
  /** A publisher: their handle and the totals of their page. `not-found` when they have no page. */
  publisher(id: string): Promise<WorkshopPublisherPage>;
  /**
   * Which of these tanks (1 to 100 ids) the workshop still has: published and not removed, and the
   * newest version of each. The game drops a removed tank from what a player holds on this answer
   * (G19), and notes the newest version, so a subscription can offer "Upgrade" (decision 102).
   */
  exists(ids: readonly string[]): Promise<WorkshopExistence>;
  /** The weeks that have a weekly pack, the newest first (G12). */
  packs(): Promise<WorkshopPackSummary[]>;
  /** One weekly pack by the date of its Friday (decision 111); `not-found` when it has none. */
  pack(week: string): Promise<WorkshopPack>;
}

export interface WorkshopClientOptions {
  /** The API's address, or null for no workshop. */
  baseUrl: string | null;
  /** Replaced by a test; the browser's `fetch` otherwise. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

/** The API's origin from a configured text: null when it is empty or not an http(s) address. */
export function workshopOrigin(text: string | null | undefined): string | null {
  const value = text?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Set at build time; each read must stay a literal `process.env.NAME` so Next inlines it. A bundler
 * that defines nothing (the Bun browser fixtures) leaves `process` undefined: no value, so the
 * decided host.
 */
function configured(): string | undefined {
  try {
    return process.env.NEXT_PUBLIC_WORKSHOP_API_URL;
  } catch {
    return undefined;
  }
}

export function workshopBaseUrl(): string | null {
  const value = configured();
  return workshopOrigin(value === undefined ? DEFAULT_WORKSHOP_API_URL : value);
}

export function createWorkshopClient(options: WorkshopClientOptions): WorkshopClient {
  const origin = workshopOrigin(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? WORKSHOP_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? WORKSHOP_MAX_BYTES;

  async function get(path: string): Promise<unknown> {
    if (origin === null) throw new WorkshopError('off', 'The workshop is not configured.');
    const doFetch = options.fetch ?? globalThis.fetch;
    if (typeof doFetch !== 'function')
      throw new WorkshopError('unreachable', 'This browser cannot reach the workshop.');
    const controller = new AbortController();
    // The timer ends the call even when the fetch ignores the signal: a call never hangs.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooSlow = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new WorkshopError('unreachable', 'The workshop took too long to answer.'));
      }, timeoutMs);
    });
    tooSlow.catch(() => {});
    const run = async (): Promise<unknown> => {
      let response: Response;
      try {
        response = await doFetch(new URL(path, origin).href, {
          method: 'GET',
          credentials: 'omit',
          mode: 'cors',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        });
      } catch {
        throw new WorkshopError('unreachable', 'The workshop could not be reached.');
      }
      if (response.status === 404) throw new WorkshopError('not-found', 'No such tank.');
      if (response.status === 429 || response.status >= 500)
        throw new WorkshopError('server', 'The workshop is not answering well. Try again later.');
      if (!response.ok) throw new WorkshopError('refused', 'The workshop refused the request.');
      const declared = Number(response.headers.get('content-length'));
      if (declared > maxBytes) throw new WorkshopError('bad-answer', 'The answer is too large.');
      let body: string;
      try {
        body = await readLimited(response, maxBytes);
      } catch (error) {
        if (error instanceof WorkshopError) throw error;
        // The connection broke, or the timer cut the body short.
        throw new WorkshopError('unreachable', 'The workshop could not be reached.');
      }
      try {
        return JSON.parse(body);
      } catch {
        throw new WorkshopError('bad-answer', 'The workshop sent an answer that cannot be read.');
      }
    };
    try {
      // Whatever goes wrong inside, even a `fetch` that returns something that is no response, is
      // a WorkshopError: the game never has to know anything else can be thrown.
      return await Promise.race([
        run().catch((error: unknown) => {
          throw error instanceof WorkshopError
            ? error
            : new WorkshopError('unreachable', 'The workshop could not be reached.');
        }),
        tooSlow,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The address of a call, and what a bad answer of it means. */
  async function ask<T>(path: () => string, read: (answer: unknown) => T): Promise<T> {
    let address: string;
    try {
      address = path();
    } catch (error) {
      throw new WorkshopError(
        'refused',
        error instanceof Error ? error.message : 'This is not a request the workshop takes.',
      );
    }
    const answer = await get(address);
    try {
      return read(answer);
    } catch (error) {
      if (error instanceof WorkshopAnswerError)
        throw new WorkshopError('bad-answer', error.message);
      throw error;
    }
  }

  return {
    exists: (ids) =>
      ask(
        () => workshopExistsPath(ids),
        (answer) => readWorkshopExists(answer, ids),
      ),
    list: (query) => ask(() => workshopListPath(query), readWorkshopPage),
    packs: () => ask(() => WORKSHOP_PACKS_PATH, readWorkshopPackList),
    pack: async (week) => {
      const pack = await ask(() => workshopPackPath(week), readWorkshopPack);
      // The answer must be the week that was asked for: a cache mix-up must not show another pack.
      if (pack.week !== week)
        throw new WorkshopError('bad-answer', 'The workshop answered with another pack.');
      return pack;
    },
    publisher: async (id) => {
      const publisher = await ask(() => workshopPublisherPath(id), readWorkshopPublisher);
      // The answer must be the publisher that was asked for, as for a tank.
      if (publisher.id !== id)
        throw new WorkshopError('bad-answer', 'The workshop answered with another publisher.');
      return publisher;
    },
    tank: async (id, version) => {
      const tank = await ask(() => workshopTankPath(id, version), readWorkshopTank);
      // The answer must be the tank and the version that were asked for, and list the version it
      // shows: a cache mix-up or a lying server would otherwise show the wrong tank without a word.
      const shown = tank.version.version;
      if (
        tank.id !== id ||
        shown !== (version ?? tank.latestVersion) ||
        !tank.versions.some((v) => v.version === shown) ||
        !tank.versions.some((v) => v.version === tank.latestVersion)
      )
        throw new WorkshopError('bad-answer', 'The workshop answered with another tank.');
      return tank;
    },
  };
}

/**
 * The text of a body, read in pieces and given up on as soon as it passes `maxBytes` bytes (the
 * moderation client reads its answers the same way).
 */
export async function readLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).length > maxBytes)
      throw new WorkshopError('bad-answer', 'The answer is too large.');
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel().catch(() => {});
      throw new WorkshopError('bad-answer', 'The answer is too large.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** The client of this build, made on first use so reading this module does nothing. */
let shared: WorkshopClient | undefined;
export function workshop(): WorkshopClient {
  return (shared ??= createWorkshopClient({ baseUrl: workshopBaseUrl() }));
}
