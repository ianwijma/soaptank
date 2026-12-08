import type { Page, Route } from '@playwright/test';
import { moderationAnswer, publicTankAnswer, sampleWorld, type World } from './moderation-world';

/**
 * A stand-in for the moderation API in the browser tests: the page's calls to the API host are
 * answered here, as the server answers them (`server/src/routes/me.ts`, `moderation*.ts`; the
 * server itself is tested against the same contract in `server/test/moderation*.test.ts`). The
 * page's calls carry a cookie (`credentials: 'include'`), so every answer names the page's own
 * origin and allows credentials, as the real server does for the game's origin and nobody else.
 */
export const MODERATION_API = /^https:\/\/api-soaptank\.wijma\.cloud\//;

/** What `GET /me/account` says (`server/src/routes/me.ts`). */
export interface FakeAccount {
  id: string;
  handle: string | null;
  banned: boolean;
  role: 'player' | 'moderator' | 'owner';
  grantedRole: 'player' | 'moderator' | 'owner';
  powersPausedBecause: 'two_step_off' | 'login_too_old' | null;
  powersUntil: number | null;
  loggedInAt: number;
  twoStep: boolean;
}

const base: FakeAccount = {
  id: 'acct-1',
  handle: 'mod_ripple',
  banned: false,
  role: 'moderator',
  grantedRole: 'moderator',
  powersPausedBecause: null,
  powersUntil: 9_000_000_000_000,
  loggedInAt: 1_000_000,
  twoStep: true,
};

/** The kinds of account the door tells apart, as the server would report them. */
export const ACCOUNTS = {
  moderator: base,
  owner: { ...base, id: 'acct-owner', handle: 'owner', role: 'owner', grantedRole: 'owner' },
  player: {
    ...base,
    id: 'acct-player',
    handle: 'tubcaptain',
    role: 'player',
    grantedRole: 'player',
    powersUntil: null,
  },
  bannedPlayer: {
    ...base,
    id: 'acct-banned',
    handle: 'lather_lad',
    banned: true,
    role: 'player',
    grantedRole: 'player',
    powersUntil: null,
  },
  bannedModerator: {
    ...base,
    id: 'acct-banned-mod',
    banned: true,
    role: 'player',
    grantedRole: 'moderator',
    powersUntil: null,
  },
  twoStepOff: {
    ...base,
    role: 'player',
    powersPausedBecause: 'two_step_off',
    powersUntil: null,
    twoStep: false,
  },
  loginTooOld: {
    ...base,
    role: 'player',
    powersPausedBecause: 'login_too_old',
    powersUntil: null,
  },
  pausedOwner: {
    ...base,
    id: 'acct-owner',
    handle: 'owner',
    role: 'player',
    grantedRole: 'owner',
    powersPausedBecause: 'login_too_old',
    powersUntil: null,
  },
} satisfies Record<string, FakeAccount>;

/** An answer a test gives for an address: a status and a JSON body. */
export interface FakeAnswer {
  status?: number;
  json?: unknown;
}

export interface FakeCall {
  method: string;
  /** Path and query. */
  path: string;
  /** The JSON body of a change, if it had one. */
  body: unknown;
}

export interface FakeModeration {
  /** Every call the page made to the API (a preflight is not counted). */
  calls: FakeCall[];
  /** Who the session is: `null` is no session (401). Change it between calls. */
  account: FakeAccount | null;
  /** Answer with a refused connection until `reachable(true)`. */
  reachable(on: boolean): void;
  /**
   * More addresses, for the parts of the page that have them: called first for each call, and
   * answers it, or returns undefined to leave it to the defaults.
   */
  extra: ((call: FakeCall) => FakeAnswer | undefined) | null;
  /** The server's data (the reported tanks and the log): the page's changes show up here. */
  world: World;
}

/** Answers the page's calls to the API from `account`, as a logged-in browser would see them. */
export async function fakeModeration(
  page: Page,
  account: FakeAccount | null,
  world?: World,
): Promise<FakeModeration> {
  let up = true;
  const fake: FakeModeration = {
    calls: [],
    account,
    reachable: (on) => (up = on),
    extra: null,
    world: world ?? sampleWorld(),
  };
  const answer = (route: Route, status: number, body: unknown) => {
    const origin = route.request().headers().origin;
    return route.fulfill({
      status,
      headers: {
        // The real server names the game's origin exactly and allows credentials; never `*`.
        ...(origin
          ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' }
          : {}),
        vary: 'Origin',
        'cache-control': 'private, no-store',
      },
      json: body,
    });
  };
  await page.route(MODERATION_API, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS') {
      const origin = request.headers().origin ?? '';
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': origin,
          'access-control-allow-credentials': 'true',
          'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
          'access-control-allow-headers': 'Content-Type',
        },
      });
    }
    // The login page is a navigation, not a call: a stand-in page shows where it went.
    if (request.isNavigationRequest()) {
      fake.calls.push({ method: request.method(), path: url.pathname + url.search, body: null });
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Discord</h1>' });
    }
    const text = request.postData();
    const call: FakeCall = {
      method: request.method(),
      path: url.pathname + url.search,
      body: text === null ? null : JSON.parse(text),
    };
    fake.calls.push(call);
    if (!up) return route.abort('connectionrefused');
    const given = fake.extra?.(call);
    if (given) return answer(route, given.status ?? 200, given.json ?? {});
    if (url.pathname === '/me/account' && request.method() === 'GET')
      return fake.account === null
        ? answer(route, 401, { error: 'not_logged_in' })
        : answer(route, 200, { account: fake.account });
    // The public reads: open to any site, no cookie (`server/src/routes/public.ts`).
    const publicTank = publicTankAnswer(fake.world, url.pathname);
    if (publicTank)
      return route.fulfill({
        status: publicTank.status,
        headers: { 'access-control-allow-origin': '*' },
        json: publicTank.json,
      });
    if (url.pathname.startsWith('/moderation/')) {
      // The same order as `requireAction`: no login, a ban, paused powers, no powers at all.
      const who = fake.account;
      if (who === null) return answer(route, 401, { error: 'not_logged_in' });
      if (who.banned) return answer(route, 403, { error: 'banned' });
      if (who.role === 'player')
        return who.grantedRole !== 'player' && who.powersPausedBecause !== null
          ? answer(route, 403, { error: 'powers_paused', because: who.powersPausedBecause })
          : answer(route, 403, { error: 'forbidden' });
      const result = moderationAnswer(
        fake.world,
        { id: who.id, handle: who.handle, role: who.role },
        request.method(),
        url,
        call.body,
      );
      if (result) return answer(route, result.status, result.json);
    }
    return answer(route, 404, { error: 'not_found' });
  });
  return fake;
}
