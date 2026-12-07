import { createHash, randomBytes } from 'node:crypto';
import type { AuthConfig } from '../src/config';
import { TEST_AUTH } from './helpers';

/**
 * A pretend Discord for the tests: no network, no real application, no real secret. It does what
 * Discord's side of the login does, strictly: a `code` is made for one user and one PKCE challenge
 * and works once, the token call must carry the exact client id and secret, the exact redirect
 * address and the verifier that hashes to the challenge, and the token reads one user.
 */
export interface FakeUser {
  id: string;
  username: string;
  global_name?: string | null;
  mfa_enabled?: boolean;
}

export interface FakeCall {
  url: string;
  method: string;
  /** The form fields of a token call. */
  form: Record<string, string>;
  authorization: string | null;
}

export class FakeDiscord {
  readonly calls: FakeCall[] = [];
  /** Make the next call of this kind fail with this answer. */
  failToken: { status: number; body?: unknown } | null = null;
  failUser: { status: number; body?: unknown } | null = null;
  throwOnToken = false;
  /** The scope Discord claims to have granted. */
  grantedScope = 'identify';
  private readonly codes = new Map<string, { user: FakeUser; challenge: string }>();
  private readonly tokens = new Map<string, FakeUser>();

  constructor(
    private readonly app: Pick<
      AuthConfig,
      'discordClientId' | 'discordClientSecret' | 'apiOrigin'
    > = TEST_AUTH,
  ) {}

  /** What the player does at Discord's page: logs in and agrees. The code goes back in the redirect. */
  approve(user: FakeUser, authorizeUrl: string): string {
    const url = new URL(authorizeUrl);
    if (url.origin + url.pathname !== 'https://discord.com/oauth2/authorize')
      throw new Error(`Not Discord's authorize page: ${authorizeUrl}`);
    const q = url.searchParams;
    if (q.get('client_id') !== this.app.discordClientId) throw new Error('Wrong client id');
    if (q.get('redirect_uri') !== `${this.app.apiOrigin}/auth/discord/callback`)
      throw new Error('Wrong redirect address');
    if (q.get('response_type') !== 'code') throw new Error('Not the code flow');
    if (q.get('scope') !== 'identify') throw new Error('Wrong scope');
    if (q.get('code_challenge_method') !== 'S256') throw new Error('No S256 PKCE');
    const code = randomBytes(16).toString('hex');
    this.codes.set(code, { user, challenge: q.get('code_challenge') ?? '' });
    return code;
  }

  /** The `fetch` the server is given. */
  readonly fetch = async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const form = Object.fromEntries(new URLSearchParams(String(init.body ?? '')));
    const authorization = new Headers(init.headers).get('Authorization');
    this.calls.push({ url, method, form, authorization });
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (url === 'https://discord.com/api/oauth2/token') {
      if (this.throwOnToken) throw new Error('network down');
      if (this.failToken)
        return json(this.failToken.status, this.failToken.body ?? { error: 'invalid_grant' });
      const grant = this.codes.get(form.code ?? '');
      const verifierOk =
        grant !== undefined &&
        createHash('sha256')
          .update(form.code_verifier ?? '')
          .digest('base64url') === grant.challenge;
      if (
        method !== 'POST' ||
        form.grant_type !== 'authorization_code' ||
        form.client_id !== this.app.discordClientId ||
        form.client_secret !== this.app.discordClientSecret ||
        form.redirect_uri !== `${this.app.apiOrigin}/auth/discord/callback` ||
        !grant ||
        !verifierOk
      )
        return json(400, { error: 'invalid_grant' });
      this.codes.delete(form.code!); // a code works once
      const token = randomBytes(16).toString('hex');
      this.tokens.set(token, grant.user);
      return json(200, {
        access_token: token,
        token_type: 'Bearer',
        expires_in: 604800,
        scope: this.grantedScope,
      });
    }
    if (url === 'https://discord.com/api/users/@me') {
      if (this.failUser)
        return json(this.failUser.status, this.failUser.body ?? { message: '401: Unauthorized' });
      const user = this.tokens.get((authorization ?? '').replace(/^Bearer /, ''));
      if (!user) return json(401, { message: '401: Unauthorized' });
      return json(200, { avatar: null, discriminator: '0', ...user });
    }
    return json(404, { message: 'unknown' });
  };

  /** How many calls went to which Discord address. */
  count(url: string): number {
    return this.calls.filter((c) => c.url === url).length;
  }
}

/** A tiny cookie jar for one pretend browser. */
export class Browser {
  private readonly jar = new Map<string, string>();

  /** The `Cookie` header this browser would send. */
  get cookie(): string {
    return [...this.jar].map(([name, value]) => `${name}=${value}`).join('; ');
  }
  has(name: string): boolean {
    return this.jar.has(name);
  }
  get(name: string): string | undefined {
    return this.jar.get(name);
  }
  /** Stores what a response sets, and drops what it expires. */
  take(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(';').map((part) => part.trim());
      const eq = pair!.indexOf('=');
      const name = pair!.slice(0, eq);
      const value = pair!.slice(eq + 1);
      const maxAge = attributes.find((a) => a.toLowerCase().startsWith('max-age='));
      if (value === '' || maxAge === 'Max-Age=0') this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }
}
