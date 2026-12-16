import { describe, expect, test } from 'bun:test';
import {
  buildFeedbackDetails,
  type FeedbackDetailsInput,
  type FeedbackLibrary,
} from '../src/game/core/feedback-details';
import { detailsJson, FEEDBACK_DETAILS_MAX_BYTES } from '../src/game/core/feedback-form';
import { summarizeLibrary, tankSourceOf } from '../src/game/core/feedback-library';
import {
  feedbackRunExtras,
  feedbackTank,
  feedbackUpgradeChosen,
  feedbackUpgradeOpened,
} from '../src/game/core/feedback-world';
import type { Subscription } from '../src/game/core/subscriptions';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS, ENEMIES, STARTER } from '../src/game/data/catalog';
import { World, emptyInput } from '../src/game/simulation/world';
import { fingerprint } from '../tools/recorded-runs/fingerprint';

const SENTINELS = [
  'SENTINEL-author',
  'SENTINEL-handle',
  'SENTINEL-publisher',
  'SENTINEL-email@x.y',
];

function subscription(id: string, extra: Partial<Subscription> = {}): Subscription {
  return {
    id,
    version: 1,
    code: 'not-a-code',
    name: `Tank ${id}`,
    handle: 'SENTINEL-handle',
    publisherId: 'SENTINEL-publisher',
    latestVersion: 1,
    seenVersion: 1,
    uses: 0,
    ...extra,
  };
}

const ownAvatar: TankDesign = {
  ...STARTER,
  id: 'L1',
  name: 'First Tank',
  author: 'SENTINEL-author',
  avatar: true,
};
const ownEnemy: TankDesign = { ...ENEMIES[0], id: 'L2', name: 'Own enemy', avatar: false };

/** Every field at its largest. */
function worstCase(): FeedbackDetailsInput {
  const choice = (n: number) => ({
    id: `workshop:${'x'.repeat(30)}${n}`,
    tier: 10,
    source: 'pack',
  });
  const byTier = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), 99]));
  return {
    build: { version: '0.4.0', commit: 'abc1234def', buildTime: '2026-12-17T10:00:00.000Z' },
    page: { address: 'https://soaptank.net/play', area: 'game' },
    graphics: {
      renderer: 'R'.repeat(300),
      vendor: 'V'.repeat(300),
      webgl: 2,
      maxTextureSize: 16384,
    },
    tank: {
      id: 'I'.repeat(300),
      name: 'N'.repeat(300),
      code: 'C'.repeat(300),
      source: 'subscribed',
      history: Array.from({ length: 12 }, (_, i) => `workshop:${'h'.repeat(40)}${i}`),
    },
    library: {
      own: 200,
      enemyMix: 'mixed',
      enemySources: Array.from({ length: 30 }, (_, i) => `source-${i}`.padEnd(64, 'x')),
      roster: { units: 30, distinctTanks: 30, builtin: 10, own: 10, subscribed: 10, fallbacks: 3 },
      upgradePool: { builtin: 20, own: 100, subscribed: 100, byTier },
      sync: {
        loggedIn: true,
        status: 'done',
        counts: { pushed: 1, pulled: 2, deleted: 3, both: 4 },
      },
    },
    upgrade: {
      level: 9,
      frame: 99999,
      offers: [1, 2, 3, 4, 5].map(choice) as never,
      suggested: [1, 2, 3, 4, 5, 6, 7].map(choice) as never,
      chosen: 'workshop:' + 'z'.repeat(300),
    },
    app: {
      screen: 'game',
      overlay: 'settings',
      worldMode: 'paused',
      online: true,
      slots: 3,
      serviceWorker: { controlled: true, version: 'v'.repeat(100), updateWaiting: true },
      storage: { usageBytes: 1e9, quotaBytes: 1e12, persisted: true },
      collectErrors: Array.from({ length: 20 }, () => 'library'),
    },
    errors: Array.from({ length: 20 }, (_, i) => ({
      time: `2026-12-17T10:00:${String(i).padStart(2, '0')}.000Z`,
      kind: 'error' as const,
      message: 'e'.repeat(500),
    })),
  };
}

function depth(value: unknown): number {
  if (typeof value !== 'object' || value === null) return 0;
  return 1 + Math.max(0, ...Object.values(value).map(depth));
}
function count(value: unknown): number {
  if (typeof value !== 'object' || value === null) return 1;
  return Object.values(value).reduce<number>((n, item) => n + count(item), 1);
}

describe('the verbose blob groups', () => {
  test('keep only the listed keys and cut the lists', () => {
    const out = buildFeedbackDetails({
      build: { version: '1' },
      tank: { id: 'A1', name: 'Tank', author: 'SENTINEL-author', history: ['a', 'b'] } as never,
      library: {
        own: 2,
        accountId: 'acc-1',
        sync: { loggedIn: true, status: 'done', account: 'x' },
      } as never,
      upgrade: {
        level: 2,
        frame: 10,
        offers: [
          { id: 'a', handle: 'SENTINEL-handle' },
          { id: 'b' },
          { id: 'c' },
          { id: 'd' },
        ] as never,
        suggested: [],
      },
      app: {
        online: true,
        accountId: 'acc-1',
        serviceWorker: { controlled: true, scope: 'x' },
      } as never,
    });
    expect(out.tank).toEqual({ id: 'A1', name: 'Tank', history: ['a', 'b'] });
    expect(out.library).toEqual({ own: 2, sync: { loggedIn: true, status: 'done' } });
    expect(out.upgrade?.offers).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    expect(out.app).toEqual({ online: true, serviceWorker: { controlled: true } });
    expect(JSON.stringify(out)).not.toMatch(/SENTINEL|acc-1/);
  });

  test('a group the caller omits is left out', () => {
    const out = buildFeedbackDetails({ build: { version: '1' }, library: { own: 0 } });
    expect(Object.keys(out)).toEqual(['build', 'library']);
  });

  test('the worst case stays inside the backend limits', () => {
    const out = buildFeedbackDetails(worstCase());
    const json = detailsJson(out);
    expect(new TextEncoder().encode(json).length).toBeLessThanOrEqual(FEEDBACK_DETAILS_MAX_BYTES);
    const parsed = JSON.parse(json);
    expect(depth(parsed)).toBeLessThanOrEqual(8);
    expect(count(parsed)).toBeLessThanOrEqual(1000);
    expect(out.tank?.history?.length).toBe(9);
    expect(out.upgrade?.offers.length).toBe(3);
    expect(out.upgrade?.suggested.length).toBe(4);
  });

  test('over the limit, errors go first, then upgrade, then byTier, then graphics', () => {
    const out = buildFeedbackDetails(worstCase());
    const bytes = (text: string) => new TextEncoder().encode(text).length;
    const whole = JSON.stringify(out);
    const sizeOf = (patch: Partial<typeof out>) => bytes(JSON.stringify({ ...out, ...patch }));
    const noErrors = sizeOf({ errors: [] });
    const noUpgrade = (() => {
      const { upgrade: _upgrade, ...rest } = { ...out, errors: [] };
      return bytes(JSON.stringify(rest));
    })();
    expect(bytes(whole)).toBeGreaterThan(noErrors);

    // Room for everything but the errors: no error needed, nothing else is touched.
    const afterErrors = JSON.parse(detailsJson(out, noErrors));
    expect(afterErrors.errors).toEqual([]);
    expect(afterErrors.upgrade).toBeDefined();
    expect(afterErrors.graphics).toBeDefined();

    // Not even that: the upgrade group goes next.
    const afterUpgrade = JSON.parse(detailsJson(out, noUpgrade));
    expect(afterUpgrade.upgrade).toBeUndefined();
    expect(afterUpgrade.library.upgradePool.byTier).not.toEqual({});
    expect(afterUpgrade.graphics).toBeDefined();

    // Smaller still: the tier chart, then the graphics.
    const afterTiers = JSON.parse(detailsJson(out, noUpgrade - 1));
    expect(afterTiers.library.upgradePool.byTier).toEqual({});
    expect(afterTiers.graphics).toBeDefined();
    const noTiers = bytes(JSON.stringify(afterTiers));
    const afterGraphics = JSON.parse(detailsJson(out, noTiers - 1));
    expect(afterGraphics.graphics).toBeUndefined();
    expect(afterGraphics.tank).toBeDefined();
  });
});

describe('the library summary', () => {
  test('counts the library, the subscriptions and the pool', () => {
    const subs = [subscription('s1'), subscription('s2', { pack: '2026-12-14', handle: null })];
    const library = summarizeLibrary({
      own: [ownAvatar, ownEnemy],
      subscriptions: subs,
      subscribedDesigns: [],
      subscribedEnemies: [],
      enemySources: { mix: 'community', sources: ['library', 'weekly-pack'] },
      favorites: ['A1'],
      avatarLibrary: [ownAvatar],
    });
    expect(library).toMatchObject({
      own: 2,
      ownAvatars: 1,
      ownEnemies: 1,
      subscribed: 2,
      subscribedEnemies: 0,
      subscribedDeleted: 1,
      undecodable: 2,
      packOn: true,
      packTanks: 1,
      enemyMix: 'community',
      enemySources: ['library', 'weekly-pack'],
      favorites: 1,
    });
    expect(library.upgradePool?.own).toBe(1);
    expect(library.upgradePool?.builtin).toBeGreaterThan(0);
    expect(library.upgradePool?.subscribed).toBe(0);
    const pooled = Object.values(library.upgradePool!.byTier).reduce((a, b) => a + b, 0);
    expect(pooled).toBe(library.upgradePool!.builtin + library.upgradePool!.own);
  });

  test('the roster counts distinct tanks by source', () => {
    const roster = new Map<string, TankDesign[]>([
      ['a', [ENEMIES[0], ownEnemy]],
      ['b', [ownEnemy, { ...ENEMIES[1], id: 'workshop:s1' }]],
    ]);
    const library: FeedbackLibrary = summarizeLibrary({
      own: [ownEnemy],
      subscriptions: [subscription('s1')],
      subscribedDesigns: [],
      subscribedEnemies: [],
      enemySources: { mix: 'mixed', sources: [] },
      favorites: [],
      avatarLibrary: [],
      roster,
    });
    expect(library.roster).toEqual({
      units: 2,
      distinctTanks: 3,
      builtin: 1,
      own: 1,
      subscribed: 1,
    });
    expect(library.packTanks).toBeNull();
  });

  test('sources of ids', () => {
    const subs = [subscription('s1'), subscription('s2', { pack: '2026-12-14' })];
    expect(tankSourceOf(AVATARS[0].id, [], subs)).toBe('builtin');
    expect(tankSourceOf('L1', [ownAvatar], subs)).toBe('own');
    expect(tankSourceOf('workshop:s1', [], subs)).toBe('subscribed');
    expect(tankSourceOf('workshop:s2', [], subs)).toBe('pack');
    expect(tankSourceOf('workshop:gone', [], subs)).toBeNull();
    expect(tankSourceOf('nothing', [], subs)).toBeNull();
  });
});

describe('reading a World for the report', () => {
  const held = { own: [ownAvatar], subscriptions: [subscription('s1')] };
  const rngWords = (world: World) => [
    world.rng.state,
    world.suggestRng.state,
    world.pinataRng.state,
  ];
  const readAll = (world: World) => {
    feedbackTank(world, held);
    feedbackRunExtras(world);
    feedbackUpgradeOpened(world, held);
    feedbackUpgradeChosen(world);
    summarizeLibrary({
      own: held.own,
      subscriptions: held.subscriptions,
      subscribedDesigns: [],
      subscribedEnemies: [],
      enemySources: world.enemySources,
      favorites: world.favoriteTanks,
      avatarLibrary: world.avatarLibrary,
      roster: world.roster.units,
    });
  };

  test('a running World is unchanged', () => {
    const world = new World([ENEMIES[0]], [], 5, undefined, undefined, [ownAvatar]);
    for (let i = 0; i < 30; i++) world.step(emptyInput());
    const before = [fingerprint(world), rngWords(world)];
    readAll(world);
    expect([fingerprint(world), rngWords(world)]).toEqual(before);
    const tank = feedbackTank(world, held);
    expect(tank).toMatchObject({ id: world.player.design.id, avatar: true });
    expect(JSON.stringify(tank)).not.toContain('SENTINEL');
  });

  test('a World in upgrade mode is unchanged, and the offers are read as drawn', () => {
    const world = new World([ENEMIES[0]], [], 5, undefined, undefined, [ownAvatar]);
    world.growth = world.growthLength;
    world.step(emptyInput());
    expect(world.mode).toBe('upgrade');
    const before = [fingerprint(world), rngWords(world), world.offers, world.suggested];
    readAll(world);
    const opened = feedbackUpgradeOpened(world, held);
    expect(opened.offers.map((offer) => offer.id)).toEqual(world.offers.map((offer) => offer.id));
    expect(opened.suggested.map((offer) => offer.id)).toEqual(
      world.suggested.map((offer) => offer.id),
    );
    expect(opened.level).toBe(world.progression.level);
    expect(feedbackUpgradeChosen(world)).toBeNull();
    expect([fingerprint(world), rngWords(world), world.offers, world.suggested]).toEqual(before);
    const first = world.offers[0];
    world.selectUpgrade(first);
    expect(feedbackUpgradeChosen(world)).toBe(first.id);
  });
});

describe('privacy', () => {
  test('no sentinel from an account, author, handle or publisher reaches the blob', () => {
    const world = new World([ENEMIES[0]], [], 5, undefined, undefined, [ownAvatar]);
    world.growth = world.growthLength;
    world.step(emptyInput());
    const subs = [subscription('s1'), subscription('s2', { pack: '2026-12-14' })];
    const held = { own: [{ ...ownAvatar, author: 'SENTINEL-author' }], subscriptions: subs };
    const library = summarizeLibrary({
      own: held.own,
      subscriptions: subs,
      subscribedDesigns: [],
      subscribedEnemies: [],
      enemySources: world.enemySources,
      favorites: [],
      avatarLibrary: world.avatarLibrary,
      roster: world.roster.units,
    });
    const details = buildFeedbackDetails({
      build: { version: '1' },
      tank: feedbackTank(world, held),
      run: feedbackRunExtras(world),
      library,
      upgrade: feedbackUpgradeOpened(world, held),
      app: { online: true, collectErrors: ['library'] },
    });
    const json = JSON.stringify(details);
    for (const sentinel of SENTINELS) expect(json).not.toContain(sentinel);
    expect(json).not.toContain('"author"');
    expect(json).not.toContain('"handle"');
    expect(json).not.toContain('publisher');
  });
});
