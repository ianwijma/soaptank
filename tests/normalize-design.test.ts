import { expect, test } from 'bun:test';
import { CLASS_SPEED } from '../src/game/core/constants';
import { profileFromFile, profileToFile } from '../src/game/core/profile-file';
import { defaultProfile, recordProgression } from '../src/game/core/profile-validation';
import { tankLoadEligibility } from '../src/game/core/tank-eligibility';
import { viewerSelectionError } from '../src/game/core/tank-viewer';
import type { Profile, TankDesign } from '../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES, STARTER, costs } from '../src/game/data/catalog';
import rules from '../src/game/data/rules.json';
import { decodeTankCode, encodeTankCode, encryptedTankCode } from '../src/game/services/tank-code';
import { importDesign, saveCreatedTankInRun, saveProfile } from '../src/game/services/profile';
import { endSession, loadSelectedProfile } from '../src/game/services/profile-slots';
import {
  buildKey,
  calculatedFields,
  createStatsMemo,
  normalizeDesign,
  statsCacheCounters,
  withCalculatedFields,
} from '../src/game/simulation/design-stats';
import { actorSpeed } from '../src/game/simulation/play-stats';
import { legacyDesign } from './fixtures/legacy-design';
import { tankStats } from '../src/game/simulation/tank-stats';
import { matchesRule } from '../src/game/simulation/waves';
import { World } from '../src/game/simulation/world';
import {
  CREATOR_EDIT_ERRORS,
  creatorBudget,
  creatorFinalDesign,
  creatorLimitMessage,
  creatorSaveLimitError,
} from '../src/game/simulation/editor-validation';
import { NudgeHold } from '../src/game/simulation/nudge-hold';
import { classLimitForLevel } from '../src/game/core/tiers';
import { gunBudget } from '../src/game/data/catalog';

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
// A level high enough (5: class limit 6) that the class limit does not interfere with a door test.
const HIGH_LEVEL = Array.from({ length: 6 }, () => STARTER);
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
      const world = new World([], HIGH_LEVEL, 1);
      world.mode = 'upgrade';
      world.command({ type: 'place-upgrade', design: d });
      return world.progression.history[world.progression.level];
    },
  ],
  [
    'World command: edit result',
    (d) => {
      const world = new World([], HIGH_LEVEL, 1);
      world.command({ type: 'edit-player', design: d });
      return world.progression.history[world.progression.level];
    },
  ],
  [
    'World.placeUpgrade called directly',
    (d) => {
      const world = new World([], HIGH_LEVEL, 1);
      world.mode = 'upgrade';
      expect(world.placeUpgrade(d)).toBe(true);
      return world.progression.history[world.progression.level];
    },
  ],
  [
    'World.selectUpgrade called directly (headless adapter)',
    (d) => {
      const world = new World([], HIGH_LEVEL, 1);
      world.mode = 'upgrade';
      world.selectUpgrade(d);
      return world.progression.history[world.progression.level];
    },
  ],
  [
    'World.editPlayer called directly',
    (d) => {
      const world = new World([], HIGH_LEVEL, 1);
      expect(world.editPlayer(d)).toBe(true);
      return world.progression.history[world.progression.level];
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

// Tank code decode is a door too. A code gives the tank as its build is (parts re-derived from the
// build, and for a new code a made-up id), so it is checked by the numbers it hands back.
const CODE_DOORS: [string, (design: TankDesign) => Promise<string>][] = [
  ['tank code decode (old code)', (d) => encryptedTankCode.encode(d)],
  ['tank code decode (new code)', (d) => encodeTankCode(d)],
];
for (const [door, encode] of CODE_DOORS)
  test(`door: ${door} hands back the calculated fields`, async () => {
    for (const wrong of [WRONG_ENEMY, WRONG_AVATAR]) {
      const out = await decodeTankCode(await encode(wrong));
      expect(out.avatar).toBe(wrong.avatar);
      expect(out.parts).toHaveLength(wrong.parts.length);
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
  // Level 2: the level allows class 3.
  const world = new World([], [STARTER, STARTER, STARTER], 1);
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

// Third review, finding 5: a held nudge changes the saved `x` every tick; the numbers wait for the
// release (the stats do depend on where the selection sits, so the key cannot ignore it).
test('a held nudge does not recount per tick; the numbers are right once it ends', () => {
  const boss = [...BOSSES].sort((a, b) => b.parts.length - a.parts.length)[0];
  const memo = createStatsMemo();
  const first = memo(boss.parts, 'enemy');
  const selected = new Set(boss.parts.slice(0, 20).map((p) => p.key));
  let parts = boss.parts;
  for (let tick = 1; tick <= 200; tick++) {
    parts = parts.map((p) => (selected.has(p.key) ? { ...p, x: p.x + 1 } : p));
    // Held: the answer is the last one, whatever the geometry did.
    expect(memo(parts, 'enemy', true)).toBe(first);
  }
  // Released: the final geometry is counted, and equals a count from scratch.
  const after = memo(parts, 'enemy', false);
  expect(after).not.toBe(first);
  expect(after).toEqual(tankStats({ parts, role: 'enemy' }));
  // Held with nothing remembered for the role (or nothing yet) still counts.
  expect(memo(parts, 'player', true)).toEqual(tankStats({ parts, role: 'player' }));
  expect(createStatsMemo()(parts, 'enemy', true)).toEqual(tankStats({ parts, role: 'enemy' }));
});

// Third review, finding 1: the level's class limit applies to the offers and to the install.
const bubbles = (t: TankDesign) => t.parts.filter((p) => p.type >= 1000 && p.type <= 1999);
function bodyOnlyOfClass3(id: string): TankDesign {
  const base = avatarOfClass(3);
  return { ...base, id, sourceCode: undefined, classId: 3, parts: bubbles(base) };
}

test('F1: at level 1 a saved tier 3 body-only tank is neither offered nor installable', () => {
  const tank = bodyOnlyOfClass3('L10000010'),
    sturdy = avatarOfClass(2);
  expect(tankStats({ parts: tank.parts, role: 'player' }).tier).toBe(3);
  expect(costs(tank.parts).gp).toBe(0);
  expect(classLimitForLevel(1)).toBe(2);
  const world = new World([], [STARTER, sturdy], 1, undefined, undefined, [tank]);
  expect(world.progression.level).toBe(1);
  // Offers: the saved tank matches class, gun points and tier of class 3's slot, but class 3 is
  // above the level's limit. The class 1 and 2 offers stay. (The browser pauses before Edit's offers.)
  world.command({ type: 'pause' });
  world.command({ type: 'open-edit-offers' });
  expect(world.offers.map((o) => o.id)).not.toContain(tank.id);
  expect(world.offers.every((o) => o.classId <= 2)).toBe(true);
  expect(world.offers.length).toBeGreaterThan(0);
  // Install: refused by the command and by the direct call, nothing changes.
  const history = [...world.progression.history],
    player = world.player;
  expect(world.command({ type: 'edit-player', design: tank })).toBe(false);
  expect(world.editPlayer(tank)).toBe(false);
  world.mode = 'upgrade';
  expect(world.command({ type: 'place-upgrade', design: tank })).toBe(false);
  expect(world.placeUpgrade(tank)).toBe(false);
  expect(world.mode).toBe('upgrade');
  expect(world.player).toBe(player);
  expect(world.progression.history).toEqual(history);
  // A tank within the limit still installs.
  expect(world.placeUpgrade(sturdy)).toBe(true);
});

test('F1: the same body-only tank is installable where the level allows its class', () => {
  const tank = bodyOnlyOfClass3('L10000011');
  const world = new World([], [STARTER, STARTER, STARTER], 1);
  expect(classLimitForLevel(world.progression.level)).toBe(3);
  expect(world.editPlayer(tank)).toBe(true);
  expect(world.player.design.id).toBe(tank.id);
});

// Third review, finding 2: an enemy-flagged design in the player's progression is judged by the
// player's budget in the creator's in-run save, whatever its stored role says.
test('F2: an enemy-flagged design edited in a run gets the player budget, not the enemy one', () => {
  const talon = ENEMIES.find((t) => t.id === 'E10000046')!;
  expect(talon.avatar).toBe(false);
  const stats = tankStats({ parts: talon.parts, role: 'enemy' }),
    gp = costs(talon.parts).gp;
  expect(stats.tier).toBe(1);
  expect(gp).toBeGreaterThan(gunBudget(1, 1));
  // What the creator used to compute in a run for a design flagged enemy: 19 points at level 1.
  expect(creatorBudget(1, 1, false)).toBe(Math.floor(gunBudget(1, 6) * 1.5));
  expect(creatorSaveLimitError(talon.parts, 1, 2, creatorBudget(1, 1, false))).toBe(0);
  // In a run the design is played as the player's tank (`asPlayer`): 2 points at level 1.
  expect(creatorBudget(1, 1, true)).toBe(gunBudget(1, 1));
  expect(creatorBudget(1, 1, true)).toBe(2);
  expect(creatorSaveLimitError(talon.parts, 1, 2, creatorBudget(1, 1, true))).toBe(2);
  // The standalone creator is unchanged: an enemy keeps its own budget, an avatar its level's.
  for (let tier = 1; tier <= 6; tier++) {
    expect(creatorBudget(tier, 6, false)).toBe(Math.floor(gunBudget(tier, 6) * 1.5));
    expect(creatorBudget(tier, 6, true)).toBe(gunBudget(tier, 6));
  }
});

// Fourth review, finding 1a: SAVE takes the design and the limit check from the final geometry,
// never from the memo's held-nudge shortcut.
test('G1a: with the memo in the held state, the saved design and its limit check are fresh', () => {
  const memo = createStatsMemo(),
    small = avatarOfClass(1),
    big = { ...small, parts: avatarOfClass(3).parts };
  memo(small.parts, 'player');
  // The hold: the geometry is tier 3 now, the memo still answers tier 1 (this is the bug's input).
  const held = memo(big.parts, 'player', true);
  expect(held.tier).toBe(1);
  expect(withCalculatedFields(big, held).classId).toBe(1);
  expect(
    creatorSaveLimitError(big.parts, held.tier, 2, creatorBudget(held.tier, 1, true)),
  ).not.toBe(1);
  // What SAVE computes: no hold, the tier of the geometry, and the level's class limit refuses it.
  const final = creatorFinalDesign(big, memo, { overGame: true, level: 1, maxClass: 2 });
  expect(final.tank.classId).toBe(3);
  expect(final.tank.classId).toBe(tankStats({ parts: big.parts, role: 'player' }).tier);
  expect(final.limit).toBe(1);
  // Fifth review, finding 2: the exit dialog shows the message of that captured limit. The live
  // editor's numbers (the held tier 1) give another one, which is what the dialog used to read.
  const liveLimit = creatorSaveLimitError(
    big.parts,
    held.tier,
    2,
    creatorBudget(held.tier, 1, true),
  );
  expect(creatorLimitMessage(liveLimit)).not.toBe(creatorLimitMessage(final.limit));
  expect(creatorLimitMessage(final.limit)).toBe(CREATOR_EDIT_ERRORS[1]);
  // Outside a run there is no limit check, and the design is still the fresh one.
  const memo2 = createStatsMemo();
  memo2(small.parts, 'player');
  memo2(big.parts, 'player', true);
  const free = creatorFinalDesign(big, memo2, { overGame: false, level: 6, maxClass: 6 });
  expect([free.tank.classId, free.limit]).toEqual([3, 0]);
});

// Fourth review, finding 3: a nudge ends however the press is lost, and the numbers are recounted.
test('G3: every way a nudge ends leaves no hold; the held numbers are recounted afterwards', () => {
  const small = avatarOfClass(1),
    big = avatarOfClass(3);
  for (const ending of ['release', 'cancel', 'blur', 'disabled', 'undo', 'edit', 'save']) {
    const hold = new NudgeHold<string>(),
      memo = createStatsMemo(),
      stats = (parts: TankDesign['parts']) => memo(parts, 'player', hold.active),
      first = stats(small.parts);
    hold.begin('selection', 1);
    expect(hold.active).toBe(true);
    // Frozen while held, whatever the geometry did.
    expect(stats(big.parts)).toBe(first);
    // Any ending answers the hold once; later endings (the release that follows a cancel, an
    // undo during the press) are no-ops, so the recount and the commit happen exactly once.
    expect(hold.end(), ending).toEqual({ selection: 'selection', direction: 1 });
    expect(hold.end(), ending).toBeNull();
    expect(hold.active).toBe(false);
    expect(stats(big.parts).tier, ending).toBe(3);
  }
});

// Fifth and sixth review: the in-run save is accept → adopt (library and counter into the live
// profile) → install (whose progression update writes the whole profile). A refusal changes nothing;
// a refused write never undoes the save. The shell's wiring, with a `write` that can fail.
function inRunSave(
  world: World,
  start: Profile = defaultProfile(),
  write: (p: Profile) => boolean = () => true,
  upgrade = false,
) {
  const log = { live: start, writes: [] as Profile[], failed: 0, installs: 0 };
  // The shell pauses the World when it opens the editor from a run (not for an upgrade's menu).
  if (!upgrade) world.command({ type: 'pause' });
  world.onProgression = (history) => {
    log.installs++;
    log.live = recordProgression(log.live, history);
    log.writes.push(log.live);
    if (!write(log.live)) log.failed++;
  };
  const run = {
    accepts: (t: TankDesign) => (upgrade ? world.acceptsUpgrade(t) : world.acceptsEdit(t)),
    adopt: (next: Profile) => {
      log.live = {
        ...log.live,
        tanks: next.tanks,
        nextTankId: next.nextTankId,
        achievements: next.achievements,
      };
    },
    install: (t: TankDesign) =>
      world.command({ type: upgrade ? 'place-upgrade' : 'edit-player', design: t }),
  };
  return { log, run };
}
/** A browser storage whose next `failNext` writes throw (a quota), with a fresh session. */
function withBrowserStorage(
  run: (storage: { items: Map<string, string>; failNext: number; blocked: boolean }) => void,
) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = { items: new Map<string, string>(), failNext: 0, blocked: false };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => {
        if (storage.blocked) throw new Error('blocked');
        return storage.items.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (storage.failNext > 0) {
          storage.failNext--;
          throw new Error('quota');
        }
        storage.items.set(key, value);
      },
      removeItem: (key: string) => storage.items.delete(key),
    },
  });
  endSession();
  try {
    run(storage);
  } finally {
    endSession();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}
const ownIds = (p: Profile) => p.progression.map((t) => t.id).filter((id) => /^L\d+$/.test(id));

test('G1b: a refused install stores nothing and leaves the World as it was', () => {
  const tank = bodyOnlyOfClass3('L10000020'),
    sturdy = avatarOfClass(2);
  const world = new World([], [STARTER, sturdy], 1);
  expect(world.progression.level).toBe(1);
  const profile = defaultProfile(),
    before = structuredClone(world.progression),
    { log, run } = inRunSave(world, profile);
  // The check is pure and the same one the install applies.
  expect(world.acceptsEdit(tank)).toBe(false);
  expect(world.acceptsEdit(sturdy)).toBe(true);
  expect(world.acceptsUpgrade(sturdy)).toBe(false); // not in the upgrade mode
  expect(world.progression).toEqual(before);
  const refused = saveCreatedTankInRun(profile, { ...tank, author: 'a', name: 'n' }, run);
  expect(refused.status).toBe('refused');
  // Not even a reserved id: the very same profile comes back, nothing was stored or installed.
  expect(refused.profile).toBe(profile);
  expect(log.live).toBe(profile);
  expect(log.writes).toEqual([]);
  expect(log.installs).toBe(0);
  expect(world.progression).toEqual(before);
  // An empty submission has nothing to install: it never reaches the World or the store.
  const empty = saveCreatedTankInRun(
    profile,
    { ...sturdy, parts: [], author: 'a', name: 'n' },
    {
      ...run,
      accepts: () => {
        throw new Error('not called');
      },
    },
  );
  expect(empty.status).toBe('empty');
  expect(log.writes).toEqual([]);
});

// Sixth review: a browser that blocks storage from the start (private mode) plays on an in-memory
// profile. A save made during the run must still succeed in memory, as on `develop`.
test('G1c: storage blocked from the start: every in-run save installs and gets a fresh id', () => {
  withBrowserStorage((storage) => {
    storage.blocked = true;
    storage.failNext = Infinity;
    const sturdy = avatarOfClass(2),
      loaded = loadSelectedProfile(), // nothing can be bound: the in-memory profile
      world = new World([], [STARTER, sturdy], 1),
      { log, run } = inRunSave(world, loaded.profile, saveProfile),
      design = { ...sturdy, author: 'a', name: 'n' };
    expect(loaded.slot).toBeNull();
    const first = saveCreatedTankInRun(log.live, design, run);
    expect(first.status).toBe('saved');
    if (first.status !== 'saved') throw new Error('unreachable');
    expect(log.failed).toBe(1); // the footer's notice; nothing else changes
    expect(log.live.tanks.map((t) => t.id)).toEqual([first.tank.id]);
    expect(world.progression.history[world.progression.level]!.id).toBe(first.tank.id);
    expect(log.live.progression.at(-1)!.id).toBe(first.tank.id);
    const second = saveCreatedTankInRun(log.live, design, run);
    expect(second.status).toBe('saved');
    if (second.status !== 'saved') throw new Error('unreachable');
    expect(second.tank.id).not.toBe(first.tank.id);
    expect(log.live.tanks.map((t) => t.id)).toEqual([first.tank.id, second.tank.id]);
    expect(world.progression.history[world.progression.level]!.id).toBe(second.tank.id);
    expect(storage.items.size).toBe(0);
  });
});

// Health-and-growth review: save a first secondary weapon, "Return to editing", save again. The
// help of the first save is pending behind the paused edit flow, and the second save is installed.
test('G1f: a second in-run save behind the first save’s secondary help is installed', () => {
  const withShield = (key: string): TankDesign => ({
    ...STARTER,
    author: 'a',
    name: key,
    parts: [...STARTER.parts, { ...STARTER.parts[1], key, type: 3010 }],
  });
  const world = new World([], [STARTER, STARTER], 1),
    profile = defaultProfile(),
    { log, run } = inRunSave(world, profile);
  const first = saveCreatedTankInRun(profile, withShield('first'), run);
  expect(first.status).toBe('saved');
  if (first.status !== 'saved') throw new Error('unreachable');
  // The shell pauses again after an install; the help of the first save is still open.
  world.command({ type: 'pause' });
  expect(world.mode).toBe('secondary-help');
  const second = saveCreatedTankInRun(log.live, withShield('second'), run);
  expect(second.status).toBe('saved');
  if (second.status !== 'saved') throw new Error('unreachable');
  expect(second.tank.id).not.toBe(first.tank.id);
  expect(world.progression.history[world.progression.level]!.id).toBe(second.tank.id);
  expect(log.installs).toBe(2);
});

test('G1e: a quota failure still saves in memory; what is stored stays consistent', () => {
  // How many of the writes of one save fail: none stored (all), or only the later ones.
  for (const failing of [Infinity, 1]) {
    withBrowserStorage((storage) => {
      const sturdy = avatarOfClass(2),
        start = { ...loadSelectedProfile().profile, progression: [STARTER, sturdy] };
      expect(saveProfile(start)).toBe(true); // a stored profile with a progression
      const world = new World([], start.progression, 1),
        { log, run } = inRunSave(world, start, saveProfile),
        design = { ...sturdy, author: 'a', name: 'n' };
      storage.failNext = failing;
      const saved = saveCreatedTankInRun(start, design, run);
      expect(saved.status, `failing ${failing}`).toBe('saved');
      if (saved.status !== 'saved') throw new Error('unreachable');
      expect(log.failed).toBeGreaterThanOrEqual(1);
      expect(log.live.tanks.map((t) => t.id)).toEqual([saved.tank.id]);
      expect(world.progression.history[world.progression.level]!.id).toBe(saved.tank.id);
      // A fresh load of what the browser holds: never a progression entry whose library entry or
      // counter was not stored, so the next save cannot reuse its id.
      const stored = loadSelectedProfile().profile;
      const used = ownIds(stored);
      for (const id of used) expect(stored.tanks.map((t) => t.id)).toContain(id);
      for (const id of [...used, ...stored.tanks.map((t) => t.id)])
        expect(stored.nextTankId).toBeGreaterThan(Number(id.slice(1)));
      const reloaded = new World([], stored.progression, 1),
        again = inRunSave(reloaded, stored, saveProfile),
        next = saveCreatedTankInRun(stored, design, again.run);
      expect(next.status).toBe('saved');
      if (next.status !== 'saved') throw new Error('unreachable');
      expect(used).not.toContain(next.tank.id);
      expect(stored.tanks.map((t) => t.id)).not.toContain(next.tank.id);
    });
  }
});

test('G1d: a successful save is stored once, installed once, and the progression points at it', () => {
  const sturdy = avatarOfClass(2),
    world = new World([], [STARTER, sturdy], 1),
    profile = defaultProfile(),
    { log, run } = inRunSave(world, profile);
  const saved = saveCreatedTankInRun(profile, { ...sturdy, author: 'a', name: 'n' }, run);
  expect(saved.status).toBe('saved');
  if (saved.status !== 'saved') throw new Error('unreachable');
  // The one write is the install's progression update, and it already holds the library and counter.
  expect(log.writes).toHaveLength(1);
  expect(log.writes[0]!.tanks.map((t) => t.id)).toEqual([saved.tank.id]);
  expect(log.writes[0]!.nextTankId).toBe(saved.profile.nextTankId);
  expect(log.installs).toBe(1);
  expect(saved.profile.tanks).toHaveLength(profile.tanks.length + 1);
  expect(saved.profile.tanks.at(-1)!.id).toBe(saved.tank.id);
  expect(world.progression.history[world.progression.level]!.id).toBe(saved.tank.id);
  expect(world.player.design.parts).toEqual(sturdy.parts);
});

// Fourth review, finding 2: an upgrade always has an offer.
test('G2: a history that starts above the level’s class limit still gets an offer', () => {
  const tier4 = avatarOfClass(4),
    saved = bodyOnlyOfClass3('L10000021');
  expect(classLimitForLevel(1)).toBe(2);
  for (let level = 1; level <= 6; level++) {
    const history = Array.from({ length: level + 1 }, () => tier4),
      world = new World([], history, 1, undefined, undefined, [saved]);
    expect(world.progression.level).toBe(level);
    const offers = world.getOffers();
    expect(offers.length, `level ${level}`).toBeGreaterThan(0);
    expect(offers.every((o) => o.classId <= classLimitForLevel(level))).toBe(true);
  }
  // The reviewer's case: level 1, only classes 3 to 5 would be offered, all above the limit of 2.
  const world = new World([], [tier4, tier4], 1, undefined, undefined, [saved]);
  const offers = world.getOffers();
  expect(offers.map((o) => o.classId)).toEqual([2]);
  expect(offers[0].avatar).toBe(true);
  // The headless adapter takes it and leaves the upgrade mode.
  world.command({ type: 'pause' });
  world.command({ type: 'open-edit-offers' });
  expect(world.offers.map((o) => o.id)).toEqual(offers.map((o) => o.id));
  world.mode = 'upgrade';
  world.selectUpgrade(world.offers[0]);
  expect(world.mode).not.toBe('upgrade');
  // Level 0 has no default tank for anyone: a fresh profile's offers are empty there too.
  expect(new World([], [], 1).getOffers()).toEqual([]);
});

// Third review, finding 4: a save that changes nothing does not recalculate the library.
const bigBuild = (seed: number): TankDesign => {
  // The Boss's parts without their hit sizes: a player's profile cannot hold the smaller-than-art
  // hit circles of the Boss itself.
  const boss = legacyDesign([...BOSSES].sort((a, b) => b.parts.length - a.parts.length)[0]);
  return {
    ...boss,
    id: `L${10001000 + seed}`,
    avatar: false,
    sourceCode: undefined,
    parts: boss.parts.map((p) => ({ ...p, x: p.x + (seed % 7) })),
  };
};

test('a second read of the same profile text does no recalculation', () => {
  const tanks = Array.from({ length: 12 }, (_, i) => absurd(bigBuild(20 + i), `L${10002000 + i}`));
  const text = profileToFile({ ...defaultProfile(), tanks });
  const first = profileFromFile(text);
  expect(first.ok).toBe(true);
  const before = { ...statsCacheCounters };
  const second = profileFromFile(text);
  expect(statsCacheCounters.misses).toBe(before.misses);
  expect(statsCacheCounters.hits - before.hits).toBe(12);
  // The result is still the calculated one, and what a fresh count gives.
  expect(second.ok && second.profile).toEqual(first.ok && first.profile);
  if (second.ok)
    for (const t of second.profile.tanks) {
      const stats = tankStats({ parts: t.parts, role: 'enemy' });
      expect(t).toMatchObject(calculatedFields(stats));
    }
});

test('a design changed in a field the stats read is recalculated', () => {
  const design = bigBuild(40);
  const a = normalizeDesign(design);
  expect(a).toMatchObject(calculatedFields(tankStats({ parts: design.parts, role: 'enemy' })));
  const settled = { ...statsCacheCounters };
  // Same object, changed in place: geometry (x, y, rotation, scale), type, role, a dropped part.
  const changes: ((d: TankDesign) => void)[] = [
    (d) => (d.parts = d.parts.map((p, i) => (i === 0 ? { ...p, x: p.x + 40 } : p))),
    (d) => (d.parts = d.parts.map((p, i) => (i === 1 ? { ...p, y: p.y + 40 } : p))),
    (d) => (d.parts = d.parts.map((p, i) => (i === 2 ? { ...p, rotation: p.rotation + 90 } : p))),
    (d) => (d.parts = d.parts.map((p, i) => (i === 3 ? { ...p, scale: p.scale * 1.5 } : p))),
    (d) => (d.parts = d.parts.slice(0, d.parts.length - 5)),
    (d) => (d.avatar = true),
  ];
  let misses = settled.misses;
  for (const change of changes) {
    change(design);
    const role = design.avatar ? 'player' : 'enemy';
    const out = normalizeDesign(design);
    expect(statsCacheCounters.misses).toBe(++misses);
    const fresh = tankStats({ parts: design.parts, role });
    expect(out).toEqual(withCalculatedFields(design, fresh));
  }
  // Unchanged again: reused, and a stored class that differs is still replaced by the calculated.
  const again = normalizeDesign({ ...design, classId: 99, life: 12345 });
  expect(statsCacheCounters.misses).toBe(misses);
  expect(again.classId).toBe(tankStats({ parts: design.parts, role: 'player' }).tier);
});
