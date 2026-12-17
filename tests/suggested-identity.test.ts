import { expect, test } from 'bun:test';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import { shownFavorites, tankIdentity } from '../src/game/core/tank-identity';
import type { TankDesign } from '../src/game/core/types';
import { World, emptyInput } from '../src/game/simulation/world';

// Decision 179: tanks with the same build are one tank. Suggested shows a build once, a favourite
// on a hidden copy counts for the kept copy, and the driven tank's twin is not suggested.

const builtIn = (id: string) => AVATARS.find((t) => t.id === id)!;
const copyOf = (id: string, as: string): TankDesign => ({
  ...builtIn(id),
  id: as,
  name: 'My copy',
  sourceCode: undefined,
});
const KRAKEN = 'A10000083';
const history = [...Array(6).fill(STARTER), builtIn('A10000068')];
const suggest = (world: World) =>
  (world as unknown as { suggestTanks(): TankDesign[] }).suggestTanks();

function levelSeven(seed: number, library: TankDesign[]) {
  const world = new World([], history, seed, undefined, undefined, library);
  world.bossDefeated = true;
  world.growth = world.growthLength;
  world.step(emptyInput());
  expect(world.progression.level).toBe(7);
  return world;
}

test('a library copy of a required built-in tank does not show the build twice', () => {
  const copy = copyOf(KRAKEN, 'L10000009');
  for (let seed = 1; seed <= 30; seed++) {
    const shown = levelSeven(seed, [copy]).suggested;
    expect(shown.map((t) => t.id)).toContain(KRAKEN);
    const identities = shown.map((t) => tankIdentity(t));
    expect(new Set(identities).size).toBe(identities.length);
  }
});

test('a favourite on the hidden copy counts for the kept copy', () => {
  const copy = copyOf('A10000060', 'L10000010');
  for (let seed = 1; seed <= 20; seed++) {
    const world = new World([], history, seed, undefined, undefined, [copy]);
    world.bossDefeated = true;
    world.progression.level = 6;
    world.favoriteTanks = ['A10000060'];
    const ids = world.usableOffers().map((u) => u.tank.id);
    expect(ids).toContain('L10000010');
    expect(ids).not.toContain('A10000060');
    expect(suggest(world).map((t) => t.id)).toContain('L10000010');
  }
});

test('favourites mapped to the shown copy put the kept copy in Suggested', () => {
  const kept = copyOf('A10000060', 'L10000012');
  const hidden = copyOf('A10000060', 'workshop:hidden');
  for (let seed = 1; seed <= 20; seed++) {
    const world = new World([], history, seed, undefined, undefined, [kept]);
    world.bossDefeated = true;
    world.progression.level = 6;
    world.favoriteTanks = shownFavorites(['workshop:hidden'], [...AVATARS, kept, hidden], [kept]);
    expect(world.favoriteTanks).toEqual(['L10000012']);
    expect(suggest(world).map((t) => t.id)).toContain('L10000012');
  }
});

test('the twin of the driven tank is not suggested', () => {
  const driven = builtIn('A10000068');
  const copy = copyOf(driven.id, 'L10000011');
  for (let seed = 1; seed <= 20; seed++) {
    const world = new World([], history, seed, undefined, undefined, [copy]);
    world.bossDefeated = true;
    expect(world.player.design.id).toBe(driven.id);
    world.favoriteTanks = ['L10000011'];
    const ids = suggest(world).map((t) => t.id);
    expect(ids).not.toContain(driven.id);
    expect(ids).not.toContain('L10000011');
  }
});
