import type { Tank, TankDesign } from '../../src/game/core/types';
import { createTank } from '../../src/game/simulation/tank';
import type { World } from '../../src/game/simulation/world';

/**
 * An enemy for a test or a fixture that needs a known amount of health, bubbles or stillness. In
 * play an enemy's life, reward and speed come from its parts (`playStats`) and the numbers stored
 * on its design are never read, so a fixture that wants its own states them for the one tank: the
 * design's `life` is its maximum life (unless `maxLife` is given), its `reward` the bubbles it
 * drops, and a design with `speed: 0` is held in place by the stationary flag (no calculated enemy
 * has speed 0). The arguments are `createTank`'s. Something that is about movement does not use
 * this: it lets the enemy move by the speed its parts calculate.
 */
export function fixtureEnemy(
  uid: number,
  design: TankDesign,
  x = 0,
  y = 0,
  maxLife = design.life,
  life = maxLife,
  world?: World,
): Tank {
  const tank = createTank(uid, design, 'enemy', x, y, maxLife, life, world);
  tank.reward = design.reward;
  tank.movement.stationary = design.speed === 0;
  return tank;
}
