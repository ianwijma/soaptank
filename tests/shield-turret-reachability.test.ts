import { expect, test } from 'bun:test';
import { AVATARS, BOSSES, ENEMIES, costs, gunBudget, partById } from '../src/game/data/catalog';
import { CREATOR_PALETTE } from '../src/game/core/creator-palette';
import { creatorSavePrerequisite } from '../src/game/core/creator-save';
import { creatorEditError } from '../src/game/simulation/editor-validation';
import { paletteState } from '../src/game/simulation/editor-palette';
import { validateBuild } from '../src/game/simulation/designer';
import { defaultProfile, submitCreatedTank, validateDesign } from '../src/game/services/profile';
import { matchesRule, rollWave } from '../src/game/simulation/waves';
import rules from '../src/game/data/rules.json';
import { World } from '../src/game/simulation/world';
import { shieldTurretCaller } from './fixtures/shield-turret-caller';

test('4032 is an unlocked enemy creator row, absent from all builtin tank catalogs', () => {
  expect(
    [...AVATARS, ...ENEMIES, ...BOSSES].some((tank) =>
      tank.parts.some((part) => part.type === 4032),
    ),
  ).toBe(false);
  const design = shieldTurretCaller(),
    total = costs(design.parts),
    budget = Math.floor(gunBudget(design.classId, 6) * 1.5);
  expect(CREATOR_PALETTE.row.codes[4032]).toBe(3); // Indicator frame, not an access gate.
  expect(
    paletteState(partById(4032)!, {
      avatar: false,
      level: 6,
      classId: 3,
      budget,
      gp: 0,
      bp: total.bp - 3,
    }),
  ).toEqual({ locked: false, affordable: true, reason: null });
  expect(total).toEqual({ gp: 3, bp: 31 });
  expect(creatorEditError(design.parts, design.classId, 6, budget)).toBe(0);
  expect(creatorSavePrerequisite(design)).toBeNull();
  expect(validateBuild(design, 6, 6)).toEqual([]);
});

test('a valid creator save reaches the optional local roster and a literal OpenFighter wave', () => {
  const result = submitCreatedTank(defaultProfile(), shieldTurretCaller());
  expect(result.tank).not.toBeNull();
  const saved = JSON.parse(JSON.stringify(result.profile)).tanks.filter(validateDesign);
  expect(saved).toHaveLength(1);
  expect(saved[0].id).toBe('L10000001');
  expect(saved[0].avatar).toBe(false);
  // The typed life 20, reward 5 and speed 2 are ignored in play: the build calculates life 56 and
  // reward 14, which no longer fit Balanced (life < 45, reward < 11) but fit OpenFighter.
  expect(matchesRule(saved[0], rules.Balanced)).toBe(false);
  expect(matchesRule(saved[0], rules.OpenFighter)).toBe(true);
  // GameShell.startRun passes precisely these records only when My enemy tanks is enabled.
  // A real seeded route under count preparation/rejection; no RNG override. Seed 38 at distance
  // 10 (the ten-visit batch has loaded) rolls this tank into a wave once.
  const seed = 38;
  const world = new World(
    saved.filter((tank: { avatar: boolean }) => !tank.avatar),
    [],
    seed,
  );
  world.roster.update(10);
  expect(world.roster.units.get('OpenFighter')!.some((tank) => tank.id === saved[0].id)).toBe(true);
  const wave = rollWave(10, world.rng, saved, world.roster);
  expect(wave.designs.filter((tank) => tank.id === saved[0].id)).toHaveLength(1);
  expect(wave.designs.find((tank) => tank.id === saved[0].id)!.parts.at(-1)!.type).toBe(4032);
  // The control is advanced the same way (distance 10) before it is compared.
  const builtinOnly = new World([], [], seed);
  builtinOnly.roster.update(10);
  expect(builtinOnly.roster.units.size).toBeGreaterThan(0);
  expect(
    [...builtinOnly.roster.units.values()]
      .flat()
      .some((tank) => tank.parts.some((part) => part.type === 4032)),
  ).toBe(false);
});
