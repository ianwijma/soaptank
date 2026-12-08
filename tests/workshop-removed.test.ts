import { describe, expect, test } from 'bun:test';
import { defaultProfile } from '../src/game/core/profile-validation';
import type { Subscription } from '../src/game/core/subscriptions';
import { EXISTS_MAX_IDS, readWorkshopTank, type WorkshopTank } from '../src/game/core/workshop-api';
import { WorkshopError, type WorkshopClient } from '../src/game/services/workshop-client';
import {
  dropRemovedProfile,
  removedNotice,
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
  reply: (ids: readonly string[], call: number) => string[] | WorkshopError,
  options: { there?: string[]; tankError?: WorkshopError } = {},
) {
  const asked: (readonly string[])[] = [];
  const looked: string[] = [];
  const client: () => WorkshopClient = () => ({
    list: () => Promise.reject(new WorkshopError('refused', 'no list')),
    publisher: () => Promise.reject(new WorkshopError('refused', 'no publisher')),
    tank: async (id) => {
      looked.push(id);
      if (options.tankError) throw options.tankError;
      if (options.there?.includes(id)) return page(id);
      throw new WorkshopError('not-found', 'No such tank.');
    },
    packs: () => Promise.reject(new Error('not used')),
    pack: () => Promise.reject(new Error('not used')),
    exists: async (ids) => {
      asked.push(ids);
      const result = reply(ids, asked.length - 1);
      if (result instanceof WorkshopError) throw result;
      return result;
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

describe('dropping them from the profile', () => {
  const profile = {
    ...defaultProfile(),
    subscriptions: [held('a'), held('b'), held('c')],
    favoriteTanks: ['workshop:b'],
  };

  test('a removed tank leaves the subscriptions and the others stay as they are', () => {
    const next = dropRemovedProfile(profile, [held('b')]);
    expect(next.subscriptions.map((s) => s.id)).toEqual(['a', 'c']);
    expect(next.subscriptions[0]).toBe(profile.subscriptions[0]);
    // The player's own tanks are never touched.
    expect(next.tanks).toBe(profile.tanks);
  });

  test('nothing removed changes nothing, and an unknown tank is ignored', () => {
    expect(dropRemovedProfile(profile, [])).toBe(profile);
    expect(dropRemovedProfile(profile, [held('zzz')]).subscriptions).toHaveLength(3);
  });
});

describe('what the player is told', () => {
  test('one tank by name, several by count with the first few names', () => {
    expect(removedNotice([])).toBe('');
    expect(removedNotice([held('a', 'Pops')])).toBe(
      'The tank Pops was removed from the workshop, so it left your tanks.',
    );
    expect(removedNotice([held('a', 'A'), held('b', 'B')])).toBe(
      '2 tanks were removed from the workshop, so they left your tanks: A, B.',
    );
    expect(
      removedNotice(['A', 'B', 'C', 'D', 'E'].map((name) => held(name.toLowerCase(), name))),
    ).toBe('5 tanks were removed from the workshop, so they left your tanks: A, B, C and 2 more.');
  });
});
