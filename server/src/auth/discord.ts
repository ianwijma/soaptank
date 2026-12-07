import { createHash } from 'node:crypto';
import type { AuthConfig } from '../config';

/**
 * Discord's side of the login (docs/backend-security.md, section 1): the address the player is
 * sent to, the swap of the one-use `code` for a token (server to server, with the client secret and
 * the PKCE verifier), and one read of who the token belongs to. The token is used for that one
 * read and then dropped: it is never stored, logged or sent to the browser.
 *
 * Discord accepts PKCE with S256 for this flow (checked for BE5, Discord's OAuth2 documentation),
 * so it is used on top of the client secret.
 */
export const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
export const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
export const DISCORD_USER_URL = 'https://discord.com/api/users/@me';
/** The one scope asked for: who the player is, nothing else (no e-mail, no servers). */
export const DISCORD_SCOPE = 'identify';
/** How long a call to Discord may take before the login gives up. UNCONFIRMED starting value. */
export const DISCORD_TIMEOUT_MS = 10_000;

/** The one registered redirect address: exact, one per API host, no wildcard. */
export function redirectUri(auth: Pick<AuthConfig, 'apiOrigin'>): string {
  return `${auth.apiOrigin}/auth/discord/callback`;
}

/** The PKCE challenge for a verifier: the SHA-256 of it, as URL-safe text (method `S256`). */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function authorizeUrl(
  auth: Pick<AuthConfig, 'apiOrigin' | 'discordClientId'>,
  state: string,
  challenge: string,
): string {
  const url = new URL(DISCORD_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: auth.discordClientId,
    scope: DISCORD_SCOPE,
    redirect_uri: redirectUri(auth),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.href;
}

/** What the login keeps of a Discord user: nothing but this, and only the id beyond the request. */
export interface DiscordUser {
  /** The Discord user id: the only thing stored (as the account's `discord_id`). */
  id: string;
  /** Used once, at import, and not stored (decision 78). Null when Discord gives none. */
  displayName: string | null;
  /** Whether the player has Discord two-step login on (`mfa_enabled`). */
  twoStep: boolean;
}

/** Anything that went wrong with Discord. Its message is for the server only, never shown. */
export class DiscordError extends Error {}

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

async function readJson(response: Response): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new DiscordError(`Discord answered ${response.status} with no JSON`);
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new DiscordError('Discord answered with something that is not an object');
  return body as Record<string, unknown>;
}

/** Swaps the one-use `code` for an access token. */
export async function exchangeCode(
  fetcher: Fetcher,
  auth: Pick<AuthConfig, 'apiOrigin' | 'discordClientId' | 'discordClientSecret'>,
  code: string,
  verifier: string,
): Promise<string> {
  const response = await fetcher(DISCORD_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(auth),
      client_id: auth.discordClientId,
      client_secret: auth.discordClientSecret,
      code_verifier: verifier,
    }).toString(),
    signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    redirect: 'error',
  });
  const body = await readJson(response);
  if (!response.ok) throw new DiscordError(`Discord refused the code (${response.status})`);
  const token = body.access_token;
  if (
    typeof token !== 'string' ||
    token === '' ||
    String(body.token_type).toLowerCase() !== 'bearer'
  )
    throw new DiscordError('Discord gave no bearer token');
  // The grant must be for the scope that was asked for, no more.
  if (typeof body.scope === 'string' && body.scope.split(' ').some((s) => s !== DISCORD_SCOPE))
    throw new DiscordError('Discord granted another scope than asked');
  return token;
}

/** Who the token belongs to. */
export async function readUser(fetcher: Fetcher, token: string): Promise<DiscordUser> {
  const response = await fetcher(DISCORD_USER_URL, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    redirect: 'error',
  });
  const body = await readJson(response);
  if (!response.ok) throw new DiscordError(`Discord refused the token (${response.status})`);
  const id = body.id;
  if (typeof id !== 'string' || !/^\d{1,32}$/.test(id))
    throw new DiscordError('Discord gave no user id');
  const display =
    typeof body.global_name === 'string' && body.global_name.trim() !== ''
      ? body.global_name
      : typeof body.username === 'string'
        ? body.username
        : null;
  return { id, displayName: display, twoStep: body.mfa_enabled === true };
}
