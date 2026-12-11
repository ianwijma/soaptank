import { describe, expect, test } from 'bun:test';
import {
  BUILD_LIMITS,
  designPartsFromBuild,
  type BuildPart,
  type TankBuild,
} from '../../src/game/core/tank-build';
import {
  MAX_CODE_LENGTH,
  decodeBuildCode,
  encodeBuildCode,
} from '../../src/game/core/tank-code-v2';
import { BOSSES } from '../../src/game/data/catalog';
import { STAT_FORMULA_VERSION, tankStats } from '../../src/game/simulation/tank-stats';
import { browserStats, statExamples, statReport } from '../../tools/fixtures/server-stats';
import { checkTankCode, statsOfBuild, versionFieldsOf } from '../src/tank-submission';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, importGraph } from './import-graph';

const part = (type: number, x = 0, y = 0, scale = 10000, extra: Partial<BuildPart> = {}) =>
  ({ type, x, y, rotation: 0, scale, twin: -1, ...extra }) satisfies BuildPart;
const build = (parts: BuildPart[], enemy = true, player = false): TankBuild => ({
  enemy,
  player,
  parts,
});
const BUBBLE = 1003,
  CANNON = 2001;
const good = build([part(BUBBLE), part(CANNON, 500)], true, true);

function refused(input: unknown): string {
  const result = checkTankCode(input);
  if (result.ok) throw new Error('The check accepted it.');
  return result.error;
}

describe('a good tank', () => {
  test('is accepted with its tier, the stats of each marked role and the formula version', () => {
    const result = checkTankCode(encodeBuildCode(good));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tank.marks).toEqual({ enemy: true, player: true });
    expect(Object.keys(result.tank.stats).sort()).toEqual(['enemy', 'player']);
    expect(result.tank.statsVersion).toBe(STAT_FORMULA_VERSION);
    expect(result.tank.tier).toBe(result.tank.stats.enemy!.tier);
    expect(result.tank.tier).toBe(result.tank.stats.player!.tier);
  });

  test('only the marked roles get stats', () => {
    const enemy = checkTankCode(encodeBuildCode(build([part(BUBBLE)], true, false)));
    const player = checkTankCode(
      encodeBuildCode(build([part(BUBBLE), part(CANNON, 500)], false, true)),
    );
    if (!enemy.ok || !player.ok) throw new Error('refused');
    expect(Object.keys(enemy.tank.stats)).toEqual(['enemy']);
    expect(Object.keys(player.tank.stats)).toEqual(['player']);
  });

  test('its stored columns come from the check alone', () => {
    const result = checkTankCode(encodeBuildCode(good));
    if (!result.ok) throw new Error('refused');
    const fields = versionFieldsOf(result.tank);
    expect(fields).toMatchObject({
      code: encodeBuildCode(good),
      usableAsEnemy: true,
      usableByPlayer: true,
      tier: result.tank.tier,
      statsVersion: STAT_FORMULA_VERSION,
    });
    expect(JSON.parse(fields.stats)).toEqual(result.tank.stats);
  });
});

describe('the same code as the browser, not a copy', () => {
  test("the stats are tankStats' own on the parts the browser makes from the build", () => {
    const parts = designPartsFromBuild(good);
    expect(statsOfBuild(good)).toEqual({
      enemy: tankStats({ parts, role: 'enemy' }),
      player: tankStats({ parts, role: 'player' }),
    });
  });

  test('for every example build (the 75 built-in tanks and the abusive ones) the server gives the browser path’s stats', () => {
    const rows = statReport();
    expect(rows.length).toBeGreaterThan(75);
    const floors = new Map(statExamples().map((example) => [example.label, example.minHit]));
    let checked = 0;
    for (const row of rows) {
      expect(row.browser, row.label).toEqual(browserStats(row.code, floors.get(row.label)));
      if ('error' in row.server) continue;
      expect(row.server.stats, row.label).toEqual(row.browser);
      checked++;
    }
    // The built-in tanks are not all publishable, but the abusive builds that fit are many too.
    expect(checked).toBeGreaterThan(5);
  });

  test('the server refuses the Boss’s own code: a hit size under 100 % is for the built-in tanks only', () => {
    const boss = statReport().find((row) => row.label.startsWith(`built-in ${BOSSES[0].name} `))!;
    expect(boss.server).toEqual({ error: expect.stringContaining('hit size') });
  });

  test('the server source holds no copy of the rules: it imports them from the game', async () => {
    const { readFileSync } = await import('node:fs');
    const folder = join(import.meta.dir, '..', 'src');
    const own = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.ts$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name));
    expect(own.length).toBeGreaterThan(5);
    for (const file of own) {
      const text = readFileSync(file, 'utf8');
      // No second definition of what the game owns, by its name or under another one.
      expect(text, file).not.toMatch(
        /function (tankStats|decodeBuildCode|buildProblem|canonicalBuild)\b/,
      );
      expect(text, file).not.toMatch(/STAT_FORMULA_VERSION\s*=/);
      expect(text, file).not.toMatch(/\b(HEALTH_DIVISOR|REWARD_DIVISOR|WEAPON_LOAD_CAP)\s*=/);
    }
  });

  test('everything the server source reaches of the game is rule code: core, simulation and data', () => {
    // Every file of the server, since no route wires the check in yet.
    const folder = join(REPO, 'server', 'src');
    const graphs = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.ts$/.test(entry.name))
      .map((entry) => importGraph(join(entry.parentPath, entry.name)));
    const graph = {
      files: new Set(graphs.flatMap((g) => [...g.files])),
      packages: new Set(graphs.flatMap((g) => [...g.packages])),
      unfollowable: graphs.flatMap((g) => g.unfollowable),
    };
    expect(graph.unfollowable).toEqual([]);
    const game = [...graph.files].filter((file) => file.startsWith('src/'));
    // It does reach the game (the stats are the game's own), and only the rule layers of it.
    expect(game).toContain('src/game/simulation/tank-stats.ts');
    expect(game).toContain('src/game/core/tank-code-v2.ts');
    for (const file of game) expect(file, file).toMatch(/^src\/game\/(core|simulation|data)\//);
    // No drawing, React, Next or browser package is pulled in through them.
    for (const name of graph.packages) expect(name, name).toMatch(/^(hono|drizzle-orm|node:|bun:)/);
  });

  test('the walk would notice a forbidden import: it finds the render layer from a file that has one', () => {
    const graph = importGraph(join(REPO, 'src', 'components', 'editor', 'editor-screen.tsx'));
    expect([...graph.files].some((file) => file.startsWith('src/game/render/'))).toBe(true);
    expect(graph.packages.has('react')).toBe(true);
  });
});

describe('the code is read as the browser reads it', () => {
  test.each([
    ['not text', 42],
    ['nothing', undefined],
    ['an object', { code: 'x' }],
    ['an empty string', ''],
    ['plain words', 'a tank please'],
    ['a code with blanks around it', ` ${encodeBuildCode(good)} `],
    ['a code with a newline', `${encodeBuildCode(good)}\n`],
    ['the front of a code only', 'ST2.'],
    ['a code of a newer format', 'ST9.AAAA'],
    ['an old hex code', 'abc' + '0'.repeat(32) + 'def'],
  ])('refuses %s', (_name, input) => {
    expect(refused(input).length).toBeGreaterThan(0);
  });

  test('refuses a code cut short, with the code’s own message', () => {
    const code = encodeBuildCode(good);
    expect(refused(code.slice(0, -2))).toMatch(/^This tank code /);
  });

  test('refuses a code longer than any valid one before reading it', () => {
    expect(refused('ST2.' + 'A'.repeat(MAX_CODE_LENGTH))).toMatch(/too long/);
  });

  test('never throws, whatever it is given', () => {
    // A small seeded generator, so a failure can be repeated.
    let seed = 12345;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.';
    const valid = encodeBuildCode(good);
    for (let i = 0; i < 3000; i++) {
      let text: string;
      if (i % 3 === 0)
        text =
          'ST2.' +
          Array.from(
            { length: Math.floor(next() * 80) },
            () => alphabet[Math.floor(next() * 64)],
          ).join('');
      else if (i % 3 === 1) {
        const at = 4 + Math.floor(next() * (valid.length - 4));
        text = valid.slice(0, at) + alphabet[Math.floor(next() * 64)] + valid.slice(at + 1);
      } else
        text = String.fromCharCode(...Array.from({ length: 20 }, () => Math.floor(next() * 65535)));
      expect(() => checkTankCode(text)).not.toThrow();
    }
  });
});

describe('the editor’s rules, for each role the tank is marked for', () => {
  test('a tank with neither mark is refused', () => {
    expect(refused(encodeBuildCode(build([part(BUBBLE)], false, false)))).toMatch(
      /enemy, usable by the player/,
    );
  });

  test('a tank needs a bubble', () => {
    expect(refused(encodeBuildCode(build([part(CANNON)])))).toMatch(/at least 1 bubble/);
  });

  test('a tank the player drives needs a weapon, and a tank for both is held to it', () => {
    expect(refused(encodeBuildCode(build([part(BUBBLE)], false, true)))).toMatch(
      /at least 1 weapon/,
    );
    expect(refused(encodeBuildCode(build([part(BUBBLE)], true, true)))).toMatch(
      /^As player: .*at least 1 weapon/,
    );
  });

  test('complexity is capped at 100', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      part(BUBBLE, (i % 10) * 300, Math.floor(i / 10) * 300),
    );
    expect(refused(encodeBuildCode(build(many)))).toMatch(/complexity/i);
  });

  test('more gun points than the tier carries are refused', () => {
    // A big body (tier 4) with Dual Large MGs (4 gun points each): 11 make 44 of the 46 an enemy of
    // the tier may carry (1.5 times the level 8 budget, 31), 12 make 48. Complexity stays far below
    // the cap either way, so only the gun points can refuse it.
    const guns = (count: number) =>
      build([
        part(BUBBLE, 0, 0, 30000),
        ...Array.from({ length: count }, (_, i) => part(2005, (i - 7) * 500, 2000)),
      ]);
    expect(checkTankCode(encodeBuildCode(guns(11))).ok).toBe(true);
    expect(refused(encodeBuildCode(guns(12)))).toBe('Not enough Gun Points!');
  });

  test('a tank of tier 7 or 8 is accepted, with the stat formula version 2 on it', () => {
    // Bubbles of the largest scale, far enough apart not to overlap: 4 make 58368, 6 make 87552.
    for (const [bubbles, tier] of [
      [4, 7],
      [6, 8],
    ]) {
      const big = build(
        Array.from({ length: bubbles }, (_, i) =>
          part(BUBBLE, ((i % 3) - 1) * 14000, (Math.floor(i / 3) - 0.5) * 14000, 30000),
        ),
      );
      const result = checkTankCode(encodeBuildCode(big));
      expect(result.ok ? '' : result.error).toBe('');
      expect(statsOfBuild(big).enemy?.tier).toBe(tier);
      if (result.ok) {
        expect(result.tank.tier).toBe(tier);
        expect(result.tank.stats.enemy?.version).toBe(2);
        expect(result.tank.stats.player).toBeUndefined();
      }
    }
  });

  test('two different behaviors are refused', () => {
    expect(refused(encodeBuildCode(build([part(BUBBLE), part(6001), part(6002)])))).toMatch(
      /behavior/i,
    );
  });

  test('a part past the edge is refused with the editor’s own words', () => {
    expect(refused(encodeBuildCode(build([part(BUBBLE), part(CANNON, 200000, 0)])))).toMatch(
      /Past the edge/,
    );
  });
});

describe('abusive builds get stats that make sense', () => {
  const byLabel = (label: string) => {
    const code = statExamples().find((example) => example.label === label)!.code;
    return { code, stats: browserStats(code) };
  };

  test('stacked bubbles count once, however many copies', () => {
    const single = statsOfBuild(build([part(BUBBLE)])).enemy!;
    const stacked = byLabel('400 bubbles stacked in one place').stats.enemy!;
    expect(stacked).toEqual(single);
  });

  test('tiny and scattered bubbles stay inside the formulas’ own bounds', () => {
    for (const label of [
      '400 tiny bubbles stacked',
      '400 tiny bubbles scattered to the limits',
      '400 bubbles on a grid',
      'one bubble at the biggest scale',
      'a bubble with the largest hit size',
    ]) {
      const { enemy } = byLabel(label).stats;
      expect(Number.isFinite(enemy!.health), label).toBe(true);
      expect(enemy!.health, label).toBeGreaterThanOrEqual(1);
      expect(enemy!.health, label).toBeLessThanOrEqual(1000);
      expect(enemy!.tier, label).toBeGreaterThanOrEqual(1);
      expect(enemy!.tier, label).toBeLessThanOrEqual(6);
      expect(Number.isFinite(enemy!.reward) && enemy!.reward >= 1, label).toBe(true);
    }
  });

  test('a build at the part limit is read (and held to the editor’s other limits), one over it has no code', () => {
    const atLimit = Array.from({ length: BUILD_LIMITS.maxParts }, () => part(BUBBLE));
    expect(decodeBuildCode(encodeBuildCode(build(atLimit))).parts).toHaveLength(
      BUILD_LIMITS.maxParts,
    );
    expect(refused(encodeBuildCode(build(atLimit)))).toMatch(/complexity/i);
    expect(() => encodeBuildCode(build([...atLimit, part(BUBBLE)]))).toThrow();
  });

  test('a code that says it has more parts than the limit is refused', () => {
    // 'ST2.' + marks 0 + part count 401 (varint 145 3) and nothing else.
    expect(refused('ST2.AZEDAA')).toMatch(/401 parts|cut short/);
  });
});
