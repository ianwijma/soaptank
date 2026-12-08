import { describe, expect, test } from 'bun:test';
import { arenaShare } from '../src/game/core/arena-share';
import { defaultProfile } from '../src/game/core/profile-validation';
import { canonicalBuild, marksOfDesign } from '../src/game/core/tank-build';
import {
  codeIdentity,
  editedLink,
  ownShare,
  partsIdentity,
  recordPublished,
  validPublished,
} from '../src/game/core/published';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { TankDesign } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';

// What Share gives (docs/v2-plan.md, section 4, "Share button"; step 9, rows D5 and F5): the
// workshop link while a published tank is still the version published, else its code.

const own = (id: string): TankDesign => ({ ...STARTER, id, name: id });
const moved = (tank: TankDesign): TankDesign => ({
  ...tank,
  parts: tank.parts.map((part, at) => (at === 0 ? { ...part, x: part.x + 5 } : part)),
});
const CODE = encodeBuildCode({
  enemy: true,
  player: false,
  parts: [{ type: 1003, x: 0, y: 0, rotation: 0, scale: 10000, twin: -1 }],
});
const sub = (id: string, version: number): Subscription => ({
  id,
  version,
  code: CODE,
  name: id,
  handle: null,
  latestVersion: version,
  seenVersion: version,
  uses: 0,
});

describe("the identity of a tank's parts", () => {
  test('is the same for the same parts, whatever the name, id or author, and differs when a part moves', () => {
    const a = partsIdentity(own('L1'));
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(partsIdentity({ ...own('L9'), name: 'Other', author: 'Someone' })).toBe(a);
    expect(partsIdentity(moved(own('L1')))).not.toBe(a);
  });
  test('is none for parts that cannot be a build', () => {
    expect(partsIdentity({ parts: [{ ...STARTER.parts[0], scale: Number.NaN }] })).toBeUndefined();
  });
});

describe("what Share gives for a tank of the player's own", () => {
  const tank = own('L1');
  const base = { ...defaultProfile(), tanks: [tank, own('L2')] };
  const published = recordPublished(base, 'L1', 'pops', 2, 'Pops', partsIdentity(tank));

  test('a tank never published gives its code', () => {
    expect(ownShare(undefined, tank)).toEqual({ kind: 'code', reason: 'unpublished' });
    expect(ownShare(editedLink(base, { initialId: 'L1' }), tank)).toEqual({
      kind: 'code',
      reason: 'unpublished',
    });
  });
  test('a published tank still as it was published gives the link, and a changed one its code', () => {
    const link = editedLink(published, { initialId: 'L1' });
    expect(ownShare(link, tank)).toEqual({ kind: 'link', id: 'pops', version: 2 });
    // The name is not part of it: the published name is permanent and the library's may differ.
    expect(ownShare(link, { ...tank, name: 'Renamed' })).toEqual({
      kind: 'link',
      id: 'pops',
      version: 2,
    });
    expect(ownShare(link, moved(tank))).toEqual({ kind: 'code', reason: 'changed' });
  });
  test('a save moves the link to the saved tank and keeps what was published: a changed save gives the code', () => {
    const changed = { ...moved(tank), id: 'L2' };
    const saved = recordPublished(published, 'L2', 'pops', 2);
    const link = editedLink(saved, { initialId: 'L2' });
    expect(link?.identity).toBe(partsIdentity(tank));
    expect(ownShare(link, changed)).toEqual({ kind: 'code', reason: 'changed' });
    expect(ownShare(link, { ...tank, id: 'L2' })).toEqual({ kind: 'link', id: 'pops', version: 2 });
    // A new version publishes new parts: the link now stands for them.
    const next = recordPublished(saved, 'L2', 'pops', 3, undefined, partsIdentity(changed));
    expect(ownShare(editedLink(next, { initialId: 'L2' }), changed)).toEqual({
      kind: 'link',
      id: 'pops',
      version: 3,
    });
  });
  test('a link made before identities were kept counts as unchanged, and a bad identity is not kept', () => {
    const old = { id: 'pops', localId: 'L1', version: 1 };
    expect(ownShare(old, moved(tank))).toEqual({ kind: 'link', id: 'pops', version: 1 });
    expect(recordPublished(base, 'L1', 'pops', 1, undefined, 'not a hash').published).toEqual([
      old,
    ]);
  });
  test('the identity survives the profile being read back, and only as a 32-digit hash', () => {
    expect(validPublished(published.published, base.tanks)).toEqual(published.published);
    const forged = [{ ...published.published[0], identity: 'x'.repeat(32) }];
    expect(validPublished(forged, base.tanks)[0]).not.toHaveProperty('identity');
  });
});

describe("what the arena's Share gives", () => {
  const tank = own('L1');
  // A subscription holding the starter's build, so the tank it makes is the starter's parts.
  const held: Subscription = {
    ...sub('held', 4),
    code: encodeBuildCode(canonicalBuild(STARTER.parts, marksOfDesign(true))),
  };
  const profile = recordPublished(
    { ...defaultProfile(), tanks: [tank], subscriptions: [held] },
    'L1',
    'pops',
    2,
    'Pops',
    partsIdentity(tank),
  );
  const subscribed = { ...tank, id: 'workshop:held' };

  test('a workshop tank opened by its address gives that address, version and all', () => {
    expect(arenaShare(profile, tank, '\u0000workshop:abc@3')).toEqual({
      path: '/arena?tank=abc&version=3',
    });
    expect(arenaShare(profile, tank, '\u0000workshop:abc')).toEqual({ path: '/arena?tank=abc' });
  });
  test('a subscribed tank gives the version held, however it was opened', () => {
    expect(arenaShare(profile, subscribed, null)).toEqual({ path: '/arena?tank=held&version=4' });
    expect(arenaShare(profile, subscribed, '\u0000workshop:held')).toEqual({
      path: '/arena?tank=held&version=4',
    });
    expect(arenaShare(profile, subscribed, '\u0000workshop:held@6')).toEqual({
      path: '/arena?tank=held&version=6',
    });
  });
  test('the link names the opponent standing in the field too (decision 3)', () => {
    const foe = '\u0000workshop:foe@2';
    expect(arenaShare(profile, tank, '\u0000workshop:abc@3', foe)).toEqual({
      path: '/arena?tank=abc&version=3&enemy=foe&enemy-version=2',
    });
    expect(arenaShare(profile, tank, null, '\u0000workshop:foe')).toEqual({
      path: '/arena?tank=pops&enemy=foe',
    });
    expect(arenaShare(profile, subscribed, null, foe)).toEqual({
      path: '/arena?tank=held&version=4&enemy=foe&enemy-version=2',
    });
    // Nothing chosen to drive: the opponent alone is the link.
    expect(arenaShare(profile, tank, null, foe, false)).toEqual({
      path: '/arena?enemy=foe&enemy-version=2',
    });
    // A driven tank with no link is shared as its code, whatever stands against it.
    expect(arenaShare(profile, moved(tank), null, foe)).toEqual({ reason: 'changed' });
    expect(arenaShare(profile, own('L9'), null, foe)).toEqual({ reason: 'unpublished' });
  });
  test('an edited copy of a subscribed tank, or a version before the one held, is not that tank', () => {
    expect(arenaShare(profile, moved(subscribed), null)).toEqual({ reason: 'unpublished' });
    const older = { ...subscribed, parts: moved(tank).parts };
    expect(arenaShare(profile, older, null)).toEqual({ reason: 'unpublished' });
    // No longer subscribed: nothing names it.
    expect(arenaShare({ ...profile, subscriptions: [] }, subscribed, null)).toEqual({
      reason: 'unpublished',
    });
  });
  test('an own published tank gives the published tank, and a changed one its code', () => {
    expect(arenaShare(profile, tank, null)).toEqual({ path: '/arena?tank=pops' });
    expect(arenaShare(profile, moved(tank), null)).toEqual({ reason: 'changed' });
    expect(arenaShare(profile, own('L7'), null)).toEqual({ reason: 'unpublished' });
  });
  test('an own tank opened by its workshop id is the library copy: changed since gives the code', () => {
    const key = '\u0000workshop:pops';
    expect(arenaShare(profile, tank, key)).toEqual({ path: '/arena?tank=pops' });
    expect(arenaShare(profile, moved(tank), key)).toEqual({ reason: 'changed' });
    // A version named is that version of the workshop's tank, whatever the library holds.
    expect(arenaShare(profile, moved(tank), '\u0000workshop:pops@1')).toEqual({
      path: '/arena?tank=pops&version=1',
    });
  });
});

describe('a publish that could not be given an identity', () => {
  test('drops the one of the older version, and a missing one keeps it', () => {
    const tank = own('L1');
    const base = { ...defaultProfile(), tanks: [tank] };
    const first = recordPublished(base, 'L1', 'pops', 1, undefined, partsIdentity(tank));
    expect(first.published[0]!.identity).toBe(partsIdentity(tank));
    expect(recordPublished(first, 'L1', 'pops', 2).published[0]!.identity).toBe(
      partsIdentity(tank),
    );
    expect(
      recordPublished(first, 'L1', 'pops', 2, undefined, null).published[0],
    ).not.toHaveProperty('identity');
  });
});

describe('the identity of a subscription code', () => {
  test('is the identity of the tank the code makes, whatever the roles the code marks', () => {
    for (const player of [true, false]) {
      const build = canonicalBuild(STARTER.parts, { enemy: !player, player });
      expect(codeIdentity(encodeBuildCode(build))).toBe(partsIdentity(STARTER));
    }
    expect(codeIdentity('not a code')).toBeUndefined();
  });
});
