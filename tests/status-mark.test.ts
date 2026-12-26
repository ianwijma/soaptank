import { describe, expect, test } from 'bun:test';
import allyData from '../src/game/data/allies.json';
import { BOSSES, ENEMIES, PINATA, STARTER } from '../src/game/data/catalog';
import {
  FILM_FLOATS,
  FILM_POP_AT,
  buildNeighbours,
  newNeighbourCache,
  packTank,
} from '../src/game/render/photoreal/film-data';
import { motionRules } from '../src/game/render/photoreal/film-motion';
import {
  MARK_FADE_STEPS,
  MARK_STILL_TIME,
  StatusMarks,
  newStatusMark,
} from '../src/game/render/photoreal/status-mark';
import { FILM_PART, FILM_R, FILM_STRIDE, FILM_TYPE } from '../src/game/render/tank-film-hook';
import { applyProjectileStatus } from '../src/game/simulation/status';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';
import type { Tank } from '../src/game/core/types';

/** A tank of this side whose art age is well past any fade. */
function tankOf(side: 'player' | 'enemy' | 'ally' = 'enemy', design = ENEMIES[0]!) {
  const tank = createTank(1, design, side);
  tank.artAge = 1000;
  return tank;
}
const infect = (tank: Tank, ago = 100) => {
  tank.status.infect = Infinity;
  tank.infectStartedAt = tank.artAge - ago;
};
/** `steps` stands in for the rules' step count: by default it runs with the tank's art age. */
const read = (marks: StatusMarks, tank: Tank, moving = true, steps = tank.artAge) => ({
  ...marks.read(tank, steps, moving, newStatusMark()),
});

describe('the colour of an infected or a sticky tank (decision 307)', () => {
  test('a healthy tank has none, and a card’s tank with no status has none', () => {
    const marks = new StatusMarks();
    expect(read(marks, tankOf()).strength).toBe(0);
    expect(marks.read({ uid: 1, side: 'player' }, 0, true, newStatusMark()).strength).toBe(0);
  });

  test('infected is green and sticky amber, on a player, an enemy, an ally and the piñata', () => {
    const designs = [
      ['player', STARTER],
      ['enemy', ENEMIES[0]!],
      ['ally', allyData.swarm],
      ['enemy', PINATA],
    ] as const;
    for (const [side, design] of designs) {
      const marks = new StatusMarks(),
        green = tankOf(side, design),
        amber = tankOf(side, design);
      infect(green);
      amber.status.sticky = 40;
      expect(read(marks, green)).toMatchObject({ strength: 1, amber: 0 });
      expect(read(marks, amber)).toMatchObject({ strength: 1, amber: 1 });
    }
  });

  test('infected wins over sticky, and takes over from it without a gap', () => {
    const marks = new StatusMarks(),
      tank = tankOf();
    tank.status.sticky = 40;
    expect(read(marks, tank).amber).toBe(1);
    infect(tank, MARK_FADE_STEPS / 2 - 1);
    const half = read(marks, tank);
    expect(half.strength).toBe(1);
    expect(half.amber).toBeCloseTo(0.5);
    tank.artAge += MARK_FADE_STEPS;
    expect(read(marks, tank)).toMatchObject({ strength: 1, amber: 0 });
  });

  test('infection fades in over the fade steps and then stays', () => {
    const marks = new StatusMarks(),
      tank = tankOf();
    infect(tank, 0);
    const seen: number[] = [];
    for (let i = 0; i < MARK_FADE_STEPS + 2; i++, tank.artAge++)
      seen.push(read(marks, tank).strength);
    expect(seen[0]).toBeCloseTo(1 / MARK_FADE_STEPS);
    expect(seen[MARK_FADE_STEPS - 1]).toBe(1);
    expect(seen.at(-1)).toBe(1);
  });

  test('sticky fades in as it lands, fades out as it ends and is then gone', () => {
    const marks = new StatusMarks(),
      tank = tankOf();
    applyProjectileStatus(new World([], [], 1), tank, 'sticky');
    const seen: number[] = [];
    while (tank.status.sticky > 0) {
      seen.push(read(marks, tank).strength);
      tank.status.sticky--;
      tank.artAge++;
    }
    expect(seen).toHaveLength(81);
    expect(seen[0]).toBeCloseTo(0.1);
    expect(seen[4]).toBeCloseTo(0.5);
    expect(seen.slice(9, 72).every((s) => s === 1)).toBe(true);
    expect(seen[76]).toBeCloseTo(0.5);
    expect(seen.at(-1)).toBeCloseTo(0.1);
    expect(read(marks, tank).strength).toBe(0);
  });

  test('a second sticky hit does not fade the colour in again', () => {
    const marks = new StatusMarks(),
      tank = tankOf();
    tank.status.sticky = 81;
    read(marks, tank);
    tank.artAge += 30;
    tank.status.sticky = 81;
    expect(read(marks, tank).strength).toBe(1);
  });

  test('a second hit while it fades out lets the colour rise from where it is', () => {
    const marks = new StatusMarks(),
      tank = tankOf();
    tank.status.sticky = 50;
    read(marks, tank);
    tank.artAge += 47;
    tank.status.sticky = 3;
    expect(read(marks, tank).strength).toBeCloseTo(0.3);
    const seen: number[] = [];
    tank.status.sticky = 81;
    for (let i = 0; i < 8; i++) {
      tank.artAge++;
      tank.status.sticky--;
      seen.push(read(marks, tank).strength);
    }
    expect(seen).toEqual([0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1]);
  });

  test('after a graphics repair or skipped frames the colour is simply there', () => {
    const tank = tankOf();
    tank.status.sticky = 50;
    // A new film has seen nothing of this tank.
    expect(read(new StatusMarks(), tank).strength).toBe(1);
    const marks = new StatusMarks();
    tank.status.sticky = 81;
    read(marks, tank);
    tank.artAge += 40;
    tank.status.sticky = 41;
    expect(read(marks, tank).strength).toBe(1);
  });

  test('the game’s own boss is not slowed by a sticky shot, so it gets no amber', () => {
    const world = new World([], [], 1),
      boss = createTank(2, BOSSES[0]!, 'enemy', 0, 0, undefined, undefined, world, true);
    boss.artAge = 1000;
    boss.status.sticky = 81;
    const marks = new StatusMarks();
    expect(read(marks, boss).strength).toBe(0);
    infect(boss);
    expect(read(marks, boss)).toMatchObject({ strength: 1, amber: 0 });
  });

  test('reduced motion and Efficiency Mode hold the flow; else it runs with the steps', () => {
    const marks = new StatusMarks(),
      tank = tankOf();
    infect(tank);
    const before = read(marks, tank);
    tank.artAge += 50;
    expect(read(marks, tank).time).toBeCloseTo(before.time + 1);
    for (const [efficient, reduced] of [
      [true, false],
      [false, true],
    ] as const) {
      const moving = motionRules(efficient, reduced).wobble;
      expect(moving).toBe(false);
      expect(read(marks, tank, moving)).toMatchObject({ strength: 1, time: MARK_STILL_TIME });
    }
  });

  test('a paused game and the upgrade menu hold a fade half way, and the flow', () => {
    for (const [hold, frame, goOn] of [
      ['pause', (w: World) => w.step(emptyInput()), (w: World) => w.resume()],
      ['upgrade', (w: World) => w.artworkFrame(), (w: World) => w['flow'].closeUpgrade()],
    ] as const)
      for (const status of ['infect', 'sticky'] as const) {
        const world = new World([], [], 1),
          marks = new StatusMarks(),
          player = world.player,
          now = (film = marks) => read(film, player, true, world.stats.frames),
          at = `${hold}, ${status}`;
        applyProjectileStatus(world, player, status);
        for (let i = 0; i < 4; i++) {
          world.step(emptyInput());
          now();
        }
        const still = now();
        expect(still.strength, at).toBeGreaterThan(0);
        expect(still.strength, at).toBeLessThan(1);
        if (hold === 'pause') world.pause();
        else world['flow'].openUpgrade();
        const age = player.artAge;
        for (let i = 0; i < 500; i++) frame(world);
        // The art age ran on all the while.
        expect(player.artAge - age, at).toBe(500);
        expect(now(), at).toEqual(still);
        // A film built during the hold shows the same moment of the flow.
        expect(now(new StatusMarks()).time, at).toBe(still.time);
        goOn(world);
        world.step(emptyInput());
        expect(now().strength, at).toBeCloseTo(still.strength + 1 / MARK_FADE_STEPS);
        expect(now().time, at).toBeCloseTo(still.time + 1 / 50);
      }
  });

  test('the colour follows a real run: it lands, counts down and leaves', () => {
    const world = new World([], [], 1),
      marks = new StatusMarks();
    applyProjectileStatus(world, world.player, 'sticky');
    world.step(emptyInput());
    expect(read(marks, world.player, true, world.stats.frames).amber).toBe(1);
    for (let i = 0; i < 90; i++) world.step(emptyInput());
    expect(world.player.status.sticky).toBe(0);
    expect(read(marks, world.player, true, world.stats.frames).strength).toBe(0);
  });

  test('the film gets it for body bubbles only', () => {
    // One body bubble and one gun bubble, apart.
    const circles = new Float64Array(2 * FILM_STRIDE);
    for (const [i, type] of [1001, 2001].entries()) {
      circles[i * FILM_STRIDE] = i * 100;
      circles[i * FILM_STRIDE + FILM_R] = 10;
      circles[i * FILM_STRIDE + FILM_PART] = i;
      circles[i * FILM_STRIDE + FILM_TYPE] = type;
    }
    const cache = newNeighbourCache();
    buildNeighbours(cache, circles, 2);
    const identity = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
    const out = new Float32Array(2 * FILM_FLOATS);
    const mark = { strength: 0.5, amber: 1, time: 7 };
    packTank(out, 0, cache, 1, 0, identity, circles, 2, false, 4, null, null, mark);
    packTank(out, 1, cache, 1, 0, identity, circles, 2, true, 4, null, null);
    const of = (bubble: number) => [
      out[bubble * FILM_FLOATS + 6],
      out[bubble * FILM_FLOATS + 7],
      out[bubble * FILM_FLOATS + FILM_POP_AT + 3],
    ];
    expect(of(0)).toEqual([0.5, 1, 7]);
    expect(of(1)).toEqual([0, 0, 0]);
  });
});
