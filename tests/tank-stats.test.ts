import { describe, expect, test } from 'bun:test';
import { TIERS } from '../src/game/core/tiers';
import { AVATARS, BOSSES, ENEMIES } from '../src/game/data/catalog';
import { bodySize } from '../src/game/simulation/body-size';
import { difficulty } from '../src/game/data/catalog';
import {
  DENSITY_CAP,
  HEALTH_DIVISOR,
  ENEMY_TIER_SPEED,
  MAX_HEALTH,
  MAX_REWARD,
  PLAYER_HEALTH_FACTOR,
  STAT_FORMULA_VERSION,
  WEAPON_LOAD_CAP,
  tankStats,
  weaponPointsAllowed,
  type StatPart,
  type TankRole,
} from '../src/game/simulation/tank-stats';

const at = (type: number, x: number, y: number, scale = 1): StatPart => ({
  type,
  x,
  y,
  rotation: 0,
  scale,
});
const grid = (count: number, spacing: number, type: number, scale: number) => {
  const side = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, i) =>
    at(
      type,
      (i % side) * spacing - (side * spacing) / 2,
      Math.floor(i / side) * spacing - (side * spacing) / 2,
      scale,
    ),
  );
};
/** `count` parts on a grid `columns` wide, centered on (0, 0), moved by `offset`. */
const patch = (
  count: number,
  columns: number,
  spacing: number,
  type: number,
  scale: number,
  offset = 0,
) => {
  const rows = Math.ceil(count / columns);
  return Array.from({ length: count }, (_, i) =>
    at(
      type,
      ((i % columns) - (columns - 1) / 2) * spacing + offset,
      (Math.floor(i / columns) - (rows - 1) / 2) * spacing + offset,
      scale,
    ),
  );
};
/** A huge base bubble at the largest scale with three rotating machine guns (21 weapon points). */
const base = (): StatPart[] => [
  at(1005, 0, 0, 3),
  ...Array.from({ length: 3 }, () => at(4015, 0, 0)),
];
/** `count` parts on a circle around (0, 0), positions rounded to hundredths. */
const ring = (count: number, radius: number, type: number, scale: number) =>
  Array.from({ length: count }, (_, i) =>
    at(
      type,
      Math.round(radius * Math.cos((2 * Math.PI * i) / count) * 100) / 100,
      Math.round(radius * Math.sin((2 * Math.PI * i) / count) * 100) / 100,
      scale,
    ),
  );
/** A 5 by 5 grid of small bubbles 22 apart around (0, 0), `copies` on every spot. */
const grid5 = (copies: number) =>
  Array.from({ length: 25 * copies }, (_, i) =>
    at(1001, ((i % 25) % 5) * 22 - 44, Math.floor((i % 25) / 5) * 22 - 44, 1),
  );
/** Bubbles that cover only cells the base bubble already covers (third review, finding 1). */
const HIDDEN_UNDER_BASE: Record<string, StatPart[]> = {
  ring: ring(396, 75, 1001, 2),
  chain: Array.from({ length: 152 }, (_, i) => at(1001, i - 75, 0, 3)),
  nested: Array.from({ length: 30 }, (_, i) => at(1005, 0, 0, 2.99 - (2.98 * i) / 29)),
  'grid, one per spot': grid5(1),
  'grid, 15 per spot': grid5(15),
};
const SYNTHETIC: Record<string, StatPart[]> = {
  'stack-100-huge': Array.from({ length: 100 }, () => at(1005, 0, 0)),
  'scatter-100-tiny': grid(100, 12, 1001, 0.37),
  'one-bubble-6-mg': [at(1001, 0, 0), ...Array.from({ length: 6 }, () => at(4015, 0, 0))],
  'monster-400': [
    ...grid(300, 30, 1001, 0.8).map((p) => ({
      ...p,
      type: [1001, 1002, 1003, 1004][((Math.abs(p.x + p.y) / 30) % 4) | 0],
    })),
    ...Array.from({ length: 100 }, (_, i) => at(i % 2 ? 2001 : 4015, 0, 0)),
  ],
  // 399 near-invisible bubbles spread inside one huge base bubble.
  'hidden-399-dots': [at(1005, 0, 0), ...patch(399, 21, 1.5, 1001, 0.01, 0.5)],
  // 99 bubbles of the smallest size a built-in tank uses, spread inside one huge base bubble.
  'hidden-99-small': [at(1005, 0, 0), ...patch(99, 11, 4, 1201, 0.5)],
  // 396 small bubbles on a ring fully inside a huge armed base bubble.
  'hidden-ring-396': [...base(), ...HIDDEN_UNDER_BASE.ring],
};

const TANKS = [...AVATARS, ...ENEMIES];
const byId = (id: string) => {
  const tank = TANKS.find((t) => t.id === id);
  if (!tank) throw new Error(`no tank ${id}`);
  return tank.parts;
};
const stats = (parts: readonly StatPart[], role: TankRole) => tankStats({ parts, role });

// Stored examples (k-fit SPEC-v3.md, generated from formulas-v3.ts, not from tankStats): a formula
// change must change these on purpose, together with STAT_FORMULA_VERSION. One player tank of
// every tier pins the player speed and turn rate. Columns: size, tier, health, speed, turnRate,
// facing, reward, gp, difficulty.
type Row = [number, number, number, number, number, 'aim' | 'velocity', number, number, number];
const BUILT_IN_EXAMPLES: [string, string, TankRole, Row][] = [
  ['Basic Tank', 'A10000063', 'player', [1240, 1, 50, 1, 1.5, 'aim', 1, 1, 0]],
  ['Sturdy', 'A10000039', 'player', [3588, 2, 50, 0.9, 1.35, 'aim', 6, 2, 1]],
  ['Merciless', 'A10000054', 'player', [10569, 3, 536, 0.8, 1.2, 'aim', 115, 16, 11]],
  ['Hellbug', 'A10000043', 'player', [12721, 4, 238, 0.45, 0.675, 'velocity', 64, 10, 7]],
  ['Battle-Bubble II', 'A10000067', 'player', [23780, 5, 382, 0.4, 0.6, 'velocity', 131, 18, 12]],
  ['The Forsaken', 'A10000068', 'player', [29936, 6, 884, 0.3, 0.45, 'velocity', 191, 25, 17]],
  ['Whispy', 'E10000034', 'enemy', [376, 1, 2, 2.8, 4.2, 'velocity', 1, 0, 0]],
  ['Loki', 'E10000047', 'enemy', [6074, 2, 99, 0.9, 1.35, 'velocity', 57, 13, 9]],
  ['Pillbug', 'L10000067', 'enemy', [5356, 2, 8, 0.9, 1.35, 'velocity', 2, 0, 0]],
  ['Cruiser', 'E10000051', 'enemy', [9055, 3, 110, 0.5, 0.75, 'velocity', 44, 9, 6]],
  ['Biomass', 'E10000042', 'enemy', [12492, 4, 260, 0.2, 0.3, 'velocity', 93, 13, 9]],
  ['Ajax', 'E10000052', 'enemy', [27293, 5, 361, 0.2, 0.3, 'velocity', 146, 18, 13]],
];
const SYNTHETIC_EXAMPLES: [string, TankRole, Row][] = [
  ['stack-100-huge', 'enemy', [3491, 2, 1, 0.9, 1.35, 'velocity', 1, 0, -1]],
  ['stack-100-huge', 'player', [3491, 2, 50, 0.9, 1.35, 'aim', 1, 0, -1]],
  ['scatter-100-tiny', 'enemy', [3200, 1, 37, 2.8, 4.2, 'velocity', 5, 0, 1]],
  ['scatter-100-tiny', 'player', [3200, 1, 103, 1, 1.5, 'aim', 5, 0, 1]],
  ['one-bubble-6-mg', 'enemy', [180, 1, 1, 2.8, 4.2, 'velocity', 1, 42, 30]],
  ['one-bubble-6-mg', 'player', [180, 1, 50, 1, 1.5, 'aim', 1, 42, 30]],
  ['monster-400', 'enemy', [200902, 8, 2500, 0.08, 0.12, 'velocity', 500, 400, 246]],
  ['monster-400', 'player', [200902, 8, 2500, 0.17, 0.255, 'velocity', 500, 400, 246]],
  ['hidden-399-dots', 'enemy', [3491, 2, 1, 0.9, 1.35, 'velocity', 1, 0, -1]],
  ['hidden-399-dots', 'player', [3491, 2, 50, 0.9, 1.35, 'aim', 1, 0, -1]],
  ['hidden-99-small', 'enemy', [3491, 2, 1, 0.9, 1.35, 'velocity', 1, 0, -1]],
  ['hidden-99-small', 'player', [3491, 2, 50, 0.9, 1.35, 'aim', 1, 0, -1]],
  ['hidden-ring-396', 'enemy', [30622, 6, 16, 0.15, 0.225, 'velocity', 16, 21, 12]],
  ['hidden-ring-396', 'player', [30622, 6, 50, 0.3, 0.45, 'velocity', 16, 21, 12]],
];
const expected = (row: Row) => ({
  version: 2,
  size: row[0],
  tier: row[1],
  health: row[2],
  speed: row[3],
  turnRate: row[4],
  facing: row[5],
  reward: row[6],
  weaponPoints: row[7],
  difficulty: row[8],
});

// Today's player speed factor per tier (tiers.json), written out: changing it changes the stats
// of formula version 1, so it must show here.
const PLAYER_SPEED = [1, 0.9, 0.8, 0.45, 0.4, 0.3, 0.225, 0.17];
const PLAYER_TURN_RATE = [1.5, 1.35, 1.2, 0.675, 0.6, 0.45, 0.3375, 0.255];

// The 49 built-in enemies in the enemy role: name -> [health, speed, reward, difficulty].
// Written out so that any formula change shows as a diff of this table.
const ENEMY_SNAPSHOT: Record<string, [number, number, number, number]> = {
  Bastion: [643, 0.11, 351, 23],
  Skybreaker: [643, 0.11, 293, 19],
  Warlord: [1104, 0.11, 500, 36],
  Colossus: [1103, 0.08, 500, 31],
  Tempest: [1103, 0.08, 473, 24],
  Leviathan: [2267, 0.08, 500, 45],
  Loki: [99, 0.9, 57, 9],
  Biomass: [260, 0.2, 93, 9],
  'Silent Killer': [25, 2.8, 13, 4],
  'Flittering Terror': [5, 2.8, 3, 0],
  'Blade Runner': [3, 2.8, 3, 1],
  'Plan B': [20, 2.8, 12, 4],
  Payload: [10, 2.8, 5, 1],
  Talon: [26, 2.8, 22, 6],
  Icarus: [25, 2.8, 15, 4],
  'Circle and Shoot': [7, 2.8, 3, 1],
  'Double Blaster': [17, 2.8, 6, 2],
  Repulsor: [9, 2.8, 5, 1],
  Whispy: [2, 2.8, 1, 0],
  Floaty: [1, 2.8, 1, -1],
  'Carrier Fighter': [8, 2.8, 3, 1],
  'Horned Tank': [16, 2.8, 15, 5],
  Impaled: [11, 2.8, 5, 1],
  Disgusted: [27, 2.8, 10, 2],
  'Decoy Tank': [4, 2.8, 2, 1],
  Swift: [3, 2.8, 1, 0],
  Tester: [3, 2.8, 1, 0],
  'Tester Tiny': [2, 2.8, 1, 0],
  Squirt: [2, 2.8, 1, 0],
  Rockets: [11, 2.8, 6, 2],
  Gnat: [4, 2.8, 2, 1],
  Deadhead: [3, 2.8, 1, 0],
  Moebus: [11, 2.8, 3, 0],
  'Double Barrel': [7, 2.8, 4, 1],
  Rocketz: [22, 0.9, 9, 2],
  Incoming: [48, 0.9, 19, 4],
  'Blind Wrath': [33, 0.9, 9, 2],
  'Hide and Seek': [21, 0.9, 7, 2],
  'Sticky Again': [22, 0.9, 7, 2],
  Returned: [19, 0.9, 7, 1],
  Healer: [23, 0.9, 7, 2],
  'Quil-Bug': [30, 0.9, 29, 7],
  Cruiser: [110, 0.5, 44, 6],
  'Fully Loaded': [89, 0.5, 29, 4],
  Widower: [51, 0.5, 16, 3],
  'Stun and Kill': [63, 0.5, 21, 4],
  Ajax: [361, 0.2, 146, 13],
  'Pew Pew': [6, 2.8, 3, 1],
  Pillbug: [8, 0.9, 2, 0],
};

describe('stored examples', () => {
  test('the formula version is 2', () => {
    expect(STAT_FORMULA_VERSION).toBe(2);
  });
  for (const [name, id, role, row] of BUILT_IN_EXAMPLES)
    test(`${name} as ${role}`, () => {
      expect(stats(byId(id), role)).toEqual(expected(row));
    });
  for (const [name, role, row] of SYNTHETIC_EXAMPLES)
    test(`${name} as ${role}`, () => {
      expect(stats(SYNTHETIC[name], role)).toEqual(expected(row));
    });
  test('there are 26 examples, with a player tank of every tier', () => {
    expect(BUILT_IN_EXAMPLES.length + SYNTHETIC_EXAMPLES.length).toBe(26);
    const playerTiers = BUILT_IN_EXAMPLES.filter((e) => e[2] === 'player').map((e) => e[3][1]);
    expect(playerTiers).toEqual([1, 2, 3, 4, 5, 6]);
    for (const [, , role, row] of BUILT_IN_EXAMPLES)
      if (role === 'player') {
        expect(row[3]).toBe(PLAYER_SPEED[row[1] - 1]);
        expect(row[4]).toBe(PLAYER_TURN_RATE[row[1] - 1]);
      }
  });
});

describe('built-in tanks', () => {
  test('the tier equals the stored class, and the size is bodySize', () => {
    const all = [...AVATARS, ...ENEMIES, ...BOSSES];
    expect(all.length).toBe(82);
    for (const tank of all) {
      const result = stats(tank.parts, tank.avatar ? 'player' : 'enemy');
      // The boss keeps its hand-set class 6; its build calculates to tier 8 (decision 49).
      expect(result.tier).toBe(BOSSES.includes(tank) ? 8 : tank.classId);
      expect(result.size).toBe(bodySize(tank.parts));
    }
  });
  test('players move at the player speed of their tier, which is today’s', () => {
    expect(TIERS.map((t) => t.speed)).toEqual(PLAYER_SPEED);
    expect(AVATARS.length).toBe(31);
    for (const tank of AVATARS) {
      const result = stats(tank.parts, 'player');
      expect(result.speed).toBe(PLAYER_SPEED[tank.classId - 1]);
      expect(result.turnRate).toBe(PLAYER_TURN_RATE[tank.classId - 1]);
      expect(result.facing).toBe(tank.classId <= 3 ? 'aim' : 'velocity');
    }
  });
  test('the weapon load caps are the level-6 gun budgets of tiers 1 to 6 and level 8 of 7 and 8', () => {
    expect(WEAPON_LOAD_CAP).toEqual([13, 14, 16, 20, 22, 25, 44, 48]);
    TIERS.forEach((t, i) => expect(WEAPON_LOAD_CAP[i]).toBe(t.gunPoints[i < 6 ? 5 : 7]));
  });
  test('the health cap is 2500 and tiers 7 and 8 take the tier 6 health factor and speeds', () => {
    expect(MAX_HEALTH).toBe(2500);
    expect(PLAYER_HEALTH_FACTOR).toEqual([2.78, 2.38, 1.95, 1.23, 1.32, 2.61, 2.61, 2.61]);
    expect(ENEMY_TIER_SPEED).toEqual([2.8, 0.9, 0.5, 0.2, 0.2, 0.15, 0.11, 0.08]);
    // A huge build reaches tier 8 and a health above the old cap of 1000.
    const huge = tankStats({ parts: SYNTHETIC['monster-400'], role: 'enemy' });
    expect(huge.tier).toBe(8);
    expect(huge.speed).toBe(0.08);
    expect(huge.health).toBeGreaterThan(1000);
    expect(huge.health).toBeLessThanOrEqual(MAX_HEALTH);
    const player = tankStats({ parts: SYNTHETIC['monster-400'], role: 'player' });
    expect(player.speed).toBe(0.17);
    expect(player.facing).toBe('velocity');
  });
  test('an enemy of every tier may carry one and a half times the level-8 budget', () => {
    TIERS.forEach((t, i) =>
      expect(weaponPointsAllowed(i + 1, 'enemy', 0)).toBe(Math.floor(t.gunPoints[7] * 1.5)),
    );
    expect(weaponPointsAllowed(8, 'enemy', 3)).toBe(72);
  });
  test('the 49 enemies match the snapshot', () => {
    expect(ENEMIES.length).toBe(49);
    const actual: Record<string, number[]> = {};
    for (const tank of ENEMIES) {
      const s = stats(tank.parts, 'enemy');
      actual[tank.name] = [s.health, s.speed, s.reward, s.difficulty];
    }
    expect(actual).toEqual(ENEMY_SNAPSHOT);
  });
  test('difficulty is today’s formula fed with the calculated values', () => {
    for (const tank of ENEMIES) {
      const s = stats(tank.parts, 'enemy');
      // `+ 0`: today's formula can round to -0, tankStats never returns it.
      expect(s.difficulty).toBe(
        difficulty({ ...tank, life: s.health, reward: s.reward, speed: s.speed }) + 0,
      );
    }
  });
  test('both roles share reward, difficulty, size, tier and weapon points', () => {
    for (const tank of TANKS) {
      const p = stats(tank.parts, 'player');
      const e = stats(tank.parts, 'enemy');
      for (const key of [
        'version',
        'size',
        'tier',
        'reward',
        'weaponPoints',
        'difficulty',
      ] as const)
        expect(p[key]).toBe(e[key]);
    }
  });
});

describe('abusive builds', () => {
  const enemy = (parts: StatPart[]) => stats(parts, 'enemy');

  test('a stack of bubbles in one spot has almost no health', () => {
    const one = enemy([at(1005, 0, 0)]);
    const stack = enemy(SYNTHETIC['stack-100-huge']);
    expect(stack.size).toBe(one.size);
    expect(stack.health).toBe(one.health);
    expect(stack.health).toBeLessThanOrEqual(2);
    expect(stats(SYNTHETIC['stack-100-huge'], 'player').health).toBe(50);
  });

  test('bubbles hidden inside a bigger one add nothing, stacked or spread', () => {
    const builds = [
      [at(1005, 0, 0), ...Array.from({ length: 399 }, () => at(1001, 0, 0, 0.01))],
      SYNTHETIC['hidden-399-dots'],
      [at(1005, 0, 0), ...Array.from({ length: 99 }, () => at(1201, 0, 0, 0.5))],
      SYNTHETIC['hidden-99-small'],
    ];
    for (const parts of builds)
      for (const role of ['player', 'enemy'] as const)
        expect(stats(parts, role)).toEqual(stats([at(1005, 0, 0)], role));
  });

  test('hidden rings, chains, nested bubbles and grids give exactly the stats of the base', () => {
    // Third review: under the old shares these gave enemy health 102, 56, 21, 17 and 45 against
    // the base's 15 (player 261, 144, 54, 50 and 115 against 50).
    for (const [name, hidden] of Object.entries(HIDDEN_UNDER_BASE)) {
      const parts = [...base(), ...hidden];
      expect(parts.length).toBeLessThanOrEqual(400);
      for (const role of ['player', 'enemy'] as const)
        expect({ name, stats: stats(parts, role) }).toEqual({ name, stats: stats(base(), role) });
    }
    expect(stats(base(), 'enemy').health).toBe(16);
    expect(stats(base(), 'player').health).toBe(50);
  });

  test('adding a bubble that covers no new cell never raises health', () => {
    let seed = 4242;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const types = [1001, 1002, 1003, 1004, 1005, 1201, 1501, 1502, 1503, 1504, 1505];
    let hidden = 0;
    for (let b = 0; b < 60; b++) {
      const parts: StatPart[] = Array.from({ length: 1 + Math.floor(random() * 8) }, () => ({
        type: types[Math.floor(random() * types.length)],
        x: (random() - 0.5) * 100,
        y: (random() - 0.5) * 100,
        rotation: (random() - 0.5) * 720,
        scale: 0.2 + random() * 2.5,
      }));
      // Weapons, so that the health is well above the floor and a rise would show.
      parts.push(at(4015, 0, 0), at(4015, 0, 0));
      const before = stats(parts, 'enemy');
      for (let k = 0; k < 8; k++) {
        const host = parts[Math.floor(random() * (parts.length - 2))];
        const added: StatPart = {
          type: types[Math.floor(random() * types.length)],
          x: host.x + (random() - 0.5) * 20,
          y: host.y + (random() - 0.5) * 20,
          rotation: (random() - 0.5) * 720,
          scale: 0.01 + random() * host.scale,
        };
        const after = stats([...parts, added], 'enemy');
        if (after.size !== before.size) continue;
        hidden++;
        expect(after.health).toBeLessThanOrEqual(before.health);
        expect(stats([...parts, added], 'player').health).toBeLessThanOrEqual(
          stats(parts, 'player').health,
        );
      }
    }
    expect(hidden).toBeGreaterThan(150);
  });

  test('only the first 400 parts are read', () => {
    const guns = Array.from({ length: 401 }, () => at(4015, 0, 0));
    const one = stats(guns.slice(0, 1), 'enemy').weaponPoints;
    expect(stats(guns, 'enemy').weaponPoints).toBe(400 * one);
    expect(stats(guns, 'enemy')).toEqual(stats(guns.slice(0, 400), 'enemy'));
    // A bubble in place 401 is not read either.
    for (const role of ['player', 'enemy'] as const)
      expect(stats([...guns.slice(0, 400), at(1005, 0, 0)], role)).toEqual(
        stats(guns.slice(0, 400), role),
      );
  });

  test('tiny scattered bubbles are capped by the density rule', () => {
    const result = enemy(SYNTHETIC['scatter-100-tiny']);
    // At most DENSITY_CAP effective bubbles per root cell: health <= cap * size / divisor.
    expect(result.health).toBe(Math.round((DENSITY_CAP * result.size) / HEALTH_DIVISOR));
    expect(result.health).toBeLessThan(
      // Without the cap: 100 effective bubbles.
      Math.round((100 * Math.sqrt(result.size)) / HEALTH_DIVISOR),
    );
  });

  test('weapons on one bubble stay weak', () => {
    const bare = enemy([at(1001, 0, 0)]);
    for (const guns of [6, 100]) {
      const armed = enemy([at(1001, 0, 0), ...Array.from({ length: guns }, () => at(4015, 0, 0))]);
      expect(armed.health).toBe(bare.health);
      expect(armed.reward).toBe(1);
      expect(
        stats([at(1001, 0, 0), ...Array.from({ length: guns }, () => at(4015, 0, 0))], 'player')
          .health,
      ).toBe(50);
    }
  });

  test('the weapon bonus is bounded: health is at most 4 times the bubble part', () => {
    const base = grid(30, 40, 1003, 1);
    const armed = [...base, ...Array.from({ length: 200 }, () => at(4015, 0, 0))];
    const a = enemy(base).health;
    const b = enemy(armed).health;
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThanOrEqual(4 * a + 2);
  });

  test('nothing exceeds the caps, however abusive', () => {
    const builds: StatPart[][] = [
      [],
      [at(2001, 0, 0)],
      Object.values(SYNTHETIC).flat().slice(0, 400),
      Array.from({ length: 400 }, (_, i) =>
        at(1006 + (i % 15), (i % 20) * 200 - 2000, Math.floor(i / 20) * 200 - 2000, 3),
      ),
      Array.from({ length: 400 }, (_, i) => at(i % 2 ? 4015 : 1005, 2000 - (i % 7), -2000, 3)),
      ...Object.values(SYNTHETIC),
    ];
    for (const parts of builds)
      for (const role of ['player', 'enemy'] as const) {
        const s = stats(parts, role);
        const enemyHealth = stats(parts, 'enemy').health;
        expect(s.health).toBeLessThanOrEqual(MAX_HEALTH);
        expect(s.health).toBeGreaterThanOrEqual(role === 'player' ? 50 : 1);
        expect(s.reward).toBeGreaterThanOrEqual(1);
        expect(s.reward).toBeLessThanOrEqual(Math.min(MAX_REWARD, enemyHealth));
        expect(s.tier).toBeGreaterThanOrEqual(1);
        expect(s.tier).toBeLessThanOrEqual(TIERS.length);
        for (const v of Object.values(s))
          if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
      }
  });

  test('a build without parts or bubbles is the weakest tank of tier 1', () => {
    for (const parts of [[], [at(4015, 0, 0)]]) {
      const e = stats(parts, 'enemy');
      expect(e.size).toBe(0);
      expect(e.tier).toBe(1);
      expect(e.health).toBe(1);
      expect(e.reward).toBe(1);
      expect(stats(parts, 'player').health).toBe(50);
    }
  });

  test('the order of the parts does not matter, to the last bit', () => {
    let seed = 2024;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (const parts of [...Object.values(SYNTHETIC), ...TANKS.map((t) => t.parts)])
      for (const role of ['player', 'enemy'] as const) {
        const shuffled = [...parts];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        expect(stats(shuffled, role)).toEqual(stats(parts, role));
        expect(stats([...parts].reverse(), role)).toEqual(stats(parts, role));
      }
  });

  test('duplicated identical bubbles add nothing', () => {
    const bubble = at(1003, 12, -5, 0.9);
    const one = stats([bubble], 'enemy');
    for (const copies of [2, 10, 100]) {
      const many = stats(
        Array.from({ length: copies }, () => ({ ...bubble })),
        'enemy',
      );
      expect(many).toEqual(one);
    }
  });

  test('a part outside profile validation’s limits is ignored entirely', () => {
    const build = byId('E10000047'); // Loki
    const invalid: StatPart[] = [
      at(1005, 0, 0, 1e20), // would take forever to scan
      at(1005, 0, 0, 3.01),
      at(1005, 0, 0, 0),
      at(1005, 0, 0, -1),
      at(1005, 2000.5, 0),
      at(1005, 0, -2001),
      at(1005, Number.NaN, 0),
      at(1005, 0, Number.POSITIVE_INFINITY),
      { ...at(1005, 0, 0), rotation: Number.NaN },
      { ...at(4015, 0, 0), scale: Number.NaN }, // a weapon: its points do not count either
      { ...at(2001, 0, 0), x: 1e9 },
    ];
    for (const role of ['player', 'enemy'] as const) {
      expect(stats([...build, ...invalid], role)).toEqual(stats(build, role));
      expect(stats(invalid, role)).toEqual(stats([], role));
    }
    // Exactly on the limits is valid.
    expect(stats([at(1001, 2000, -2000, 3)], 'enemy').size).toBeGreaterThan(0);
  });
});

describe('determinism', () => {
  test('values are integers or fixed decimals, with no float tails', () => {
    for (const tank of TANKS)
      for (const role of ['player', 'enemy'] as const) {
        const s = stats(tank.parts, role);
        for (const key of [
          'size',
          'tier',
          'health',
          'reward',
          'weaponPoints',
          'difficulty',
        ] as const)
          expect(Number.isInteger(s[key])).toBe(true);
        expect(Math.round(s.turnRate * 1000) / 1000).toBe(s.turnRate);
        expect(String(s.turnRate).length).toBeLessThanOrEqual(5);
      }
  });
  test('the same build gives the same result every time, without changing its input', () => {
    const parts = SYNTHETIC['monster-400'];
    const copy = JSON.stringify(parts);
    expect(stats(parts, 'player')).toEqual(stats(parts, 'player'));
    expect(JSON.stringify(parts)).toBe(copy);
  });
});
