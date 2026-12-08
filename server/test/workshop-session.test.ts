import { describe, expect, test } from 'bun:test';
import {
  changeHandle,
  fetchMyAccount,
  fetchMyTanks,
  setTankHidden,
} from '../../src/game/services/workshop-account';
import { REPORT_REASONS } from '../../src/game/core/workshop-tank';
import { reportTank } from '../../src/game/services/workshop-report';
import { REPORTS_PER_ACCOUNT_PER_DAY } from '../src/reports';
import { NOW, addTank, addUser } from './helpers';
import { GAME, closeWorldsAfterEach, moderationWorld, type Who } from './moderation-world';

closeWorldsAfterEach();

/**
 * The game's calls that need a login (`workshop-account.ts`, `workshop-report.ts`) against the real
 * API app with a real session, as the browser makes them: the session cookie and the game's origin
 * go with every call. The page's own tests use a fake server; this is what keeps the fake honest
 * about the account, the own tanks, the hide, the handle and the report.
 */
function browserOf(world: ReturnType<typeof moderationWorld>, as: Who) {
  return {
    baseUrl: 'https://api.example',
    fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
      world.app.request(String(input), {
        ...init,
        headers: {
          ...(init?.headers as Record<string, string> | undefined),
          Origin: GAME,
          ...(as ? { Cookie: as.cookie } : {}),
        },
      })) as typeof fetch,
  };
}

describe('who is logged in', () => {
  test('the session answers with the id, the handle and the ban flag', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    expect(await fetchMyAccount(browserOf(world, ann))).toEqual({
      id: ann.userId,
      handle: 'ann',
      banned: false,
    });
  });

  test('an account that never published has no handle yet (null)', async () => {
    const world = moderationWorld();
    const eve = world.login();
    expect(await fetchMyAccount(browserOf(world, eve))).toEqual({
      id: eve.userId,
      handle: null,
      banned: false,
    });
  });

  test('a banned account says so', async () => {
    const world = moderationWorld();
    const bob = world.login({ handle: 'bob', bannedAt: NOW });
    expect(await fetchMyAccount(browserOf(world, bob))).toMatchObject({ banned: true });
  });

  test('nobody logged in: no account, no own tanks', async () => {
    const world = moderationWorld();
    expect(await fetchMyAccount(browserOf(world, null))).toBeNull();
    expect(await fetchMyTanks(browserOf(world, null))).toBeNull();
  });
});

describe('the own page: the list, hide and show', () => {
  test('the list holds only the own tanks, each with hidden and removed', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    const other = addUser(world.connection, { handle: 'other' });
    const mine = addTank(world.connection, ann.userId, { name: 'Mine' });
    addTank(world.connection, other, { name: 'Theirs' });
    expect(await fetchMyTanks(browserOf(world, ann))).toEqual([
      { id: mine, name: 'Mine', hidden: false, removed: false },
    ]);
  });

  test('hiding takes the tank off the publisher page; showing it again puts it back', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    const tank = addTank(world.connection, ann.userId, { name: 'Mine' });
    const browser = browserOf(world, ann);
    const listed = async () =>
      (
        (await (await world.get(null, `/tanks?publisher=${ann.userId}`)).json()) as {
          items: { id: string }[];
        }
      ).items.map((item) => item.id);
    expect(await listed()).toEqual([tank]);
    expect(await setTankHidden(tank, true, browser)).toEqual({ status: 'done', hidden: true });
    expect(await listed()).toEqual([]);
    // Still reachable by its link: the own page fetches its hidden tanks one by one.
    expect((await world.get(null, `/tanks/${tank}`)).status).toBe(200);
    expect(await fetchMyTanks(browser)).toEqual([
      { id: tank, name: 'Mine', hidden: true, removed: false },
    ]);
    expect(await setTankHidden(tank, false, browser)).toEqual({ status: 'done', hidden: false });
    expect(await listed()).toEqual([tank]);
  });

  test('another account’s tank is refused, an unknown one is gone, nobody logged in is "login"', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    const other = addUser(world.connection, { handle: 'other' });
    const theirs = addTank(world.connection, other);
    expect(await setTankHidden(theirs, true, browserOf(world, ann))).toEqual({
      status: 'refused',
    });
    expect(await setTankHidden('no_such_tank', true, browserOf(world, ann))).toEqual({
      status: 'gone',
    });
    expect(await setTankHidden(theirs, true, browserOf(world, null))).toEqual({ status: 'login' });
  });

  test('a banned account cannot hide (refused) but still reads its list', async () => {
    const world = moderationWorld();
    const bob = world.login({ handle: 'bob', bannedAt: NOW });
    const tank = addTank(world.connection, bob.userId, { name: 'Mine' });
    expect(await setTankHidden(tank, true, browserOf(world, bob))).toEqual({ status: 'refused' });
    expect(await fetchMyTanks(browserOf(world, bob))).toEqual([
      { id: tank, name: 'Mine', hidden: false, removed: false },
    ]);
  });
});

describe('the handle', () => {
  test('it changes, and the account says the new one', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    const browser = browserOf(world, ann);
    expect(await changeHandle('Annie', browser)).toEqual({ status: 'changed', handle: 'Annie' });
    expect(await fetchMyAccount(browser)).toMatchObject({ handle: 'Annie' });
  });

  test('an account with no handle yet can pick one', async () => {
    const world = moderationWorld();
    const eve = world.login();
    expect(await changeHandle('Eve', browserOf(world, eve))).toEqual({
      status: 'changed',
      handle: 'Eve',
    });
  });

  test('a taken handle (any case) is "taken"; a bad one says why in the server’s words', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    addUser(world.connection, { handle: 'Cara', handleKey: 'cara' });
    expect(await changeHandle('cara', browserOf(world, ann))).toEqual({ status: 'taken' });
    const bad = await changeHandle('x'.repeat(200), browserOf(world, ann));
    expect(bad.status).toBe('invalid');
    expect(bad.status === 'invalid' && bad.message.length > 0).toBe(true);
  });

  test('banned: refused; nobody logged in: login', async () => {
    const world = moderationWorld();
    const bob = world.login({ handle: 'bob', bannedAt: NOW });
    expect(await changeHandle('Robert', browserOf(world, bob))).toEqual({ status: 'refused' });
    expect(await changeHandle('Robert', browserOf(world, null))).toEqual({ status: 'login' });
  });
});

describe('Report', () => {
  test('a report is filed; the same tank again is "again"', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    const other = addUser(world.connection, { handle: 'other' });
    const tank = addTank(world.connection, other);
    const browser = browserOf(world, ann);
    expect(await reportTank(tank, 1, 'broken_or_unfair', browser)).toEqual({ status: 'sent' });
    expect(await reportTank(tank, null, 'broken_or_unfair', browser)).toEqual({ status: 'again' });
  });

  test('every reason the report dialog offers is one the server takes', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    const other = addUser(world.connection, { handle: 'other' });
    for (const reason of REPORT_REASONS)
      expect(
        await reportTank(addTank(world.connection, other), null, reason.id, browserOf(world, ann)),
      ).toEqual({ status: 'sent' });
  });

  test('the own tank is refused, an unknown tank is gone, nobody logged in is "login"', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    const mine = addTank(world.connection, ann.userId);
    expect(await reportTank(mine, null, 'spam_or_copy', browserOf(world, ann))).toEqual({
      status: 'refused',
    });
    expect(await reportTank('no_such_tank', null, 'spam_or_copy', browserOf(world, ann))).toEqual({
      status: 'gone',
    });
    expect(await reportTank(mine, null, 'spam_or_copy', browserOf(world, null))).toEqual({
      status: 'login',
    });
  });

  test('a banned account is refused', async () => {
    const world = moderationWorld();
    const bob = world.login({ handle: 'bob', bannedAt: NOW });
    const other = addUser(world.connection, { handle: 'other' });
    const tank = addTank(world.connection, other);
    expect(await reportTank(tank, null, 'offensive_drawing', browserOf(world, bob))).toEqual({
      status: 'refused',
    });
  });

  test('too many in a day is "limit"', async () => {
    const world = moderationWorld();
    const ann = world.login({ handle: 'ann' });
    const other = addUser(world.connection, { handle: 'other' });
    const browser = browserOf(world, ann);
    for (let i = 0; i < REPORTS_PER_ACCOUNT_PER_DAY; i++)
      expect(
        await reportTank(addTank(world.connection, other), null, 'spam_or_copy', browser),
      ).toEqual({ status: 'sent' });
    expect(
      await reportTank(addTank(world.connection, other), null, 'spam_or_copy', browser),
    ).toEqual({ status: 'limit' });
  });
});
