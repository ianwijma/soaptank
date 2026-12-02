import { describe, expect, test } from 'bun:test';
import { TIERS } from '../src/game/core/tiers';
import { AVATARS, BOSSES, ENEMIES } from '../src/game/data/catalog';
import { bodySize } from '../src/game/simulation/body-size';
import { difficulty } from '../src/game/data/catalog';
import {
  MAX_HEALTH,
  MAX_REWARD,
  STAT_FORMULA_VERSION,
  WEAPON_LOAD_CAP,
  tankStats,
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
};

const TANKS = [...AVATARS, ...ENEMIES];
const byId = (id: string) => {
  const tank = TANKS.find((t) => t.id === id);
  if (!tank) throw new Error(`no tank ${id}`);
  return tank.parts;
};
const stats = (parts: readonly StatPart[], role: TankRole) => tankStats({ parts, role });

// Stored examples (SPEC.md section G): a formula change must change these on purpose, together
// with STAT_FORMULA_VERSION. Columns: size, tier, health, speed, turnRate, facing, reward, gp, difficulty.
type Row = [number, number, number, number, number, 'aim' | 'velocity', number, number, number];
const BUILT_IN_EXAMPLES: [string, string, TankRole, Row][] = [
  ['Basic Tank', 'A10000063', 'player', [1240, 1, 50, 1, 1.5, 'aim', 1, 1, 0]],
  ['Sturdy', 'A10000039', 'player', [3588, 2, 50, 0.9, 1.35, 'aim', 7, 2, 1]],
  ['Merciless', 'A10000054', 'player', [10569, 3, 479, 0.8, 1.2, 'aim', 112, 16, 11]],
  ['Hellbug', 'A10000043', 'player', [12721, 4, 206, 0.45, 0.675, 'velocity', 61, 10, 7]],
  ['The Forsaken', 'A10000068', 'player', [29936, 6, 928, 0.3, 0.45, 'velocity', 202, 25, 17]],
  ['Whispy', 'E10000034', 'enemy', [376, 1, 2, 2.8, 4.2, 'velocity', 1, 0, 0]],
  ['Loki', 'E10000047', 'enemy', [6074, 2, 95, 0.9, 1.35, 'velocity', 56, 13, 9]],
  ['Pillbug', 'L10000067', 'enemy', [5356, 2, 9, 0.9, 1.35, 'velocity', 2, 0, 0]],
  ['Cruiser', 'E10000051', 'enemy', [9055, 3, 117, 0.5, 0.75, 'velocity', 46, 9, 6]],
  ['Biomass', 'E10000042', 'enemy', [12492, 4, 298, 0.2, 0.3, 'velocity', 100, 13, 9]],
  ['Ajax', 'E10000052', 'enemy', [27293, 5, 368, 0.2, 0.3, 'velocity', 148, 18, 13]],
];
const SYNTHETIC_EXAMPLES: [string, TankRole, Row][] = [
  ['stack-100-huge', 'enemy', [3491, 2, 1, 0.9, 1.35, 'velocity', 1, 0, -1]],
  ['stack-100-huge', 'player', [3491, 2, 50, 0.9, 1.35, 'aim', 1, 0, -1]],
  ['scatter-100-tiny', 'enemy', [3200, 1, 30, 2.8, 4.2, 'velocity', 4, 0, 1]],
  ['scatter-100-tiny', 'player', [3200, 1, 82, 1, 1.5, 'aim', 4, 0, 1]],
  ['one-bubble-6-mg', 'enemy', [180, 1, 1, 2.8, 4.2, 'velocity', 1, 42, 30]],
  ['one-bubble-6-mg', 'player', [180, 1, 50, 1, 1.5, 'aim', 1, 42, 30]],
  ['monster-400', 'enemy', [200902, 6, 1000, 0.15, 0.225, 'velocity', 500, 400, 244]],
  ['monster-400', 'player', [200902, 6, 1000, 0.3, 0.45, 'velocity', 500, 400, 244]],
];
const expected = (row: Row) => ({
  version: STAT_FORMULA_VERSION,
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

// The 43 built-in enemies in the enemy role: name -> [health, speed, reward, difficulty].
// Written out so that any formula change shows as a diff of this table.
const ENEMY_SNAPSHOT: Record<string, [number, number, number, number]> = {
  Loki: [95, 0.9, 56, 9],
  Biomass: [298, 0.2, 100, 9],
  'Silent Killer': [24, 2.8, 13, 4],
  'Flittering Terror': [4, 2.8, 2, 1],
  'Blade Runner': [3, 2.8, 3, 1],
  'Plan B': [19, 2.8, 12, 4],
  Payload: [11, 2.8, 5, 1],
  Talon: [30, 2.8, 23, 6],
  Icarus: [25, 2.8, 15, 4],
  'Circle and Shoot': [7, 2.8, 3, 1],
  'Double Blaster': [21, 2.8, 7, 2],
  Repulsor: [9, 2.8, 5, 1],
  Whispy: [2, 2.8, 1, 0],
  Floaty: [1, 2.8, 1, -1],
  'Carrier Fighter': [7, 2.8, 3, 1],
  'Horned Tank': [15, 2.8, 15, 5],
  Impaled: [11, 2.8, 5, 1],
  Disgusted: [24, 2.8, 9, 2],
  'Decoy Tank': [4, 2.8, 2, 1],
  Swift: [3, 2.8, 1, 0],
  Tester: [3, 2.8, 1, 0],
  'Tester Tiny': [3, 2.8, 1, 0],
  Squirt: [2, 2.8, 1, 0],
  Rockets: [12, 2.8, 7, 2],
  Gnat: [5, 2.8, 3, 0],
  Deadhead: [2, 2.8, 1, 0],
  Moebus: [9, 2.8, 2, 0],
  'Double Barrel': [8, 2.8, 4, 1],
  Rocketz: [22, 0.9, 9, 2],
  Incoming: [45, 0.9, 18, 4],
  'Blind Wrath': [35, 0.9, 9, 2],
  'Hide and Seek': [22, 0.9, 7, 2],
  'Sticky Again': [26, 0.9, 8, 2],
  Returned: [22, 0.9, 7, 2],
  Healer: [22, 0.9, 7, 2],
  'Quil-Bug': [34, 0.9, 31, 7],
  Cruiser: [117, 0.5, 46, 6],
  'Fully Loaded': [88, 0.5, 29, 4],
  Widower: [51, 0.5, 16, 3],
  'Stun and Kill': [79, 0.5, 24, 4],
  Ajax: [368, 0.2, 148, 13],
  'Pew Pew': [6, 2.8, 3, 1],
  Pillbug: [9, 0.9, 2, 0],
};

describe('stored examples', () => {
  for (const [name, id, role, row] of BUILT_IN_EXAMPLES)
    test(`${name} as ${role}`, () => {
      expect(stats(byId(id), role)).toEqual(expected(row));
    });
  for (const [name, role, row] of SYNTHETIC_EXAMPLES)
    test(`${name} as ${role}`, () => {
      expect(stats(SYNTHETIC[name], role)).toEqual(expected(row));
    });
  test('there are 19 examples', () => {
    expect(BUILT_IN_EXAMPLES.length + SYNTHETIC_EXAMPLES.length).toBe(19);
  });
});

describe('built-in tanks', () => {
  test('the tier equals the stored class, and the size is bodySize', () => {
    const all = [...AVATARS, ...ENEMIES, ...BOSSES];
    expect(all.length).toBe(75);
    for (const tank of all) {
      const result = stats(tank.parts, tank.avatar ? 'player' : 'enemy');
      expect(result.tier).toBe(tank.classId);
      expect(result.size).toBe(bodySize(tank.parts));
    }
  });
  test('players move at today’s tier speed', () => {
    expect(AVATARS.length).toBe(31);
    for (const tank of AVATARS) {
      const result = stats(tank.parts, 'player');
      expect(result.speed).toBe(TIERS[tank.classId - 1].speed);
      expect(result.facing).toBe(tank.classId <= 3 ? 'aim' : 'velocity');
    }
  });
  test('the weapon load caps are today’s level-6 gun budgets', () => {
    expect(WEAPON_LOAD_CAP).toEqual(TIERS.map((t) => t.gunPoints[t.gunPoints.length - 1]));
  });
  test('the 43 enemies match the snapshot', () => {
    expect(ENEMIES.length).toBe(43);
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

  test('tiny scattered bubbles are capped by the density rule', () => {
    const result = enemy(SYNTHETIC['scatter-100-tiny']);
    // At most 0.5 effective bubbles per root cell: health <= 0.5 * size / 54 (before rounding).
    expect(result.health).toBeLessThanOrEqual(Math.round((0.5 * result.size) / 54));
    expect(result.health).toBeLessThan(
      // Without the cap: 100 effective bubbles.
      Math.round((100 * Math.sqrt(result.size)) / 54),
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

  test('the order of the parts does not matter', () => {
    for (const parts of [...Object.values(SYNTHETIC), byId('E10000047'), byId('A10000054')])
      for (const role of ['player', 'enemy'] as const) {
        const reversed = [...parts].reverse();
        const rotated = [...parts.slice(7), ...parts.slice(0, 7)];
        expect(stats(reversed, role)).toEqual(stats(parts, role));
        expect(stats(rotated, role)).toEqual(stats(parts, role));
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
