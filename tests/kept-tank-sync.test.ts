import { describe, expect, test } from 'bun:test';
import type { KeptMark, LibraryTank } from '../src/game/core/account-api';
import { keptPublishBlock } from '../src/game/core/kept-tank';
import type { SyncRecord } from '../src/game/core/library-sync';
import { defaultProfile } from '../src/game/core/profile-validation';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { Profile, RemixMark } from '../src/game/core/types';
import { syncLibrary, type SyncHost, type SyncStore } from '../src/game/services/library-sync';
import { uploadTanks } from '../src/game/services/account-library';
import { keepRemovedProfile } from '../src/game/services/workshop-removed';

/**
 * The kept mark follows the account (decisions 208, 210): the tank a removed workshop tank became
 * goes up with its maker and the build it was kept with, and a second device gets both.
 */

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const T0 = 1_700_000_000_000;
const sub: Subscription = {
  id: 'a',
  version: 1,
  code: CODE,
  name: 'Pops',
  handle: 'bubblesmith',
  latestVersion: 1,
  seenVersion: 1,
  uses: 0,
};

class Account {
  tanks: LibraryTank[] = [];
  clock = T0;
  private next = 1;
  /** The bodies the game sent, in order. */
  sent: { name: string; code: string; kept?: KeptMark; remixOf?: RemixMark }[] = [];
  /** Like the server: a mark that comes is stored; a request without one leaves the stored one. */
  library = {
    list: async () => [...this.tanks],
    add: async (tank: { name: string; code: string; kept?: KeptMark; remixOf?: RemixMark }) => {
      this.sent.push(tank);
      const made = { id: `r${this.next++}`, ...tank, createdAt: this.clock };
      this.tanks.unshift(made);
      return made;
    },
    replace: async (
      id: string,
      tank: { name: string; code: string; kept?: KeptMark; remixOf?: RemixMark },
    ) => {
      this.sent.push(tank);
      const at = this.tanks.findIndex((held) => held.id === id);
      const kept = tank.kept ?? this.tanks[at]!.kept;
      this.tanks[at] = { id, ...tank, createdAt: this.clock, ...(kept ? { kept } : {}) };
      return this.tanks[at]!;
    },
    remove: async (id: string) => {
      this.tanks = this.tanks.filter((held) => held.id !== id);
    },
  };
}

class Device {
  profile: Profile;
  links: Record<string, SyncRecord> = {};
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
  };
  sync() {
    return syncLibrary({
      client: this.account as never,
      store: this.store,
      accountId: 'acc1',
      host: this.host,
      now: () => this.account.clock,
    });
  }
  /** The start-up check found the subscription gone. */
  convert() {
    this.profile = keepRemovedProfile({ ...this.profile, subscriptions: [sub] }, [
      { id: 'a' },
    ]).profile;
  }
}

describe('the kept mark and the account', () => {
  test('a converted tank goes up with its mark, and a second device gets the maker and the mark', async () => {
    const account = new Account();
    const first = new Device(account, 'p1');
    first.convert();
    await first.sync();
    expect(account.sent).toEqual([
      {
        name: 'Pops',
        code: expect.any(String),
        kept: first.profile.tanks[0]!.keptFrom,
      },
    ]);
    // A kept tank is no remix: it carries no remix mark (`docs/v2-plan.md`, "Limits of removal").
    expect(first.profile.tanks[0]!.remixOf).toBeUndefined();
    expect(account.tanks[0]!.kept).toEqual({ maker: 'bubblesmith', build: expect.any(String) });

    const second = new Device(account, 'p2');
    await second.sync();
    const got = second.profile.tanks[0]!;
    expect(got.name).toBe('Pops');
    expect(got.author).toBe('bubblesmith');
    expect(got.keptFrom).toEqual(first.profile.tanks[0]!.keptFrom);
    // Publish is withheld on the second device too, because the build is still the kept one.
    expect(keptPublishBlock(got)).not.toBeNull();
  });

  test('a rename on either device keeps the mark in the account and on both devices', async () => {
    const account = new Account();
    const first = new Device(account, 'p1');
    first.convert();
    await first.sync();
    const second = new Device(account, 'p2');
    await second.sync();
    const mark = account.tanks[0]!.kept;

    account.clock = T0 + 60 * 60 * 1000;
    const id = second.profile.tanks[0]!.id;
    second.profile = {
      ...second.profile,
      tanks: second.profile.tanks.map((tank) => ({ ...tank, name: 'Renamed' })),
      libraryChanged: { ...second.profile.libraryChanged, [`own:${id}`]: account.clock },
    };
    await second.sync();
    expect(account.tanks[0]).toMatchObject({ name: 'Renamed', kept: mark });
    await first.sync();
    expect(first.profile.tanks[0]).toMatchObject({
      name: 'Renamed',
      author: 'bubblesmith',
      keptFrom: mark,
    });
  });

  test('a tank the player changed the build of goes up as its own tank with the mark: author stays the maker, Publish is offered', async () => {
    const account = new Account();
    const device = new Device(account, 'p1');
    device.convert();
    const original = device.profile.tanks[0]!;
    // What the editor's save does: a new library tank from the work, the mark carried.
    const changed = {
      ...original,
      id: 'L99',
      parts: original.parts.map((p, at) => (at === 1 ? { ...p, x: p.x + 20 } : p)),
      sourceCode: undefined,
    };
    device.profile = { ...device.profile, tanks: [...device.profile.tanks, changed] };
    await device.sync();
    const other = new Device(account, 'p2');
    await other.sync();
    const copy = other.profile.tanks.find((tank) => tank.parts[1]!.x !== original.parts[1]!.x)!;
    expect(copy.author).toBe('bubblesmith');
    expect(keptPublishBlock(copy)).toBeNull();
    expect(keptPublishBlock(other.profile.tanks.find((tank) => tank !== copy)!)).not.toBeNull();
  });

  test('a tank with no mark goes up with none, as it always did', async () => {
    const account = new Account();
    const device = new Device(account, 'p1');
    device.convert();
    device.profile = {
      ...device.profile,
      tanks: device.profile.tanks.map((tank) => ({ ...tank, keptFrom: undefined })),
    };
    await device.sync();
    expect('kept' in account.sent[0]!).toBe(false);
  });

  test('the import offer sends the mark too', async () => {
    const account = new Account();
    const device = new Device(account, 'p1');
    device.convert();
    const tank = device.profile.tanks[0]!;
    await uploadTanks(account as never, [{ name: tank.name, tank }]);
    expect(account.tanks[0]!.kept).toEqual(tank.keptFrom!);
  });
});
