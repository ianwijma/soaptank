import { expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import { newEnemyTank } from '../src/game/simulation/new-tank';

// Decision 157: a new tank's author is the name of the profile slot the player is on.
test('a new tank is authored by the name of the active profile slot', () => {
  const tank = newEnemyTank('Ada');
  expect(tank.author).toBe('Ada');
  expect(tank).toMatchObject({ id: 'new', name: 'My Enemy Tank', avatar: false, parts: [] });
  // The slot's name is trimmed like any name.
  expect(newEnemyTank('  Grace  ').author).toBe('Grace');
});

test('with no profile name the starter author stays, and the starter itself is not changed', () => {
  expect(newEnemyTank(undefined).author).toBe(STARTER.author);
  expect(newEnemyTank('   ').author).toBe(STARTER.author);
  newEnemyTank('Someone');
  expect(STARTER.author).not.toBe('Someone');
});
