import type { Page } from '@playwright/test';

/**
 * A stand-in for the account side of the workshop's API in the browser tests: `/me/account`,
 * `/auth/logout`, `/auth/discord/start` (the fake login: it sends the browser straight back to the
 * game, as the real server does after Discord), `/me/library`, `/me/delete-account`. Like the real
 * server it answers the game's origin alone, with credentials, and answers a preflight.
 */
export const ACCOUNT_API = /^https:\/\/api-soaptank\.wijma\.cloud\//;

export interface FakeAccount {
  id: string;
  handle: string | null;
  createdAt: number;
  banned: boolean;
  appealUrl?: string | null;
  role: 'player' | 'moderator' | 'owner';
}

export interface FakeLibraryTank {
  id: string;
  name: string;
  code: string;
  createdAt: number;
  /** The kept mark of a tank kept from a removed workshop tank (decisions 208, 210). */
  kept?: { maker: string; build: string };
}

export interface FakeSubscription {
  id: string;
  version: number;
  seenVersion: number;
  pack: string | null;
  changedAt: number;
}

export interface FakeApi {
  /** Who the API says is logged in; null for nobody. Set it, or let the fake login set it. */
  account: FakeAccount | null;
  library: FakeLibraryTank[];
  /** The account's subscriptions (`/me/subscriptions`), in the order they were made. */
  subscriptions: FakeSubscription[];
  /** The Discord name the fake login sends back; null: no fragment. */
  discordName: string | null;
  /** Make the API unreachable. */
  down: boolean;
  /** Every request: `METHOD /path`, in order (a preflight is not listed). */
  requests: string[];
  /** The JSON bodies of the requests, by `METHOD /path`. */
  bodies: Record<string, unknown[]>;
  /** The `return` of the last login start. */
  returned: string | null;
  /**
   * What the next publish answers instead of success (kept until cleared): a status, the JSON body
   * and optional headers, like the server's own refusals (`server/src/routes/publish.ts`).
   */
  publishRefusal: { status: number; body: unknown; headers?: Record<string, string> } | null;
  /** Milliseconds a publish takes to be answered, for a test that acts while it is on its way. */
  publishDelay: number;
  /** Tanks published so far, newest last: the id the fake gave, with the request's fields. */
  published: { id: string; version: number; name: string | null; code: string }[];
}

export const defaultAccount = (over: Partial<FakeAccount> = {}): FakeAccount => ({
  id: 'acc_fake_1',
  handle: null,
  createdAt: Date.now() - 1000,
  banned: false,
  role: 'player',
  ...over,
});

/** The state of one fake server: serve it to one page, or to several (two devices of one account). */
export function newFakeApi(initial: Partial<FakeApi> = {}): FakeApi {
  return {
    account: null,
    library: [],
    subscriptions: [],
    discordName: 'Ada Lovelace',
    down: false,
    requests: [],
    bodies: {},
    returned: null,
    publishRefusal: null,
    publishDelay: 0,
    published: [],
    ...initial,
  };
}

export async function fakeAccountApi(page: Page, initial: Partial<FakeApi> = {}): Promise<FakeApi> {
  const api = newFakeApi(initial);
  await serveAccountApi(page, api);
  return api;
}

let librarySeq = 0;

/**
 * Answers the account API of `page` from `api`. Called for a second page with the same `api`, it
 * is the same account's server seen from another device (a second browser context).
 */
export async function serveAccountApi(page: Page, api: FakeApi): Promise<FakeApi> {
  await page.route(ACCOUNT_API, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const origin = request.headers()['origin'] ?? '';
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      vary: 'Origin',
    };
    if (api.down) return route.abort('connectionrefused');
    if (request.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          ...cors,
          'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
          'access-control-allow-headers': 'Content-Type',
        },
      });
    const key = `${request.method()} ${url.pathname}`;
    api.requests.push(key);
    const body = request.postData();
    if (body) (api.bodies[key] ??= []).push(JSON.parse(body));
    const json = (value: unknown, status = 200) =>
      route.fulfill({
        status,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify(value),
      });

    if (url.pathname === '/auth/discord/start') {
      api.returned = url.searchParams.get('return');
      // The fake Discord says yes at once: the account exists and the browser goes back.
      api.account ??= defaultAccount();
      const hash = api.discordName
        ? `#soaptank-login-name=${encodeURIComponent(api.discordName)}`
        : '';
      return route.fulfill({
        status: 302,
        // A navigation carries no Origin: the page that started the login is the game's origin.
        headers: { location: `${new URL(page.url()).origin}${api.returned ?? '/'}${hash}` },
      });
    }
    if (key === 'GET /me/account')
      return api.account
        ? json({
            account: {
              ...api.account,
              grantedRole: api.account.role,
              powersPausedBecause: null,
              powersUntil: null,
              loggedInAt: Date.now(),
              twoStep: true,
            },
          })
        : json({ error: 'not_logged_in' }, 401);
    if (key === 'POST /auth/logout') {
      api.account = null;
      return json({ ok: true });
    }
    if (key === 'POST /me/delete-account') {
      api.account = null;
      return json({ ok: true });
    }
    if (key === 'GET /me/library')
      return api.account ? json({ tanks: api.library }) : json({ error: 'not_logged_in' }, 401);
    if (key === 'POST /me/library') {
      if (!api.account) return json({ error: 'not_logged_in' }, 401);
      const sent = JSON.parse(body ?? '{}') as { name: string; code: string };
      // A counter, not the length: a tank deleted and another added must not share an id.
      const tank = { id: `lib_${++librarySeq}`, ...sent, createdAt: Date.now() };
      api.library.unshift(tank);
      return json(tank, 201);
    }
    if (request.method() === 'PUT' && url.pathname.startsWith('/me/library/')) {
      if (!api.account) return json({ error: 'not_logged_in' }, 401);
      const id = url.pathname.split('/').pop();
      const sent = JSON.parse(body ?? '{}') as Pick<FakeLibraryTank, 'name' | 'code' | 'kept'>;
      const at = api.library.findIndex((tank) => tank.id === id);
      if (at < 0) return json({ error: 'not_found' }, 404);
      // As the server does: a mark that comes is stored, a request without one leaves the stored one.
      const kept = sent.kept ?? api.library[at]!.kept;
      api.library[at] = { id: id!, ...sent, createdAt: Date.now(), ...(kept ? { kept } : {}) };
      return json(api.library[at]);
    }
    if (request.method() === 'DELETE' && url.pathname.startsWith('/me/library/')) {
      const id = url.pathname.split('/').pop();
      api.library = api.library.filter((tank) => tank.id !== id);
      return json({ ok: true });
    }
    if (key === 'GET /me/subscriptions')
      return api.account
        ? json({ subscriptions: api.subscriptions })
        : json({ error: 'not_logged_in' }, 401);
    if (url.pathname.startsWith('/me/subscriptions/')) {
      if (!api.account) return json({ error: 'not_logged_in' }, 401);
      const id = url.pathname.split('/').pop()!;
      const at = api.subscriptions.findIndex((held) => held.id === id);
      if (request.method() === 'DELETE') {
        if (at < 0) return json({ error: 'not_found' }, 404);
        api.subscriptions.splice(at, 1);
        return json({ ok: true });
      }
      if (request.method() === 'PUT') {
        const sent = JSON.parse(body ?? '{}') as {
          version: number;
          seenVersion: number;
          pack: string | null;
        };
        const kept = { id, ...sent, changedAt: Date.now() };
        // As the server does: an identical put changes nothing, not even the time.
        const same =
          at >= 0 &&
          api.subscriptions[at]!.version === sent.version &&
          api.subscriptions[at]!.seenVersion === sent.seenVersion &&
          api.subscriptions[at]!.pack === sent.pack;
        if (at >= 0) {
          if (!same) api.subscriptions[at] = kept;
          return json(api.subscriptions[at]);
        }
        api.subscriptions.push(kept);
        return json(kept, 201);
      }
    }
    if (
      request.method() === 'POST' &&
      /^\/me\/tanks(\/[A-Za-z0-9_-]+\/versions)?$/.test(url.pathname)
    ) {
      if (!api.account) return json({ error: 'not_logged_in' }, 401);
      if (api.account.banned) return json({ error: 'banned', message: 'Banned.' }, 403);
      if (api.publishDelay) await new Promise((done) => setTimeout(done, api.publishDelay));
      if (api.publishRefusal)
        return route.fulfill({
          status: api.publishRefusal.status,
          headers: {
            ...cors,
            'content-type': 'application/json',
            ...api.publishRefusal.headers,
          },
          body: JSON.stringify(api.publishRefusal.body),
        });
      const sent = JSON.parse(body ?? '{}') as { name?: string; code: string; handle?: string };
      const versionOf = /^\/me\/tanks\/([A-Za-z0-9_-]+)\/versions$/.exec(url.pathname);
      if (sent.handle) api.account.handle = sent.handle;
      const id = versionOf ? versionOf[1]! : `pub-${api.published.length + 1}`;
      const version = api.published.filter((tank) => tank.id === id).length + 1;
      const name = sent.name ?? api.published.find((tank) => tank.id === id)?.name ?? null;
      api.published.push({ id, version, name, code: sent.code });
      return json(
        {
          id,
          name,
          version,
          publishedAt: Date.now(),
          publisher: { handle: api.account.handle },
          publishesLeftToday: 9,
        },
        201,
      );
    }
    // The public reads of the workshop are not this fake's business: an empty, valid answer.
    if (url.pathname === '/exists') return json({ exist: [] });
    return json({ error: 'not_found' }, 404);
  });
  return api;
}

/** The device remembers a login was made here, so the game asks who is logged in. */
export async function rememberLogin(page: Page) {
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem('soaptank.account.v1'))
        localStorage.setItem('soaptank.account.v1', '1');
    } catch {
      /* blocked storage */
    }
  });
}
