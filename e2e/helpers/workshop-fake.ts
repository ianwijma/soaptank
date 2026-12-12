import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { isReportReason } from '../../src/game/core/report-reasons';

/**
 * A stand-in for the workshop's API in the browser tests: the page's calls to the API host are
 * answered from a list here, as the server answers them (`server/src/routes/tanks.ts`: the tier,
 * type, search, publisher and sort filters, and pages). The tanks are the game's built-in ones
 * under invented names and publishers, with real codes, so the cards draw real tanks. The server
 * itself is tested against the same contract in `server/test/workshop-contract.test.ts`.
 */
export const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;

export interface FakeCard {
  id: string;
  name: string;
  publisher: { id: string | null; handle: string | null };
  version: number;
  code: string;
  /** A version whose code is not the card's own (the page of that version shows it). */
  versionCodes?: Record<number, string>;
  tier: number;
  fromLevel: number | null;
  usableAsEnemy: boolean;
  usableByPlayer: boolean;
  uses: { total: number; recent: number };
  createdAt: number;
  updatedAt: number;
  /** The tank this one was remixed from, as the server shows it (decisions 64, 73, 74). */
  remixOf?:
    | { kind: 'builtin'; id: string }
    | { kind: 'workshop'; id: string; version: number; name: string; removed?: true };
}

const script = `
import { AVATARS, ENEMIES } from './src/game/data/catalog';
import { encodeTankCode } from './src/game/services/tank-code';
import { tankStats } from './src/game/simulation/tank-stats';
const out = [];
for (const design of [...AVATARS, ...ENEMIES]) {
  const role = design.avatar ? 'player' : 'enemy';
  out.push({
    name: design.name,
    code: await encodeTankCode(design),
    tier: tankStats({ parts: design.parts, role }).tier,
    player: design.avatar,
  });
}
console.log(JSON.stringify(out));
`;

let built: { name: string; code: string; tier: number; player: boolean }[] | null = null;
function builtIns() {
  built ??= JSON.parse(
    execFileSync('bun', ['-e', script], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
  );
  return built!;
}

const PUBLISHERS = [
  { id: 'pub-foam', handle: 'foamwright' },
  { id: 'pub-tub', handle: 'tubcaptain' },
  { id: 'pub-bubble', handle: 'bubbleneth' },
  { id: null, handle: null },
];

/** `count` cards: the built-in tanks over again, each with its own id, name, publisher and uses. */
export function fakeCards(count: number): FakeCard[] {
  const base = builtIns();
  return Array.from({ length: count }, (_, i) => {
    const tank = base[i % base.length];
    return {
      id: `tank-${String(i + 1).padStart(3, '0')}`,
      name: `${tank.name} ${i + 1}`,
      publisher: PUBLISHERS[i % PUBLISHERS.length],
      version: 1 + (i % 3),
      code: tank.code,
      tier: tank.tier,
      fromLevel: tank.player ? 1 : null,
      usableAsEnemy: !tank.player || i % 4 === 0,
      usableByPlayer: tank.player,
      uses: { total: 1000 * (count - i), recent: 100 * (count - i) },
      // Milliseconds, as the server stores them: a day apart.
      createdAt: 1_760_000_000_000 + i * 86_400_000,
      updatedAt: 1_760_000_000_000 + i * 86_400_000,
    };
  });
}

/** Normal search spelling: runs of white space collapse, ASCII letters fold, as the server does. */
const fold = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[A-Z]/g, (c) => c.toLowerCase());

export interface FakePacks {
  /** Every call to the packs' addresses, as its path. */
  calls: string[];
  reachable(on: boolean): void;
}

/** The Friday `count - 1 - index` weeks before `latest`: the newest first. */
export function fridays(latest: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.parse(`${latest}T00:00:00Z`) - i * 7 * 864e5).toISOString().slice(0, 10),
  );
}

/**
 * Answers `/packs` and `/packs/<week>` as the server does: the weeks newest first, and a pack per
 * week with up to `perTier` ranked tanks in each tier (the built-in tanks under invented names,
 * a little different from week to week). A week that is not in `weeks` is a 404. Anything else is
 * left to the other handlers (`fakeWorkshop`).
 */
export async function fakePacks(
  page: Page,
  weeks: string[],
  perTier = 10,
  thin: Record<string, number> = {},
): Promise<FakePacks> {
  const fake: FakePacks = { calls: [], reachable: () => {} };
  let up = true;
  fake.reachable = (on) => (up = on);
  const source = fakeCards(80);
  const packOf = (week: string, index: number) => {
    const tiers = [1, 2, 3, 4, 5, 6].flatMap((tier) => {
      const pool = source.filter((card) => card.tier === tier);
      const count = Math.min(thin[`${week}:${tier}`] ?? perTier, pool.length === 0 ? 0 : perTier);
      if (pool.length === 0) return [];
      return [
        {
          tier,
          tanks: Array.from({ length: count }, (_, rank) => {
            const card = pool[(rank + index) % pool.length];
            return {
              rank: rank + 1,
              id: `${card.id}-w${index}-${rank}`,
              version: card.version,
              name: card.name,
              publisher: card.publisher,
              code: card.code,
            };
          }),
        },
      ];
    });
    return { week, perTier, builtAt: Date.parse(`${week}T06:00:00Z`), tiers };
  };
  await page.route(API_HOST, (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/packs')) return route.fallback();
    fake.calls.push(url.pathname);
    if (!up) return route.abort('connectionrefused');
    const headers = { 'access-control-allow-origin': '*' };
    if (url.pathname === '/packs')
      return route.fulfill({
        status: 200,
        headers,
        json: {
          items: weeks.map((week, index) => ({
            week,
            perTier,
            builtAt: Date.parse(`${week}T06:00:00Z`),
            tanks: packOf(week, index).tiers.reduce((n, t) => n + t.tanks.length, 0),
          })),
        },
      });
    const week = url.pathname.slice('/packs/'.length);
    const index = weeks.indexOf(week);
    if (index < 0) return route.fulfill({ status: 404, headers, json: { error: 'not_found' } });
    return route.fulfill({ status: 200, headers, json: packOf(week, index) });
  });
  return fake;
}

export interface FakeWorkshop {
  /** Every call the page made, as its address. */
  calls: string[];
  /** Answer with a refused connection until `reachable(true)`. */
  reachable(on: boolean): void;
  /** The bodies of the reports the page sent. */
  reports: { tankId: string; version?: number; reason: string }[];
  /** What a report is answered with (201 filed, 401 no login, ...). */
  reportStatus: number;
  /** Ids the server no longer has (a removed tank): 404. */
  gone: Set<string>;
  /**
   * Answers `GET /exists` (the start-up check of subscribed tanks, decision 199): the asked ids the
   * cards have and `gone` does not (a hidden tank still exists). Off by default, so a page that
   * holds subscriptions makes the call and gets no answer, as before.
   */
  existence: boolean;
  /**
   * Who is logged in, for `GET /me/account` (null: nobody, 401). The login is the game's future
   * one: the page's calls carry the cookie, and this stand-in does not check it.
   */
  me: { id: string; handle: string; banned: boolean } | null;
  /** Tanks their publisher hid: in no list, still asked for by id (`GET /tanks/<id>`). */
  hidden: Set<string>;
  /** The `PATCH /me/tanks/<id>` bodies the page sent. */
  patches: { id: string; hidden: unknown }[];
  /** The handles the page sent to `PUT /me/handle`. */
  handleCalls: string[];
  /** Handles someone else has (409 `handle_taken`). */
  takenHandles: Set<string>;
}

/** What `GET /tanks/<id>[/versions/<n>]` answers: the card's tank at version `n` (the latest by default). */
function tankAnswer(card: FakeCard, n: number | null) {
  const shown = n ?? card.version;
  return {
    id: card.id,
    name: card.name,
    publisher: card.publisher,
    latestVersion: card.version,
    uses: card.uses,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
    ...(card.remixOf ? { remixOf: card.remixOf } : {}),
    version: {
      version: shown,
      changeNote: shown === 1 ? null : `Version ${shown}: a better gun`,
      publishedAt: card.createdAt + shown * 86_400_000,
      tier: card.tier,
      usableAsEnemy: card.usableAsEnemy,
      usableByPlayer: card.usableByPlayer,
      code: card.versionCodes?.[shown] ?? card.code,
      fromLevel: card.fromLevel,
      stats: null,
      statsVersion: 1,
    },
    versions: Array.from({ length: card.version }, (_, i) => ({
      version: i + 1,
      changeNote: i === 0 ? null : `Version ${i + 1}: a better gun`,
      publishedAt: card.createdAt + (i + 1) * 86_400_000,
      tier: card.tier,
      usableAsEnemy: card.usableAsEnemy,
      usableByPlayer: card.usableByPlayer,
    })),
  };
}

/**
 * Answers the list calls of the page from `cards`, `pageSize` to a page. With `session` (the
 * `FakeApi` of `fakeAccountApi`, registered before this) the login is the account fake's: whoever
 * it says is logged in is `fake.me`, `GET /me/account` and the login and library calls are its
 * own, and a handle changed here is changed there. Without it, `fake.me` is the login.
 */
export async function fakeWorkshop(
  page: Page,
  cards: FakeCard[],
  pageSize = 6,
  session?: { account: { id: string; handle: string | null; banned: boolean } | null },
): Promise<FakeWorkshop> {
  const fake: FakeWorkshop = {
    calls: [],
    reachable: () => {},
    reports: [],
    reportStatus: 201,
    gone: new Set(),
    existence: false,
    me: null,
    hidden: new Set(),
    patches: [],
    handleCalls: [],
    takenHandles: new Set(),
  };
  // A handle the account changed to; the publisher's page then answers with it.
  const handles = new Map<string, string>();
  const visible = () => cards.filter((card) => !fake.hidden.has(card.id));
  let up = true;
  fake.reachable = (on) => (up = on);
  await page.route(API_HOST, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    // The login cookie goes to the API with a CORS call that names its origin, not `*`.
    const credentialed = {
      'access-control-allow-origin': request.headers()['origin'] ?? '*',
      'access-control-allow-credentials': 'true',
    };
    if (request.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          ...credentialed,
          'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE',
          'access-control-allow-headers': 'Content-Type',
        },
      });
    // The packs are `fakePacks`'s (registered after this, so it answers first): where it is not
    // used, there are none, and the pack bar of Browse is not shown. Not a call of the list.
    if (url.pathname.startsWith('/packs'))
      return route.fulfill({ status: 404, headers: credentialed, json: { error: 'not_found' } });
    if (session) {
      // The login is the account fake's: its calls are not the workshop's, and `me` follows it.
      if (
        url.pathname.startsWith('/auth/') ||
        url.pathname.startsWith('/me/library') ||
        url.pathname.startsWith('/me/subscriptions') ||
        url.pathname === '/me/delete-account' ||
        url.pathname === '/me/account' ||
        // A publish (a new tank, or a version of one) is the account fake's too.
        (request.method() === 'POST' &&
          /^\/me\/tanks(\/[A-Za-z0-9_-]+\/versions)?$/.test(url.pathname))
      )
        return route.fallback();
      fake.me = session.account && {
        id: session.account.id,
        handle: session.account.handle ?? '',
        banned: session.account.banned,
      };
    }
    fake.calls.push(url.pathname + url.search);
    if (!up) return route.abort('connectionrefused');
    if (url.pathname === '/me/reports' && request.method() === 'POST') {
      // With a session the answer follows it, as the server's does: nobody 401, a ban 403.
      if (session && !fake.me)
        return route.fulfill({ status: 401, headers: credentialed, json: { error: 'login' } });
      if (session && fake.me?.banned)
        return route.fulfill({ status: 403, headers: credentialed, json: { error: 'banned' } });
      const report = JSON.parse(request.postData() ?? '{}');
      // The server's own list of reasons: any other word is refused (400), as it refuses it.
      if (!isReportReason(report.reason))
        return route.fulfill({ status: 400, headers: credentialed, json: { error: 'bad_body' } });
      fake.reports.push(report);
      return route.fulfill({ status: fake.reportStatus, headers: credentialed, json: {} });
    }
    if (url.pathname === '/me/account') {
      if (!fake.me)
        return route.fulfill({ status: 401, headers: credentialed, json: { error: 'login' } });
      // Without a session (with one the account fake answers): the real answer's shape
      // (`server/src/routes/me.ts`), so the game's own login can read it too.
      return route.fulfill({
        status: 200,
        headers: credentialed,
        json: {
          account: {
            ...fake.me,
            createdAt: 0,
            appealUrl: null,
            role: 'player',
          },
        },
      });
    }
    if (url.pathname === '/me/tanks' && request.method() === 'GET') {
      if (!fake.me)
        return route.fulfill({ status: 401, headers: credentialed, json: { error: 'login' } });
      const mine = cards.filter((card) => card.publisher.id === fake.me!.id);
      return route.fulfill({
        status: 200,
        headers: credentialed,
        json: {
          tanks: mine.map((card) => ({
            id: card.id,
            name: card.name,
            latestVersion: card.version,
            tier: card.tier,
            hidden: fake.hidden.has(card.id),
            removed: fake.gone.has(card.id),
          })),
        },
      });
    }
    const hide = /^\/me\/tanks\/([^/]+)$/.exec(url.pathname);
    if (hide && request.method() === 'PATCH') {
      if (!fake.me || fake.me.banned)
        return route.fulfill({
          status: fake.me ? 403 : 401,
          headers: credentialed,
          json: { error: fake.me ? 'banned' : 'login' },
        });
      const body = JSON.parse(request.postData() ?? '{}');
      fake.patches.push({ id: hide[1], hidden: body.hidden });
      if (body.hidden) fake.hidden.add(hide[1]);
      else fake.hidden.delete(hide[1]);
      return route.fulfill({
        status: 200,
        headers: credentialed,
        json: { id: hide[1], hidden: body.hidden },
      });
    }
    if (url.pathname === '/me/handle' && request.method() === 'PUT') {
      if (!fake.me || fake.me.banned)
        return route.fulfill({
          status: fake.me ? 403 : 401,
          headers: credentialed,
          json: { error: fake.me ? 'banned' : 'login' },
        });
      const { handle } = JSON.parse(request.postData() ?? '{}');
      fake.handleCalls.push(handle);
      if (fake.takenHandles.has(handle))
        return route.fulfill({
          status: 409,
          headers: credentialed,
          json: {
            error: 'handle_taken',
            field: 'handle',
            message: 'Someone else has this handle.',
          },
        });
      handles.set(fake.me.id, handle);
      if (session?.account) session.account.handle = handle;
      return route.fulfill({ status: 200, headers: credentialed, json: { handle } });
    }
    const who = /^\/publishers\/([^/]+)$/.exec(url.pathname);
    if (who) {
      const theirs = cards.filter((card) => card.publisher.id === who[1]);
      if (theirs.length === 0)
        return route.fulfill({ status: 404, headers: credentialed, json: { error: 'not_found' } });
      const shown = visible().filter((card) => card.publisher.id === who[1]);
      return route.fulfill({
        status: 200,
        headers: credentialed,
        json: {
          id: who[1],
          handle: handles.get(who[1]) ?? theirs[0].publisher.handle,
          totals: { tanks: shown.length, uses: shown.reduce((sum, c) => sum + c.uses.total, 0) },
        },
      });
    }
    const one = /^\/tanks\/([^/]+)(?:\/versions\/(\d+))?$/.exec(url.pathname);
    if (one) {
      // A tank of a fake pack (`fakePacks`: `<card id>-w<week>-<rank>`) is the page of its card.
      const packOf = /^(.*)-w\d+-\d+$/.exec(one[1]);
      const own = cards.find((c) => c.id === one[1]);
      const base = packOf ? cards.find((c) => c.id === packOf[1]) : undefined;
      const card = own ?? (base ? { ...base, id: one[1] } : undefined);
      const n = one[2] === undefined ? null : Number(one[2]);
      if (!card || fake.gone.has(card.id) || (n !== null && n > card.version))
        return route.fulfill({ status: 404, headers: credentialed, json: { error: 'not_found' } });
      return route.fulfill({ status: 200, headers: credentialed, json: tankAnswer(card, n) });
    }
    if (url.pathname === '/exists' && fake.existence) {
      const asked = (url.searchParams.get('tanks') ?? '').split(',');
      const there = asked.filter((id) => {
        const base = /^(.*)-w\d+-\d+$/.exec(id)?.[1];
        const known =
          cards.some((card) => card.id === id) || cards.some((card) => card.id === base);
        return known && !fake.gone.has(id);
      });
      return route.fulfill({ status: 200, headers: credentialed, json: { exist: there } });
    }
    if (url.pathname !== '/tanks')
      return route.fulfill({ status: 404, json: { error: 'not_found' } });
    const q = url.searchParams;
    const needle = fold(q.get('q') ?? '');
    const tier = q.get('tier'),
      type = q.get('type'),
      publisher = q.get('publisher'),
      sort = q.get('sort') ?? 'newest';
    let list = visible().filter(
      (card) =>
        (tier === null || card.tier === Number(tier)) &&
        (publisher === null || card.publisher.id === publisher) &&
        (type === null ||
          (type === 'both'
            ? card.usableByPlayer && card.usableAsEnemy
            : type === 'player'
              ? card.usableByPlayer
              : card.usableAsEnemy)) &&
        (needle === '' ||
          fold(card.name).includes(needle) ||
          fold(card.publisher.handle ?? '').includes(needle)),
    );
    const key =
      sort === 'most-used'
        ? (c: FakeCard) => -c.uses.total
        : sort === 'most-used-recent'
          ? (c: FakeCard) => -c.uses.recent
          : sort === 'updated'
            ? (c: FakeCard) => -c.updatedAt
            : (c: FakeCard) => -c.createdAt;
    list = [...list].sort((a, b) => key(a) - key(b));
    const number = Number(q.get('page') ?? '1');
    const items = list.slice((number - 1) * pageSize, number * pageSize);
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      json: {
        page: number,
        pageSize,
        total: list.length,
        hasMore: number * pageSize < list.length,
        items,
      },
    });
  });
  return fake;
}
