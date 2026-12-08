import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { SETTINGS, getSetting, setSetting, validSettingValue } from '../src/settings';
import { startSession } from '../src/sessions';
import { NOW, TEST_AUTH, addUser, throwawayDatabase } from './helpers';

const GAME = TEST_AUTH.gameOrigin;

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const clock = { now: NOW };
  const app = createApp(connection, { now: () => clock.now, auth: TEST_AUTH });
  const login = (values: Parameters<typeof addUser>[1] = {}, twoStep = true) => {
    const userId = addUser(connection, values);
    const { id } = startSession(connection, userId, twoStep, NOW);
    return { userId, cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` };
  };
  const call = (
    method: string,
    path: string,
    as: { cookie: string } | null,
    body: unknown = undefined,
  ) =>
    app.request(path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Origin: GAME,
        ...(as ? { Cookie: as.cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { connection, clock, login, call };
}

describe('the settings of the server', () => {
  test('a setting nobody changed has its default: 10 publishes a day (decision 125)', () => {
    const { connection } = world();
    expect(getSetting(connection, 'publishes-per-day')).toBe(10);
    expect(SETTINGS['publishes-per-day'].default).toBe(10);
  });

  test('a change holds, and a second change replaces it', () => {
    const { connection } = world();
    const owner = addUser(connection);
    setSetting(connection, 'publishes-per-day', 3, owner, NOW);
    expect(getSetting(connection, 'publishes-per-day')).toBe(3);
    setSetting(connection, 'publishes-per-day', 4, owner, NOW + 1);
    expect(getSetting(connection, 'publishes-per-day')).toBe(4);
  });

  test('only a whole number between the bounds is a value', () => {
    const { min, max } = SETTINGS['publishes-per-day'];
    for (const bad of [min - 1, max + 1, 1.5, Number.NaN, Infinity, '5', null, undefined, true])
      expect(validSettingValue('publishes-per-day', bad), String(bad)).toBe(false);
    for (const good of [min, 10, max])
      expect(validSettingValue('publishes-per-day', good)).toBe(true);
  });
});

describe('/moderation/settings is the owner’s alone', () => {
  test('the owner reads every setting and changes one', async () => {
    const { login, call, connection } = world();
    const owner = login({ discordId: TEST_AUTH.ownerDiscordId });
    const before = await call('GET', '/moderation/settings', owner);
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual({
      settings: [
        expect.objectContaining({
          name: 'publishes-per-day',
          value: 10,
          default: 10,
          updatedAt: null,
        }),
        expect.objectContaining({
          name: 'tanks-per-tier',
          value: 10,
          default: 10,
          updatedAt: null,
        }),
      ],
    });
    const put = await call('PUT', '/moderation/settings/publishes-per-day', owner, { value: 25 });
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({ name: 'publishes-per-day', value: 25 });
    expect(getSetting(connection, 'publishes-per-day')).toBe(25);
    const after = (await (await call('GET', '/moderation/settings', owner)).json()) as {
      settings: { value: number; updatedAt: number }[];
    };
    expect(after.settings[0]).toMatchObject({ value: 25, updatedAt: NOW });
  });

  test('every change is in the moderation log: who, which setting, from what to what', async () => {
    const { login, call, connection } = world();
    const owner = login({ discordId: TEST_AUTH.ownerDiscordId });
    const moderator = login({ discordId: '1002', role: 'moderator' });
    expect(
      (await call('PUT', '/moderation/settings/publishes-per-day', owner, { value: 25 })).status,
    ).toBe(200);
    expect(
      (await call('PUT', '/moderation/settings/publishes-per-day', owner, { value: 5 })).status,
    ).toBe(200);
    // A refused value and a refused person leave no entry.
    await call('PUT', '/moderation/settings/publishes-per-day', owner, { value: 0 });
    await call('PUT', '/moderation/settings/publishes-per-day', moderator, { value: 7 });
    await call('PUT', '/moderation/settings/no-such-setting', owner, { value: 7 });
    const log = (await (await call('GET', '/moderation/log', owner)).json()) as {
      items: {
        action: string;
        actor: { id: string };
        target: { type: string; id: string };
        note: string | null;
        at: number;
      }[];
    };
    expect(log.items.map((e) => [e.action, e.target, e.note])).toEqual([
      ['setting_changed', { type: 'setting', id: 'publishes-per-day' }, 'from 25 to 5'],
      ['setting_changed', { type: 'setting', id: 'publishes-per-day' }, 'from 10 to 25'],
    ]);
    expect(log.items[0]).toMatchObject({ actor: { id: owner.userId }, at: NOW });
    // The change and its entry are one: the entry exists exactly when the value changed.
    expect(getSetting(connection, 'publishes-per-day')).toBe(5);
  });

  test('a moderator reads the entry too: the log shows everything (decision 135)', async () => {
    const { login, call } = world();
    const owner = login({ discordId: TEST_AUTH.ownerDiscordId });
    const moderator = login({ discordId: '1002', role: 'moderator' });
    await call('PUT', '/moderation/settings/tanks-per-tier', owner, { value: 12 });
    const log = (await (await call('GET', '/moderation/log', moderator)).json()) as {
      items: { action: string; note: string }[];
    };
    expect(log.items).toMatchObject([{ action: 'setting_changed', note: 'from 10 to 12' }]);
  });

  test('the owner changes the tanks a tier of the weekly pack takes, within its range', async () => {
    const { login, call, connection } = world();
    const owner = login({ discordId: TEST_AUTH.ownerDiscordId });
    const put = await call('PUT', '/moderation/settings/tanks-per-tier', owner, { value: 12 });
    expect(put.status).toBe(200);
    expect(getSetting(connection, 'tanks-per-tier')).toBe(12);
    for (const value of [0, 51, 2.5, '10'])
      expect(
        (await call('PUT', '/moderation/settings/tanks-per-tier', owner, { value })).status,
      ).toBe(400);
    expect(getSetting(connection, 'tanks-per-tier')).toBe(12);
  });

  test('nobody else may read or change: a player, a moderator, a banned player, no login', async () => {
    const { login, call, connection } = world();
    const player = login({ discordId: '1001' });
    const moderator = login({ discordId: '1002', role: 'moderator' });
    const banned = login({ discordId: '1003', bannedAt: NOW - 1 });
    for (const [who, status] of [
      [player, 403],
      [moderator, 403],
      [banned, 403],
      [null, 401],
    ] as const) {
      expect((await call('GET', '/moderation/settings', who)).status).toBe(status);
      const put = await call('PUT', '/moderation/settings/publishes-per-day', who, { value: 99 });
      expect(put.status).toBe(status);
    }
    expect(getSetting(connection, 'publishes-per-day')).toBe(10);
  });

  test('an owner whose powers are paused (no two-step login) is refused until they log in again', async () => {
    const { login, call, connection } = world();
    const owner = login({ discordId: TEST_AUTH.ownerDiscordId }, false);
    const put = await call('PUT', '/moderation/settings/publishes-per-day', owner, { value: 3 });
    expect(put.status).toBe(403);
    expect(await put.json()).toMatchObject({ error: 'powers_paused' });
    expect(getSetting(connection, 'publishes-per-day')).toBe(10);
  });

  test('a bad value, an unknown field, an unknown setting and a request from another site are refused', async () => {
    const { login, call, connection, clock } = world();
    const owner = login({ discordId: TEST_AUTH.ownerDiscordId });
    const put = (body: unknown) =>
      call('PUT', '/moderation/settings/publishes-per-day', owner, body);
    for (const value of [0, 1001, 2.5, '7', null]) expect((await put({ value })).status).toBe(400);
    expect((await put({ value: 5, extra: 1 })).status).toBe(400);
    expect((await put([5])).status).toBe(400);
    expect((await call('PUT', '/moderation/settings/nothing', owner, { value: 5 })).status).toBe(
      404,
    );
    // The guard of every private address: the game's origin and a JSON body.
    const app = createApp(connection, { now: () => clock.now, auth: TEST_AUTH });
    const other = await app.request('/moderation/settings/publishes-per-day', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        Cookie: owner.cookie,
      },
      body: JSON.stringify({ value: 5 }),
    });
    expect(other.status).toBe(403);
    expect(getSetting(connection, 'publishes-per-day')).toBe(10);
  });

  test('an answer is never cached', async () => {
    const { login, call } = world();
    const owner = login({ discordId: TEST_AUTH.ownerDiscordId });
    const response = await call('GET', '/moderation/settings', owner);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
