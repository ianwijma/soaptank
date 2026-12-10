import { describe, expect, test } from 'bun:test';
import type { AccountSubscription, LibraryTank } from '../src/game/core/account-api';
import type { SubRecord } from '../src/game/core/subscription-sync';
import type { SyncRecord } from '../src/game/core/library-sync';
import { defaultProfile } from '../src/game/core/profile-validation';
import { subscriptionOf } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { Profile } from '../src/game/core/types';
import { readWorkshopTank } from '../src/game/core/workshop-api';
import { AccountError } from '../src/game/services/account-client';
import { syncLibrary, type SyncHost, type SyncStore } from '../src/game/services/library-sync';
import { syncSubscriptions, type SubSyncStore } from '../src/game/services/subscription-sync';
import { WorkshopError, type WorkshopClient } from '../src/game/services/workshop-client';
import { subscribeProfile } from '../src/game/services/workshop-library';
import { onKeptNote, resetKeptNotes } from '../src/game/services/kept-notes';
import { keepAndTell } from '../src/game/services/workshop-removed';

/**
 * Decision 199: a removed tank stays as the player's own, on every device, once. Two devices of one
 * account, the library and the subscription sync (one pass is both, as `use-library-sync.ts` runs
 * them), and the workshop that has removed a tank. What a device does at start-up is
 * `keepAndTell`; what is single is decided by the sync (the same name and code are linked,
 * not copied).
 */

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = (n: number) =>
  encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500 + n)] });
const T0 = 1_700_000_000_000;

const tankPage = (id: string, version = 1) =>
  readWorkshopTank({
    id,
    name: `Tank ${id}`,
    publisher: { id: 'pub', handle: 'ann' },
    latestVersion: version,
    uses: { total: 7, recent: 1 },
    createdAt: 1000,
    updatedAt: 2000,
    version: {
      version,
      changeNote: null,
      publishedAt: 1000,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
      code: CODE(Number(id.replace(/\D/g, '')) || 1),
      fromLevel: 4,
      stats: null,
      statsVersion: 1,
    },
    versions: [
      {
        version,
        changeNote: null,
        publishedAt: 1000,
        tier: 1,
        usableAsEnemy: true,
        usableByPlayer: true,
      },
    ],
  });

/** The workshop: its tanks are there until `remove` says a moderator took one. */
class Workshop {
  gone = new Set<string>();
  /** The workshop cannot be reached (the account still can). */
  down = false;
  remove(id: string) {
    this.gone.add(id);
  }
  client = (): WorkshopClient =>
    ({
      tank: async (id: string, version?: number) => {
        if (this.down) throw new WorkshopError('unreachable', 'down');
        if (this.gone.has(id)) throw new WorkshopError('not-found', 'no');
        return tankPage(id, version ?? 1);
      },
      exists: async (ids: readonly string[]) => {
        if (this.down) throw new WorkshopError('unreachable', 'down');
        return {
          exist: ids.filter((id) => !this.gone.has(id)),
          latest: new Map<string, number>(),
          publisher: new Map<string, string>(),
        };
      },
    }) as unknown as WorkshopClient;
}

/** One account: its library and its subscriptions. */
class Account {
  tanks: LibraryTank[] = [];
  subs = new Map<string, AccountSubscription>();
  order: string[] = [];
  down = false;
  /** The account library takes no more tanks (`library_full`). */
  libraryFull = false;
  clock = T0;
  private next = 1;
  private guard() {
    if (this.down) throw new AccountError('unreachable', 'down');
  }
  library = {
    list: async () => {
      this.guard();
      return [...this.tanks];
    },
    add: async (tank: { name: string; code: string }) => {
      this.guard();
      if (this.libraryFull) throw new AccountError('refused', 'full', 409, 'library_full');
      const made = { id: `r${this.next++}`, ...tank, createdAt: this.clock };
      this.tanks.unshift(made);
      return made;
    },
    replace: async (id: string, tank: { name: string; code: string }) => {
      this.guard();
      const at = this.tanks.findIndex((held) => held.id === id);
      if (at < 0) throw new AccountError('refused', 'no', 404, 'not_found');
      this.tanks[at] = { id, ...tank, createdAt: this.clock };
      return this.tanks[at]!;
    },
    remove: async (id: string) => {
      this.guard();
      const before = this.tanks.length;
      this.tanks = this.tanks.filter((held) => held.id !== id);
      if (this.tanks.length === before) throw new AccountError('refused', 'no', 404, 'not_found');
    },
  };
  subscriptions = {
    list: async () => {
      this.guard();
      return this.order.map((id) => this.subs.get(id)!).filter(Boolean);
    },
    put: async (
      id: string,
      state: { version: number; seenVersion: number; pack: string | null },
    ) => {
      this.guard();
      if (!this.subs.has(id)) this.order.push(id);
      const row = { id, ...state, changedAt: this.clock };
      this.subs.set(id, row);
      return row;
    },
    remove: async (id: string) => {
      this.guard();
      if (!this.subs.delete(id)) throw new AccountError('refused', 'no', 404, 'not_found');
      this.order = this.order.filter((held) => held !== id);
    },
  };
}

let logins = 0;
class Device {
  profile: Profile;
  links: Record<string, SyncRecord> = {};
  records: Record<string, SubRecord> = {};
  clock = T0;
  constructor(
    readonly account: Account,
    readonly workshop: Workshop,
    id: string,
    readonly accountId: string,
  ) {
    this.profile = { ...defaultProfile(), id, name: 'Ann' };
  }
  host: SyncHost = {
    profile: () => this.profile,
    apply: (change) => {
      this.profile = change(this.profile);
    },
    deleted: () => {},
  };
  private tanksStore: SyncStore = {
    read: (id) => this.links[id] ?? null,
    write: (id, record) => {
      this.links[id] = structuredClone(record);
    },
  };
  private subsStore: SubSyncStore = {
    read: (id) => this.records[id] ?? null,
    write: (id, record) => {
      this.records[id] = structuredClone(record);
    },
  };
  /** One pass, as the game runs it: the tanks, then the subscriptions. */
  async sync() {
    this.clock += 10 * 60 * 1000;
    const tanks = await syncLibrary({
      client: this.account,
      store: this.tanksStore,
      accountId: this.accountId,
      host: this.host,
      now: () => this.clock,
    });
    if (tanks.status !== 'done') return tanks;
    return syncSubscriptions({
      client: this.account,
      store: this.subsStore,
      accountId: this.accountId,
      host: this.host,
      now: () => this.clock,
      workshop: this.workshop.client,
    });
  }
  /** A pass that stops after the tanks (the subscription delete has not gone up yet). */
  async syncTanksOnly() {
    this.clock += 10 * 60 * 1000;
    return syncLibrary({
      client: this.account,
      store: this.tanksStore,
      accountId: this.accountId,
      host: this.host,
      now: () => this.clock,
    });
  }
  subscribe(id: string) {
    this.profile = subscribeProfile(this.profile, subscriptionOf(tankPage(id)), T0).profile;
  }
  /** The start-up check found these removed (the workshop answered "no such tank"). */
  startUpFinds(...ids: string[]) {
    // A tank is found removed because a moderator removed it: from here the workshop has no such tank.
    for (const id of ids) this.workshop.remove(id);
    // The game's start-up check converts through the same function the sync does (decision 209).
    keepAndTell(
      this.host,
      ids.map((id) => ({ id })),
    );
  }
  names() {
    return this.profile.tanks.map((tank) => tank.name).sort();
  }
  subs() {
    return this.profile.subscriptions.map((held) => held.id);
  }
}

function world() {
  const account = new Account();
  // Not `acc-N` like the other sync test file: the sync remembers refused tanks per account id for
  // the page load, and the two files run in one process.
  const accountId = `removed-acc-${++logins}`;
  const workshop = new Workshop();
  const a = new Device(account, workshop, 'pa', accountId);
  const b = new Device(account, workshop, 'pb', accountId);
  return { account, workshop, a, b };
}

/** Everything settled: more passes change nothing on either device or in the account. */
async function settle(a: Device, b: Device) {
  for (let i = 0; i < 3; i++) {
    await a.sync();
    await b.sync();
  }
}

/** The notes the game would show (decision 209): one entry is one note, with the tank names in it. */
function listen() {
  resetKeptNotes();
  const told: string[][] = [];
  onKeptNote((names) => told.push(names));
  /** Lets the queued delivery (a microtask) run. */
  const settled = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return told;
  };
  return { told, settled };
}

describe('the one-time note for a removed tank kept as the player’s own, from every path (decision 209)', () => {
  test('the start-up check tells it once, and a start-up that finds nothing new tells nothing', async () => {
    const { a } = world();
    const note = listen();
    a.subscribe('t1');
    await a.sync();
    a.startUpFinds('t1');
    expect(await note.settled()).toEqual([['Tank t1']]);
    a.startUpFinds('t1');
    expect(await note.settled()).toEqual([['Tank t1']]);
  });

  test('the sync pass that finds the row gone and keeps the tank tells it once: the holder offline, the row deleted by a device that never held the tank (decision 216)', async () => {
    const { account, workshop, a, b } = world();
    const note = listen();
    a.subscribe('t1');
    await a.sync();
    workshop.remove('t1');
    // B never held the tank: it deletes the row and says nothing.
    await b.sync();
    expect([...account.subs.keys()]).toEqual([]);
    expect(await note.settled()).toEqual([]);
    // A comes back: its pass finds the row gone and the tank gone, keeps it, and tells it once.
    await a.sync();
    expect(a.names()).toEqual(['Tank t1']);
    expect(await note.settled()).toEqual([['Tank t1']]);
    await settle(a, b);
    expect(await note.settled()).toEqual([['Tank t1']]);
  });

  test('several tanks kept in one pass are one note that counts them', async () => {
    const { workshop, a, b } = world();
    const note = listen();
    a.subscribe('t1');
    a.subscribe('t2');
    await a.sync();
    workshop.remove('t1');
    workshop.remove('t2');
    await b.sync();
    await a.sync();
    expect(a.names()).toEqual(['Tank t1', 'Tank t2']);
    const told = await note.settled();
    expect(told).toHaveLength(1);
    expect([...told[0]!].sort()).toEqual(['Tank t1', 'Tank t2']);
  });

  test('a tank another device made and the sync brought down is not told here, and a device that only deletes a row it does not hold tells nothing', async () => {
    const { a, b } = world();
    a.subscribe('t1');
    await a.sync();
    await b.sync();
    const note = listen();
    // A finds the tank gone at start-up and makes it (told on A); the tank goes up to the account.
    a.startUpFinds('t1');
    expect(await note.settled()).toEqual([['Tank t1']]);
    await a.sync();
    // B's pass brings the tank down first: it is the same tank, so there is nothing to keep, and
    // nothing is told on B.
    note.told.length = 0;
    await b.sync();
    expect(b.names()).toEqual(['Tank t1']);
    expect(b.subs()).toEqual([]);
    expect(await note.settled()).toEqual([]);
  });

  test('a note queued before the game is up waits for it', async () => {
    const { a } = world();
    resetKeptNotes();
    a.subscribe('t1');
    await a.sync();
    a.startUpFinds('t1');
    const told: string[][] = [];
    onKeptNote((names) => told.push(names));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(told).toEqual([['Tank t1']]);
  });
});

describe('a removed tank on two devices of one account (decision 199)', () => {
  test('both find it removed at start-up: each ends with one own tank, the account with one, and no subscription anywhere', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    await b.sync();
    expect(b.subs()).toEqual(['t1']);

    // The tank is removed. A starts first and syncs; B, a moment later, finds the same.
    a.startUpFinds('t1');
    await a.sync();
    expect(account.tanks.map((tank) => tank.name)).toEqual(['Tank t1']);
    expect([...account.subs.keys()]).toEqual([]);
    b.startUpFinds('t1');
    await settle(a, b);

    expect(a.names()).toEqual(['Tank t1']);
    expect(b.names()).toEqual(['Tank t1']);
    expect(account.tanks).toHaveLength(1);
    expect(a.subs()).toEqual([]);
    expect(b.subs()).toEqual([]);
    expect(account.subs.size).toBe(0);
  });

  test('the same at the same time: both convert before either has synced, and still one tank is left', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    await b.sync();
    a.startUpFinds('t1');
    b.startUpFinds('t1');
    // A passes first: its tank goes up. B's pass then finds the same name and code and links them.
    await a.sync();
    await b.sync();
    await settle(a, b);
    expect(account.tanks).toHaveLength(1);
    expect(a.names()).toEqual(['Tank t1']);
    expect(b.names()).toEqual(['Tank t1']);
    expect(account.subs.size).toBe(0);
  });

  test('a device that syncs before its own start-up check gets the tank from the account, and the check then makes none', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    await b.sync();
    a.startUpFinds('t1');
    await a.sync();
    // B: the pass comes first (the tank comes down, the subscription follows the account) ...
    await b.sync();
    expect(b.names()).toEqual(['Tank t1']);
    expect(b.subs()).toEqual([]);
    // ... and the check, which still names the tank, finds no subscription to turn into one.
    b.startUpFinds('t1');
    await settle(a, b);
    expect(b.names()).toEqual(['Tank t1']);
    expect(account.tanks).toHaveLength(1);
  });

  test('the tank came down while this device still held the subscription: the start-up check keeps that tank and makes no second one', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    await b.sync();
    // A converts and its tank goes up, but its subscription delete has not (the pass stopped).
    a.startUpFinds('t1');
    await a.syncTanksOnly();
    expect(account.tanks).toHaveLength(1);
    expect([...account.subs.keys()]).toEqual(['t1']);
    // B's tanks pass brings the tank down while the account still lists the subscription.
    await b.syncTanksOnly();
    expect(b.names()).toEqual(['Tank t1']);
    expect(b.subs()).toEqual(['t1']);
    // B's start-up check then finds the removal: the tank it holds is the one that stays.
    b.startUpFinds('t1');
    expect(b.names()).toEqual(['Tank t1']);
    expect(b.subs()).toEqual([]);
    await settle(a, b);
    expect(account.tanks).toHaveLength(1);
    expect(a.names()).toEqual(['Tank t1']);
    expect(b.names()).toEqual(['Tank t1']);
    expect(account.subs.size).toBe(0);
  });

  test('an account library that is full: the device that did not convert keeps the tank too, when the row goes', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    await b.sync();
    account.libraryFull = true;
    a.startUpFinds('t1');
    await a.sync();
    // The tank is on A only; the row has left the account.
    expect(a.names()).toEqual(['Tank t1']);
    expect(account.tanks).toEqual([]);
    expect([...account.subs.keys()]).toEqual([]);
    // B follows the row's delete, but the workshop says the tank is gone: B keeps it as its own.
    await b.sync();
    expect(b.subs()).toEqual([]);
    expect(b.names()).toEqual(['Tank t1']);
  });

  test('a subscription another device unsubscribed from is still just removed here, when the tank exists', async () => {
    const { a, b } = world();
    a.subscribe('t1');
    await a.sync();
    await b.sync();
    a.profile = { ...a.profile, subscriptions: [] };
    await settle(a, b);
    expect(b.subs()).toEqual([]);
    expect(b.names()).toEqual([]);
  });

  test('deleting the tank on one device removes it on the other, and it does not come back', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    await b.sync();
    a.startUpFinds('t1');
    b.startUpFinds('t1');
    await settle(a, b);
    expect(a.names()).toEqual(['Tank t1']);

    a.profile = { ...a.profile, tanks: [] };
    await a.sync();
    expect(account.tanks).toEqual([]);
    await b.sync();
    expect(b.names()).toEqual([]);
    await settle(a, b);
    expect(a.names()).toEqual([]);
    expect(b.names()).toEqual([]);
    expect(account.tanks).toEqual([]);
    expect(account.subs.size).toBe(0);
  });

  test('with the account out of reach the tank stays on the device and goes up later', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    account.down = true;
    a.startUpFinds('t1');
    expect((await a.sync()).status).toBe('offline');
    expect(a.names()).toEqual(['Tank t1']);
    account.down = false;
    await settle(a, b);
    expect(account.tanks.map((tank) => tank.name)).toEqual(['Tank t1']);
    expect(b.names()).toEqual(['Tank t1']);
    expect(account.subs.size).toBe(0);
  });

  test('(decision 216) a tank held on no device that is up is not lost when a device that never held it deletes the row: the holder, offline meanwhile, still converts its own copy', async () => {
    const { account, workshop, a, b } = world();
    // A (the holder) subscribed and synced; then A goes offline for good, and a moderator removes
    // the tank. B never held it: it is online and reads the account's row.
    a.subscribe('t1');
    await a.sync();
    expect([...account.subs.keys()]).toEqual(['t1']);
    workshop.remove('t1');
    const first = await b.sync();
    // B deletes the ghost row: no tank on B, no note, nothing else touched.
    expect(first.notes).toEqual([]);
    expect([...account.subs.keys()]).toEqual([]);
    expect(b.subs()).toEqual([]);
    expect(b.names()).toEqual([]);
    expect(account.tanks).toEqual([]);

    // A comes back and its game starts: the start-up check finds the tank gone and converts it. The
    // conversion needs no row. It goes up as an own tank, and B gets it.
    a.startUpFinds('t1');
    await settle(a, b);
    expect(a.names()).toEqual(['Tank t1']);
    expect(b.names()).toEqual(['Tank t1']);
    expect(account.tanks.map((tank) => tank.name)).toEqual(['Tank t1']);
    expect([...account.subs.keys()]).toEqual([]);
    expect(a.subs()).toEqual([]);
    expect(b.subs()).toEqual([]);
  });

  test('(decision 216) the same, but the holder syncs before its start-up check ran: the row is already gone, and the same look keeps the tank as its own', async () => {
    const { account, workshop, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    workshop.remove('t1');
    await b.sync();
    expect([...account.subs.keys()]).toEqual([]);

    // A's pass sees its subscription's row gone from the account (as if another device
    // unsubscribed): the workshop says the tank is gone, so A keeps it as its own instead of
    // dropping it (`pull-delete`).
    await a.sync();
    expect(a.subs()).toEqual([]);
    expect(a.names()).toEqual(['Tank t1']);
    await settle(a, b);
    expect(b.names()).toEqual(['Tank t1']);
    expect(account.tanks.map((tank) => tank.name)).toEqual(['Tank t1']);
    expect([...account.subs.keys()]).toEqual([]);
  });

  test('(decision 216) the holder finds its row gone while the workshop does not answer: it keeps the subscription (and the tank it may hold alone) and converts it when the workshop answers', async () => {
    const { account, workshop, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    workshop.remove('t1');
    await b.sync();
    expect([...account.subs.keys()]).toEqual([]);

    // A is back online for the account but the workshop does not answer: an unsubscribe here would
    // lose the only copy of the tank, so nothing is done.
    workshop.down = true;
    await a.sync();
    expect(a.subs()).toEqual(['t1']);
    expect(a.names()).toEqual([]);
    // The workshop answers: the same look finds it gone, and A keeps the tank as its own.
    workshop.down = false;
    await settle(a, b);
    expect(a.subs()).toEqual([]);
    expect(a.names()).toEqual(['Tank t1']);
    expect(b.names()).toEqual(['Tank t1']);
    expect(account.tanks.map((tank) => tank.name)).toEqual(['Tank t1']);
    expect([...account.subs.keys()]).toEqual([]);
  });

  test('(decision 216) a tank that exists is never deleted by a device that does not hold it, and a hidden one is a tank that exists', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    await a.sync();
    // The workshop still serves the tank (a tank its publisher hid is served: subscribers keep it).
    await b.sync();
    expect(b.subs()).toEqual(['t1']);
    expect([...account.subs.keys()]).toEqual(['t1']);
  });

  test('a tank that was never removed is not touched, and the one removed leaves only its own row', async () => {
    const { account, a, b } = world();
    a.subscribe('t1');
    a.subscribe('t2');
    await a.sync();
    await b.sync();
    a.startUpFinds('t1');
    await settle(a, b);
    expect(account.tanks.map((tank) => tank.name)).toEqual(['Tank t1']);
    expect([...account.subs.keys()]).toEqual(['t2']);
    expect(b.subs()).toEqual(['t2']);
    expect(b.names()).toEqual(['Tank t1']);
  });
});
