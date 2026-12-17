import { describe, expect, test } from 'bun:test';
import type { AccountSubscription } from '../src/game/core/account-api';
import { libraryOrder, subscribedKey } from '../src/game/core/library-order';
import { installedWeek } from '../src/game/core/pack-install';
import { defaultProfile } from '../src/game/core/profile-validation';
import {
  SUBSCRIPTIONS_MAX,
  subscriptionOf,
  type Subscription,
} from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { Profile } from '../src/game/core/types';
import {
  readWorkshopTank,
  type WorkshopPack,
  readWorkshopPack,
} from '../src/game/core/workshop-api';
import { AccountError } from '../src/game/services/account-client';
import type { SyncHost } from '../src/game/services/library-sync';
import { syncSubscriptions, type SubSyncStore } from '../src/game/services/subscription-sync';
import {
  installPackProfile,
  leavePackProfile,
  pickVersionProfile,
  subscribeProfile,
  unsubscribeProfile,
  markSeenProfile,
} from '../src/game/services/workshop-library';
import { WorkshopError, type WorkshopClient } from '../src/game/services/workshop-client';
import type { SubRecord } from '../src/game/core/subscription-sync';

/**
 * The subscription sync (decision 185) with two devices and one account: a fake account that can
 * go down, a fake workshop that knows its tanks, and devices that are a profile and the record of
 * what they agreed on. Each case of the rules in `core/subscription-sync.ts` is here as something a
 * player does; the screens are in `e2e/account-subscriptions.spec.ts`.
 */

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = (n: number) =>
  encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500 + n)] });
const T0 = 1_700_000_000_000;
const MINUTE = 60 * 1000;

/** The workshop's tanks: id, newest version, and one code per version. */
class Workshop {
  tanks = new Map<string, number>();
  gone = new Set<string>();
  down = false;
  /** The read of a tank's own page (no version) fails, as a workshop that stumbles would. */
  latestDown = false;
  /** The workshop's list still names the removed tanks (a stale list, or a fault on the tank pages only). */
  listsGone = false;
  /** Runs when a tank's own page (no version) is read. */
  onLatest?: () => void;
  asked: string[] = [];
  add(id: string, latest = 1) {
    this.tanks.set(id, latest);
    return id;
  }
  client: () => WorkshopClient = () =>
    ({
      tank: async (id: string, version?: number) => {
        this.asked.push(`${id}@${version}`);
        if (this.down) throw new WorkshopError('unreachable', 'down');
        if (version === undefined) {
          this.onLatest?.();
          if (this.latestDown) throw new WorkshopError('unreachable', 'down');
        }
        const latest = this.tanks.get(id);
        if (latest === undefined || this.gone.has(id) || (version ?? latest) > latest)
          throw new WorkshopError('not-found', 'no');
        return answer(id, version ?? latest, latest);
      },
      // What the start-up check asks (decision 199): which of these tanks the workshop still has.
      exists: async (ids: readonly string[]) => {
        if (this.down) throw new WorkshopError('unreachable', 'down');
        return {
          exist: ids.filter((id) => this.tanks.has(id) && (this.listsGone || !this.gone.has(id))),
          latest: new Map<string, number>(),
          publisher: new Map<string, string>(),
        };
      },
    }) as unknown as WorkshopClient;
}

const answer = (id: string, shown: number, latest: number) =>
  readWorkshopTank({
    id,
    name: `Tank ${id}`,
    publisher: { id: 'pub', handle: 'ann' },
    latestVersion: latest,
    uses: { total: 7, recent: 1 },
    createdAt: 1000,
    updatedAt: 2000,
    version: {
      version: shown,
      changeNote: null,
      publishedAt: 1000,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
      code: CODE(shown),
      fromLevel: 4,
      stats: null,
      statsVersion: 1,
    },
    versions: [...new Set([1, shown, latest])].map((version) => ({
      version,
      changeNote: null,
      publishedAt: 1000,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
    })),
  });

/** A weekly pack of one tier holding these tanks, each at this version. */
const packOf = (week: string, ids: string[], version: number): WorkshopPack =>
  readWorkshopPack({
    week,
    perTier: 1,
    builtAt: T0,
    tiers: [
      {
        tier: 1,
        tanks: ids.map((id, rank) => ({
          rank: rank + 1,
          id,
          version,
          name: `Tank ${id}`,
          publisher: { id: 'pub', handle: 'ann' },
          code: CODE(version),
          usableAsEnemy: true,
          usableByPlayer: true,
          tier: 1,
          fromLevel: 1,
        })),
      },
    ],
  });

class Account {
  held = new Map<string, AccountSubscription>();
  down = false;
  full: number | null = null;
  clock = T0;
  calls: string[] = [];
  /** Tank ids the account answers "not found" for on a put (a removed tank). */
  refuses = new Set<string>();
  /** Tanks the account published itself: a new subscription to them is refused (decision 178). */
  owns = new Set<string>();
  private order: string[] = [];
  private guard() {
    if (this.down) throw new AccountError('unreachable', 'down');
  }
  subscriptions = {
    list: async () => {
      this.calls.push('list');
      this.guard();
      return this.order.map((id) => this.held.get(id)!).filter(Boolean);
    },
    put: async (
      id: string,
      state: { version: number; seenVersion: number; pack: string | null },
    ) => {
      this.calls.push(`put ${id}`);
      this.guard();
      if (this.refuses.has(id)) throw new AccountError('refused', 'no', 404, 'not_found');
      if (this.owns.has(id) && !this.held.has(id))
        throw new AccountError('refused', 'own', 409, 'own_tank');
      const there = this.held.get(id);
      if (!there && this.full !== null && this.held.size >= this.full)
        throw new AccountError('refused', 'full', 409, 'subscriptions_full');
      const same =
        there &&
        there.version === state.version &&
        there.seenVersion === state.seenVersion &&
        there.pack === state.pack;
      const next = same ? there : { id, ...state, changedAt: this.clock };
      if (!there) this.order.push(id);
      this.held.set(id, next);
      return next;
    },
    remove: async (id: string) => {
      this.calls.push(`remove ${id}`);
      this.guard();
      if (!this.held.delete(id)) throw new AccountError('refused', 'no', 404, 'not_found');
      this.order = this.order.filter((held) => held !== id);
    },
  };
}

let accounts = 0;
class Device {
  profile: Profile;
  records: Record<string, SubRecord> = {};
  clock = T0;
  constructor(
    readonly account: Account,
    readonly workshop: Workshop,
    id: string,
    readonly accountId = `acc-${++accounts}`,
  ) {
    this.profile = { ...defaultProfile(), id, name: 'Ann' };
  }
  store: SubSyncStore = {
    read: (id) => this.records[id] ?? null,
    write: (id, record) => {
      this.records[id] = structuredClone(record);
    },
  };
  host: SyncHost = {
    profile: () => this.profile,
    apply: (change) => {
      this.profile = change(this.profile);
    },
  };
  sync() {
    return syncSubscriptions({
      client: this.account,
      store: this.store,
      accountId: this.accountId,
      host: this.host,
      // Time passes between two stamps, as it does for a player.
      now: () => ++this.clock,
      workshop: this.workshop.client,
    });
  }
  /** Subscribes as the tank's page does: the version shown, the newest seen. */
  subscribe(id: string, at: number, version?: number) {
    const tank = answer(id, version ?? this.workshop.tanks.get(id)!, this.workshop.tanks.get(id)!);
    this.profile = subscribeProfile(this.profile, subscriptionOf(tank), at).profile;
  }
  unsubscribe(id: string) {
    this.profile = unsubscribeProfile(this.profile, id);
  }
  ids() {
    return this.profile.subscriptions.map((held) => held.id);
  }
  held(id: string): Subscription | undefined {
    return this.profile.subscriptions.find((held) => held.id === id);
  }
}

function world() {
  const account = new Account();
  const workshop = new Workshop();
  const a = new Device(account, workshop, 'pa');
  // The same login on a second device.
  const b = new Device(account, workshop, 'pb', a.accountId);
  return { account, workshop, a, b };
}

describe('the subscription sync', () => {
  test('a new device gets the account subscriptions at once, with their versions, as the first device holds them', async () => {
    const { workshop, a, b } = world();
    workshop.add('t1', 3);
    workshop.add('t2', 1);
    a.subscribe('t1', T0, 2);
    a.subscribe('t2', T0 + 1);
    expect((await a.sync()).status).toBe('done');

    const done = await b.sync();
    expect(done).toMatchObject({ status: 'done', pulled: 2 });
    expect(b.ids()).toEqual(['t1', 't2']);
    expect(b.held('t1')).toMatchObject({
      version: 2,
      code: CODE(2),
      latestVersion: 3,
      name: 'Tank t1',
    });
    // The code is the one of the version held, read from the workshop, never a newer one.
    expect(workshop.asked).toContain('t1@2');
    expect(b.held('t1')!.seenVersion).toBe(a.held('t1')!.seenVersion);
    // Nothing more to do afterwards, on either device.
    expect(await a.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0 });
    expect(await b.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0 });
  });

  test('subscribing on one device reaches the other, and unsubscribing on the other takes it back', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1');
    await a.sync();
    await b.sync();
    a.subscribe('t1', T0);
    await a.sync();
    expect([...account.held.keys()]).toEqual(['t1']);
    await b.sync();
    expect(b.ids()).toEqual(['t1']);

    b.unsubscribe('t1');
    await b.sync();
    expect([...account.held.keys()]).toEqual([]);
    const seen = await a.sync();
    expect(seen.deleted).toBe(1);
    expect(a.ids()).toEqual([]);
  });

  test('a picked version reaches the other device with its code; a version seen needs no tank to be read', async () => {
    const { workshop, a, b } = world();
    workshop.add('t1', 3);
    a.subscribe('t1', T0, 1);
    await a.sync();
    await b.sync();
    expect(b.held('t1')).toMatchObject({ version: 1, seenVersion: 3 });

    // The player picks version 3 on A.
    a.profile = pickVersionProfile(a.profile, answer('t1', 3, 3), T0 + 5 * MINUTE);
    await a.sync();
    workshop.asked = [];
    await b.sync();
    expect(b.held('t1')).toMatchObject({ version: 3, code: CODE(3), seenVersion: 3 });
    expect(workshop.asked).toEqual(['t1@3']);

    // A newer version comes out, B opens the picker (nothing but "seen" moves): A follows without a read.
    workshop.tanks.set('t1', 4);
    b.profile = {
      ...b.profile,
      subscriptions: b.profile.subscriptions.map((held) => ({ ...held, latestVersion: 4 })),
    };
    b.profile = markSeenProfile(b.profile, 't1');
    await b.sync();
    // A has not heard of version 4 yet: a version the account has seen is one that exists, so A
    // learns of it (its newest known moves up with the seen one) and has nothing left to do.
    expect(a.held('t1')!.latestVersion).toBe(3);
    workshop.asked = [];
    expect(await a.sync()).toMatchObject({ pulled: 1 });
    expect(a.held('t1')).toMatchObject({ seenVersion: 4, latestVersion: 4 });
    expect(workshop.asked).toEqual([]);
    expect(await a.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0 });
    expect(await b.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0 });
  });

  test('the held weekly pack follows the account, with the pack mark of each tank', async () => {
    const { workshop, a, b } = world();
    const week = '2026-12-04';
    for (const id of ['p1', 'p2', 'p3']) workshop.add(id, 2);
    const pack = packOf(week, ['p1', 'p2', 'p3'], 2);
    a.profile = installPackProfile(a.profile, pack, new Set(), T0).profile;
    await a.sync();
    await b.sync();
    expect(b.ids().sort()).toEqual(['p1', 'p2', 'p3']);
    expect(installedWeek(b.profile.subscriptions)).toBe(week);

    // Leaving the pack on B with p2 ticked to keep: p1 and p3 leave, p2 stays as a normal subscription.
    b.profile = leavePackProfile(b.profile, new Set(['p2'])).profile;
    await b.sync();
    await a.sync();
    expect(a.ids()).toEqual(['p2']);
    expect(a.held('p2')!.pack).toBeUndefined();
    expect(installedWeek(a.profile.subscriptions)).toBeNull();
    // It stays one: a later pass changes neither device.
    expect(await b.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0 });
    expect(await a.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0 });
    expect(b.ids()).toEqual(['p2']);
  });

  test('an account that cannot be reached changes nothing, and what changed meanwhile goes up later', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1');
    workshop.add('t2');
    a.subscribe('t1', T0);
    await a.sync();
    account.down = true;
    a.subscribe('t2', T0 + 1);
    const down = await a.sync();
    expect(down.status).toBe('offline');
    expect(a.ids()).toEqual(['t1', 't2']);
    expect(await b.sync()).toMatchObject({ status: 'offline' });
    expect(b.ids()).toEqual([]);
    account.down = false;
    await a.sync();
    expect([...account.held.keys()].sort()).toEqual(['t1', 't2']);
  });

  test('logging in on a device that already holds subscriptions merges them with the account', async () => {
    const { workshop, account, a, b } = world();
    for (const id of ['mine', 'both', 'theirs']) workshop.add(id, 2);
    account.clock = T0 + 60 * MINUTE;
    // The account holds "both" at version 2 and "theirs"; the device holds "both" at version 1 and "mine".
    a.subscribe('both', T0, 2);
    a.subscribe('theirs', T0);
    await a.sync();
    b.subscribe('both', T0, 1);
    b.subscribe('mine', T0);
    await b.sync();
    expect(b.ids().sort()).toEqual(['both', 'mine', 'theirs']);
    // The common tank differed and was never agreed: the account's side is newer, so it won.
    expect(b.held('both')!.version).toBe(2);
    await a.sync();
    expect(a.ids().sort()).toEqual(['both', 'mine', 'theirs']);
    expect([...account.held.keys()].sort()).toEqual(['both', 'mine', 'theirs']);
  });

  test('a login of another account on the device starts again: nothing is deleted', async () => {
    const { workshop, account, a } = world();
    workshop.add('t1');
    workshop.add('t2');
    a.subscribe('t1', T0);
    await a.sync();
    // Another account logs in on this device: it holds t2 only. t1 is not deleted for being
    // missing there; it goes up, and t2 comes down.
    const other = new Account();
    other.held.set('t2', { id: 't2', version: 1, seenVersion: 1, pack: null, changedAt: T0 });
    (other as unknown as { order: string[] }).order.push('t2');
    const again = new Device(other, a.workshop, 'pa', 'someone-else');
    again.profile = a.profile;
    again.records = a.records;
    await again.sync();
    expect(again.ids().sort()).toEqual(['t1', 't2']);
    expect([...other.held.keys()].sort()).toEqual(['t1', 't2']);
    expect([...account.held.keys()]).toEqual(['t1']);
  });

  // Replaces "a tank the workshop no longer has is not brought down and not deleted from the
  // account" (which pinned the ghost row staying for good): decision 216 (2026-12-10) says a device
  // that does not hold the tank deletes the row when the workshop says "no such tank".
  test('a tank the workshop no longer has is not brought down, and a device that does not hold it deletes the account row, with no note and no second look (decision 216)', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('keep');
    workshop.add('removed');
    a.subscribe('keep', T0);
    a.subscribe('removed', T0 + 1);
    await a.sync();
    workshop.gone.add('removed');
    const first = await b.sync();
    expect(first.status).toBe('done');
    expect(first.notes).toEqual([]);
    expect(b.ids()).toEqual(['keep']);
    // The row is gone from the account; the tank was never on this device, so nothing else moves.
    expect([...account.held.keys()]).toEqual(['keep']);
    expect(first.deleted).toBe(1);
    expect(workshop.asked).toContain('removed@undefined');
    workshop.asked = [];
    await b.sync();
    expect(workshop.asked).toEqual([]);
  });

  test('a row whose version is missing but whose tank exists is not deleted (no such version is no removal)', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1', 3);
    a.subscribe('t1', T0, 3);
    await a.sync();
    // The workshop now only goes up to version 2 for this tank (a version cannot be read), but the
    // tank's own page answers.
    workshop.tanks.set('t1', 2);
    expect((await b.sync()).status).toBe('done');
    expect(b.ids()).toEqual([]);
    expect([...account.held.keys()]).toEqual(['t1']);
  });

  test('a workshop that cannot answer about the tank itself deletes nothing: the row stays and is looked at again', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1');
    a.subscribe('t1', T0);
    await a.sync();
    workshop.gone.add('t1');
    // The version read says "no such tank", the read of the tank itself fails: not a clear answer.
    // (Looked at again the next time the game starts: the refusal is remembered per page load.)
    workshop.latestDown = true;
    const first = await b.sync();
    expect(first.deleted).toBe(0);
    expect(first.status).toBe('done');
    expect([...account.held.keys()]).toEqual(['t1']);
  });

  test('a tank page that says "no such tank" while the workshop list still names the tank deletes nothing (the deletion needs both answers)', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1');
    a.subscribe('t1', T0);
    await a.sync();
    workshop.gone.add('t1');
    workshop.listsGone = true;
    const first = await b.sync();
    expect(first.deleted).toBe(0);
    expect([...account.held.keys()]).toEqual(['t1']);
  });

  test('a workshop that is out of reach deletes nothing either', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1');
    a.subscribe('t1', T0);
    await a.sync();
    workshop.down = true;
    expect((await b.sync()).status).toBe('offline');
    expect([...account.held.keys()]).toEqual(['t1']);
  });

  test('a device that holds the tank is not given a ghost-row deletion: it keeps its subscription for its own start-up to convert', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1', 2);
    a.subscribe('t1', T0, 1);
    await a.sync();
    await b.sync();
    // A moves to version 2 and the account follows; then the tank is removed. B holds the tank and
    // pulls version 2: the workshop says "no such tank" for it, but B holds the tank, so the row
    // is not deleted and the tank itself is not even asked about.
    a.profile = pickVersionProfile(a.profile, answer('t1', 2, 2), T0 + 5 * MINUTE);
    await a.sync();
    expect(account.held.get('t1')).toMatchObject({ version: 2 });
    workshop.gone.add('t1');
    workshop.asked = [];
    const done = await b.sync();
    expect(workshop.asked).toContain('t1@2');
    expect(workshop.asked).not.toContain('t1@undefined');
    expect(done.deleted).toBe(0);
    expect(b.ids()).toEqual(['t1']);
    expect([...account.held.keys()]).toEqual(['t1']);
  });

  test('the player subscribing to the tank on this device while the workshop answers keeps the row', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1');
    a.subscribe('t1', T0);
    await a.sync();
    workshop.gone.add('t1');
    // The device came to hold the tank (the player subscribed) while the workshop was answering:
    // it holds the tank now and turns it into its own at start-up itself, so no deletion.
    workshop.onLatest = () => b.subscribe('t1', T0);
    const done = await b.sync();
    expect(done.deleted).toBe(0);
    expect([...account.held.keys()]).toEqual(['t1']);
  });

  test('a tank the account says it does not know stays on the device, once tried per state', async () => {
    const { workshop, account, a } = world();
    workshop.add('t1');
    a.subscribe('t1', T0);
    account.refuses.add('t1');
    const first = await a.sync();
    expect(first.status).toBe('done');
    expect(a.ids()).toEqual(['t1']);
    account.calls = [];
    await a.sync();
    expect(account.calls).toEqual(['list']);
  });

  test('a device-only subscription to the own tank (made before 0.4.1) survives the first sync: kept, no note, not asked again, removable (decisions 178, 179)', async () => {
    const { workshop, account, a } = world();
    workshop.add('t1');
    workshop.add('t2');
    a.subscribe('t1', T0);
    a.subscribe('t2', T0);
    account.owns.add('t1');
    const first = await a.sync();
    expect(first.status).toBe('done');
    expect(first.notes).toEqual([]);
    expect(a.ids().sort()).toEqual(['t1', 't2']);
    expect(account.calls).toContain('put t2');
    // Not asked again, and no note again.
    account.calls.length = 0;
    const second = await a.sync();
    expect(second.notes).toEqual([]);
    expect(account.calls).not.toContain('put t1');
    // The player can still remove it.
    a.unsubscribe('t1');
    await a.sync();
    expect(a.ids()).toEqual(['t2']);
  });

  test('an old subscription to the own tank, held by the account, stays and keeps syncing (decision 178)', async () => {
    const { workshop, account, a } = world();
    workshop.add('t1');
    a.subscribe('t1', T0);
    await a.sync();
    account.owns.add('t1');
    const again = await a.sync();
    expect(again.notes).toEqual([]);
    expect(a.ids()).toEqual(['t1']);
  });

  test('a tank the device cannot reach the workshop for is tried again, not lost', async () => {
    const { workshop, a, b } = world();
    workshop.add('t1');
    a.subscribe('t1', T0);
    await a.sync();
    workshop.down = true;
    expect((await b.sync()).status).toBe('offline');
    expect(b.ids()).toEqual([]);
    workshop.down = false;
    expect((await b.sync()).status).toBe('done');
    expect(b.ids()).toEqual(['t1']);
  });

  test('an account that is full keeps the rest on the device and says so; the device cap is kept too', async () => {
    const { workshop, account, a, b } = world();
    for (const id of ['t1', 't2', 't3']) workshop.add(id);
    account.full = 1;
    for (const [at, id] of ['t1', 't2', 't3'].entries()) a.subscribe(id, T0 + at);
    const done = await a.sync();
    expect(done.notes.join(' ')).toMatch(/account holds as many subscriptions/);
    expect(account.held.size).toBe(1);
    expect(a.ids()).toHaveLength(3);

    // A device that holds as many as it can takes no more, and says so.
    const room = new Account();
    for (let i = 0; i < SUBSCRIPTIONS_MAX + 3; i++) {
      const id = `x${i}`;
      room.held.set(id, { id, version: 1, seenVersion: 1, pack: null, changedAt: T0 });
      (room as unknown as { order: string[] }).order.push(id);
      workshop.add(id);
    }
    const full = new Device(room, workshop, 'pf');
    const outcome = await full.sync();
    expect(full.ids()).toHaveLength(SUBSCRIPTIONS_MAX);
    expect(outcome.notes.join(' ')).toMatch(/device holds as many subscriptions/);
    void b;
  });

  test('every tank that comes down is the newest entry of the library, in the account order', async () => {
    const { workshop, a, b } = world();
    for (const id of ['t1', 't2']) workshop.add(id);
    a.subscribe('t1', T0);
    a.subscribe('t2', T0 + 1);
    await a.sync();
    await b.sync();
    const order = (device: Device) => libraryOrder(device.profile).map((entry) => entry.key);
    // The same order on both: the one subscribed last first.
    expect(order(a)).toEqual([subscribedKey('t2'), subscribedKey('t1')]);
    expect(order(b)).toEqual(order(a));
    expect(b.profile.libraryChanged[subscribedKey('t1')]).toBeLessThan(
      b.profile.libraryChanged[subscribedKey('t2')]!,
    );
  });

  test('a pack tank whose version is picked on one device is a normal subscription on the other, and stays when the pack is left', async () => {
    const { workshop, a, b } = world();
    const week = '2026-12-04';
    for (const id of ['p1', 'p2']) workshop.add(id, 2);
    a.profile = installPackProfile(a.profile, packOf(week, ['p1', 'p2'], 1), new Set(), T0).profile;
    await a.sync();
    await b.sync();
    expect(b.held('p1')!.pack).toBe(week);

    // A picks version 2 of p1: a picked version is the player's own, with no pack mark.
    a.profile = pickVersionProfile(a.profile, answer('p1', 2, 2), T0 + 5 * MINUTE);
    expect(a.held('p1')!.pack).toBeUndefined();
    await a.sync();
    await b.sync();
    expect(b.held('p1')).toMatchObject({ version: 2, code: CODE(2) });
    expect(b.held('p1')!.pack).toBeUndefined();
    expect(b.held('p2')!.pack).toBe(week);

    // B leaves the pack with nothing ticked: p2 goes, p1 stays on both devices.
    b.profile = leavePackProfile(b.profile, new Set()).profile;
    await b.sync();
    await a.sync();
    expect(b.ids()).toEqual(['p1']);
    expect(a.ids()).toEqual(['p1']);
    expect(await a.sync()).toMatchObject({ pushed: 0, pulled: 0, deleted: 0 });
  });

  test('leaving the pack with nothing kept on one device empties the other, and nothing comes back', async () => {
    const { workshop, a, b } = world();
    const week = '2026-12-04';
    for (const id of ['p1', 'p2', 'p3']) workshop.add(id, 1);
    a.profile = installPackProfile(
      a.profile,
      packOf(week, ['p1', 'p2', 'p3'], 1),
      new Set(),
      T0,
    ).profile;
    await a.sync();
    await b.sync();
    expect(installedWeek(b.profile.subscriptions)).toBe(week);
    b.profile = leavePackProfile(b.profile, new Set()).profile;
    await b.sync();
    expect(b.ids()).toEqual([]);
    // A follows the account's empty list and does not put the tanks back.
    expect(await a.sync()).toMatchObject({ deleted: 3, pushed: 0 });
    expect(a.ids()).toEqual([]);
    expect(await b.sync()).toMatchObject({ pulled: 0, pushed: 0 });
    expect(b.ids()).toEqual([]);
  });

  test('a tank unsubscribed while the workshop was answering stays unsubscribed', async () => {
    const { workshop, account, a, b } = world();
    workshop.add('t1', 2);
    a.subscribe('t1', T0);
    await a.sync();
    await b.sync();
    // B holds it at version 2. A picks version 1 (a change to pull), and while B reads that
    // version from the workshop its player unsubscribes.
    a.profile = pickVersionProfile(a.profile, answer('t1', 1, 2), T0 + 5 * MINUTE);
    await a.sync();
    const client = workshop.client;
    workshop.client = () => {
      const real = client();
      return {
        tank: async (id: string, version?: number) => {
          const tank = await real.tank(id, version);
          b.unsubscribe('t1');
          return tank;
        },
      } as WorkshopClient;
    };
    await b.sync();
    // Not put back by the pass that was waiting for the workshop.
    expect(b.ids()).toEqual([]);
    expect(account.held.has('t1')).toBe(true);
    // The next pass rules on it by the rules of the own tanks: a delete against a change keeps the change.
    workshop.client = client;
    await b.sync();
    expect(b.ids()).toEqual(['t1']);
  });

  test('an account that is full still takes a change of a tank it holds', async () => {
    const { workshop, account, a } = world();
    workshop.add('t1', 2);
    workshop.add('t2', 1);
    a.subscribe('t1', T0, 1);
    await a.sync();
    account.full = 1;
    a.subscribe('t2', T0 + 1);
    a.profile = pickVersionProfile(a.profile, answer('t1', 2, 2), T0 + 5 * MINUTE);
    const done = await a.sync();
    expect(done.notes.join(' ')).toMatch(/account holds as many subscriptions/);
    expect(account.held.get('t1')).toMatchObject({ version: 2 });
    expect(account.held.has('t2')).toBe(false);
  });

  test('a profile switched in the middle of a pass is left alone', async () => {
    const { workshop, account, a } = world();
    workshop.add('t1');
    account.held.set('t1', { id: 't1', version: 1, seenVersion: 1, pack: null, changedAt: T0 });
    (account as unknown as { order: string[] }).order.push('t1');
    const original = account.subscriptions.list;
    account.subscriptions.list = async () => {
      const held = await original();
      a.profile = { ...a.profile, id: 'another' };
      return held;
    };
    const outcome = await a.sync();
    expect(outcome.status).toBe('skipped');
    expect(a.profile.subscriptions).toEqual([]);
    expect(a.records).toEqual({});
  });
});
