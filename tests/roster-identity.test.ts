import { expect, test } from 'bun:test';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { Random } from '../src/game/core/math';
import { tankRosterIdentity } from '../src/game/core/tank-identity';
import { AVATARS, BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';
import { decodeTankCode, encodeTankCode, encryptedTankCode } from '../src/game/services/tank-code';
import { createTank } from '../src/game/simulation/tank';
import { UnitRoster } from '../src/game/simulation/waves';

function sampleDesign(): TankDesign {
  const design = { ...STARTER, parts: STARTER.parts.map((part) => ({ ...part })) };
  delete design.sourceCode;
  return design;
}
function emptyRoster() {
  const roster = new UnitRoster(new Random(11));
  roster.units.clear();
  return roster;
}

test('every built-in design carries a tank code, and its roster identity is its ID and that code', () => {
  const builtin = [AVATARS, ENEMIES, BOSSES].flat();
  expect(builtin).toHaveLength(82);
  for (const design of builtin) {
    // Compare booleans so a failed assertion cannot dump long codes.
    expect(typeof design.sourceCode === 'string').toBe(true);
    expect(tankRosterIdentity(design) === `${design.id}:${design.sourceCode}`).toBe(true);
  }
  expect(new Set(builtin.map(tankRosterIdentity)).size).toBe(builtin.length);
});

test('decoding a tank code gives the trimmed new code, with the ID of its build, as the roster identity', async () => {
  const code = await encodeTankCode(STARTER);
  const decoded = await decodeTankCode(`\n ${code} \n`);
  expect(decoded.sourceCode === code).toBe(true);
  expect(tankRosterIdentity(decoded) === `${decoded.id}:${code}`).toBe(true);
  // An old code is converted: the tank is known by the new code of its build.
  const old = await decodeTankCode(`\n ${await encryptedTankCode.encode(STARTER)} \n`);
  expect(old.sourceCode === code).toBe(true);
  expect(tankRosterIdentity(old) === `${old.id}:${code}`).toBe(true);
});

test('a pasted copy of a built-in tank is not that tank in the roster, and the same paste twice is one tank', async () => {
  const roster = emptyRoster();
  roster.units.set('Fighter', [STARTER]);
  const first = await decodeTankCode(STARTER.sourceCode!);
  const second = await decodeTankCode(`\n ${STARTER.sourceCode} \n`);
  expect(first.sourceCode === STARTER.sourceCode).toBe(true);
  expect(tankRosterIdentity(first) === tankRosterIdentity(STARTER)).toBe(false);
  expect(roster.lookupKey(tankRosterIdentity(first))).toBe('');
  expect(roster.lookupKey(tankRosterIdentity(STARTER))).toBe('Fighter');
  expect(tankRosterIdentity(first) === tankRosterIdentity(second)).toBe(true);
});

test('canonical identity includes every design field rather than only ID or weapon points', () => {
  const design = sampleDesign();
  const identity = tankRosterIdentity(design);
  const changes: Partial<TankDesign>[] = [
    { id: `${design.id}-different` },
    { name: `${design.name}-different` },
    { author: `${design.author}-different` },
    { avatar: !design.avatar },
    { classId: 2 },
    { life: design.life + 1 },
    { reward: design.reward + 1 },
    { speed: design.speed + 0.1 },
    { difficulty: design.difficulty + 1 },
  ];
  for (const change of changes)
    expect(tankRosterIdentity({ ...design, ...change }) !== identity).toBe(true);
});

test('canonical identity includes every part field and preserves authored part order', () => {
  const design = sampleDesign();
  const identity = tankRosterIdentity(design);
  const first = design.parts[0];
  const changes: Partial<TankPart>[] = [
    { key: `${first.key}-different` },
    { type: first.type + 1 },
    { twin: `${first.twin}-different` },
    { x: first.x + 1 },
    { y: first.y + 1 },
    { rotation: first.rotation + 1 },
    { scale: first.scale + 0.1 },
    { radius: first.radius + 1 },
  ];
  for (const change of changes)
    expect(
      tankRosterIdentity({
        ...design,
        parts: [{ ...first, ...change }, ...design.parts.slice(1)],
      }) !== identity,
    ).toBe(true);
  expect(tankRosterIdentity({ ...design, parts: [...design.parts].reverse() }) !== identity).toBe(
    true,
  );
});

test('canonical identity ignores JavaScript property insertion order', () => {
  const design = sampleDesign();
  const reordered = Object.fromEntries(Object.entries(design).reverse()) as unknown as TankDesign;
  reordered.parts = design.parts.map(
    (part) => Object.fromEntries(Object.entries(part).reverse()) as unknown as TankPart,
  );
  expect(tankRosterIdentity(design) === tankRosterIdentity(reordered)).toBe(true);
});

test('roster lookup distinguishes duplicate IDs with different design contents', () => {
  const roster = emptyRoster();
  const first = sampleDesign(),
    second = { ...first, life: first.life + 20 };
  roster.units.set('TinyDeadHead', [first]);
  roster.units.set('HeavyMiniBoss', [second]);
  expect(roster.lookupKey(tankRosterIdentity(first))).toBe('TinyDeadHead');
  expect(roster.lookupKey(tankRosterIdentity(second))).toBe('HeavyMiniBoss');
  expect(roster.lookupKey(tankRosterIdentity({ ...first, name: 'not loaded' }))).toBe('');
});

test('roster lookup distinguishes identical decoded content supplied under different stored codes', () => {
  const roster = emptyRoster();
  const first = { ...sampleDesign(), sourceCode: 'code-data-one' },
    second = { ...first, sourceCode: 'code-data-two' };
  roster.units.set('Fighter', [first]);
  roster.units.set('HeavyMiniBoss', [second]);
  expect(roster.lookupKey(tankRosterIdentity(first))).toBe('Fighter');
  expect(roster.lookupKey(tankRosterIdentity(second))).toBe('HeavyMiniBoss');
  expect(tankRosterIdentity(first) === tankRosterIdentity(second)).toBe(false);
});

test('roster lookup returns the first exact match in lexicographic KEY order', () => {
  const roster = emptyRoster(),
    tank = sampleDesign();
  roster.units.set('TinyDeadHead', [tank]);
  roster.units.set('HeavyMiniBoss', [{ ...tank }]);
  roster.units.set('Balanced', [{ ...tank }]);
  expect(roster.lookupKey(tankRosterIdentity(tank))).toBe('Balanced');
});

test('a tank caches birth roster identity despite later health, body and design metadata changes', () => {
  const design = sampleDesign(),
    roster = emptyRoster();
  roster.units.set('HeavyMiniBoss', [
    { ...design, parts: design.parts.map((part) => ({ ...part })) },
  ]);
  const tank = createTank(1, design, 'enemy');
  const identity = tank.rosterIdentity;
  tank.life = 1;
  tank.design.reward = 0;
  tank.design.parts.splice(0, 1);
  tank.hiddenParts.add('hidden-body');
  tank.design.name = 'mutated live tank';
  expect(tank.rosterIdentity === identity).toBe(true);
  expect(tankRosterIdentity(tank.design) === identity).toBe(false);
  expect(roster.lookupKey(tank.rosterIdentity)).toBe('HeavyMiniBoss');
});

test('a tank retains its imported birth DATA even when its live code metadata is replaced', () => {
  const design = { ...sampleDesign(), sourceCode: 'birth-data' },
    tank = createTank(1, design, 'enemy');
  design.sourceCode = 'replacement-data';
  expect(tank.rosterIdentity).toBe('birth-data');
  expect(tankRosterIdentity(tank.design)).toBe('replacement-data');
});
