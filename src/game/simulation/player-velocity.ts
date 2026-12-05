import { length } from '../core/math';
import type { Movement, Tank, Vec } from '../core/types';
import type { Handling } from './tank-stats';

/** The speed below which a velocity that nothing drives rests. */
const REST = 0.5;

/** Takes the coast-down off the speed, along the way the velocity points. */
function coast(velocity: Vec, braking: number): Vec {
  const speed = length(velocity),
    next = speed - braking;
  if (next < REST) return { x: 0, y: 0 };
  // `|| 0`: never -0.
  return { x: (velocity.x / speed) * next || 0, y: (velocity.y / speed) * next || 0 };
}

/** A weapon's push: it adds to the velocity, and is remembered as not the tank's own driving. */
export function pushTank(tank: Tank, force: Vec) {
  tank.velocity.x += force.x;
  tank.velocity.y += force.y;
  tank.push.x += force.x;
  tank.push.y += force.y;
}

/**
 * The player's velocity after one step, with one top speed in every direction. Along the way
 * steered it gains the handling's `acceleration`, and what points elsewhere coasts down by its
 * `braking`, except on an axis whose two directions are held against each other, which keeps its
 * velocity. Only the way of `move` is read, not its length.
 *
 * `push` is the part of `velocity` that pushes gave. `max` limits only the rest, the player's own
 * driving, while anything is held; a tank that only coasts is not limited. What of a push points
 * away from the way driven comes on top at full strength and coasts down. What points along it
 * joins the driving: head-on it is made up by the speed-up, from behind the limit takes it.
 */
export function playerVelocity(
  velocity: Vec,
  push: Vec,
  { move, held }: Movement,
  { acceleration, braking }: Pick<Handling, 'acceleration' | 'braking'>,
  max: number,
): { velocity: Vec; push: Vec } {
  const size = length(move);
  const way = size ? { x: move.x / size, y: move.y / size } : { x: 0, y: 0 };
  const along = velocity.x * way.x + velocity.y * way.y;
  const rest = { x: velocity.x - along * way.x, y: velocity.y - along * way.y };
  const loose = { x: held.x ? 0 : rest.x, y: held.y ? 0 : rest.y };
  const free = coast(loose, braking);

  // The push that the driving leaves alone coasts with the rest, once, and keeps its share.
  const alongPush = push.x * way.x + push.y * way.y;
  const side = {
    x: held.x ? 0 : push.x - alongPush * way.x,
    y: held.y ? 0 : push.y - alongPush * way.y,
  };
  const before = length(loose),
    after = length(free);
  const pushed = before
    ? { x: (side.x / before) * after || 0, y: (side.y / before) * after || 0 }
    : { x: 0, y: 0 };

  const driven = size ? along + acceleration : 0;
  let own = {
    x: driven * way.x + (free.x - pushed.x) + (held.x ? rest.x : 0),
    y: driven * way.y + (free.y - pushed.y) + (held.y ? rest.y : 0),
  };
  const speed = length(own);
  // Divided first, so that a straight line is capped at exactly `max`.
  if ((size || held.x || held.y) && speed > max)
    own = { x: (own.x / speed) * max, y: (own.y / speed) * max };
  return { velocity: { x: own.x + pushed.x, y: own.y + pushed.y }, push: pushed };
}
