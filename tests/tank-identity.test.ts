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

  test('a remembered identity follows a tank edited in place', () => {
    const tank = designOf(codeOf(0, true, true));
    const fresh = () => tankIdentity(structuredClone(tank));
    const before = tankIdentity(tank);
    expect(tankIdentity(tank)).toBe(before);
    // Moved, turned, hit size, role and code changed on the same objects: each is seen at once.
    tank.parts[0].x = 20;
    expect(tankIdentity(tank)).not.toBe(before);
    expect(tankIdentity(tank)).toBe(fresh());
    tank.parts[0].rotation = 90;
    expect(tankIdentity(tank)).toBe(fresh());
    tank.parts[0].hit = 2;
    expect(tankIdentity(tank)).toBe(fresh());
    tank.sourceCode = undefined;
    expect(tankIdentity(tank)).toBe(fresh());
    tank.avatar = false;
    expect(tankIdentity(tank)).toBe(fresh());
    tank.parts[0].x = Number.NaN;
    expect(tankIdentity(tank)).toBeUndefined();
    tank.parts[0].x = 0;
    tank.parts[0].rotation = 0;
    delete tank.parts[0].hit;
    tank.parts.push({ ...tank.parts[0], key: 'part-1', x: 30 });
    expect(tankIdentity(tank)).toBe(fresh());
    tank.parts.pop();
    tank.avatar = true;
    tank.sourceCode = codeOf(0, true, true);
    expect(tankIdentity(tank)).toBe(before);
  });
});

// The order of the parts counts (draw order, gun order, hit ties) except for a Radar or Health
// Readout next to a part they do not overlap and are not equally far from the centre.
describe('part order in the identity', () => {
  const at = (type: number, x: number, y = 0) => ({
    type,
    x,
    y,
    rotation: 0,
    scale: 10000,
    twin: -1,
  });
  const body = at(1003, 0);
  const codeFor = (...parts: ReturnType<typeof at>[]) =>
    encodeBuildCode({ player: true, enemy: false, parts: [body, ...parts] });
  const same = (a: string, b: string) => {
    expect(tankIdentity(designOf(a))).toBeDefined();
    expect(tankIdentity(designOf(a)) === tankIdentity(designOf(b))).toBe(true);
    expect(codeTankIdentity(a) === codeTankIdentity(b)).toBe(true);
    expect(codeTankIdentity(a)).toBe(tankIdentity(designOf(a)));
    expect(codeTankIdentity(b)).toBe(tankIdentity(designOf(b)));
  };
  const other = (a: string, b: string) => {
    expect(tankIdentity(designOf(a))).not.toBe(tankIdentity(designOf(b)));
    expect(codeTankIdentity(a)).not.toBe(codeTankIdentity(b));
  };

  test('a radar and a health readout apart, at other distances, swap freely', () => {
    const radar = at(5001, -5000),
      readout = at(5002, 3000);
    same(codeFor(radar, readout), codeFor(readout, radar));
  });

  test('a radar swapped with a weapon far away is the same tank', () => {
    const radar = at(5001, -5000),
      gun = at(2001, 3000);
    same(codeFor(radar, gun), codeFor(gun, radar));
  });

  test('the same pair drawn over each other is another tank', () => {
    const radar = at(5001, 1000),
      readout = at(5002, 1500);
    other(codeFor(radar, readout), codeFor(readout, radar));
  });

  test('two weapons swapped are another tank', () => {
    const a = at(2001, -5000),
      b = at(2002, 3000);
    other(codeFor(a, b), codeFor(b, a));
  });

  test('two body parts swapped are another tank', () => {
    const a = at(1003, -5000),
      b = at(1002, 3000);
    other(codeFor(a, b), codeFor(b, a));
  });

  test('equally far from the centre is another tank', () => {
    const radar = at(5001, -3000),
      readout = at(5002, 3000);
    other(codeFor(radar, readout), codeFor(readout, radar));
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
