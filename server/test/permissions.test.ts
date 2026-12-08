import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Hono } from 'hono';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import {
  PERMISSIONS,
  POWER_WINDOW_MS,
  actorOf,
  can,
  grantedRoleOf,
  mayActOn,
  type Action,
} from '../src/permissions';
import { requireAction, type ActorEnv } from '../src/routes/permission';
import { SESSION_COOKIE_FULL_NAME, readSession } from '../src/routes/session';
import type { users } from '../src/schema';
import { startSession, type SessionContext } from '../src/sessions';
import { NOW, TEST_AUTH, addUser, throwawayDatabase } from './helpers';

const OWNER_ID = TEST_AUTH.ownerDiscordId;
const GAME = TEST_AUTH.gameOrigin;
const DAY = 24 * 60 * 60 * 1000;
type Account = typeof users.$inferSelect;

const account = (values: Partial<Account> = {}): Account => ({
  id: 'account-1',
  discordId: '1001',
  handle: null,
  handleKey: null,
  role: 'player',
  bannedAt: null,
  createdAt: NOW,
  deletedAt: null,
  keptDiscordId: null,
  keptHandle: null,
  erasedAt: null,
  banDiscordId: null,
  reportBlockedAt: null,
  ...values,
});

function session(
  values: Partial<Account> = {},
  { twoStep = true, loggedInAt = NOW } = {},
): SessionContext {
  return { account: account(values), idHash: 'hash', loggedInAt, twoStep };
}

/** The four columns of the matrix, as real actors with every condition for the powers met. */
const COLUMNS = {
  player: () => actorOf(session(), OWNER_ID, NOW),
  banned: () => actorOf(session({ bannedAt: NOW - 1 }), OWNER_ID, NOW),
  moderator: () => actorOf(session({ id: 'm', role: 'moderator' }), OWNER_ID, NOW),
  owner: () => actorOf(session({ id: 'o', discordId: OWNER_ID }), OWNER_ID, NOW),
} as const;
const COLUMN_ORDER = ['player', 'banned', 'moderator', 'owner'] as const;

describe('the matrix in the document and the matrix in the code are one', () => {
  // The first cell of each row of the table in section 4, and the action it stands for.
  const ROWS: Record<string, Action> = {
    'Browse, subscribe, play (no login)': 'browse',
    'Send use counts (no login)': 'send_use_counts',
    'Pick a handle (once, at first publish)': 'pick_handle',
    'Publish a tank or a new version of **own** tank': 'publish_own_tank',
    'Rename **own** tank, hide **own** tank from own publisher page': 'edit_own_tank',
    'Account library: read and change **own**': 'own_library',
    'Report a tank': 'report_tank',
    'Log out, log out everywhere, delete **own** account': 'log_out_or_delete_own_account',
    'See the report queue, confirm a report (removes the tank)': 'view_and_confirm_reports',
    'Ban and unban': 'ban_and_unban',
    'Appoint and remove moderators': 'appoint_moderators',
    "Restore a removed tank, undo a moderator's actions in a period": 'restore_and_undo',
    'See a removed tank': 'see_removed_tank',
    'End all sessions of another account': 'end_sessions_of_other_account',
    'Erase an account on request (wipe its Discord id)': 'erase_account',
    'Read and change the server settings (publishes a day, tanks per tier of a pack)':
      'change_server_settings',
  };

  const text = readFileSync(new URL('../../docs/backend-security.md', import.meta.url), 'utf8');
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith('| Action | Player | Banned player |'));
  const table: string[][] = [];
  for (let i = start + 2; i < lines.length && lines[i]!.startsWith('|'); i++)
    table.push(
      lines[i]!.split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );

  test('the table is found and has a row for every action, and only those', () => {
    expect(start).toBeGreaterThan(-1);
    expect(table.map((row) => row[0]).sort()).toEqual(Object.keys(ROWS).sort());
    expect(Object.values(ROWS).sort()).toEqual((Object.keys(PERMISSIONS) as Action[]).sort());
  });

  test.each(Object.entries(ROWS))('%s', (label, action) => {
    const row = table.find((r) => r[0] === label)!;
    // "yes" is a yes; anything else ("no", or "left out if logged in; ...") is a no.
    const cells = row.slice(1).map((cell) => cell.startsWith('yes'));
    expect([...PERMISSIONS[action]]).toEqual(cells);
  });
});

describe('every action with every role: the "no" cells are refused', () => {
  const actions = Object.keys(PERMISSIONS) as Action[];
  test.each(actions.flatMap((a) => COLUMN_ORDER.map((c, i) => [a, c, i] as const)))(
    '%s as %s',
    (action, column, index) => {
      expect(can(COLUMNS[column](), action)).toBe(PERMISSIONS[action][index]!);
    },
  );

  test('nobody logged in may only browse and send use counts', () => {
    for (const action of actions)
      expect(can(null, action)).toBe(action === 'browse' || action === 'send_use_counts');
  });
});

describe('who is acting', () => {
  test('the owner is the account of the Discord id in the environment, never a stored role', () => {
    expect(grantedRoleOf(account({ discordId: OWNER_ID }), OWNER_ID)).toBe('owner');
    expect(grantedRoleOf(account({ role: 'owner' }), OWNER_ID)).toBe('player');
    expect(grantedRoleOf(account({ role: 'moderator', discordId: OWNER_ID }), OWNER_ID)).toBe(
      'owner',
    );
    expect(grantedRoleOf(account({ role: 'moderator' }), OWNER_ID)).toBe('moderator');
  });

  test('an account without a Discord id is never the owner, even with an empty setting', () => {
    expect(grantedRoleOf(account({ discordId: null }), '')).toBe('player');
    expect(grantedRoleOf(account({ discordId: null, keptDiscordId: OWNER_ID }), OWNER_ID)).toBe(
      'player',
    );
  });

  test('a stored role of owner gives no powers at all', () => {
    const actor = actorOf(session({ role: 'owner' }), OWNER_ID, NOW);
    expect(actor.role).toBe('player');
    expect(can(actor, 'ban_and_unban')).toBe(false);
    expect(can(actor, 'appoint_moderators')).toBe(false);
  });

  test('a moderator without two-step login at that login acts as a player and says why', () => {
    const actor = actorOf(session({ role: 'moderator' }, { twoStep: false }), OWNER_ID, NOW);
    expect(actor).toMatchObject({
      grantedRole: 'moderator',
      role: 'player',
      pausedBecause: 'two_step_off',
      powersUntil: null,
    });
    expect(can(actor, 'ban_and_unban')).toBe(false);
    // Everything a player may do still works.
    expect(can(actor, 'publish_own_tank')).toBe(true);
    expect(can(actor, 'report_tank')).toBe(true);
  });

  test('the owner without two-step login acts as a player too', () => {
    const actor = actorOf(session({ discordId: OWNER_ID }, { twoStep: false }), OWNER_ID, NOW);
    expect(actor).toMatchObject({
      grantedRole: 'owner',
      role: 'player',
      pausedBecause: 'two_step_off',
    });
    expect(can(actor, 'appoint_moderators')).toBe(false);
  });

  test('the powers last 7 days from the login (not from last use), and not a millisecond more', () => {
    const moderator = { role: 'moderator' } as const;
    const at = (age: number) =>
      actorOf(session(moderator, { loggedInAt: NOW - age }), OWNER_ID, NOW);
    expect(at(0).role).toBe('moderator');
    expect(at(POWER_WINDOW_MS - 1)).toMatchObject({ role: 'moderator', pausedBecause: null });
    expect(at(POWER_WINDOW_MS - 1).powersUntil).toBe(NOW + 1);
    expect(at(POWER_WINDOW_MS)).toMatchObject({ role: 'player', pausedBecause: 'login_too_old' });
    expect(at(30 * DAY).role).toBe('player');
    expect(POWER_WINDOW_MS).toBe(7 * DAY);
  });

  test('both conditions failing says the two-step flag first', () => {
    const actor = actorOf(
      session({ role: 'moderator' }, { twoStep: false, loggedInAt: NOW - 8 * DAY }),
      OWNER_ID,
      NOW,
    );
    expect(actor.pausedBecause).toBe('two_step_off');
  });

  test('a player has no powers to pause', () => {
    const actor = actorOf(
      session({}, { twoStep: false, loggedInAt: NOW - 90 * DAY }),
      OWNER_ID,
      NOW,
    );
    expect(actor).toMatchObject({ role: 'player', pausedBecause: null, powersUntil: null });
  });

  test('a banned moderator is a banned player: no powers', () => {
    const actor = actorOf(session({ role: 'moderator', bannedAt: NOW }), OWNER_ID, NOW);
    expect(actor).toMatchObject({ role: 'player', banned: true });
    for (const action of Object.keys(PERMISSIONS) as Action[])
      expect(can(actor, action)).toBe(PERMISSIONS[action][1]);
  });

  test("a ban mark does not take the owner's own account away from them", () => {
    const actor = actorOf(session({ discordId: OWNER_ID, bannedAt: NOW }), OWNER_ID, NOW);
    expect(actor).toMatchObject({ role: 'owner', banned: false });
    expect(can(actor, 'appoint_moderators')).toBe(true);
  });

  test('a login that lies in the future gives no powers', () => {
    const actor = actorOf(session({ role: 'moderator' }, { loggedInAt: NOW + 1 }), OWNER_ID, NOW);
    expect(actor).toMatchObject({ role: 'player', pausedBecause: 'login_too_old' });
  });
});

describe('who may act on whom', () => {
  const as = (values: Partial<Account>, options = {}) =>
    actorOf(session({ id: 'actor', ...values }, options), OWNER_ID, NOW);
  const player = account({ id: 'p', discordId: '2001' });
  const otherModerator = account({ id: 'm2', discordId: '2002', role: 'moderator' });
  const owner = account({ id: 'o', discordId: OWNER_ID });

  test('the owner may act on players and moderators, not on themselves', () => {
    const actor = as({ discordId: OWNER_ID });
    expect(mayActOn(actor, player, OWNER_ID)).toBe(true);
    expect(mayActOn(actor, otherModerator, OWNER_ID)).toBe(true);
    expect(mayActOn(actor, account({ id: 'actor', discordId: OWNER_ID }), OWNER_ID)).toBe(false);
  });

  test('a moderator may act on players only: not on the owner, another moderator or themselves', () => {
    const actor = as({ role: 'moderator' });
    expect(mayActOn(actor, player, OWNER_ID)).toBe(true);
    expect(mayActOn(actor, otherModerator, OWNER_ID)).toBe(false);
    expect(mayActOn(actor, owner, OWNER_ID)).toBe(false);
    expect(mayActOn(actor, account({ id: 'actor', role: 'moderator' }), OWNER_ID)).toBe(false);
  });

  test('a moderator whose powers are paused is still protected, and acts on nobody', () => {
    const paused = account({ id: 'm3', discordId: '2003', role: 'moderator' });
    expect(mayActOn(as({ discordId: OWNER_ID }), paused, OWNER_ID)).toBe(true);
    expect(mayActOn(as({ role: 'moderator' }), paused, OWNER_ID)).toBe(false);
    const actor = as({ role: 'moderator' }, { twoStep: false });
    expect(mayActOn(actor, player, OWNER_ID)).toBe(false);
  });

  test('a player and a banned player act on nobody', () => {
    expect(mayActOn(as({}), player, OWNER_ID)).toBe(false);
    expect(mayActOn(as({ bannedAt: NOW }), player, OWNER_ID)).toBe(false);
  });
});

describe('the check in front of a route', () => {
  const open: Connection[] = [];
  afterEach(() => {
    for (const connection of open.splice(0)) connection.close();
  });

  /** A tiny app with one route per action under test, behind the real session reading. */
  function world() {
    const connection = throwawayDatabase();
    open.push(connection);
    const clock = { now: NOW };
    const now = () => clock.now;
    const app = new Hono<ActorEnv>();
    app.use('*', readSession(connection, now, GAME));
    app.post('/ban', requireAction('ban_and_unban', OWNER_ID, now), (c) =>
      c.json({ ok: true, as: c.get('actor').role }),
    );
    app.post('/appoint', requireAction('appoint_moderators', OWNER_ID, now), (c) =>
      c.json({ ok: true }),
    );
    app.post('/publish', requireAction('publish_own_tank', OWNER_ID, now), (c) =>
      c.json({ ok: true }),
    );
    const login = (
      values: Partial<typeof users.$inferInsert>,
      twoStep = true,
      at = NOW,
    ): Record<string, string> => {
      const { id } = startSession(connection, addUser(connection, values), twoStep, at);
      return { Cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` };
    };
    const post = (path: string, headers: Record<string, string> = {}) =>
      app.request(path, { method: 'POST', headers });
    return { connection, clock, login, post };
  }

  test('no session: 401 and the route never runs', async () => {
    const { post } = world();
    const response = await post('/ban');
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'not_logged_in' });
  });

  test('a player is refused a moderator route with a plain 403', async () => {
    const { login, post } = world();
    const response = await post('/ban', login({ discordId: '1' }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'forbidden' });
  });

  test('a moderator may ban but not appoint; the owner may do both', async () => {
    const { login, post } = world();
    const moderator = login({ discordId: '2', role: 'moderator' });
    expect(await (await post('/ban', moderator)).json()).toEqual({ ok: true, as: 'moderator' });
    expect((await post('/appoint', moderator)).status).toBe(403);
    const owner = login({ discordId: OWNER_ID });
    expect((await post('/ban', owner)).status).toBe(200);
    expect((await post('/appoint', owner)).status).toBe(200);
  });

  test('a stored role of owner is no owner: 403', async () => {
    const { login, post } = world();
    expect((await post('/appoint', login({ discordId: '3', role: 'owner' }))).status).toBe(403);
  });

  test('a banned player is told so, on every action the matrix refuses', async () => {
    const { login, post } = world();
    const banned = login({ discordId: '4', bannedAt: NOW });
    for (const path of ['/publish', '/ban', '/appoint']) {
      const response = await post(path, banned);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'banned' });
    }
  });

  test('paused powers are told apart: two-step off, or the login is too old', async () => {
    const { login, post, clock } = world();
    const noTwoStep = login({ discordId: '5', role: 'moderator' }, false);
    expect(await (await post('/ban', noTwoStep)).json()).toEqual({
      error: 'powers_paused',
      because: 'two_step_off',
    });
    // A route a player may use still works for them.
    expect((await post('/publish', noTwoStep)).status).toBe(200);
    const old = login({ discordId: '6', role: 'moderator' });
    expect((await post('/ban', old)).status).toBe(200);
    clock.now = NOW + POWER_WINDOW_MS;
    expect(await (await post('/ban', old)).json()).toEqual({
      error: 'powers_paused',
      because: 'login_too_old',
    });
    expect((await post('/publish', old)).status).toBe(200);
  });

  test('a moderator refused something that is the owner\'s alone gets a plain 403, not "paused"', async () => {
    const { login, post } = world();
    const noTwoStep = login({ discordId: '7', role: 'moderator' }, false);
    expect(await (await post('/appoint', noTwoStep)).json()).toEqual({ error: 'forbidden' });
  });

  test('demoting a moderator in the database takes the power away at the next request', async () => {
    const { connection, login, post } = world();
    const headers = login({ id: 'm-demoted', discordId: '8', role: 'moderator' });
    expect((await post('/ban', headers)).status).toBe(200);
    connection.sqlite.run("update users set role = 'player' where id = 'm-demoted'");
    expect((await post('/ban', headers)).status).toBe(403);
  });
});

describe('GET /me/account tells the game what it may offer', () => {
  const open: Connection[] = [];
  afterEach(() => {
    for (const connection of open.splice(0)) connection.close();
  });
  function setup() {
    const connection = throwawayDatabase();
    open.push(connection);
    const clock = { now: NOW };
    const app = createApp(connection, { now: () => clock.now, auth: TEST_AUTH });
    const read = async (values: Partial<typeof users.$inferInsert>, twoStep = true) => {
      const { id } = startSession(connection, addUser(connection, values), twoStep, NOW);
      const response = await app.request('/me/account', {
        headers: { Cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` },
      });
      return ((await response.json()) as { account: Record<string, unknown> }).account;
    };
    return { clock, read };
  }

  test('a moderator with their powers on', async () => {
    const { read } = setup();
    expect(await read({ discordId: '10', role: 'moderator' })).toMatchObject({
      role: 'moderator',
      grantedRole: 'moderator',
      powersPausedBecause: null,
      powersUntil: NOW + POWER_WINDOW_MS,
    });
  });

  test('the owner, from the environment', async () => {
    const { read } = setup();
    expect(await read({ discordId: OWNER_ID })).toMatchObject({
      role: 'owner',
      grantedRole: 'owner',
    });
  });

  test('paused powers: the role is player, the granted role and the reason say what to offer', async () => {
    const { read } = setup();
    expect(await read({ discordId: '11', role: 'moderator' }, false)).toMatchObject({
      role: 'player',
      grantedRole: 'moderator',
      powersPausedBecause: 'two_step_off',
      powersUntil: null,
    });
  });

  test('a banned player', async () => {
    const { read } = setup();
    expect(await read({ discordId: '12', bannedAt: NOW })).toMatchObject({
      banned: true,
      role: 'player',
    });
  });
});
