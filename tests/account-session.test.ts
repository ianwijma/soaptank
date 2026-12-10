import { describe, expect, test } from 'bun:test';
import type { AccountInfo } from '../src/game/core/account-api';
import { LOGIN_NAME_KEY } from '../src/game/core/account-login';
import { AccountError, type AccountClient } from '../src/game/services/account-client';
import {
  AccountSession,
  HINT_KEY,
  LOGIN_STARTED_MS,
  STARTED_KEY,
  type AccountPage,
  type AccountStorage,
} from '../src/game/services/account-session';

const NOW = 1_800_000_000_000;

const info = (over: Partial<AccountInfo> = {}): AccountInfo => ({
  id: 'acc_1',
  handle: null,
  createdAt: NOW - 5000,
  banned: false,
  appealUrl: null,
  role: 'player',
  ...over,
});

/** A fake API: what `me` answers, and every call it got. */
function fakeClient(me: () => Promise<AccountInfo | null>, over: Partial<AccountClient> = {}) {
  const calls: string[] = [];
  const client = {
    loginUrl: (path: string) => `https://api.example/auth/discord/start?return=${path}`,
    me: async () => {
      calls.push('me');
      return me();
    },
    logout: async () => void calls.push('logout'),
    deleteAccount: async () => void calls.push('delete'),
    library: {} as AccountClient['library'],
    request: async () => null,
    ...over,
  } as AccountClient;
  return { client, calls };
}

function world(path = '/library', hash = '') {
  const device = new Map<string, string>();
  const tab = new Map<string, string>();
  const gone: string[] = [];
  const state = { path, hash };
  const page: AccountPage = {
    pathname: () => state.path,
    hash: () => state.hash,
    replaceHash: (next) => void (state.hash = next),
    go: (url) => void gone.push(url),
  };
  const storage: AccountStorage = {
    get: (area, key) => (area === 'device' ? device : tab).get(key) ?? null,
    set: (area, key, value) => void (area === 'device' ? device : tab).set(key, value),
    remove: (area, key) => void (area === 'device' ? device : tab).delete(key),
  };
  const make = (client: AccountClient, clock = NOW) =>
    new AccountSession({ client, page, storage, now: () => clock });
  return { device, tab, gone, state, page, storage, make };
}

describe('a game that never logged in', () => {
  test('makes no request at all and stays logged out', async () => {
    const w = world();
    const { client, calls } = fakeClient(async () => info());
    const session = w.make(client);
    await session.start();
    expect(calls).toEqual([]);
    expect(session.state).toEqual({ status: 'out' });
    expect(session.takeFresh()).toBe(null);
  });

  test('a hand-written login fragment is ignored (no login was started here) and removed', async () => {
    const w = world('/library', `#${LOGIN_NAME_KEY}=Mallory`);
    const { client, calls } = fakeClient(async () => info());
    await w.make(client).start();
    expect(calls).toEqual([]);
    expect(w.state.hash).toBe('');
  });
});

describe('logging in', () => {
  test('login goes to the API with the area the player is in, and notes that it started', () => {
    const w = world('/workshop/tank/abc');
    const { client } = fakeClient(async () => null);
    const session = w.make(client);
    expect(session.login()).toBe(true);
    expect(w.gone).toEqual(['https://api.example/auth/discord/start?return=/workshop/tank/abc']);
    expect(w.tab.get(STARTED_KEY)).toBe(String(NOW));
  });

  test('starting a login makes the device remember it, so a return in another tab is noticed', async () => {
    const first = world('/library');
    const { client } = fakeClient(async () => null);
    first.make(client).login();
    expect(first.device.get(HINT_KEY)).toBe('1');
    // The link came back in a new tab: no tab storage, but the device remembers.
    const other = world('/library');
    other.device.set(HINT_KEY, '1');
    const asked = fakeClient(async () => info());
    const session = other.make(asked.client);
    await session.start();
    expect(asked.calls).toEqual(['me']);
    expect(session.state).toMatchObject({ status: 'in' });
    // Nothing in the address vouches for a name here, so none is taken.
    expect(session.takeFresh()).toBeNull();
  });

  test('two starts at once (strict mode) wait for the same single question', async () => {
    const w = world('/library');
    w.device.set(HINT_KEY, '1');
    const asked = fakeClient(async () => info());
    const session = w.make(asked.client);
    const first = session.start();
    const second = session.start();
    await Promise.all([first, second]);
    // Both calls come back with the answer in: no second question, nothing lost.
    expect(asked.calls).toEqual(['me']);
    expect(session.state).toMatchObject({ status: 'in' });
  });

  test('a login that never finished costs one question and is forgotten', async () => {
    const w = world('/');
    const { client } = fakeClient(async () => null);
    w.make(client).login();
    const later = w.make(client);
    await later.start();
    expect(later.state).toEqual({ status: 'out' });
    expect(w.device.has(HINT_KEY)).toBe(false);
  });

  test('canLogin follows the API address, and an old message can be cleared', async () => {
    const w = world('/');
    expect(w.make(fakeClient(async () => null).client).canLogin()).toBe(true);
    const off = fakeClient(async () => null, { loginUrl: () => null });
    expect(w.make(off.client).canLogin()).toBe(false);
    const failing = fakeClient(async () => info(), {
      logout: async () => {
        throw new AccountError('unreachable', 'offline');
      },
    });
    w.device.set(HINT_KEY, '1');
    const session = w.make(failing.client);
    await session.start();
    await session.logout();
    expect(session.error).not.toBe('');
    session.clearError();
    expect(session.error).toBe('');
    expect(session.state).toMatchObject({ status: 'in' });
  });

  test('an unknown area logs in to the menu; no API means no login', () => {
    const w = world('/privacy');
    const { client } = fakeClient(async () => null);
    w.make(client).login();
    expect(w.gone[0]).toEndWith('return=/');
    const off = fakeClient(async () => null, { loginUrl: () => null });
    expect(w.make(off.client).login()).toBe(false);
    expect(w.gone).toHaveLength(1);
  });

  test('the return: logged in, the name taken from the address and kept once, the device remembers', async () => {
    const w = world('/library', `#${LOGIN_NAME_KEY}=Ada%20Lovelace`);
    w.tab.set(STARTED_KEY, String(NOW - 20_000));
    const { client, calls } = fakeClient(async () => info());
    const session = w.make(client);
    await session.start();
    expect(calls).toEqual(['me']);
    expect(session.state).toMatchObject({ status: 'in', account: { id: 'acc_1' } });
    expect(w.state.hash).toBe('');
    expect(w.device.get(HINT_KEY)).toBe('1');
    expect(w.tab.has(STARTED_KEY)).toBe(false);
    expect(session.takeFresh()).toEqual({ account: info(), name: 'Ada Lovelace', created: true });
    // Once: a second look finds nothing.
    expect(session.takeFresh()).toBe(null);
  });

  test('an account made long ago is not a creation', async () => {
    const w = world('/library', `#${LOGIN_NAME_KEY}=Ada`);
    w.tab.set(STARTED_KEY, String(NOW - 1000));
    const { client } = fakeClient(async () => info({ createdAt: NOW - 30 * 24 * 3600_000 }));
    const session = w.make(client);
    await session.start();
    expect(session.takeFresh()).toMatchObject({ name: 'Ada', created: false });
  });

  test('a login started too long ago does not vouch for a fragment', async () => {
    const w = world('/library', `#${LOGIN_NAME_KEY}=Mallory`);
    w.tab.set(STARTED_KEY, String(NOW - LOGIN_STARTED_MS - 1));
    const { client, calls } = fakeClient(async () => info());
    await w.make(client).start();
    expect(calls).toEqual([]);
    expect(w.state.hash).toBe('');
  });

  test('Discord gave no name: still logged in, no name', async () => {
    const w = world('/');
    w.tab.set(STARTED_KEY, String(NOW));
    const { client } = fakeClient(async () => info());
    const session = w.make(client);
    await session.start();
    expect(session.takeFresh()).toMatchObject({ name: null });
  });

  test('a refused or ended login: out, and the device forgets', async () => {
    const w = world('/');
    w.tab.set(STARTED_KEY, String(NOW));
    w.device.set(HINT_KEY, '1');
    const { client } = fakeClient(async () => null);
    const session = w.make(client);
    await session.start();
    expect(session.state).toEqual({ status: 'out' });
    expect(w.device.has(HINT_KEY)).toBe(false);
    expect(session.takeFresh()).toBe(null);
  });
});

describe('a player who logged in before', () => {
  test('asks who it is once per page, with no fresh login', async () => {
    const w = world();
    w.device.set(HINT_KEY, '1');
    const { client, calls } = fakeClient(async () => info({ handle: 'ann' }));
    const session = w.make(client);
    await session.start();
    await session.start();
    expect(calls).toEqual(['me']);
    expect(session.state).toMatchObject({ status: 'in', account: { handle: 'ann' } });
    expect(session.takeFresh()).toBe(null);
  });

  test('the API cannot be reached: nothing is known and nothing is forgotten; Try again asks again', async () => {
    const w = world();
    w.device.set(HINT_KEY, '1');
    let up = false;
    const { client, calls } = fakeClient(async () => {
      if (!up) throw new AccountError('unreachable', 'down');
      return info();
    });
    const session = w.make(client);
    await session.start();
    expect(session.state).toEqual({ status: 'unreachable' });
    expect(w.device.get(HINT_KEY)).toBe('1');
    up = true;
    await session.retry();
    expect(session.state).toMatchObject({ status: 'in' });
    expect(calls).toEqual(['me', 'me']);
  });

  test('a retry after a return keeps the name the first look took off the address', async () => {
    const w = world('/', `#${LOGIN_NAME_KEY}=Ada`);
    w.tab.set(STARTED_KEY, String(NOW));
    let up = false;
    const { client } = fakeClient(async () => {
      if (!up) throw new AccountError('unreachable', 'down');
      return info();
    });
    const session = w.make(client);
    await session.start();
    up = true;
    await session.retry();
    expect(session.takeFresh()).toMatchObject({ name: 'Ada' });
  });

  test('subscribers hear every change', async () => {
    const w = world();
    w.device.set(HINT_KEY, '1');
    const { client } = fakeClient(async () => info());
    const session = w.make(client);
    const seen: string[] = [];
    session.subscribe(() => seen.push(session.state.status));
    await session.start();
    expect(seen).toEqual(['checking', 'in']);
  });
});

describe('logging out and deleting', () => {
  async function loggedIn(over: Partial<AccountClient> = {}) {
    const w = world();
    w.device.set(HINT_KEY, '1');
    const fake = fakeClient(async () => info(), over);
    const session = w.make(fake.client);
    await session.start();
    return { w, session, ...fake };
  }

  test('log out: the session ends on the server, then here, and the device forgets', async () => {
    const { w, session, calls } = await loggedIn();
    expect(await session.logout()).toBe(true);
    expect(calls).toEqual(['me', 'logout']);
    expect(session.state).toEqual({ status: 'out' });
    expect(w.device.has(HINT_KEY)).toBe(false);
  });

  test('log out that cannot reach the server leaves the player logged in and says so', async () => {
    const { w, session } = await loggedIn({
      logout: async () => {
        throw new AccountError('unreachable', 'down');
      },
    });
    expect(await session.logout()).toBe(false);
    expect(session.state).toMatchObject({ status: 'in' });
    expect(session.error).toContain('You are still logged in.');
    expect(w.device.get(HINT_KEY)).toBe('1');
  });

  test('delete my account: out and forgotten; "already deleted" counts as deleted', async () => {
    const first = await loggedIn();
    expect(await first.session.deleteAccount()).toBe(true);
    expect(first.calls).toEqual(['me', 'delete']);
    expect(first.session.state).toEqual({ status: 'out' });
    const twice = await loggedIn({
      deleteAccount: async () => {
        throw new AccountError('refused', 'gone', 409, 'already_deleted');
      },
    });
    expect(await twice.session.deleteAccount()).toBe(true);
  });

  test('a delete that fails changes nothing', async () => {
    const { w, session } = await loggedIn({
      deleteAccount: async () => {
        throw new AccountError('server', 'busy', 500);
      },
    });
    expect(await session.deleteAccount()).toBe(false);
    expect(session.state).toMatchObject({ status: 'in' });
    expect(session.error).toContain('your account was not deleted');
    expect(w.device.get(HINT_KEY)).toBe('1');
  });

  test('a delete the owner or a moderator may not make: refused with the reason, nothing changes (decision 220)', async () => {
    const refuse = (code: string) => async () => {
      throw new AccountError('refused', 'server words', 403, code);
    };
    const owner = await loggedIn({ deleteAccount: refuse('owner_cannot_delete') });
    expect(await owner.session.deleteAccount()).toBe(false);
    expect(owner.session.state).toMatchObject({ status: 'in' });
    expect(owner.session.error).toBe('The owner account cannot be deleted from the game.');
    expect(owner.w.device.get(HINT_KEY)).toBe('1');
    const mod = await loggedIn({ deleteAccount: refuse('moderator_cannot_delete') });
    expect(await mod.session.deleteAccount()).toBe(false);
    expect(mod.session.state).toMatchObject({ status: 'in' });
    expect(mod.session.error).toBe(
      'A moderator account cannot be deleted. Ask the owner to remove you as a moderator first.',
    );
    expect(mod.w.device.get(HINT_KEY)).toBe('1');
  });

  test('a session that had already ended: out and forgotten, and a delete is not claimed', async () => {
    const ended = () => {
      throw new AccountError('not-logged-in', 'gone', 401);
    };
    const out = await loggedIn({ logout: async () => ended() });
    expect(await out.session.logout()).toBe(true);
    expect(out.session.state).toEqual({ status: 'out' });
    expect(out.w.device.has(HINT_KEY)).toBe(false);
    const del = await loggedIn({ deleteAccount: async () => ended() });
    expect(await del.session.deleteAccount()).toBe(false);
    expect(del.session.state).toEqual({ status: 'out' });
    expect(del.w.device.has(HINT_KEY)).toBe(false);
  });
});
