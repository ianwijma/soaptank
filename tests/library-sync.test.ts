import { describe, expect, test } from 'bun:test';
import type { LibraryTank } from '../src/game/core/account-api';
import { SKEW_MS, planSync, resolveConflict, type SyncRecord } from '../src/game/core/library-sync';
import { defaultProfile, OWN_TANKS_MAX } from '../src/game/core/profile-validation';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { Profile, TankDesign } from '../src/game/core/types';
import { AccountError } from '../src/game/services/account-client';
import { saveCreatedTank } from '../src/game/services/profile';
import {
  holdBack,
  syncLibrary,
  type SyncHost,
  type SyncOutcome,
  type SyncStore,
} from '../src/game/services/library-sync';
import { encodeTankCode } from '../src/game/services/tank-code';
import { designFromBuild } from '../src/game/services/tank-code-build';
import { decodeBuildCode } from '../src/game/core/tank-code-v2';

/**
 * The library sync (decision 168) with two devices and one account: a fake account library that
 * can go down, and a device that is a profile and the links it keeps. Every case of the rules in
 * `core/library-sync.ts` is here as something a player does.
 */

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
/** A different tank for every `n`. */
const codeOf = (n: number) =>
  encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500 + n)] });
const tankOf = (n: number, name: string): TankDesign => ({
  ...designFromBuild(decodeBuildCode(codeOf(n)), codeOf(n)),
  name,
});

const T0 = 1_700_000_000_000;
const HOUR = 60 * 60 * 1000;

class Account {
  tanks: LibraryTank[] = [];
  down = false;
  full: number | null = null;
  clock = T0;
  private next = 1;
  calls: string[] = [];
  private guard() {
    if (this.down) throw new AccountError('unreachable', 'down');
  }
  library = {
    list: async () => {
      this.calls.push('list');
      this.guard();
      return [...this.tanks];
    },
    add: async (tank: { name: string; code: string }) => {
      this.calls.push('add');
      this.guard();
      if (this.full !== null && this.tanks.length >= this.full)
        throw new AccountError('refused', 'full', 409, 'library_full');
      const made = { id: `r${this.next++}`, ...tank, createdAt: this.clock };
      this.tanks.unshift(made);
      return made;
    },
    replace: async (id: string, tank: { name: string; code: string }) => {
      this.calls.push('replace');
      this.guard();
      const at = this.tanks.findIndex((held) => held.id === id);
      if (at < 0) throw new AccountError('refused', 'no', 404, 'not_found');
      this.tanks[at] = { id, ...tank, createdAt: this.clock };
      return this.tanks[at]!;
    },
    remove: async (id: string) => {
      this.calls.push('remove');
      this.guard();
      const before = this.tanks.length;
      this.tanks = this.tanks.filter((held) => held.id !== id);
      if (this.tanks.length === before) throw new AccountError('refused', 'no', 404, 'not_found');
    },
  };
}

class Device {
  profile: Profile;
  links: Record<string, SyncRecord> = {};
  deleted: string[] = [];
  constructor(
    readonly account: Account,
    id: string,
  ) {
    this.profile = { ...defaultProfile(), id, name: 'Ann' };
  }
  store: SyncStore = {
    read: (id) => this.links[id] ?? null,
    write: (id, record) => {
      this.links[id] = structuredClone(record);
    },
  };
  host: SyncHost = {
    profile: () => this.profile,
    apply: (change) => {
      this.profile = change(this.profile);
    },
    deleted: (tank) => this.deleted.push(tank.id),
  };
  /** "Save" in the editor: a new library tank, last changed now. */
  save(n: number, name: string, at: number): TankDesign {
    const saved = saveCreatedTank(this.profile, tankOf(n, name), at);
    this.profile = saved.profile;
    return saved.tank;
  }
  names() {
    return this.profile.tanks.map((tank) => tank.name).sort();
  }
  /** A change of an existing tank, as a rename on this device. */
  rename(id: string, name: string, at: number) {
    this.profile = {
      ...this.profile,
      tanks: this.profile.tanks.map((tank) => (tank.id === id ? { ...tank, name } : tank)),
      libraryChanged: { ...this.profile.libraryChanged, [`own:${id}`]: at },
    };
  }
  remove(id: string) {
    this.profile = { ...this.profile, tanks: this.profile.tanks.filter((tank) => tank.id !== id) };
  }
  sync(accountId = 'acc1'): Promise<SyncOutcome> {
    return syncLibrary({
      client: this.account,
      store: this.store,
      accountId,
      host: this.host,
      now: () => this.account.clock,
    });
  }
  idOf(name: string) {
    return this.profile.tanks.find((tank) => tank.name === name)!.id;
  }
}
const accountNames = (account: Account) => account.tanks.map((tank) => tank.name).sort();

describe('the first login and the usual passes', () => {
  test('a device with tanks sends them, and a new device gets them at login', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Pops', T0);
    a.save(2, 'Bubbles', T0 + 1);
    const sent = await a.sync();
    expect(sent).toMatchObject({ status: 'done', pushed: 2, pulled: 0 });
    expect(accountNames(account)).toEqual(['Bubbles', 'Pops']);

    const b = new Device(account, 'pb');
    const got = await b.sync();
    expect(got).toMatchObject({ status: 'done', pulled: 2, pushed: 0 });
    expect(b.names()).toEqual(['Bubbles', 'Pops']);
    // The tanks that came down are the player's own, with the profile's name as the author.
    expect(b.profile.tanks.every((tank) => tank.author === 'Ann')).toBe(true);
  });

  test('a second pass with nothing changed asks once and changes nothing', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Pops', T0);
    await a.sync();
    account.calls = [];
    const again = await a.sync();
    expect(again).toMatchObject({ status: 'done', pushed: 0, pulled: 0, deleted: 0, both: 0 });
    expect(account.calls).toEqual(['list']);
  });

  test('every save goes to the account on the next pass, and the other device follows', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    const b = new Device(account, 'pb');
    await a.sync();
    await b.sync();
    a.save(3, 'New one', T0 + 5);
    await a.sync();
    expect(accountNames(account)).toEqual(['New one']);
    await b.sync();
    expect(b.names()).toEqual(['New one']);
  });

  test('tanks the same on both sides (an import already sent them) are linked, not copied twice', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    const pops = a.save(1, 'Pops', T0);
    // The import offer put the same tank in the account first (`uploadTanks` writes this code).
    account.tanks.push({
      id: 'old1',
      name: 'Pops',
      code: await encodeTankCode(pops),
      createdAt: T0,
    });
    const result = await a.sync();
    expect(result).toMatchObject({ pushed: 0, pulled: 0 });
    expect(account.tanks).toHaveLength(1);
    expect(a.profile.tanks).toHaveLength(1);
    expect(Object.values(a.links.pa!.links)[0]!.remoteId).toBe('old1');
  });
});

describe('the import offer and the sync', () => {
  test('a tank sent under a placeholder name is the same tank: linked, with each side keeping its name', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    const pops = a.save(1, 'Pops', T0);
    account.tanks.push({
      id: 'old1',
      name: 'Ann tank 1',
      code: await encodeTankCode(pops),
      createdAt: T0,
    });
    expect(await a.sync()).toMatchObject({ pushed: 0, pulled: 0 });
    expect(account.tanks.map((tank) => tank.name)).toEqual(['Ann tank 1']);
    expect(a.names()).toEqual(['Pops']);
  });

  test('tanks the player held back ("Not now") are never sent; a tank saved later is', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    const alpha = a.save(1, 'Alpha', T0);
    const beta = a.save(2, 'Beta', T0 + 1);
    holdBack(a.store, 'pa', 'acc1', [alpha.id, beta.id]);
    expect(await a.sync()).toMatchObject({ pushed: 0 });
    expect(account.tanks).toEqual([]);
    a.save(3, 'Gamma', T0 + 2);
    expect(await a.sync()).toMatchObject({ pushed: 1 });
    expect(accountNames(account)).toEqual(['Gamma']);
    // A held tank the account already holds (the offer sent it) is linked, not duplicated.
    account.tanks.push({ id: 'o', name: 'x', code: await encodeTankCode(alpha), createdAt: T0 });
    expect(await a.sync()).toMatchObject({ pushed: 0, pulled: 0 });
  });
});

describe('deletes are synced like changes', () => {
  test('a delete on one device is a delete on the other', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    const b = new Device(account, 'pb');
    a.save(1, 'Pops', T0);
    a.save(2, 'Bubbles', T0 + 1);
    await a.sync();
    await b.sync();
    a.remove(a.idOf('Pops'));
    expect(await a.sync()).toMatchObject({ deleted: 1 });
    expect(accountNames(account)).toEqual(['Bubbles']);
    expect(await b.sync()).toMatchObject({ deleted: 1 });
    expect(b.names()).toEqual(['Bubbles']);
    // The device told the game, so a draft of the tank goes with it.
    expect(b.deleted).toHaveLength(1);
    // And nothing comes back.
    await a.sync();
    expect(accountNames(account)).toEqual(['Bubbles']);
  });

  test('a delete against a change keeps the changed tank, on both devices', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    const b = new Device(account, 'pb');
    a.save(1, 'Pops', T0);
    await a.sync();
    await b.sync();
    // A deletes it; B, not knowing, renames it, and syncs second.
    a.remove(a.idOf('Pops'));
    await a.sync();
    b.rename(b.idOf('Pops'), 'Pops 2', T0 + HOUR);
    await b.sync();
    expect(b.names()).toEqual(['Pops 2']);
    expect(accountNames(account)).toEqual(['Pops 2']);
    await a.sync();
    expect(a.names()).toEqual(['Pops 2']);
  });

  test('an account that answers with nothing while the device had several tanks deletes nothing', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Pops', T0);
    a.save(2, 'Bubbles', T0 + 1);
    await a.sync();
    account.tanks = [];
    await a.sync();
    expect(a.names()).toEqual(['Bubbles', 'Pops']);
    expect(accountNames(account)).toEqual(['Bubbles', 'Pops']);
  });

  test('the last tank can be deleted: a single tank deleted elsewhere is followed', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    const b = new Device(account, 'pb');
    a.save(1, 'Only', T0);
    await a.sync();
    await b.sync();
    b.remove(b.idOf('Only'));
    await b.sync();
    expect(account.tanks).toEqual([]);
    await a.sync();
    expect(a.names()).toEqual([]);
    expect(account.tanks).toEqual([]);
  });

  test('an account that lost one tank of several: the delete is followed', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Pops', T0);
    a.save(2, 'Bubbles', T0 + 1);
    await a.sync();
    account.tanks = account.tanks.filter((tank) => tank.name !== 'Pops');
    await a.sync();
    expect(a.names()).toEqual(['Bubbles']);
  });
});

describe('two devices changing the same tank', () => {
  async function twoDevices() {
    const account = new Account();
    const a = new Device(account, 'pa');
    const b = new Device(account, 'pb');
    a.save(1, 'Pops', T0);
    await a.sync();
    await b.sync();
    return { account, a, b };
  }

  test('a change on one device only: the other follows', async () => {
    const { account, a, b } = await twoDevices();
    a.rename(a.idOf('Pops'), 'Pops (a)', T0 + HOUR);
    account.clock = T0 + HOUR;
    await a.sync();
    expect(accountNames(account)).toEqual(['Pops (a)']);
    await b.sync();
    expect(b.names()).toEqual(['Pops (a)']);
  });

  test('both changed, the newest change wins on both devices', async () => {
    const { account, a, b } = await twoDevices();
    a.rename(a.idOf('Pops'), 'From A', T0 + HOUR);
    b.rename(b.idOf('Pops'), 'From B', T0 + 3 * HOUR);
    account.clock = T0 + HOUR;
    await a.sync();
    account.clock = T0 + 3 * HOUR;
    // B syncs second: its change (3 hours) is newer than the account's (1 hour).
    expect(await b.sync()).toMatchObject({ pushed: 1, both: 0 });
    expect(accountNames(account)).toEqual(['From B']);
    await a.sync();
    expect(a.names()).toEqual(['From B']);
    expect(b.names()).toEqual(['From B']);
  });

  test('both changed, the account version is the newer: the device takes it', async () => {
    const { account, a, b } = await twoDevices();
    b.rename(b.idOf('Pops'), 'From B', T0 + HOUR);
    a.rename(a.idOf('Pops'), 'From A', T0 + 3 * HOUR);
    account.clock = T0 + 3 * HOUR;
    await a.sync();
    expect(await b.sync()).toMatchObject({ pulled: 1, pushed: 0, both: 0 });
    expect(b.names()).toEqual(['From A']);
    expect(accountNames(account)).toEqual(['From A']);
  });

  test('both changed at about the same time: both are kept, on both devices', async () => {
    const { account, a, b } = await twoDevices();
    a.rename(a.idOf('Pops'), 'From A', T0 + HOUR);
    b.rename(b.idOf('Pops'), 'From B', T0 + HOUR + SKEW_MS / 2);
    account.clock = T0 + HOUR;
    await a.sync();
    expect(await b.sync()).toMatchObject({ both: 1 });
    expect(b.names()).toEqual(['From A', 'From B']);
    expect(accountNames(account)).toEqual(['From A', 'From B']);
    await a.sync();
    expect(a.names()).toEqual(['From A', 'From B']);
    // And it is stable: nothing more happens.
    account.calls = [];
    expect(await b.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0, both: 0 });
    expect(await a.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0, both: 0 });
  });

  test('both changed to the same thing: no copy, no change', async () => {
    const { account, a, b } = await twoDevices();
    a.rename(a.idOf('Pops'), 'Same', T0 + HOUR);
    b.rename(b.idOf('Pops'), 'Same', T0 + 5 * HOUR);
    account.clock = T0 + HOUR;
    await a.sync();
    expect(await b.sync()).toMatchObject({ pushed: 0, pulled: 0, both: 0 });
    expect(accountNames(account)).toEqual(['Same']);
    expect(b.names()).toEqual(['Same']);
  });

  test('a tank with no change time (from before the stamps) is never replaced by a guess', () => {
    expect(resolveConflict(0, T0)).toBe('both');
    expect(resolveConflict(T0, 0)).toBe('both');
    expect(resolveConflict(T0 + 10 * SKEW_MS, T0)).toBe('local');
    expect(resolveConflict(T0, T0 + 10 * SKEW_MS)).toBe('remote');
    expect(resolveConflict(T0, T0 + SKEW_MS)).toBe('both');
  });
});

// Decision 224: a name that comes down from the account is stored trimmed. The next pass must see
// nothing to do: no second upload, no copy.
describe('a name with spaces around it in the account', () => {
  test('a tank pulled down with it is stored trimmed, and the next pass leaves both sides alone', async () => {
    const account = new Account();
    account.tanks.push({ id: 'r9', name: '  Padded  Name ', code: codeOf(5), createdAt: T0 });
    const b = new Device(account, 'pb');
    expect(await b.sync()).toMatchObject({ status: 'done', pulled: 1, pushed: 0 });
    expect(b.names()).toEqual(['Padded  Name']);
    account.calls = [];
    expect(await b.sync()).toMatchObject({ pulled: 0, pushed: 0, deleted: 0, both: 0 });
    expect(account.calls).toEqual(['list']);
    expect(b.profile.tanks).toHaveLength(1);
    expect(account.tanks).toHaveLength(1);
    // Another device that pulls it ends with one tank as well.
    const c = new Device(account, 'pc');
    await c.sync();
    expect(c.names()).toEqual(['Padded  Name']);
    expect(accountNames(account)).toEqual(['  Padded  Name ']);
  });

  test('a replace from the account takes the name trimmed, and the next pass is quiet', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    const b = new Device(account, 'pb');
    a.save(1, 'Pops', T0);
    await a.sync();
    await b.sync();
    // The account's tank changes (its own copy of the name has spaces around it).
    account.clock = T0 + HOUR;
    Object.assign(account.tanks[0]!, { name: '  Pops  Two ', createdAt: T0 + HOUR });
    expect(await b.sync()).toMatchObject({ pulled: 1, pushed: 0, both: 0 });
    expect(b.names()).toEqual(['Pops  Two']);
    account.calls = [];
    expect(await b.sync()).toMatchObject({ pulled: 0, pushed: 0, deleted: 0, both: 0 });
    expect(account.calls).toEqual(['list']);
    expect(b.profile.tanks).toHaveLength(1);
    expect(account.tanks).toHaveLength(1);
  });
});

describe('while a pass runs', () => {
  /** Two linked tanks, Y first (so its step runs before X's), and a hook that edits X during Y's. */
  async function setup() {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Y', T0);
    a.save(2, 'X', T0 + 1);
    await a.sync();
    const xId = a.idOf('X');
    // Y changes here, so the pass has a step (a replace) to run before X's.
    a.rename(a.idOf('Y'), 'Y2', T0 + HOUR);
    const edit = () => a.rename(xId, 'X typed meanwhile', T0 + 2 * HOUR);
    const replace = account.library.replace;
    account.library.replace = async (id, tank) => {
      edit();
      return replace(id, tank);
    };
    return { account, a, xId };
  }

  test('a tank the player changes meanwhile is not overwritten by the account version', async () => {
    const { account, a } = await setup();
    const x = account.tanks.find((tank) => tank.name === 'X')!;
    account.clock = T0 + 3 * HOUR;
    Object.assign(x, { name: 'X from elsewhere', createdAt: T0 + 3 * HOUR });
    await a.sync();
    expect(a.names()).toContain('X typed meanwhile');
    expect(a.names()).not.toContain('X from elsewhere');
  });

  test('a tank the player changes meanwhile is not deleted by a delete in the account', async () => {
    const { account, a } = await setup();
    account.tanks = account.tanks.filter((tank) => tank.name !== 'X');
    await a.sync();
    expect(a.names()).toContain('X typed meanwhile');
    // The next pass sees a change against a delete and puts the tank back in the account.
    await a.sync();
    expect(accountNames(account)).toContain('X typed meanwhile');
  });

  test('a profile switched meanwhile ends the pass without touching the other profile', async () => {
    const { a, account } = await setup();
    // X changed in the account too, so the pass has a step left after Y's.
    Object.assign(
      account.tanks.find((tank) => tank.name === 'X')!,
      { name: 'X elsewhere' },
    );
    const replace = a.account.library.replace;
    a.account.library.replace = async (id, tank) => {
      const done = await replace(id, tank);
      a.profile = { ...a.profile, id: 'other' };
      return done;
    };
    const result = await a.sync();
    expect(result.status).toBe('skipped');
    // The step after the switch never ran: the account's version of X was not applied.
    expect(a.names()).not.toContain('X elsewhere');
    expect(a.profile.id).toBe('other');
  });

  test('a conflict whose account side cannot be copied down changes nothing and is tried again', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Pops', T0);
    await a.sync();
    // Changed in the account to a tank this game cannot read, and here at about the same time.
    Object.assign(account.tanks[0]!, { name: 'Future', code: 'ST9.future', createdAt: T0 + HOUR });
    a.rename(a.idOf('Pops'), 'Pops here', T0 + HOUR + 1000);
    const result = await a.sync();
    expect(result).toMatchObject({ both: 0, pushed: 0 });
    expect(a.names()).toEqual(['Pops here']);
    expect(account.tanks).toHaveLength(1);
    expect(account.tanks[0]!.name).toBe('Future');
  });
});

describe('offline, and failures', () => {
  test('with the account down nothing changes; the changes made meanwhile go up when it is back', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Pops', T0);
    await a.sync();
    account.down = true;
    a.save(2, 'Offline one', T0 + 10);
    a.remove(a.idOf('Pops'));
    const before = structuredClone(a.profile);
    expect(await a.sync()).toMatchObject({ status: 'offline' });
    expect(a.profile).toEqual(before);
    expect(accountNames(account)).toEqual(['Pops']);
    account.down = false;
    expect(await a.sync()).toMatchObject({ status: 'done', pushed: 1, deleted: 1 });
    expect(accountNames(account)).toEqual(['Offline one']);
    expect(a.names()).toEqual(['Offline one']);
  });

  test('a pass that stops half way keeps what it did and goes on from there', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'One', T0);
    a.save(2, 'Two', T0 + 1);
    a.save(3, 'Three', T0 + 2);
    // The account goes down after the first add.
    const add = account.library.add;
    let calls = 0;
    account.library.add = async (tank) => {
      if (calls++ === 1) account.down = true;
      return add(tank);
    };
    const first = await a.sync();
    expect(first.status).toBe('offline');
    expect(account.tanks.length).toBeGreaterThanOrEqual(1);
    const held = account.tanks.length;
    account.down = false;
    account.library.add = add;
    await a.sync();
    expect(accountNames(account)).toEqual(['One', 'Three', 'Two']);
    expect(held).toBeLessThan(3);
    expect(a.names()).toEqual(['One', 'Three', 'Two']);
  });

  test('a login that ended says so, and changes nothing', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Pops', T0);
    account.library.list = async () => {
      throw new AccountError('not-logged-in', 'no', 401);
    };
    expect(await a.sync()).toMatchObject({ status: 'logged-out' });
    expect(a.names()).toEqual(['Pops']);
  });

  test('a full account library keeps the tanks on the device and says so; the rest go on', async () => {
    const account = new Account();
    account.full = 1;
    const a = new Device(account, 'pa');
    a.save(1, 'One', T0);
    a.save(2, 'Two', T0 + 1);
    const result = await a.sync();
    expect(result.status).toBe('done');
    expect(result.pushed).toBe(1);
    expect(result.notes.join(' ')).toContain('account library is full');
    expect(a.names()).toEqual(['One', 'Two']);
  });

  test('a device that holds as many tanks as it can leaves the rest in the account', async () => {
    const account = new Account();
    for (let i = 0; i < 3; i++)
      account.tanks.push({ id: `x${i}`, name: `T${i}`, code: codeOf(i), createdAt: T0 });
    const b = new Device(account, 'pb');
    b.profile = {
      ...b.profile,
      tanks: Array.from({ length: OWN_TANKS_MAX - 1 }, (_, i) => ({
        ...tankOf(i + 10, `L${i}`),
        id: `L${i + 1}`,
      })),
      nextTankId: OWN_TANKS_MAX,
    };
    const result = await b.sync();
    expect(result.notes.join(' ')).toContain('as many tanks as it can');
    expect(account.tanks.length).toBeGreaterThanOrEqual(3);
  });

  test('another login on the same device forgets the links, deletes nothing, and merges', async () => {
    const account = new Account();
    const a = new Device(account, 'pa');
    a.save(1, 'Pops', T0);
    await a.sync('acc1');
    // A second account, empty: the first account's tanks are not deleted from the device.
    const other = new Account();
    const same = new Device(other, 'pa');
    same.profile = a.profile;
    same.links = a.links;
    await same.sync('acc2');
    expect(same.names()).toEqual(['Pops']);
    expect(accountNames(other)).toEqual(['Pops']);
  });

  test('a profile without an id is left alone', async () => {
    const account = new Account();
    const a = new Device(account, '');
    a.save(1, 'Pops', T0);
    expect(await a.sync()).toMatchObject({ status: 'skipped' });
    expect(account.calls).toEqual([]);
  });

  test('a tank this game cannot read stays in the account and is not copied', async () => {
    const account = new Account();
    account.tanks.push({ id: 'z', name: 'Future', code: 'ST9.future', createdAt: T0 });
    const a = new Device(account, 'pa');
    const result = await a.sync();
    expect(a.names()).toEqual([]);
    expect(account.tanks).toHaveLength(1);
    expect(result.notes.join(' ')).toContain('newer game');
  });
});

describe('the plan', () => {
  test('nothing to do for tanks that match their links', () => {
    const record: SyncRecord = {
      account: 'acc1',
      links: {
        L1: {
          remoteId: 'r1',
          local: { name: 'A', code: 'c' },
          remote: { name: 'A', code: 'c' },
        },
      },
    };
    expect(
      planSync({
        record,
        locals: [{ id: 'L1', name: 'A', code: 'c', changedAt: 1 }],
        remotes: [{ id: 'r1', name: 'A', code: 'c', changedAt: 1 }],
      }),
    ).toEqual([]);
  });

  test('a local tank that cannot be written is neither sent nor taken as deleted', () => {
    const record: SyncRecord = {
      account: 'acc1',
      links: {
        L1: { remoteId: 'r1', local: { name: 'A', code: 'c' }, remote: { name: 'A', code: 'c' } },
      },
    };
    expect(
      planSync({
        record,
        locals: [],
        unreadable: new Set(['L1']),
        remotes: [{ id: 'r1', name: 'A', code: 'c', changedAt: 1 }],
      }),
    ).toEqual([]);
  });
});
