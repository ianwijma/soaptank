import { describe, expect, test } from 'bun:test';
import { defaultProfile, validateDesign } from '../src/game/core/profile-validation';
import { libraryOrder } from '../src/game/core/library-order';
import { hasUnseenVersion, type Subscription } from '../src/game/core/subscriptions';
import { decodeBuildCode, encodeBuildCode } from '../src/game/core/tank-code-v2';
import { readWorkshopTank, type WorkshopTank } from '../src/game/core/workshop-api';
import { buildOfDesign, designFromBuild } from '../src/game/services/tank-code-build';
import { WorkshopError, type WorkshopClient } from '../src/game/services/workshop-client';
import {
  DELETED_USER,
  copySubscription,
  fetchSubscription,
  markSeenProfile,
  noteLatestProfile,
  pickVersionProfile,
  subscribeProfile,
  subscribedDesigns,
  subscribedEnemyDesigns,
  subscriptionDesign,
  subscriptionDraft,
  subscriptionDraftId,
  unsubscribeProfile,
} from '../src/game/services/workshop-library';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const BOTH = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const ENEMY = encodeBuildCode({ enemy: true, player: false, parts: [part(1003), part(2001, 500)] });
const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'abc_DEF-123',
  version: 2,
  code: BOTH,
  name: 'Pops',
  handle: 'ann',
  latestVersion: 2,
  seenVersion: 2,
  uses: 10,
  ...over,
});
function tankAt(version: number, latest: number): WorkshopTank {
  return readWorkshopTank({
    id: 'abc_DEF-123',
    name: 'Pops',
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
      usableByPlayer: true,
      code: version === 1 ? ENEMY : BOTH,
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
      usableByPlayer: true,
    })),
  });
}

describe('the design of a subscription', () => {
  test('is the code drawn under the workshop name and publisher, with an id of its own', () => {
    const design = subscriptionDesign(sub())!;
    expect(design.id).toBe('workshop:abc_DEF-123');
    expect(design.name).toBe('Pops');
    expect(design.author).toBe('ann');
    expect(design.sourceCode).toBe(BOTH);
    // A code for both roles is a player tank here; its build still holds both marks.
    expect(design.avatar).toBe(true);
    expect(buildOfDesign(design).parts.length).toBe(2);
    expect(validateDesign(design)).toBe(true);
  });

  test('a deleted publisher is shown as "deleted user"; a tank for enemies only is an enemy', () => {
    expect(subscriptionDesign(sub({ handle: null }))!.author).toBe(DELETED_USER);
    expect(subscriptionDesign(sub({ code: ENEMY }))!.avatar).toBe(false);
  });

  test('a code that cannot be read gives none, and does not throw', () => {
    expect(subscriptionDesign(sub({ code: 'ST2.AAAA' }))).toBeNull();
  });
});

describe('the subscribed tanks as designs (what runs and the upgrade menu read)', () => {
  test('each one is at the version held, in the order of the list, and an unreadable one is left out', () => {
    const list = [
      sub({ id: 'a' }),
      sub({ id: 'bad', code: 'ST2.AAAA' }),
      sub({ id: 'c', code: ENEMY, version: 5 }),
    ];
    const designs = subscribedDesigns(list);
    expect(designs.map((design) => design.id)).toEqual(['workshop:a', 'workshop:c']);
    expect(designs.map((design) => design.avatar)).toEqual([true, false]);
    expect(subscribedDesigns([])).toEqual([]);
  });

  test('a picked version changes the design, a copy made earlier stays', () => {
    const before = subscribedDesigns([sub({ code: BOTH })])[0];
    const after = subscribedDesigns([sub({ code: ENEMY, version: 3 })])[0];
    expect(before.avatar).toBe(true);
    expect(after.avatar).toBe(false);
    expect(before.sourceCode).toBe(BOTH);
  });
});

describe('the subscribed tanks as enemies (decision 160)', () => {
  const PLAYER = encodeBuildCode({
    enemy: false,
    player: true,
    parts: [part(1003), part(2001, 500)],
  });

  test('a tank for the enemy role is one, a tank for the player alone is not', () => {
    const list = [sub({ id: 'e', code: ENEMY }), sub({ id: 'p', code: PLAYER })];
    expect(subscribedEnemyDesigns(list).map((design) => design.id)).toEqual(['workshop:e']);
    expect(subscribedEnemyDesigns(list).every((design) => !design.avatar)).toBe(true);
  });

  test('a tank for both roles is an upgrade choice and an enemy, from one subscription', () => {
    const list = [sub({ id: 'b', code: BOTH, name: 'Both ways' })];
    const asPlayer = subscribedDesigns(list);
    const asEnemy = subscribedEnemyDesigns(list);
    expect(asPlayer.map((design) => [design.id, design.avatar])).toEqual([['workshop:b', true]]);
    expect(asEnemy.map((design) => [design.id, design.avatar])).toEqual([['workshop:b', false]]);
    expect(asEnemy[0].name).toBe('Both ways');
    // The same build, drawn and counted for the enemy role.
    expect(asEnemy[0].parts).toEqual(asPlayer[0].parts);
    expect(asEnemy[0].sourceCode).toBe(BOTH);
  });

  test('an unreadable code is left out, and the version held is the one used', () => {
    const list = [sub({ id: 'x', code: 'ST2.AAAA' }), sub({ id: 'y', code: ENEMY, version: 4 })];
    expect(subscribedEnemyDesigns(list).map((design) => design.id)).toEqual(['workshop:y']);
    expect(subscribedEnemyDesigns([])).toEqual([]);
  });

  test('the player’s own library tank marked for both stays a player tank (unchanged)', () => {
    // `designFromBuild`: a build usable by the player is a player tank, also when usable as enemy.
    expect(designFromBuild(decodeBuildCode(BOTH)).avatar).toBe(true);
  });
});

describe('subscribing with a fake server', () => {
  const client =
    (answer: (id: string, version?: number) => WorkshopTank): (() => WorkshopClient) =>
    () => ({
      list: () => Promise.reject(new WorkshopError('refused', 'no list')),
      publisher: () => Promise.reject(new WorkshopError('refused', 'no publisher')),
      exists: () => Promise.reject(new WorkshopError('refused', 'no exists')),
      packs: () => Promise.reject(new WorkshopError('refused', 'no packs')),
      pack: () => Promise.reject(new WorkshopError('refused', 'no packs')),
      tank: async (id, version) => answer(id, version),
    });

  test('fetches the version asked for, or the latest', async () => {
    const calls: [string, number | undefined][] = [];
    const fake = client((id, version) => {
      calls.push([id, version]);
      return tankAt(version ?? 3, 3);
    });
    expect((await fetchSubscription('abc_DEF-123', undefined, fake)).version).toBe(3);
    const older = await fetchSubscription('abc_DEF-123', 1, fake);
    expect([older.version, older.latestVersion, older.seenVersion]).toEqual([1, 3, 3]);
    expect(calls).toEqual([
      ['abc_DEF-123', undefined],
      ['abc_DEF-123', 1],
    ]);
  });

  test('a server that fails is a WorkshopError and the profile is not touched', async () => {
    const down: () => WorkshopClient = () => ({
      list: () => Promise.reject(new WorkshopError('unreachable', 'down')),
      publisher: () => Promise.reject(new WorkshopError('unreachable', 'down')),
      exists: () => Promise.reject(new WorkshopError('unreachable', 'down')),
      packs: () => Promise.reject(new WorkshopError('unreachable', 'down')),
      pack: () => Promise.reject(new WorkshopError('unreachable', 'down')),
      tank: () => Promise.reject(new WorkshopError('unreachable', 'down')),
    });
    await expect(fetchSubscription('abc', undefined, down)).rejects.toBeInstanceOf(WorkshopError);
  });

  test('subscribing adds the tank at that version; asking again changes nothing', () => {
    const profile = defaultProfile();
    const first = subscribeProfile(profile, sub(), 1000);
    expect(first.profile.libraryChanged).toEqual({ 'workshop:abc_DEF-123': 1000 });
    expect(first.status).toBe('subscribed');
    expect(first.profile.subscriptions).toEqual([sub()]);
    // The original profile object is never changed.
    expect(profile.subscriptions).toEqual([]);
    // A newer version out there does not reach a subscription that is held.
    const again = subscribeProfile(first.profile, sub({ version: 5, latestVersion: 5 }), 2000);
    expect(again.status).toBe('already');
    expect(again.profile).toBe(first.profile);
    expect(again.profile.subscriptions[0].version).toBe(2);
  });

  test('unsubscribing removes it and keeps the favorite mark and the library', () => {
    const profile = {
      ...defaultProfile(),
      favoriteTanks: ['workshop:abc_DEF-123'],
      subscriptions: [sub(), sub({ id: 'other' })],
    };
    const left = unsubscribeProfile(profile, 'abc_DEF-123');
    expect(left.subscriptions.map((s) => s.id)).toEqual(['other']);
    expect(left.favoriteTanks).toEqual(['workshop:abc_DEF-123']);
    expect(unsubscribeProfile(left, 'abc_DEF-123')).toBe(left);
  });
});

describe('copy to library (decision 102)', () => {
  test("makes an editable tank of the player's own and keeps the subscription", () => {
    const profile = { ...defaultProfile(), subscriptions: [sub()], nextTankId: 10000005 };
    const result = copySubscription(profile, profile.subscriptions[0], 5000);
    if (result.status !== 'copied') throw new Error(result.status);
    expect(result.profile.libraryChanged).toEqual({ 'own:L10000005': 5000 });
    expect(result.tank.id).toBe('L10000005');
    expect(result.tank.name).toBe('Pops');
    expect(result.tank.sourceCode).toBe(BOTH);
    expect(result.profile.tanks).toEqual([result.tank]);
    expect(result.profile.nextTankId).toBe(10000006);
    expect(result.profile.subscriptions).toEqual(profile.subscriptions);
    expect(validateDesign(result.tank)).toBe(true);
    expect(profile.tanks).toEqual([]);
  });

  test('each press is one more copy, with its own id', () => {
    let profile = { ...defaultProfile(), subscriptions: [sub()] };
    for (let i = 0; i < 2; i++) {
      const result = copySubscription(profile, profile.subscriptions[0], i);
      if (result.status !== 'copied') throw new Error(result.status);
      profile = result.profile;
    }
    expect(new Set(profile.tanks.map((tank) => tank.id)).size).toBe(2);
  });

  test('is refused when the library is full or the code cannot be read', () => {
    const own = subscriptionDesign(sub())!;
    const full = {
      ...defaultProfile(),
      tanks: Array.from({ length: 200 }, (_, i) => ({ ...own, id: `L${i}` })),
    };
    expect(copySubscription(full, sub(), 1).status).toBe('full');
    expect(copySubscription(defaultProfile(), sub({ code: 'ST2.AAAA' }), 1).status).toBe(
      'unreadable',
    );
  });
});

describe('open in editor (decision 179)', () => {
  test('is an unsaved copy of the version shown: no subscription, no workshop id, the copy’s name and author', () => {
    const profile = { ...defaultProfile(), subscriptions: [sub()], nextTankId: 10000005 };
    const draft = subscriptionDraft(profile.subscriptions[0])!;
    const copy = copySubscription(profile, profile.subscriptions[0], 1);
    if (copy.status !== 'copied') throw new Error(copy.status);
    // The name, the author, the build and the role marks are what Copy to library gives.
    expect(draft.name).toBe(copy.tank.name);
    expect(draft.author).toBe('ann');
    expect(draft.author).toBe(copy.tank.author);
    expect(draft.sourceCode).toBe(BOTH);
    expect(draft.avatar).toBe(copy.tank.avatar);
    expect(draft.parts).toEqual(copy.tank.parts);
    expect(validateDesign(draft)).toBe(true);
    // Nothing in it names the workshop: the editor's address finds it as a tank of the device.
    expect(draft.id.startsWith('workshop:')).toBe(false);
    expect(draft.id).toBe('Wabc_DEF-123.v2');
    expect(draft.id).toBe(subscriptionDraftId(sub()));
    // Another tank, or a pasted code, with the same build is another draft with its own address.
    expect(subscriptionDraft(sub({ id: 'other-tank' }))!.id).not.toBe(draft.id);
    expect(designFromBuild(decodeBuildCode(BOTH), BOTH).id).not.toBe(draft.id);
    // Making it changes no profile: it is not in the library, and nothing was subscribed or counted.
    expect(profile.tanks).toEqual([]);
    expect(profile.nextTankId).toBe(10000005);
  });

  test('a publisher who left is named as Copy to library names them', () => {
    expect(subscriptionDraft(sub({ handle: null }))!.author).toBe(DELETED_USER);
  });

  test('is the version asked for, not the newest: two versions are two different drafts', () => {
    const one = subscriptionDraft(sub({ version: 1, code: ENEMY, latestVersion: 2 }))!;
    const two = subscriptionDraft(sub({ version: 2, code: BOTH, latestVersion: 2 }))!;
    expect(one.sourceCode).toBe(ENEMY);
    expect(two.sourceCode).toBe(BOTH);
    expect(one.id).not.toBe(two.id);
    // The same version is the same draft every time, so a reload finds it again.
    expect(subscriptionDraft(sub({ version: 2, code: BOTH }))!.id).toBe(two.id);
  });

  test('a name over the limit is cut as a copy is, and a code that cannot be read gives none', () => {
    expect(subscriptionDraft(sub({ name: 'x'.repeat(300) }))!.name).toHaveLength(100);
    expect(subscriptionDraft(sub({ code: 'ST2.AAAA' }))).toBeNull();
  });
});

describe('versions and "seen" (decisions 102, 103, 128)', () => {
  const held = {
    ...defaultProfile(),
    subscriptions: [sub({ version: 2, latestVersion: 2, seenVersion: 2 }), sub({ id: 'other' })],
    libraryChanged: { 'workshop:abc_DEF-123': 10, 'workshop:other': 20 },
  };

  test('a look at the workshop only notes the newest version; the version held and "seen" stay', () => {
    const next = noteLatestProfile(held, 'abc_DEF-123', 5, 99);
    expect(next.subscriptions[0]).toEqual(
      sub({ version: 2, latestVersion: 5, seenVersion: 2, uses: 99 }),
    );
    // Never lowers it, and a tank that is not subscribed is ignored.
    expect(noteLatestProfile(next, 'abc_DEF-123', 3).subscriptions[0].latestVersion).toBe(5);
    expect(noteLatestProfile(held, 'missing', 9)).toBe(held);
    expect(hasUnseenVersion(next.subscriptions[0])).toBe(true);
  });

  test('opening the picker marks the newest version as seen and the label goes back', () => {
    const noted = noteLatestProfile(held, 'abc_DEF-123', 5);
    const seen = markSeenProfile(noted, 'abc_DEF-123');
    expect(seen.subscriptions[0].seenVersion).toBe(5);
    expect(seen.subscriptions[0].version).toBe(2);
    expect(hasUnseenVersion(seen.subscriptions[0])).toBe(false);
    // Nothing unseen: the same profile comes back.
    expect(markSeenProfile(seen, 'abc_DEF-123')).toBe(seen);
    // A newer version out later is unseen again.
    expect(hasUnseenVersion(noteLatestProfile(seen, 'abc_DEF-123', 6).subscriptions[0])).toBe(true);
  });

  test('opening the picker marks only the versions its list showed, and nothing newer', () => {
    const noted = noteLatestProfile(held, 'abc_DEF-123', 5);
    // A cached list that stops at v4: v5 (heard of at start-up) stays unseen.
    const partly = markSeenProfile(noted, 'abc_DEF-123', 4);
    expect(partly.subscriptions[0]).toMatchObject({ latestVersion: 5, seenVersion: 4 });
    expect(hasUnseenVersion(partly.subscriptions[0])).toBe(true);
    // Nothing more to mark: the same profile comes back.
    expect(markSeenProfile(partly, 'abc_DEF-123', 4)).toBe(partly);
    expect(markSeenProfile(partly, 'abc_DEF-123', 1)).toBe(partly);
    expect(markSeenProfile(noted, 'missing', 5)).toBe(noted);
  });

  test('a pack tank is marked seen too, so the keep tick or a pick finds what the player saw', () => {
    const packed = { ...held, subscriptions: [sub({ pack: '2026-12-04' })] };
    const noted = noteLatestProfile(packed, 'abc_DEF-123', 5);
    expect(hasUnseenVersion(noted.subscriptions[0])).toBe(false);
    const seen = markSeenProfile(noted, 'abc_DEF-123', 5);
    expect(seen.subscriptions[0]).toMatchObject({ seenVersion: 5, pack: '2026-12-04' });
  });

  test('picking a version holds exactly that version and moves the tank to the front', () => {
    const older = pickVersionProfile(held, tankAt(1, 4), 500);
    const kept = older.subscriptions[0];
    expect([kept.version, kept.code, kept.latestVersion, kept.seenVersion]).toEqual([
      1,
      ENEMY,
      4,
      4,
    ]);
    expect(older.libraryChanged['workshop:abc_DEF-123']).toBe(500);
    expect(older.subscriptions[1]).toEqual(held.subscriptions[1]);
    expect(libraryOrder(older).map((e) => e.key)).toEqual([
      'workshop:abc_DEF-123',
      'workshop:other',
    ]);
    // On to a newer one.
    const newer = pickVersionProfile(older, tankAt(4, 4), 600);
    expect(newer.subscriptions[0].version).toBe(4);
    expect(newer.subscriptions[0].code).toBe(BOTH);
    // A tank that is not subscribed is not added by a pick.
    expect(pickVersionProfile(held, { ...tankAt(1, 4), id: 'nope' }, 1)).toBe(held);
  });

  test('a pick keeps the tank id, so a favorite mark stays, and a version it cannot keep changes nothing', () => {
    const marked = { ...held, favoriteTanks: ['workshop:abc_DEF-123'] };
    const picked = pickVersionProfile(marked, tankAt(1, 4), 5);
    expect(picked.favoriteTanks).toEqual(['workshop:abc_DEF-123']);
    expect(subscriptionDesign(picked.subscriptions[0])!.id).toBe('workshop:abc_DEF-123');
    const huge = { ...tankAt(1, 4), version: { ...tankAt(1, 4).version, version: 1_000_000_000 } };
    expect(pickVersionProfile(held, huge, 5)).toBe(held);
  });

  test('copying a tank with a long name keeps it to what a stored tank may have', () => {
    const long = sub({ name: 'n'.repeat(500) });
    const result = copySubscription({ ...defaultProfile(), subscriptions: [long] }, long, 1);
    if (result.status !== 'copied') throw new Error(result.status);
    expect(result.tank.name).toHaveLength(100);
    expect(validateDesign(result.tank)).toBe(true);
  });
});
