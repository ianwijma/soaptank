import { describe, expect, test } from 'bun:test';
import type { Subscription } from '../src/game/core/subscriptions';
import { codeTankIdentity, tankIdentity, uniqueTanks } from '../src/game/core/tank-identity';
import { decodeBuildCode, encodeBuildCode } from '../src/game/core/tank-code-v2';
import { designFromBuild } from '../src/game/services/tank-code-build';
import { subscriptionDesign } from '../src/game/services/workshop-library';

// One identity for "the same tank held twice" (docs/decisions.md 179): roles and parts, never the
// name, id or author.

const part = (x: number) => ({ type: 1003, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const codeOf = (x: number, player = true, enemy = false) =>
  encodeBuildCode({ player, enemy, parts: [part(x)] });
const designOf = (code: string) => designFromBuild(decodeBuildCode(code), code);
const subscription = (code: string): Subscription => ({
  id: 'abc',
  version: 1,
  code,
  name: 'First Tank',
  handle: 'someone',
  latestVersion: 1,
  seenVersion: 1,
  uses: 0,
});

describe('tankIdentity', () => {
  test('name, id and author do not matter', () => {
    const code = codeOf(0);
    const a = { ...designOf(code), id: 'L10000001', name: 'First Tank', author: 'me' };
    const b = { ...designOf(code), id: 'workshop:abc', name: 'Other', author: 'you' };
    expect(tankIdentity(a)).toBeDefined();
    expect(tankIdentity(a)).toBe(tankIdentity(b));
  });

  test('one part moved is another tank', () => {
    expect(tankIdentity(designOf(codeOf(0)))).not.toBe(tankIdentity(designOf(codeOf(20))));
  });

  test('other roles are another tank', () => {
    expect(tankIdentity(designOf(codeOf(0, true, false)))).not.toBe(
      tankIdentity(designOf(codeOf(0, false, true))),
    );
    expect(tankIdentity(designOf(codeOf(0, true, true)))).not.toBe(
      tankIdentity(designOf(codeOf(0, true, false))),
    );
  });

  test('a code held as a subscription has the identity of the design it makes', () => {
    for (const code of [codeOf(0), codeOf(20, false, true), codeOf(0, true, true)]) {
      const design = subscriptionDesign(subscription(code))!;
      expect(codeTankIdentity(code)).toBeDefined();
      expect(codeTankIdentity(code)).toBe(tankIdentity(design));
    }
    expect(codeTankIdentity('not a code')).toBeUndefined();
  });
});

describe('uniqueTanks', () => {
  test('keeps the first of each identity, always keeps an item with none, keeps the order', () => {
    const items = [
      { n: 1, id: 'a' },
      { n: 2, id: 'b' },
      { n: 3, id: 'a' },
      { n: 4, id: undefined },
      { n: 5, id: undefined },
      { n: 6, id: 'b' },
    ];
    expect(uniqueTanks(items, (item) => item.id).map((item) => item.n)).toEqual([1, 2, 4, 5]);
  });
});
