import { describe, expect, test } from 'bun:test';
import { defaultProfile, validateProfile } from '../src/game/core/profile-validation';
import {
  installPack,
  installedText,
  installedWeek,
  leavePack,
  leftText,
  newerWeek,
  packMembers,
  packSubscription,
  packTanks,
} from '../src/game/core/pack-install';
import {
  SUBSCRIPTIONS_MAX,
  noteLatest,
  validSubscriptions,
  type Subscription,
} from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import { usesOfDesigns } from '../src/game/core/use-reports';
import {
  readWorkshopPack,
  readWorkshopTank,
  type WorkshopPack,
} from '../src/game/core/workshop-api';
import {
  installPackProfile,
  leavePackProfile,
  pickVersionProfile,
  subscribedEnemyDesigns,
  subscribedDesigns,
} from '../src/game/services/workshop-library';
import { subscriptionTankId } from '../src/game/core/subscriptions';
import { libraryOrder, subscribedKey } from '../src/game/core/library-order';

// Workstream G, G12 (install): a weekly pack is a group subscription (decision 113): its tanks come
// in at the versions the pack froze and never move by themselves; a new week is only a notice, and
// switching shows the old pack's tanks with "keep" ticks (decision 114). Pure logic and the profile
// it ends up in: the screens are in `e2e/workshop-packs.spec.ts`.

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const ENEMY = encodeBuildCode({ enemy: true, player: false, parts: [part(1003), part(2001, 500)] });
const BOTH = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });

const packTank = (rank: number, id: string, over: Record<string, unknown> = {}) => ({
  rank,
  id,
  version: 3,
  name: `Tank ${id}`,
  publisher: { id: 'ann-id', handle: 'ann' },
  code: ENEMY,
  ...over,
});
const packOf = (week: string, tanks: Record<string, unknown>[][]): WorkshopPack =>
  readWorkshopPack({
    week,
    perTier: 10,
    builtAt: Date.UTC(2026, 11, 4, 6),
    tiers: tanks.map((list, i) => ({ tier: i + 1, tanks: list })),
  });
const WEEK_49 = packOf('2026-12-04', [
  [packTank(1, 'a1'), packTank(2, 'a2')],
  [packTank(1, 'b1', { code: BOTH })],
]);
const WEEK_50 = packOf('2026-12-11', [
  [packTank(1, 'a2', { version: 5 }), packTank(2, 'c1')],
  [packTank(1, 'd1')],
]);
const own = (id: string, over: Partial<Subscription> = {}): Subscription => ({
  id,
  version: 1,
  code: ENEMY,
  name: `Own ${id}`,
  handle: 'bob',
  latestVersion: 1,
  seenVersion: 1,
  uses: 0,
  ...over,
});
const ids = (list: readonly Subscription[]) => list.map((held) => held.id);

describe('installing a pack', () => {
  test('every tank comes in at the version the pack froze, marked with the pack', () => {
    const done = installPack([], WEEK_49);
    expect(done.added).toEqual(['a1', 'a2', 'b1']);
    expect(done.subscriptions.map((s) => [s.id, s.version, s.pack])).toEqual([
      ['a1', 3, '2026-12-04'],
      ['a2', 3, '2026-12-04'],
      ['b1', 3, '2026-12-04'],
    ]);
    expect(done.subscriptions[0]).toEqual(packSubscription(packTanks(WEEK_49)[0]!, '2026-12-04'));
    // Nothing newer is known, so nothing is flagged as unseen.
    const first = done.subscriptions[0]!;
    expect(first.latestVersion).toBe(first.seenVersion);
    expect(first.code).toBe(ENEMY);
  });

  test('a tank the player has already stays as it is: its version, its own mark', () => {
    const mine = own('a2', { version: 1 });
    const done = installPack([mine], WEEK_49);
    expect(done.already).toBe(1);
    expect(done.added).toEqual(['a1', 'b1']);
    const held = done.subscriptions.find((s) => s.id === 'a2')!;
    expect(held.version).toBe(1);
    expect(held.pack).toBeUndefined();
    expect(packMembers(done.subscriptions).map((s) => s.id)).toEqual(['a1', 'b1']);
  });

  test('a pack tank keeps its publisher’s id, so the library card’s author name links (decision 119)', () => {
    const done = installPack([], WEEK_49);
    expect(done.subscriptions.map((s) => s.publisherId)).toEqual(['ann-id', 'ann-id', 'ann-id']);
  });

  test('the pack that is installed already adds only what is missing, and removes nothing', () => {
    const first = installPack([], WEEK_49).subscriptions.filter((s) => s.id !== 'a2');
    const again = installPack(first, WEEK_49);
    expect(again.added).toEqual(['a2']);
    expect(again.removed).toEqual([]);
    expect(ids(again.subscriptions).sort()).toEqual(['a1', 'a2', 'b1']);
  });

  test('a full library takes what fits and says how many did not', () => {
    const crowd = Array.from({ length: SUBSCRIPTIONS_MAX - 1 }, (_, i) => own(`fill${i}`));
    const done = installPack(crowd, WEEK_49);
    expect(done.added).toEqual(['a1']);
    expect(done.full).toBe(2);
    expect(done.subscriptions).toHaveLength(SUBSCRIPTIONS_MAX);
  });

  test('a tank this game cannot read is counted, not subscribed', () => {
    const odd = packOf('2026-12-04', [[packTank(1, 'x1', { code: 'not-a-build-code' })]]);
    // The reader keeps the code's shape only; the subscription's own check refuses it.
    const done = installPack([], odd);
    expect(done.added).toEqual([]);
    expect(done.unreadable).toBe(1);
  });

  test('a newer version of a pack tank is only noted: the one the pack froze stays', () => {
    const [first] = installPack([], WEEK_49).subscriptions;
    const noted = noteLatest(first!, 9);
    expect(noted.version).toBe(3);
    expect(noted.latestVersion).toBe(9);
    expect(noted.pack).toBe('2026-12-04');
  });
});

describe('which pack, and a new week', () => {
  test('the installed pack is the date its subscriptions came in with, or none', () => {
    expect(installedWeek([])).toBeNull();
    expect(installedWeek([own('p')])).toBeNull();
    expect(installedWeek(installPack([], WEEK_49).subscriptions)).toBe('2026-12-04');
  });

  test('a notice only when a pack newer than the installed one exists', () => {
    const weeks = [{ week: '2026-12-11' }, { week: '2026-12-04' }];
    expect(newerWeek(weeks, '2026-12-04')).toBe('2026-12-11');
    expect(newerWeek(weeks, '2026-12-11')).toBeNull();
    expect(newerWeek(weeks, null)).toBeNull();
    expect(newerWeek([], '2026-12-04')).toBeNull();
  });
});

describe('switching and leaving (decision 114)', () => {
  const installed = [own('mine'), ...installPack([], WEEK_49).subscriptions];

  test('nothing ticked: the old pack goes, the new one comes, a tank of the player stays', () => {
    const done = installPack(installed, WEEK_50);
    expect(done.removed.sort()).toEqual(['a1', 'a2', 'b1']);
    expect(done.kept).toEqual([]);
    expect(ids(done.subscriptions)).toEqual(['mine', 'a2', 'c1', 'd1']);
    // A tank in both packs comes back at the new pack's version.
    expect(done.subscriptions.find((s) => s.id === 'a2')).toMatchObject({
      version: 5,
      pack: '2026-12-11',
    });
    expect(installedWeek(done.subscriptions)).toBe('2026-12-11');
  });

  test('a ticked tank stays as the player’s own, without the pack mark', () => {
    const done = installPack(installed, WEEK_50, new Set(['a1', 'b1']));
    expect(done.kept.sort()).toEqual(['a1', 'b1']);
    expect(done.removed).toEqual(['a2']);
    const a1 = done.subscriptions.find((s) => s.id === 'a1')!;
    expect(a1.version).toBe(3);
    expect(a1.pack).toBeUndefined();
    expect(packMembers(done.subscriptions).map((s) => s.id)).toEqual(['a2', 'c1', 'd1']);
  });

  test('a kept tank that is also in the new pack stays at the version held', () => {
    const done = installPack(installed, WEEK_50, new Set(['a2']));
    const a2 = done.subscriptions.find((s) => s.id === 'a2')!;
    expect(a2.version).toBe(3);
    expect(a2.pack).toBeUndefined();
    expect(done.already).toBe(1);
  });

  test('ticks that name no tank of the pack change nothing', () => {
    const done = installPack(installed, WEEK_50, new Set(['mine', 'zzz']));
    expect(ids(done.subscriptions)).toContain('mine');
    expect(done.kept).toEqual([]);
  });

  test('leaving takes the pack away, keeping the ticked tanks', () => {
    const left = leavePack(installed, new Set(['b1']));
    expect(left.removed.sort()).toEqual(['a1', 'a2']);
    expect(left.kept).toEqual(['b1']);
    expect(ids(left.subscriptions)).toEqual(['mine', 'b1']);
    expect(installedWeek(left.subscriptions)).toBeNull();
  });

  test('a player who left every tank is on no pack, and subscribing starts again', () => {
    const left = leavePack(installed, new Set());
    expect(installedWeek(left.subscriptions)).toBeNull();
    expect(installPack(left.subscriptions, WEEK_49).added).toEqual(['a1', 'a2', 'b1']);
  });
});

describe('the pack in the profile, and offline', () => {
  const profile = () => ({ ...defaultProfile(), id: 'p1' });

  test('the tanks are the library’s newest entries, and the ones that left lose their place', () => {
    const first = installPackProfile(profile(), WEEK_49, new Set(), 1000).profile;
    const order = libraryOrder(first);
    expect(order.length).toBe(3);
    const switched = installPackProfile(first, WEEK_50, new Set(['a1']), 2000).profile;
    expect(ids(switched.subscriptions).sort()).toEqual(['a1', 'a2', 'c1', 'd1']);
    // The kept tank keeps its place; the new ones are newest; b1, which left, has none.
    expect(Object.keys(switched.libraryChanged).sort()).toEqual(
      ['a1', 'a2', 'c1', 'd1'].map(subscribedKey).sort(),
    );
    expect(switched.libraryChanged[subscribedKey('a1')]).toBe(1000);
    expect(switched.libraryChanged[subscribedKey('c1')]).toBe(2000);
  });

  test('leaving through the profile drops the places of the tanks that went', () => {
    const first = installPackProfile(profile(), WEEK_49, new Set(), 1000).profile;
    const { profile: after, left } = leavePackProfile(first, new Set(['b1']));
    expect(left.removed.sort()).toEqual(['a1', 'a2']);
    expect(Object.keys(after.libraryChanged)).toEqual([subscribedKey('b1')]);
  });

  test('stored and read back, the pack is the same: codes, versions and marks, no server needed', () => {
    const first = installPackProfile(profile(), WEEK_49, new Set(), 1000).profile;
    const stored = JSON.parse(JSON.stringify(first));
    const back = validateProfile(stored, 10);
    expect(back.subscriptions).toEqual(first.subscriptions);
    expect(validSubscriptions(stored.subscriptions).map((s) => s.pack)).toEqual([
      '2026-12-04',
      '2026-12-04',
      '2026-12-04',
    ]);
  });

  test('the tanks act as enemies through the subscribed tanks, and a tank for both also drives', () => {
    const { profile: held } = installPackProfile(profile(), WEEK_49, new Set(), 1000);
    expect(subscribedEnemyDesigns(held.subscriptions).map((d) => d.id)).toEqual(
      ['a1', 'a2', 'b1'].map(subscriptionTankId),
    );
    expect(subscribedDesigns(held.subscriptions).map((d) => d.id)).toContain(
      subscriptionTankId('b1'),
    );
  });

  test('uses count as a pack’s until the tank is kept, then as the player’s own', () => {
    const { profile: held } = installPackProfile(profile(), WEEK_49, new Set(), 1000);
    const designs = subscribedEnemyDesigns(held.subscriptions);
    expect(usesOfDesigns(designs, held.subscriptions).map((u) => u.kind)).toEqual([
      'pack',
      'pack',
      'pack',
    ]);
    const switched = installPackProfile(held, WEEK_50, new Set(['a1']), 2000).profile;
    const kept = usesOfDesigns(
      subscribedEnemyDesigns(switched.subscriptions),
      switched.subscriptions,
    );
    expect(kept.find((u) => u.tank === 'a1')?.kind).toBe('chosen');
    expect(kept.find((u) => u.tank === 'c1')?.kind).toBe('pack');
  });
});

/** A tank of the workshop as its page answers, at a version, for the version picker's pick. */
function tankAt(id: string, version: number, latest: number) {
  return readWorkshopTank({
    id,
    name: `Tank ${id}`,
    publisher: { id: 'ann-id', handle: 'ann' },
    latestVersion: latest,
    uses: { total: 10, recent: 3 },
    createdAt: 1,
    updatedAt: 2,
    version: {
      version,
      changeNote: null,
      publishedAt: 1,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: false,
      code: ENEMY,
      fromLevel: null,
      stats: null,
      statsVersion: 1,
    },
    versions: Array.from({ length: latest }, (_, i) => ({
      version: i + 1,
      changeNote: null,
      publishedAt: 1,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: false,
    })),
  });
}

describe('a pack tank the player changed (decision 166)', () => {
  const installed = () =>
    installPackProfile({ ...defaultProfile(), id: 'p1' }, WEEK_49, new Set(), 1000).profile;

  test('picking a version takes the pack mark off: the tank is a normal subscription', () => {
    const picked = pickVersionProfile(installed(), tankAt('a1', 1, 4), 2000);
    const a1 = picked.subscriptions.find((s) => s.id === 'a1')!;
    expect(a1.version).toBe(1);
    expect(a1.pack).toBeUndefined();
    // The others of the pack keep theirs.
    expect(packMembers(picked.subscriptions).map((s) => s.id)).toEqual(['a2', 'b1']);
    // Picking the version the tank already has is a pick too.
    const same = pickVersionProfile(installed(), tankAt('a1', 3, 3), 2000);
    expect(same.subscriptions.find((s) => s.id === 'a1')!.pack).toBeUndefined();
  });

  test('leaving the pack no longer removes it, with no tick', () => {
    const picked = pickVersionProfile(installed(), tankAt('a1', 1, 4), 2000);
    const left = leavePackProfile(picked, new Set());
    expect(left.left.removed.sort()).toEqual(['a2', 'b1']);
    expect(left.profile.subscriptions.map((s) => s.id)).toEqual(['a1']);
    expect(left.profile.subscriptions[0]!.version).toBe(1);
  });

  test('switching the pack no longer removes it either, and it stays at the version picked', () => {
    const picked = pickVersionProfile(installed(), tankAt('a2', 4, 4), 2000);
    const switched = installPackProfile(picked, WEEK_50, new Set(), 3000);
    expect(switched.done.removed.sort()).toEqual(['a1', 'b1']);
    // a2 is in the new pack as well: the player's own pick stays, as it is, at version 4.
    const a2 = switched.profile.subscriptions.find((s) => s.id === 'a2')!;
    expect(a2.version).toBe(4);
    expect(a2.pack).toBeUndefined();
    expect(switched.done.already).toBe(1);
  });

  test('its uses count as the player’s own choice from then on', () => {
    const picked = pickVersionProfile(installed(), tankAt('a1', 1, 4), 2000);
    const uses = usesOfDesigns(subscribedEnemyDesigns(picked.subscriptions), picked.subscriptions);
    expect(uses.find((u) => u.tank === 'a1')).toEqual({ tank: 'a1', version: 1, kind: 'chosen' });
    expect(uses.find((u) => u.tank === 'a2')?.kind).toBe('pack');
  });

  test('a version the profile cannot keep changes nothing, the mark included', () => {
    const before = installed();
    const huge = tankAt('a1', 3, 3);
    const odd = { ...huge, version: { ...huge.version, version: 1_000_000_000 } };
    expect(pickVersionProfile(before, odd, 5)).toBe(before);
    expect(before.subscriptions.find((s) => s.id === 'a1')!.pack).toBe('2026-12-04');
  });

  test('a tank the player chose themselves is as it was', () => {
    const mine = { ...defaultProfile(), id: 'p1', subscriptions: [own('a1', { version: 1 })] };
    const picked = pickVersionProfile(mine, tankAt('a1', 2, 2), 5);
    expect(picked.subscriptions[0]!.pack).toBeUndefined();
    expect(picked.subscriptions[0]!.version).toBe(2);
  });
});

describe('what the page says', () => {
  test('installing says how many came, how many were had, and what did not fit', () => {
    expect(installedText(installPack([], WEEK_49))).toBe(
      'Subscribed to 3 tanks. They are in your library as the pack froze them.',
    );
    expect(installedText(installPack([own('a1')], WEEK_49))).toContain('You already had 1 tank.');
    const none = installPack(installPack([], WEEK_49).subscriptions, WEEK_49);
    expect(installedText(none)).toBe('Nothing new to add. You already had 3 tanks.');
    const crowd = Array.from({ length: SUBSCRIPTIONS_MAX }, (_, i) => own(`fill${i}`));
    expect(installedText(installPack(crowd, WEEK_49))).toContain(
      'Your library is full: 3 tanks did not fit.',
    );
  });

  test('switching and leaving say what left and what stayed', () => {
    const held = installPack([], WEEK_49).subscriptions;
    // a2 is in the new pack too, so it is there again: only a1 and b1 left.
    expect(installedText(installPack(held, WEEK_50))).toContain('2 tanks of the old pack left.');
    expect(leftText(leavePack(held, new Set(['a1'])))).toBe(
      '2 tanks left your library. 1 tank stayed.',
    );
    expect(leftText(leavePack(held, new Set()))).toBe('3 tanks left your library.');
  });
});
