import { describe, expect, test } from 'bun:test';
import {
  SUBSCRIPTIONS_MAX,
  hasUnseenVersion,
  markSeen,
  noteLatest,
  pickVersion,
  subscribe,
  subscriptionOf,
  subscriptionTankId,
  unsubscribe,
  validSubscriptions,
  type Subscription,
} from '../src/game/core/subscriptions';
import { leavePack } from '../src/game/core/pack-install';
import { versionButtonLabel } from '../src/game/core/version-picker';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import { readWorkshopTank } from '../src/game/core/workshop-api';
import { defaultProfile, validateProfile } from '../src/game/core/profile-validation';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'abc_DEF-123',
  version: 2,
  code: CODE,
  name: 'Pops',
  handle: 'ann',
  latestVersion: 2,
  seenVersion: 2,
  uses: 10,
  ...over,
});
const answer = (
  shown: number,
  latest: number,
  publisher: { id: string | null; handle: string | null } = { id: null, handle: null },
) =>
  readWorkshopTank({
    id: 'abc_DEF-123',
    name: 'Pops',
    publisher,
    latestVersion: latest,
    uses: { total: 10, recent: 3 },
    createdAt: 1000,
    updatedAt: 2000,
    version: {
      version: shown,
      changeNote: null,
      publishedAt: 1000,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
      code: CODE,
      fromLevel: 4,
      stats: null,
      statsVersion: 1,
    },
    // Only the versions the test names: a latest of a billion must not make a billion entries.
    versions: [...new Set([1, shown, latest])].map((version) => ({
      version,
      changeNote: null,
      publishedAt: 1000,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
    })),
  });

describe('a subscription', () => {
  test('is made from the version the tank page shows, with the newest version as seen', () => {
    // Subscribing to an older version from the page: the page showed every version.
    const made = subscriptionOf(answer(1, 3));
    expect(made).toEqual({
      id: 'abc_DEF-123',
      version: 1,
      code: CODE,
      name: 'Pops',
      handle: null,
      latestVersion: 3,
      seenVersion: 3,
      uses: 10,
    });
    expect(hasUnseenVersion(made)).toBe(false);
  });

  test('keeps the publisher’s id with it, so the library card’s author name can link (decision 119)', () => {
    const ann = { id: 'pub_ANN-1', handle: 'ann' };
    expect(subscriptionOf(answer(2, 2, ann))).toMatchObject({
      handle: 'ann',
      publisherId: 'pub_ANN-1',
    });
    // A deleted user has no page: no id is kept (and no key with an undefined value).
    expect('publisherId' in subscriptionOf(answer(2, 2))).toBe(false);
    // The id survives the stored form; one that is not an id does not.
    const stored = validSubscriptions(
      JSON.parse(JSON.stringify([sub({ publisherId: 'pub_ANN-1' })])),
    );
    expect(stored[0].publisherId).toBe('pub_ANN-1');
    expect('publisherId' in validSubscriptions([sub({ publisherId: 'not an id!' })])[0]).toBe(
      false,
    );
    expect('publisherId' in validSubscriptions([sub()])[0]).toBe(false);
  });

  test('a pick brings the publisher’s id to an older subscription, and a deleted user takes it away', () => {
    const ann = { id: 'pub_ANN-1', handle: 'ann' };
    expect(pickVersion(sub(), answer(1, 3, ann))?.publisherId).toBe('pub_ANN-1');
    const gone = pickVersion(sub({ publisherId: 'pub_ANN-1' }), answer(1, 3));
    expect(gone && 'publisherId' in gone).toBe(false);
    // A look that only notes the newest version leaves the id as it is.
    expect(noteLatest(sub({ publisherId: 'pub_ANN-1' }), 4).publisherId).toBe('pub_ANN-1');
  });

  test('a newer version than the one seen makes the picker read Upgrade (decisions 102, 103)', () => {
    expect(hasUnseenVersion(sub({ latestVersion: 3, seenVersion: 2 }))).toBe(true);
    expect(hasUnseenVersion(sub({ latestVersion: 3, seenVersion: 3 }))).toBe(false);
  });

  test('names a tank in a design id that no local tank can have and that holds no version', () => {
    expect(subscriptionTankId('abc')).toBe('workshop:abc');
    expect(subscriptionTankId('abc')).not.toMatch(/^[LAC]\d/);
  });

  test('is refused when a stored profile would not keep it (it must survive a reload)', () => {
    const odd = [
      sub({ code: 'ST3.futurecode' }),
      sub({ name: 'x'.repeat(1001) }),
      sub({ version: 1_000_000_000 }),
    ];
    for (const one of odd) {
      const result = subscribe([], one);
      expect(result.status).toBe('unreadable');
      expect(result.subscriptions).toEqual([]);
    }
    // And a pick of such a version leaves the subscription as it is.
    const odd2 = answer(1_000_000_000, 1_000_000_000);
    expect(pickVersion(sub(), odd2)).toBeNull();
    expect(pickVersion(sub(), answer(1, 3))?.version).toBe(1);
  });

  test('a pick takes the weekly pack’s mark off the tank (decision 166), and only a pick does', () => {
    const packed = sub({ pack: '2026-12-04' });
    expect(pickVersion(packed, answer(1, 3))?.pack).toBeUndefined();
    expect(noteLatest(packed, 5).pack).toBe('2026-12-04');
    expect(markSeen(packed).pack).toBe('2026-12-04');
  });
});

describe('"Upgrade" and the weekly pack (decision 206)', () => {
  const newer = { latestVersion: 4, seenVersion: 2 };

  test('a tank held through the pack never offers an upgrade, however new a version is', () => {
    expect(hasUnseenVersion(sub({ ...newer }))).toBe(true);
    expect(hasUnseenVersion(sub({ ...newer, pack: '2026-12-04' }))).toBe(false);
    expect(versionButtonLabel(sub({ ...newer, pack: '2026-12-04' }))).toBe('Pick a version');
    expect(versionButtonLabel(sub({ ...newer }))).toBe('Upgrade');
  });

  test('a pack tank kept with the keep tick is a normal subscription: it offers the upgrade', () => {
    const left = leavePack([sub({ ...newer, pack: '2026-12-04' })], new Set(['abc_DEF-123']));
    expect(left.subscriptions[0].pack).toBeUndefined();
    expect(hasUnseenVersion(left.subscriptions[0])).toBe(true);
  });

  test('a pack tank whose version the player picked is a normal subscription from then on', () => {
    const picked = pickVersion(sub({ ...newer, pack: '2026-12-04' }), answer(3, 4));
    expect(picked?.pack).toBeUndefined();
    // They saw v4 in the picker, so nothing is unseen yet; a version out later offers the upgrade.
    expect(hasUnseenVersion(picked!)).toBe(false);
    expect(hasUnseenVersion(noteLatest(picked!, 5))).toBe(true);
  });

  test('a newer version noted on a pack tank is kept, so it counts once the pack mark is gone', () => {
    const packed = noteLatest(sub({ pack: '2026-12-04' }), 5);
    expect(packed).toMatchObject({ latestVersion: 5, seenVersion: 2, pack: '2026-12-04' });
    expect(hasUnseenVersion(packed)).toBe(false);
    expect(hasUnseenVersion({ ...packed, pack: undefined })).toBe(true);
  });
});

describe('what opening the version picker marks as seen', () => {
  test('only up to the newest version its list showed, never lowering it', () => {
    const known = sub({ latestVersion: 4, seenVersion: 2 });
    // The list was a cached page that stops at v3: v4 (heard of at start-up) stays unseen.
    expect(markSeen(known, 3)).toMatchObject({ latestVersion: 4, seenVersion: 3 });
    expect(hasUnseenVersion(markSeen(known, 3))).toBe(true);
    // A list that holds the newest one counts it; no list given counts every version known.
    expect(markSeen(known, 4).seenVersion).toBe(4);
    expect(markSeen(known).seenVersion).toBe(4);
    // A list shorter than what was seen does not lower it, nor does one longer than what is known.
    expect(markSeen(sub({ latestVersion: 4, seenVersion: 3 }), 2).seenVersion).toBe(3);
    expect(markSeen(known, 9).seenVersion).toBe(4);
  });

  test('picking from a list that stops short leaves the newer version heard of unseen', () => {
    const known = sub({ latestVersion: 4, seenVersion: 2 });
    const picked = pickVersion(known, answer(3, 3));
    expect(picked).toMatchObject({ version: 3, latestVersion: 4, seenVersion: 3 });
    expect(hasUnseenVersion(picked!)).toBe(true);
    // A page that lists the newest counts it.
    expect(pickVersion(known, answer(3, 4))?.seenVersion).toBe(4);
  });
});

describe('the list', () => {
  test('subscribing adds a tank once, at the end; the version held is never moved by it', () => {
    const first = subscribe([], sub());
    expect(first.status).toBe('subscribed');
    const second = subscribe(first.subscriptions, sub({ id: 'other' }));
    expect(second.subscriptions.map((s) => s.id)).toEqual(['abc_DEF-123', 'other']);
    // The same tank again, even at another version: nothing changes (the picker picks versions).
    const again = subscribe(second.subscriptions, sub({ version: 1, latestVersion: 9 }));
    expect(again.status).toBe('already');
    expect(again.subscriptions).toEqual(second.subscriptions);
    expect(again.subscriptions[0].version).toBe(2);
  });

  test('is full at the limit and says so', () => {
    const full = Array.from({ length: SUBSCRIPTIONS_MAX }, (_, i) => sub({ id: `t${i}` }));
    const result = subscribe(full, sub({ id: 'one-more' }));
    expect(result.status).toBe('full');
    expect(result.subscriptions).toHaveLength(SUBSCRIPTIONS_MAX);
  });

  test('unsubscribing removes that tank only', () => {
    const list = [sub(), sub({ id: 'other' })];
    expect(unsubscribe(list, 'other').map((s) => s.id)).toEqual(['abc_DEF-123']);
    expect(unsubscribe(list, 'missing')).toEqual(list);
  });
});

describe('a stored list', () => {
  test('keeps the good entries once each, in order, and leaves the rest out', () => {
    const read = validSubscriptions([
      sub(),
      sub({ version: 1 }), // the same tank again: the first stays
      sub({ id: 'two' }),
      { ...sub({ id: 'bad id!' }) },
      { ...sub({ id: 'three' }), code: 'ST2.not a real code!' },
      { ...sub({ id: 'four' }), code: 7 },
      { ...sub({ id: 'five' }), version: 0 },
      { ...sub({ id: 'six' }), version: 1.5 },
      { ...sub({ id: 'seven' }), name: 'x'.repeat(1001) },
      { ...sub({ id: 'eight' }), handle: 5 },
      null,
      'text',
      [],
    ]);
    expect(read.map((s) => s.id)).toEqual(['abc_DEF-123', 'two']);
    expect(read[0].version).toBe(2);
  });

  test('is empty when it is not a list, and cut at the limit', () => {
    expect(validSubscriptions(undefined)).toEqual([]);
    expect(validSubscriptions({ 0: sub() })).toEqual([]);
    const many = Array.from({ length: SUBSCRIPTIONS_MAX + 5 }, (_, i) => sub({ id: `t${i}` }));
    expect(validSubscriptions(many)).toHaveLength(SUBSCRIPTIONS_MAX);
  });

  test('keeps the versions in order: latest is never below the version held, seen lies between', () => {
    const [a, b, c] = validSubscriptions([
      sub({ version: 4, latestVersion: 2, seenVersion: 1 }),
      sub({ id: 'b', version: 2, latestVersion: 6, seenVersion: 99 }),
      { ...sub({ id: 'c', version: 2 }), latestVersion: 'x', seenVersion: null, uses: -3 },
    ]);
    expect([a.version, a.latestVersion, a.seenVersion]).toEqual([4, 4, 4]);
    expect([b.version, b.latestVersion, b.seenVersion]).toEqual([2, 6, 6]);
    expect([c.latestVersion, c.seenVersion, c.uses]).toEqual([2, 2, 0]);
  });

  test('a profile validates its list, and a profile with none has none', () => {
    expect(defaultProfile().subscriptions).toEqual([]);
    expect(validateProfile({}, 10).subscriptions).toEqual([]);
    expect(validateProfile({ subscriptions: [sub(), 'junk'] }, 10).subscriptions).toEqual([sub()]);
  });
});
