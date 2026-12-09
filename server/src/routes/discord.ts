import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { Hono, type Context } from 'hono';
import { loginAccount } from '../accounts';
import { AddressCounters, addressOf } from '../auth/address-limit';
import { DiscordError, authorizeUrl, exchangeCode, pkceChallenge, readUser } from '../auth/discord';
import {
  LOGIN_LIFETIME_MS,
  consumeLogin,
  isStateShape,
  purgeExpiredLogins,
  startLogin,
} from '../auth/login-state';
import { returnPathOf, returnUrl } from '../auth/return-path';
import type { AuthConfig } from '../config';
import { sameText } from '../crypto';
import type { Connection } from '../db';
import { logEvent } from '../monitoring';
import { noCachePurge, purgeQuietly, type CachePurge } from '../purge';
import { purgePathsOfAccount } from '../removal';
import { noteAccount } from '../request-log';
import { purgeExpiredSessions, startSession } from '../sessions';
import { setSessionCookie } from './session';

/**
 * The login with Discord (docs/backend-security.md, section 1), two addresses on the API host:
 *
 * 1. `GET /auth/discord/start?return=<area>`: makes the random `state` and PKCE verifier, keeps
 *    them for 10 minutes, puts the `state` in a login cookie of this browser, and sends the player
 *    to Discord's authorize page with scope `identify` and the one registered redirect address.
 * 2. `GET /auth/discord/callback?code=...&state=...`: accepts the return only if the `state` in the
 *    address equals the one in the login cookie, is in the table, has not ended and was not used
 *    (it is deleted by being read). Then it swaps the `code` for a token, reads the Discord user id,
 *    name and two-step flag once, drops the token, finds or makes the account, starts a session
 *    and sends the player back to the game.
 *
 * Every other outcome is a fixed error page and no session: no query value is ever shown.
 */

/** The login cookie: the `state`, for 10 minutes, bound to this host like the session cookie. */
export const LOGIN_COOKIE = 'soaptank_login';
export const LOGIN_COOKIE_FULL_NAME = `__Host-${LOGIN_COOKIE}`;

/**
 * How the Discord display name reaches the game for the import of old tanks (`<username> tank 1`,
 * decision 78) without being stored or logged: in the fragment of the address the player is sent
 * back to. A fragment is read by the page only and never sent to a server, so it is in no log and
 * no table. The game reads it once and removes it. UNCONFIRMED reading of "worked out in BE5": the
 * name of the key and the cut at 64 characters are starting choices.
 */
export const DISPLAY_NAME_KEY = 'soaptank-login-name';
const MAX_NAME_LENGTH = 64;

/** Control, surrogate and private-use characters, and the bidirectional embeddings, overrides and isolates (written as escapes, never as the characters themselves). */
const HIDDEN_CHARACTERS = new RegExp('[\\p{Cc}\\p{Cs}\\p{Co}\\u202a-\\u202e\\u2066-\\u2069]', 'gu');

const CODE_SHAPE = /^[A-Za-z0-9._~-]{1,256}$/;

export interface DiscordRoutesOptions {
  now?: () => number;
  /** How the server calls Discord. A test hands in a fake Discord; the program uses `fetch`. */
  discordFetch?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** Forgets cached addresses when a deleted account returns. Left out: nothing is purged. */
  purge?: CachePurge;
}

/**
 * The name as it travels in the fragment: no control characters (not the invisible joiners that
 * make a family or a flag one emoji), none of the characters that flip the direction of the text
 * around them, cut to 64 characters. Anyone can write the fragment of a link to the game by hand,
 * so the game must show the name as plain text and take it only right after a login, as the
 * security design says; this cleaning is for the name Discord gave.
 */
function cleanName(name: string | null): string | null {
  if (name === null) return null;
  const cleaned = Array.from(name.replace(HIDDEN_CHARACTERS, '').trim())
    .slice(0, MAX_NAME_LENGTH)
    .join('');
  return cleaned === '' ? null : cleaned;
}

function loginCookieOptions() {
  return { prefix: 'host', httpOnly: true, sameSite: 'Lax' } as const;
}

export function discordRoutes(
  connection: Connection,
  auth: AuthConfig | null,
  counters: AddressCounters,
  options: DiscordRoutesOptions = {},
) {
  const routes = new Hono();
  // Without a login configured the guard of `private.ts` answers 503 before these run.
  if (auth === null) return routes;
  const now = options.now ?? Date.now;
  const fetcher = options.discordFetch ?? fetch;
  const purge = options.purge ?? noCachePurge;

  /** A fixed page: nothing from the request is in it. */
  const errorPage = (c: Context, status: 400 | 429 | 502) =>
    c.html(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">` +
        `<title>Soap Tank login</title><p>The login did not work. Nothing was changed.</p>` +
        `<p><a href="${auth.gameOrigin}/">Back to Soap Tank</a></p>`,
      status,
    );

  routes.get('/auth/discord/start', (c) => {
    // Only a page the player opens starts a login. A browser says what a request is for: an image,
    // a script or a prefetch (`Sec-Fetch-Mode` other than `navigate`) is not that, and must not
    // use up the allowance of an address that many people share, nor make a login row. A client
    // that sends no such header (an old browser, a command line tool) is counted like anybody.
    const mode = c.req.header('Sec-Fetch-Mode');
    if (mode !== undefined && mode !== 'navigate') return c.json({ error: 'navigation_only' }, 400);
    const verdict = counters.hit('loginStart', addressOf(c, auth.behindCloudflare), now());
    if (!verdict.allowed) {
      // A page, not JSON: the player sees this one.
      c.header('Retry-After', String(verdict.retryAfterSeconds));
      return errorPage(c, 429);
    }
    purgeExpiredLogins(connection, now());
    purgeExpiredSessions(connection, now());
    const { state, verifier } = startLogin(connection, returnPathOf(c.req.query('return')), now());
    setCookie(c, LOGIN_COOKIE, state, {
      ...loginCookieOptions(),
      maxAge: Math.floor(LOGIN_LIFETIME_MS / 1000),
    });
    return c.redirect(authorizeUrl(auth, state, pkceChallenge(verifier)), 302);
  });

  routes.get('/auth/discord/callback', async (c) => {
    const fromCookie = getCookie(c, LOGIN_COOKIE, 'host');
    // Whatever happens next, this login is over for this browser.
    deleteCookie(c, LOGIN_COOKIE, loginCookieOptions());
    const state = c.req.query('state');
    const code = c.req.query('code');

    // The `state` must be the one this browser started with, and only once.
    if (!isStateShape(fromCookie) || !isStateShape(state) || !sameText(fromCookie, state))
      return errorPage(c, 400);
    const login = consumeLogin(connection, state, now());
    if (!login) return errorPage(c, 400);
    // A refusal at Discord (the player said no) comes back with `error` and no `code`.
    if (code === undefined || !CODE_SHAPE.test(code)) return errorPage(c, 400);

    let user;
    try {
      const token = await exchangeCode(fetcher, auth, code, login.verifier);
      user = await readUser(fetcher, token);
    } catch (error) {
      // Only what we can say about it, never a value from the request or from Discord's answer.
      logEvent('warn', 'discord_call_failed', {
        message:
          error instanceof DiscordError ? error.message : 'The call to Discord did not complete',
      });
      return errorPage(c, 502);
    }

    const { userId, returned } = loginAccount(connection, user.id, now());
    // A person who comes back gets their name on their tanks again: forget the cached addresses
    // that showed "deleted user" (a failed purge never stops the login).
    if (returned) await purgeQuietly(purge, purgePathsOfAccount(connection, userId));
    const session = startSession(connection, userId, user.twoStep, now());
    setSessionCookie(c, session.id);
    // The request that logs in is the account's first logged-in one (the internal id only).
    noteAccount(c, userId);
    const name = cleanName(user.displayName);
    const hash = name === null ? '' : `${DISPLAY_NAME_KEY}=${encodeURIComponent(name)}`;
    return c.redirect(returnUrl(auth.gameOrigin, login.returnPath, hash), 302);
  });

  return routes;
}
