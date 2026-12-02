import { expect, test } from 'bun:test';
import { CLASS_SPEED } from '../src/game/core/constants';
import { profileFromFile, profileToFile } from '../src/game/core/profile-file';
import { defaultProfile } from '../src/game/core/profile-validation';
import { tankLoadEligibility } from '../src/game/core/tank-eligibility';
import { viewerSelectionError } from '../src/game/core/tank-viewer';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES, STARTER, costs } from '../src/game/data/catalog';
import rules from '../src/game/data/rules.json';
import { decodeTankCode, encodeTankCode } from '../src/game/services/tank-code';
import { importDesign } from '../src/game/services/profile';
import {
  buildKey,
  calculatedFields,
  createStatsMemo,
  normalizeDesign,
  withCalculatedFields,
} from '../src/game/simulation/design-stats';
import { actorSpeed } from '../src/game/simulation/play-stats';
import { tankStats } from '../src/game/simulation/tank-stats';
import { matchesRule } from '../src/game/simulation/waves';
import { World } from '../src/game/simulation/world';
import { creatorSaveLimitError } from '../src/game/simulation/editor-validation';

// `normalizeDesign` is the one function every door of a design that never passed through the
// creator goes through (plan, section 2: "Tier is calculated" and "Stats come from the build").
const BUILT_IN = [...AVATARS, ...ENEMIES, ...BOSSES];
const role = (t: TankDesign) => (t.avatar ? 'player' : 'enemy');
const calculated = (t: TankDesign) => tankStats({ parts: t.parts, role: role(t) });

/** A copy that claims a class, speed, life and reward the build does not have. */
function absurd(tank: TankDesign, id: string): TankDesign {
  const wrong = tank.classId === 1 ? 6 : 1;
  return {
    ...tank,
    id,
    sourceCode: undefined,
    classId: wrong,
    life: 99999,
    reward: 9999,
    speed: 4,
    difficulty: 77,
  };
}
const avatarOfClass = (classId: number) => AVATARS.find((t) => t.classId === classId)!;
const enemyOfClass = (classId: number) =>
  ENEMIES.find((t) => t.classId === classId && !t.avatar && t.parts.length < 60)!;

test('the 75 built-in tanks: normalizeDesign changes only what play recalculates anyway', () => {
  expect(BUILT_IN).toHaveLength(75);
  for (const tank of BUILT_IN) {
    const normal = normalizeDesign(tank);
    const { classId, speed, life, reward, difficulty, ...unchanged } = normal;
    // Never touched: parts, name, author, id, role and sourceCode, so identity (sourceCode) holds.
    const { classId: c0, speed: _s, life: _l, reward: _r, difficulty: _d, ...before } = tank;
    expect([tank.name, unchanged]).toEqual([tank.name, before]);
    // The stored tier of every built-in tank is the calculated one.
    expect([tank.name, classId]).toEqual([tank.name, c0]);
    if (tank.avatar) {
      // An avatar: its stored speed is its tier's, life and reward placeholders stay as they are.
      expect(normal).toEqual({ ...tank });
    } else {
      // An enemy: only the four numbers play never reads from the design.
      const stats = calculated(tank);
      expect({ speed, life, reward, difficulty }).toEqual({
        speed: stats.speed,
        life: stats.health,
        reward: stats.reward,
        difficulty: stats.difficulty,
      });
    }
  }
});

test('the table itself is untouched: normalizeDesign returns a copy', () => {
  const before = JSON.stringify(ENEMIES[0]);
  const copy = normalizeDesign(ENEMIES[0]);
  expect(copy).not.toBe(ENEMIES[0]);
  expect(JSON.stringify(ENEMIES[0])).toBe(before);
});

test('an enemy design takes tier, life, reward, speed and difficulty; an avatar tier and speed', () => {
  const enemy = absurd(enemyOfClass(2), 'L1'),
    avatar = absurd(avatarOfClass(3), 'L2');
  expect(normalizeDesign(enemy)).toEqual({ ...enemy, ...calculatedFields(calculated(enemy)) });
  expect(normalizeDesign(enemy).classId).toBe(2);
  const normal = normalizeDesign(avatar);
  expect(normal).toEqual({ ...avatar, classId: 3, speed: CLASS_SPEED[2] });
  // Life, reward and difficulty of an avatar are placeholders and stay as stored.
  expect([normal.life, normal.reward, normal.difficulty]).toEqual([99999, 9999, 77]);
  expect(normal.parts).toBe(avatar.parts);
});

test('an avatar’s speed is the tier’s speed `tankStats` calculates', () => {
  for (const tank of AVATARS)
    expect(tankStats({ parts: tank.parts, role: 'player' }).speed).toBe(
      CLASS_SPEED[tank.classId - 1],
    );
});

// The doors. Each one gets a design with an absurd stored class, speed, life and reward and must
// hand back the calculated ones. A new door that skips `normalizeDesign` is noticed here when it
// is added to this list (and the architecture note lists the same doors).
const WRONG_ENEMY = absurd(enemyOfClass(2), 'L10000001');
const WRONG_AVATAR = absurd(avatarOfClass(3), 'L10000002');
const DOORS: [string, (design: TankDesign) => Promise<TankDesign> | TankDesign][] = [
  [
    'profile validation: a saved tank',
    (d) => {
      const read = profileFromFile(JSON.stringify({ ...defaultProfile(), tanks: [d] }));
      return read.ok ? read.profile.tanks[0] : (undefined as never);
    },
  ],
  [
    'profile validation: a progression entry',
    (d) => {
      const read = profileFromFile(JSON.stringify({ ...defaultProfile(), progression: [d] }));
      return read.ok ? read.profile.progression[0] : (undefined as never);
    },
  ],
  ['tank code decode', async (d) => decodeTankCode(await encodeTankCode(d))],
  ['design file import', (d) => importDesign(JSON.stringify(d))],
  [
    'the creator output',
    (d) => withCalculatedFields(d, tankStats({ parts: d.parts, role: role(d) })),
  ],
  ['World constructor: custom tanks', (d) => new World([d], [], 1).localTanks[0]],
  [
    'World constructor: avatar library',
    (d) => new World([], [], 1, undefined, undefined, [d]).avatarLibrary[0],
  ],
  [
    'World constructor: starting progression',
    (d) => new World([], [STARTER, d], 1).progression.history[1],
  ],
  [
    'World command: upgrade choice',
    (d) => {
      const world = new World([], [STARTER], 1);
      world.mode = 'upgrade';
      world.command({ type: 'place-upgrade', design: d });
      return world.progression.history[0];
    },
  ],
  [
    'World command: edit result',
    (d) => {
      const world = new World([], [STARTER], 1);
      world.command({ type: 'edit-player', design: d });
      return world.progression.history[0];
    },
  ],
  [
    'World command: avatar library',
    (d) => {
      const world = new World([], [STARTER], 1);
      world.command({ type: 'set-avatar-library', designs: [d] });
      return world.avatarLibrary[0];
    },
  ],
];
for (const [door, run] of DOORS)
  test(`door: ${door} hands back the calculated fields`, async () => {
    for (const wrong of [WRONG_ENEMY, WRONG_AVATAR]) {
      // The doors that carry a role for one kind only (the library holds avatars, custom tanks
      // enemies) are fed the other kind too: the result must still be the calculated one.
      const out = await run(wrong);
      expect(out.id).toBe(wrong.id);
      expect(out.parts).toEqual(wrong.parts);
      expect(out.classId).toBe(calculated(wrong).tier);
      expect(out.classId).not.toBe(wrong.classId);
      if (wrong.avatar) expect(out.speed).toBe(CLASS_SPEED[calculated(wrong).tier - 1]);
      else expect(out).toMatchObject(calculatedFields(calculated(wrong)));
    }
  });

// Finding A: a tank that never opened in the creator is judged by its calculated tier.
test('A: an imported avatar with a wrong stored class is offered at its calculated class', () => {
  const own = AVATARS.find((a) => a.classId >= 2)!;
  // The library's default offer for (class, level) is picked by stored class, gun points and tier:
  // find the level at which the built-in tank is its own class's default offer.
  let level = 0;
  for (let lv = 1; lv <= 6 && !level; lv++) {
    const offered = new World([], [...Array(lv).fill(STARTER), own], 1).getOffers();
    if (offered.some((o) => o.id === own.id)) level = lv;
  }
  expect(level).toBeGreaterThan(0);
  const copy = absurd(own, 'L10000003');
  const history = [...Array(level).fill(STARTER), own];
  // The copy is newer than the built-in one, so it is the offer, once its class is calculated;
  // with its stored (wrong) class it never matches its class's slot.
  const world = new World([], history, 1, undefined, undefined, [copy]);
  expect(world.getOffers().map((o) => o.id)).toContain(copy.id);
});

test('A: an imported enemy with a wrong stored class matches the wave rules of its calculated class', () => {
  let pick: { enemy: TankDesign; rule: string } | undefined;
  for (const enemy of ENEMIES) {
    if (enemy.avatar || enemy.parts.length > 60) continue;
    const rule = Object.values(rules).find(
      (r) => r.split(';').some((c) => c.startsWith('6,1,')) && matchesRule(enemy, r),
    );
    if (rule) pick = { enemy, rule };
    if (pick) break;
  }
  expect(pick).toBeDefined();
  const { enemy, rule } = pick!;
  const wrong = absurd(enemy, 'L10000004');
  // The same tank, read from a profile file and given to a run.
  const read = profileFromFile(profileToFile({ ...defaultProfile(), tanks: [wrong] }));
  expect(read.ok).toBe(true);
  const world = new World(read.ok ? read.profile.tanks : [], [], 1);
  expect(world.localTanks[0].classId).toBe(enemy.classId);
  expect(matchesRule(world.localTanks[0], rule)).toBe(true);
  // The stored class alone would have excluded it.
  expect(matchesRule(wrong, rule)).toBe(false);
});

// Finding B: the load picker judges a code by what it builds, not by what it declares.
test('B: an avatar code that declares class 1 but builds class 4 is not admitted at level 1', async () => {
  const big = avatarOfClass(4);
  expect(big).toBeDefined();
  const code = await encodeTankCode({ ...big, classId: 1 });
  const loaded = await decodeTankCode(code);
  expect(loaded.classId).toBe(4);
  const limits = { level: 1, maxClass: 2, profileMaxClass: 2, gunPoints: 0 };
  expect(tankLoadEligibility(loaded, limits).overClass).toBe(true);
  expect(viewerSelectionError(loaded, true, limits)).toContain('Class');
});

test('B: the creator’s save refuses a build over the level’s class or gun points', () => {
  const big = avatarOfClass(4),
    tier = tankStats({ parts: big.parts, role: 'player' }).tier;
  // Class 4 at level 1 (max class 2): the editor's own "exceeds" message codes.
  expect(creatorSaveLimitError(big.parts, tier, 2, 1000)).toBe(1);
  expect(creatorSaveLimitError(big.parts, tier, 6, 1000)).toBe(0);
  // Gun points over the budget.
  expect(creatorSaveLimitError(big.parts, tier, 6, costs(big.parts).gp - 1)).toBe(
    costs(big.parts).gp ? 2 : 0,
  );
  expect(creatorSaveLimitError(big.parts, 5, 6, costs(big.parts).gp)).toBe(0);
  expect(creatorSaveLimitError(big.parts, 5, 4, 1000)).toBe(1);
});

// Finding C: enemy aim leads the player by the speed it moves with after an edit.
test('C: after an edit that changes tier the player’s aim-lead speed is the new tier’s', () => {
  const world = new World([], [STARTER], 1);
  const bigger = avatarOfClass(3);
  // What the creator used to hand over: the new tier, the old tank's speed.
  world.command({ type: 'edit-player', design: { ...bigger, speed: STARTER.speed } });
  const design = world.player.design;
  expect(design.classId).toBe(3);
  // `actorSpeed` is what `weaponAimPoint` leads by; the player moves by CLASS_SPEED[classId - 1].
  expect(actorSpeed(world.player)).toBe(CLASS_SPEED[design.classId - 1]);
  expect(actorSpeed(world.player)).toBe(CLASS_SPEED[2]);
});

// Performance: a drag recounts nothing.
test('the stats memo recounts only when committed geometry changes', () => {
  const boss = [...BOSSES].sort((a, b) => b.parts.length - a.parts.length)[0];
  const memo = createStatsMemo();
  const first = memo(boss.parts, 'enemy');
  // A drag hands over a new list of copies every frame; nothing committed moved.
  for (let frame = 0; frame < 20; frame++)
    expect(
      memo(
        boss.parts.map((p) => ({ ...p, key: `${p.key}-${frame}` })),
        'enemy',
      ),
    ).toBe(first);
  expect(memo(boss.parts, 'player')).not.toBe(first);
  const moved = boss.parts.map((p, i) => (i === 0 ? { ...p, x: p.x + 1 } : p));
  expect(buildKey(moved)).not.toBe(buildKey(boss.parts));
  expect(memo(moved, 'player')).toEqual(tankStats({ parts: moved, role: 'player' }));
});
