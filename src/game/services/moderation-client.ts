import {
  ModerationAnswerError,
  readAccount,
  type ModerationAccount,
  type ModerationFailure,
  type PowersPausedBecause,
} from '../core/moderation-api';
import {
  WORKSHOP_MAX_BYTES,
  WORKSHOP_TIMEOUT_MS,
  WorkshopError,
  readLimited,
  workshopBaseUrl,
  workshopOrigin,
} from './workshop-client';

/**
 * The moderation page's way to talk to the API (docs/backend-security.md, sections 3 and 4). Unlike
 * the workshop's public reads, these calls are the player's own: they carry the session cookie
 * (`credentials: 'include'`), and a change is a JSON `POST`, `PUT` or `PATCH` from the game's own
 * origin (the browser sets `Origin`; the server refuses any other). The page never sees the cookie
 * (`HttpOnly`) and never decides who may do what: every address checks the session again, and the
 * answers below only tell the page what to say.
 *
 * Like the workshop client it speaks only when something asks, ends a call within `timeoutMs`, and
 * fails in one way: a `ModerationError` with a `kind`.
 */

export class ModerationError extends Error {
  constructor(
    readonly kind: ModerationFailure,
    message: string,
    /** The server's own error word (`reason_needed`, `already_banned`, ...), if it sent one. */
    readonly code: string | null = null,
    /** For `paused`: why. */
    readonly because: PowersPausedBecause | null = null,
  ) {
    super(message);
    this.name = 'ModerationError';
  }

  /** The server no longer lets this account do moderation: the page must ask who it is again. */
  get losesAccess(): boolean {
    return this.kind === 'logged-out' || this.kind === 'paused' || this.kind === 'banned';
  }
}

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ModerationClient {
  /** The address that starts the Discord login and comes back here; null with no server. */
  loginUrl(): string | null;
  /** Who the session is (`GET /me/account`). */
  account(): Promise<ModerationAccount>;
  /**
   * One call: `read` turns the answer into what the caller wants (and throws
   * `ModerationAnswerError` for one that is not usable). A body is sent as JSON.
   */
  call<T>(method: Method, path: string, read: (answer: unknown) => T, body?: unknown): Promise<T>;
}

export interface ModerationClientOptions {
  /** The API's address, or null for no server. */
  baseUrl: string | null;
  /** Replaced by a test; the browser's `fetch` otherwise. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

/** Where the login sends the moderator back to: this page. */
export const MODERATION_RETURN = '/moderation';

/** The server's error word and its `because`, from an error body that may be anything. */
function errorFields(body: string): { code: string | null; because: PowersPausedBecause | null } {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== 'object' || parsed === null) return { code: null, because: null };
    const { error, because } = parsed as Record<string, unknown>;
    return {
      code: typeof error === 'string' && error.length <= 64 ? error : null,
      because: because === 'two_step_off' || because === 'login_too_old' ? because : null,
    };
  } catch {
    return { code: null, because: null };
  }
}

export function createModerationClient(options: ModerationClientOptions): ModerationClient {
  const origin = workshopOrigin(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? WORKSHOP_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? WORKSHOP_MAX_BYTES;

  async function send(method: Method, path: string, body: unknown): Promise<unknown> {
    if (origin === null) throw new ModerationError('off', 'The server is not configured.');
    const doFetch = options.fetch ?? globalThis.fetch;
    if (typeof doFetch !== 'function')
      throw new ModerationError('unreachable', 'This browser cannot reach the server.');
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooSlow = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ModerationError('unreachable', 'The server took too long to answer.'));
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
          // A change is JSON only: that is what makes the browser ask the server first.
          ...(body === undefined
            ? {}
            : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
        });
      } catch {
        throw new ModerationError('unreachable', 'The server could not be reached.');
      }
      let text: string;
      try {
        const declared = Number(response.headers.get('content-length'));
        if (declared > maxBytes) throw new WorkshopError('bad-answer', 'The answer is too large.');
        text = await readLimited(response, maxBytes);
      } catch (error) {
        if (error instanceof WorkshopError && error.kind === 'bad-answer')
          throw new ModerationError('bad-answer', 'The server sent an answer that is too large.');
        throw new ModerationError('unreachable', 'The server could not be reached.');
      }
      if (response.ok) {
        try {
          return JSON.parse(text);
        } catch {
          throw new ModerationError('bad-answer', 'The server sent an answer that cannot be read.');
        }
      }
      const { code, because } = errorFields(text);
      const status = response.status;
      if (status === 401) throw new ModerationError('logged-out', 'You are not logged in.', code);
      if (status === 403) {
        if (code === 'banned') throw new ModerationError('banned', 'This account is banned.', code);
        if (code === 'powers_paused')
          throw new ModerationError('paused', 'Your powers are paused.', code, because);
        throw new ModerationError('forbidden', 'This account may not do that.', code);
      }
      if (status === 404) throw new ModerationError('not-found', 'It is not there.', code);
      if (status === 409) throw new ModerationError('conflict', 'It is not so any more.', code);
      if (status === 429)
        throw new ModerationError('busy', 'The server is busy. Try again later.', code);
      if (status === 503 && code === 'login_unavailable')
        throw new ModerationError('off', 'The server has no login set up.', code);
      if (status >= 500)
        throw new ModerationError('server', 'The server is not answering well.', code);
      throw new ModerationError('bad-request', 'The server refused the request.', code);
    };
    try {
      return await Promise.race([
        run().catch((error: unknown) => {
          throw error instanceof ModerationError
            ? error
            : new ModerationError('unreachable', 'The server could not be reached.');
        }),
        tooSlow,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function call<T>(
    method: Method,
    path: string,
    read: (answer: unknown) => T,
    body?: unknown,
  ): Promise<T> {
    const answer = await send(method, path, body);
    try {
      return read(answer);
    } catch (error) {
      if (error instanceof ModerationAnswerError)
        throw new ModerationError('bad-answer', error.message);
      throw error;
    }
  }

  return {
    loginUrl: () =>
      origin === null
        ? null
        : new URL(`/auth/discord/start?return=${encodeURIComponent(MODERATION_RETURN)}`, origin)
            .href,
    account: () => call('GET', '/me/account', readAccount),
    call,
  };
}

/** The client of this build, made on first use so reading this module does nothing. */
let shared: ModerationClient | undefined;
export function moderation(): ModerationClient {
  return (shared ??= createModerationClient({ baseUrl: workshopBaseUrl() }));
}
