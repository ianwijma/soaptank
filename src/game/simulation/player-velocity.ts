import { length } from '../core/math';
import type { Movement, Vec } from '../core/types';

/** What a velocity that nothing drives loses a step, and the speed below which it rests. */
const COAST = 0.09;
const REST = 0.5;

/** Takes the coast-down off the speed, along the way the velocity points. */
function coast(velocity: Vec): Vec {
  const speed = length(velocity),
    next = speed - COAST;
  if (next < REST) return { x: 0, y: 0 };
  // `|| 0`: never -0.
  return { x: (velocity.x / speed) * next || 0, y: (velocity.y / speed) * next || 0 };
}

/**
 * The player's velocity after one step, with one top speed in every direction. Along the way
 * steered it gains `acceleration`, and what points elsewhere coasts down, except on an axis whose
 * two directions are held against each other, which keeps its velocity. While anything is held,
 * the speed is at most `max`; a tank that only coasts is not capped. Only the way of `move` is
 * read, not its length.
 */
export function playerVelocity(
  velocity: Vec,
  { move, held }: Movement,
  acceleration: number,
  max: number,
): Vec {
  const size = length(move);
  const way = size ? { x: move.x / size, y: move.y / size } : { x: 0, y: 0 };
  const along = velocity.x * way.x + velocity.y * way.y;
  const rest = { x: velocity.x - along * way.x, y: velocity.y - along * way.y };
  const free = coast({ x: held.x ? 0 : rest.x, y: held.y ? 0 : rest.y });
  const driven = size ? along + acceleration : 0;
  const next = {
    x: driven * way.x + free.x + (held.x ? rest.x : 0),
    y: driven * way.y + free.y + (held.y ? rest.y : 0),
  };
  const speed = length(next);
  if (!(size || held.x || held.y) || speed <= max) return next;
  // Divided first, so that a straight line is capped at exactly `max`.
  return { x: (next.x / speed) * max, y: (next.y / speed) * max };
}
