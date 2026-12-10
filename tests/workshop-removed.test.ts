import { describe, expect, test } from 'bun:test';
import { libraryOrder } from '../src/game/core/library-order';
import { libraryEnemies } from '../src/game/core/library-enemy';
import { installedWeek } from '../src/game/core/pack-install';
import { OWN_TANKS_MAX, defaultProfile } from '../src/game/core/profile-validation';
import { rolesOf } from '../src/game/core/published';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { Profile } from '../src/game/core/types';
import {
  EXISTS_MAX_IDS,
  readWorkshopTank,
  type WorkshopExistence,
  type WorkshopTank,
} from '../src/game/core/workshop-api';
import { hasUnseenVersion } from '../src/game/core/subscriptions';
import { WorkshopError, type WorkshopClient } from '../src/game/services/workshop-client';
import {
  noteLatestVersions,
  notePublishers,
  subscriptionDesign,
} from '../src/game/services/workshop-library';
import { onKeptNote, resetKeptNotes } from '../src/game/services/kept-notes';
import {
  checkSubscriptions,
  keepAndTell,
  keepRemovedProfile,
  removedSubscriptions,
} from '../src/game/services/workshop-removed';

const held = (id: string, name = id): Subscription => ({
  id,
  version: 1,
  code: 'ST2.x',
  name,
  handle: 'ann',
  latestVersion: 1,
  seenVersion: 1,
  uses: 0,
});

/** The tank page of a tank that is there. */
function page(id: string): WorkshopTank {
  const summary = {
    version: 1,
    changeNote: null,
    publishedAt: 1,
    tier: 1,
    usableAsEnemy: true,
    usableByPlayer: true,
  };
  return readWorkshopTank({
    id,
    name: id,
    publisher: { id: 'p', handle: 'ann' },
    latestVersion: 1,
    uses: { total: 1, recent: 1 },
    createdAt: 1,
    updatedAt: 2,
    version: { ...summary, code: 'code', fromLevel: null, stats: null, statsVersion: 1 },
    versions: [summary],
  });
}

/**
 * A client whose `exists` answers `reply` for each request, and records the ids asked. The tank
 * page of a tank says "no such tank" unless `there` names it (or `tankError` is another failure).
 */
function fake(
  reply: (ids: readonly string[], call: number) => string[] | WorkshopExistence | WorkshopError,
  options: {
    there?: string[];
    tankError?: WorkshopError;
    /** A failure of the page of one tank only. */
    tankErrorFor?: Record<string, WorkshopError>;
  } = {},
) {
  const asked: (readonly string[])[] = [];
  const looked: string[] = [];
  const client: () => WorkshopClient = () => ({
    list: () => Promise.reject(new WorkshopError('refused', 'no list')),
    publisher: () => Promise.reject(new WorkshopError('refused', 'no publisher')),
    tank: async (id) => {
      looked.push(id);
      if (options.tankError) throw options.tankError;
      if (options.tankErrorFor?.[id]) throw options.tankErrorFor[id];
      if (options.there?.includes(id)) return page(id);
      throw new WorkshopError('not-found', 'No such tank.');
    },
    packs: () => Promise.reject(new Error('not used')),
    pack: () => Promise.reject(new Error('not used')),
    exists: async (ids) => {
      asked.push(ids);
      const result = reply(ids, asked.length - 1);
      if (result instanceof WorkshopError) throw result;
      return Array.isArray(result)
        ? { exist: result, latest: new Map(), publisher: new Map() }
        : result;
    },
  });
  return { client, asked, looked };
}

describe('which subscribed tanks the workshop no longer has', () => {
  test('the ones the answer leaves out are gone, in one request', async () => {
    const subs = [held('a'), held('b'), held('c')];
    const server = fake((ids) => ids.filter((id) => id !== 'b'));
    const gone = await removedSubscriptions(subs, server.client);
    expect(gone.map((s) => s.id)).toEqual(['b']);
    expect(server.asked).toEqual([['a', 'b', 'c']]);
  });

  test('a tank the list leaves out but whose own page is there is kept (a stale or lost list)', async () => {
    const subs = [held('a'), held('b')];
    const server = fake(() => [], { there: ['a', 'b'] });
    expect(await removedSubscriptions(subs, server.client)).toEqual([]);
    expect(server.looked).toEqual(['a', 'b']);
  });

  test('only "no such tank" confirms a removal: any other failure of the page keeps the tank', async () => {
    const subs = [held('a')];
    for (const kind of ['off', 'unreachable', 'refused', 'server', 'bad-answer'] as const) {
      const server = fake(() => [], { tankError: new WorkshopError(kind, 'x') });
      expect(await removedSubscriptions(subs, server.client)).toEqual([]);
    }
  });

  test('an id the workshop could not have given is not asked about, and the others still are', async () => {
    const subs = [held('a'), held('not an id!'), held('b')];
    const server = fake((ids) => ids.filter((id) => id !== 'b'));
    const gone = await removedSubscriptions(subs, server.client);
    expect(gone.map((s) => s.id)).toEqual(['b']);
    expect(server.asked).toEqual([['a', 'b']]);
  });

  test('everything is kept when everything exists, and no request is made for none', async () => {
    const server = fake((ids) => [...ids]);
    expect(await removedSubscriptions([held('a')], server.client)).toEqual([]);
    expect(await removedSubscriptions([], server.client)).toEqual([]);
    expect(server.asked).toHaveLength(1);
  });

  test('a long list is asked in parts of at most the server limit', async () => {
    const subs = Array.from({ length: EXISTS_MAX_IDS + 30 }, (_, i) => held(`t${i}`));
    const server = fake((ids) => [...ids]);
    await removedSubscriptions(subs, server.client);
    expect(server.asked.map((ids) => ids.length)).toEqual([EXISTS_MAX_IDS, 30]);
  });

  test('no answer drops nothing, for every kind of failure', async () => {
    const subs = [held('a'), held('b')];
    for (const kind of [
      'off',
      'unreachable',
      'not-found',
      'refused',
      'server',
      'bad-answer',
    ] as const) {
      const server = fake(() => new WorkshopError(kind, 'x'));
      expect(await removedSubscriptions(subs, server.client)).toEqual([]);
    }
  });

  test('a part that gets no answer says nothing about its tanks, and the others still count', async () => {
    const subs = Array.from({ length: EXISTS_MAX_IDS + 1 }, (_, i) => held(`t${i}`));
    // The first part fails; the second (one tank) is answered: that tank is gone.
    const server = fake((ids, call) => (call === 0 ? new WorkshopError('server', 'x') : []));
    const gone = await removedSubscriptions(subs, server.client);
    expect(gone.map((s) => s.id)).toEqual([`t${EXISTS_MAX_IDS}`]);
  });
});

describe('the newest version of the subscribed tanks, from the same request', () => {
  const answer = (
    exist: string[],
    latest: [string, number][],
    publisher: [string, string][] = [],
  ): WorkshopExistence => ({
    exist,
    latest: new Map(latest),
    publisher: new Map(publisher),
  });

  test('the start-up look gives each tank that is there its newest version, in one request', async () => {
    const subs = [held('a'), held('b'), held('c')];
    const server = fake((ids) =>
      answer(
        ids.filter((id) => id !== 'c'),
        [
          ['a', 3],
          ['b', 1],
        ],
      ),
    );
    const { gone, latest } = await checkSubscriptions(subs, server.client);
    expect(gone.map((s) => s.id)).toEqual(['c']);
    expect([...latest]).toEqual([
      ['a', 3],
      ['b', 1],
    ]);
    expect(server.asked).toEqual([['a', 'b', 'c']]);
  });

  test('a tank the answer leaves out has no newest version to note, even if one is listed', async () => {
    const server = fake(() => answer(['a'], [['b', 5]]));
    const { latest } = await checkSubscriptions([held('a'), held('b')], server.client);
    expect([...latest]).toEqual([]);
  });

  test('the tanks the workshop said exist are named, and a tank with no clear answer is in neither list (decision 216)', async () => {
    const subs = [held('a'), held('b'), held('c'), held('d')];
    // 'a' is listed; 'b' is left out but its own page answers (a stale list); 'c' is left out and
    // its page says no such tank; 'd' is left out and its page fails with something else.
    const server = fake((ids) => ids.filter((id) => id === 'a'), {
      there: ['b'],
      tankErrorFor: { d: new WorkshopError('server', 'boom') },
    });
    const check = await checkSubscriptions(subs, server.client);
    expect([...check.exist].sort()).toEqual(['a', 'b']);
    expect(check.gone.map((s) => s.id)).toEqual(['c']);
    // No answer at all: nothing is known.
    const down = fake(() => new WorkshopError('unreachable', 'x'));
    const none = await checkSubscriptions(subs, down.client);
    expect(none.exist.size).toBe(0);
    expect(none.gone).toEqual([]);
  });

  test('no answer, and no subscription, give nothing and ask nothing', async () => {
    const down = fake(() => new WorkshopError('unreachable', 'x'));
    expect([...(await checkSubscriptions([held('a')], down.client)).latest]).toEqual([]);
    const none = fake(() => []);
    const check = await checkSubscriptions([], none.client);
    expect(check.gone).toEqual([]);
    expect(check.latest.size).toBe(0);
    expect(none.asked).toEqual([]);
  });

  test('a newer version is noted and not marked seen, so the tank reads "Upgrade"', () => {
    const profile = { ...defaultProfile(), subscriptions: [held('a'), held('b')] };
    const next = noteLatestVersions(profile, new Map([['a', 4]]));
    const a = next.subscriptions.find((s) => s.id === 'a')!;
    expect(a).toMatchObject({ version: 1, latestVersion: 4, seenVersion: 1 });
    expect(hasUnseenVersion(a)).toBe(true);
    // The tank that was not named is as it was.
    expect(next.subscriptions[1]).toBe(profile.subscriptions[1]);
  });

  test('a version no newer than the known one, and a tank not held, change nothing', () => {
    const profile = {
      ...defaultProfile(),
      subscriptions: [{ ...held('a'), version: 2, latestVersion: 3, seenVersion: 3 }],
    };
    expect(noteLatestVersions(profile, new Map([['a', 3]]))).toBe(profile);
    expect(noteLatestVersions(profile, new Map([['a', 1]]))).toBe(profile);
    expect(noteLatestVersions(profile, new Map([['zzz', 9]]))).toBe(profile);
    expect(noteLatestVersions(profile, new Map())).toBe(profile);
  });

  test('a version seen in the picker stays seen until a newer one comes', () => {
    const profile = {
      ...defaultProfile(),
      subscriptions: [{ ...held('a'), latestVersion: 3, seenVersion: 3 }],
    };
    const next = noteLatestVersions(profile, new Map([['a', 4]]));
    expect(next.subscriptions[0]).toMatchObject({ latestVersion: 4, seenVersion: 3 });
    expect(hasUnseenVersion(next.subscriptions[0])).toBe(true);
  });
});

describe('the publisher of the subscribed tanks, from the same request (audit 6, follow-up on #361)', () => {
  const answer = (exist: string[], publisher: [string, string][]): WorkshopExistence => ({
    exist,
    latest: new Map(),
    publisher: new Map(publisher),
  });

  test('the start-up look gives each tank that is there its publisher, in the one request', async () => {
    const server = fake((ids) =>
      answer(
        ids.filter((id) => id !== 'c'),
        [
          ['a', 'pub-ann'],
          ['b', 'pub-bo'],
        ],
      ),
    );
    const { publishers } = await checkSubscriptions(
      [held('a'), held('b'), held('c')],
      server.client,
    );
    expect([...publishers]).toEqual([
      ['a', 'pub-ann'],
      ['b', 'pub-bo'],
    ]);
    expect(server.asked).toEqual([['a', 'b', 'c']]);
  });

  test('a tank the answer leaves out has no publisher to note, even if one is listed; no answer gives none', async () => {
    const server = fake(() => answer(['a'], [['b', 'pub-bo']]));
    expect([
      ...(await checkSubscriptions([held('a'), held('b')], server.client)).publishers,
    ]).toEqual([]);
    const down = fake(() => new WorkshopError('unreachable', 'x'));
    expect([...(await checkSubscriptions([held('a')], down.client)).publishers]).toEqual([]);
    const none = fake(() => []);
    expect((await checkSubscriptions([], none.client)).publishers.size).toBe(0);
    expect(none.asked).toEqual([]);
  });

  test('a subscription with no publisher gets the one given; one that has it keeps it', () => {
    const profile = {
      ...defaultProfile(),
      subscriptions: [held('a'), { ...held('b'), publisherId: 'pub-old' }, held('c')],
    };
    const next = notePublishers(
      profile,
      new Map([
        ['a', 'pub-ann'],
        ['b', 'pub-other'],
      ]),
    );
    expect(next.subscriptions[0].publisherId).toBe('pub-ann');
    expect(next.subscriptions[1]).toBe(profile.subscriptions[1]);
    // A tank with no listed publisher (a deleted account) stays without one; nothing else moves.
    expect(next.subscriptions[2]).toBe(profile.subscriptions[2]);
    expect(next.subscriptions[0]).toMatchObject({ version: 1, latestVersion: 1, seenVersion: 1 });
  });

  test('nothing to fill in changes nothing: a tank not held, an id that is no id, an empty answer', () => {
    const profile = { ...defaultProfile(), subscriptions: [held('a')] };
    expect(notePublishers(profile, new Map([['zzz', 'pub-ann']]))).toBe(profile);
    expect(notePublishers(profile, new Map([['a', 'not an id!']]))).toBe(profile);
    expect(notePublishers(profile, new Map())).toBe(profile);
  });
});

/** The tank of a removed subscription as one that is its own (decision 199). */
describe('a removed tank stays as the player’s own (decision 199)', () => {
  const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
  const build = (enemy: boolean, player: boolean, n = 0) =>
    encodeBuildCode({ enemy, player, parts: [part(1003), part(2001, 500 + n)] });
  const real = (id: string, name = id, code = build(true, true)): Subscription => ({
    ...held(id, name),
    code,
  });
  const base = (subscriptions: Subscription[]): Profile => ({
    ...defaultProfile(),
    nextTankId: 7,
    subscriptions,
  });

  test('it becomes an own tank with the build of the version held, under the name it showed, and is no subscription any more', () => {
    const profile = base([real('a'), real('b', 'Pops'), real('c')]);
    const done = keepRemovedProfile(profile, [{ id: 'b' }]);
    expect(done.profile.subscriptions.map((s) => s.id)).toEqual(['a', 'c']);
    // The others are as they were.
    expect(done.profile.subscriptions[0]).toBe(profile.subscriptions[0]);
    expect(done.kept).toHaveLength(1);
    const tank = done.profile.tanks[0]!;
    expect(done.profile.tanks).toEqual([tank]);
    expect(tank).toMatchObject({
      id: 'L7',
      name: 'Pops',
      author: 'ann',
      sourceCode: profile.subscriptions[1]!.code,
    });
    expect(done.profile.nextTankId).toBe(8);
    // It is the build the subscription drew, whatever else is stored about it.
    expect(tank.parts).toEqual(subscriptionDesign(profile.subscriptions[1]!)!.parts);
    expect(done.dropped).toEqual([]);
    expect(done.full).toEqual([]);
  });

  test('it keeps the roles of its code: an enemy tank fights, a tank for both is a choice and an enemy, a player tank is no enemy', () => {
    const profile = base([
      real('e', 'E', build(true, false, 1)),
      real('p', 'P', build(false, true, 2)),
      real('b', 'B', build(true, true, 3)),
    ]);
    const done = keepRemovedProfile(profile, [{ id: 'e' }, { id: 'p' }, { id: 'b' }]);
    expect(done.profile.subscriptions).toEqual([]);
    expect(done.profile.tanks.map((tank) => [tank.name, rolesOf(tank)])).toEqual([
      ['E', 'enemy'],
      ['P', 'player'],
      ['B', 'both'],
    ]);
    // As the subscriptions were: the enemy and the tank for both fight, the player's tank does not.
    expect(libraryEnemies(done.profile.tanks).map((tank) => tank.name)).toEqual(['E', 'B']);
    expect(done.profile.tanks.map((tank) => tank.id)).toEqual(['L7', 'L8', 'L9']);
  });

  test('it keeps its place in the library order and its favorite mark, and leaves no stamp behind', () => {
    const profile: Profile = {
      ...base([real('a'), real('b'), real('c')]),
      libraryChanged: { 'workshop:a': 100, 'workshop:b': 200, 'workshop:c': 300 },
      favoriteTanks: ['workshop:b', 'workshop:c'],
    };
    const done = keepRemovedProfile(profile, [{ id: 'b' }]).profile;
    expect(libraryOrder(done).map((entry) => entry.key)).toEqual([
      'workshop:c',
      'own:L7',
      'workshop:a',
    ]);
    expect(done.libraryChanged).toEqual({ 'workshop:a': 100, 'own:L7': 200, 'workshop:c': 300 });
    expect(done.favoriteTanks).toEqual(['L7', 'workshop:c']);
  });

  test('a pack tank that was removed stays too, with no pack mark, and the pack is gone when none is left', () => {
    const pack = (id: string): Subscription => ({ ...real(id), pack: '2026-12-04' });
    const profile = base([pack('a'), pack('b')]);
    expect(installedWeek(profile.subscriptions)).toBe('2026-12-04');
    const one = keepRemovedProfile(profile, [{ id: 'a' }]).profile;
    expect(one.tanks.map((tank) => tank.name)).toEqual(['a']);
    expect(installedWeek(one.subscriptions)).toBe('2026-12-04');
    const both = keepRemovedProfile(profile, [{ id: 'a' }, { id: 'b' }]).profile;
    expect(both.tanks).toHaveLength(2);
    expect(installedWeek(both.subscriptions)).toBeNull();
  });

  test('keepAndTell, the one way a held subscription is kept (decision 209): it applies the change, queues the names of the tanks made, and tells nothing for a tank that was there or is not held', async () => {
    resetKeptNotes();
    const told: string[][] = [];
    onKeptNote((names) => told.push(names));
    let profile = base([real('a', 'Alpha'), real('b', 'Beta')]);
    const host = {
      apply: (change: (p: Profile) => Profile) => {
        profile = change(profile);
      },
    };
    const names = keepAndTell(host, [{ id: 'a' }, { id: 'b' }, { id: 'zzz' }], (p) => ({
      ...p,
      nextTankId: p.nextTankId + 10,
    }));
    expect(names).toEqual(['Alpha', 'Beta']);
    expect(profile.tanks.map((tank) => tank.name)).toEqual(['Alpha', 'Beta']);
    expect(profile.subscriptions).toEqual([]);
    // `after` changed the same profile in the same step.
    expect(profile.nextTankId).toBe(7 + 2 + 10);
    // Again: nothing is held, so nothing is made and nothing is told.
    expect(keepAndTell(host, [{ id: 'a' }, { id: 'b' }])).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(told).toEqual([['Alpha', 'Beta']]);
    resetKeptNotes();
  });

  test('keepAndTell takes the names from the first run of the change, when the host runs it again on the live profile', () => {
    resetKeptNotes();
    let profile = base([real('a', 'Alpha')]);
    const host = {
      apply: (change: (p: Profile) => Profile) => {
        profile = change(profile);
        // The game's host runs the change again on the profile that is live by then.
        change(profile);
      },
    };
    expect(keepAndTell(host, [{ id: 'a' }])).toEqual(['Alpha']);
    resetKeptNotes();
  });

  test('a subscription the profile no longer holds is not turned into a tank, so a tank is made once, and again changes nothing', () => {
    const profile = base([real('a')]);
    const first = keepRemovedProfile(profile, [{ id: 'a' }, { id: 'a' }, { id: 'zzz' }]);
    expect(first.profile.tanks).toHaveLength(1);
    expect(first.kept).toHaveLength(1);
    const again = keepRemovedProfile(first.profile, [{ id: 'a' }]);
    expect(again.profile).toBe(first.profile);
    expect(again.kept).toEqual([]);
    expect(keepRemovedProfile(profile, []).profile).toBe(profile);
  });

  test('an own tank that is the same tank (same name and build) is the one that stays: no second is made, and the favorite mark goes to it', () => {
    const sub = real('a', 'Pops');
    const own = { ...subscriptionDesign(sub)!, id: 'L3', name: 'Pops' };
    const profile: Profile = {
      ...base([sub]),
      tanks: [own],
      favoriteTanks: ['workshop:a'],
    };
    const done = keepRemovedProfile(profile, [{ id: 'a' }]);
    expect(done.profile.subscriptions).toEqual([]);
    expect(done.profile.tanks).toEqual([own]);
    expect(done.kept).toEqual([]);
    expect(done.profile.nextTankId).toBe(profile.nextTankId);
    expect(done.profile.favoriteTanks).toEqual(['L3']);
    // Another name, or another build, is another tank: the removed one is kept as well.
    const other = keepRemovedProfile({ ...profile, tanks: [{ ...own, name: 'Other' }] }, [
      { id: 'a' },
    ]);
    expect(other.profile.tanks).toHaveLength(2);
  });

  test('the version held at the time is the one kept, not the one the check saw', () => {
    const picked = { ...real('a', 'A', build(true, true, 9)), version: 4 };
    const done = keepRemovedProfile(base([picked]), [{ id: 'a' }]);
    expect(done.profile.tanks[0]!.sourceCode).toBe(picked.code);
  });

  test('a subscription whose code cannot be read is dropped; one that finds the library full stays a subscription', () => {
    const unreadable = held('bad');
    const done = keepRemovedProfile(base([unreadable, real('ok')]), [{ id: 'bad' }, { id: 'ok' }]);
    expect(done.dropped).toEqual(['bad']);
    expect(done.profile.tanks.map((tank) => tank.name)).toEqual(['ok']);

    const crowded = base([real('a')]);
    crowded.tanks = Array.from({ length: OWN_TANKS_MAX }, (_, i) => ({
      ...subscriptionDesign(real('x'))!,
      id: `L${i}`,
      name: `T${i}`,
    }));
    const stuck = keepRemovedProfile(crowded, [{ id: 'a' }]);
    expect(stuck.full).toEqual(['a']);
    expect(stuck.profile).toBe(crowded);
  });
});
