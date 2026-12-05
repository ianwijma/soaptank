import type { ActorMovementState, Tank, Vec } from '../core/types';
import type { Random } from '../core/math';
import * as exactMath from '../core/exact-math';
import { displayPixel } from '../core/display-values';
import { FIELD_RADIUS } from '../core/constants';
import { actorSpeed, enemyStats } from './play-stats';

/** Vector arithmetic order, before display coordinate assignment. */
export function actorHeading(from: Vec, to: Vec) {
  return (360 * exactMath.atan2(to.y - from.y, to.x - from.x)) / (2 * Math.PI);
}
export function actorDirection(angle: number, speed: number) {
  const radians = (angle * Math.PI) / 180;
  return { x: exactMath.cos(radians) * speed, y: exactMath.sin(radians) * speed };
}
const vectorLength = (v: Vec) => Math.sqrt(v.x * v.x + v.y * v.y);

export type MovingActor = Pick<
  Tank,
  'x' | 'y' | 'side' | 'design' | 'boss' | 'rotation' | 'radius' | 'velocity' | 'status'
> & { pinata?: boolean; movement: ActorMovementState; guns?: Tank['guns'] };
export const createActorMovement = (point: Vec = { x: 0, y: 0 }): ActorMovementState => ({
  frames: 0,
  rate: 0,
  hold: 0,
  safety: false,
  lastAngle: actorHeading({ x: 0, y: 0 }, point),
  swarmPoint: null,
  wallFlower: false,
  skittish: false,
  stationary: false,
});

/** Rotation and the single-wrap, signed opposite-direction ties. */
export function actorAngle(value: number) {
  value %= 360;
  if (value > 180) value -= 360;
  else if (value < -180) value += 360;
  return value;
}
/**
 * The most an actor turns per frame. An enemy's comes from its build (`playStats`), scaled like
 * its speed by a sticky shot; an ally's is 1.5 times its stored speed, as it always was.
 */
function turnRate(t: MovingActor, sticky: number, speed: number) {
  const stats = enemyStats(t);
  return stats ? stats.turnRate * sticky : speed * 1.5;
}
function planTurn(t: MovingActor, point: Vec, turn: number) {
  const delta = actorAngle(actorHeading(t, point) - t.rotation);
  t.movement.frames = Math.round(Math.abs(delta) / turn);
  t.movement.rate = t.movement.frames > 0 ? delta / t.movement.frames : 0;
  t.movement.safety = false;
}
function dampForce(t: MovingActor) {
  if (t.velocity.x === 0 && t.velocity.y === 0) return;
  t.velocity.x *= 0.9;
  t.velocity.y *= 0.9;
  if (vectorLength(t.velocity) < 0.1) t.velocity.x = t.velocity.y = 0;
}
/** A wall turn is planned without being applied until a later move. */
function advanceTurn(t: MovingActor, scale: number, speed: number, turn: number, rng: Random) {
  const m = t.movement,
    look = actorDirection(t.rotation, 30 * speed + t.radius),
    outside =
      !m.wallFlower && vectorLength({ x: t.x + look.x, y: t.y + look.y }) > FIELD_RADIUS * scale;
  if (m.frames === 0 || (outside && !m.safety)) {
    if (outside) {
      const radial = actorHeading({ x: 0, y: 0 }, t);
      if (Math.abs(radial) > 90) {
        if (radial > 0 && m.lastAngle < 0) m.lastAngle = 360;
        else if (radial < 0 && m.lastAngle > 0) m.lastAngle = -360;
      }
      const positive = radial < 0 ? radial >= m.lastAngle : radial > m.lastAngle,
        angle = positive ? rng.int(120, 180) : rng.int(-120, -180);
      m.frames = Math.round(Math.abs(angle) / turn);
      if (m.skittish) m.frames /= 2;
      m.rate = turn * (angle / Math.abs(angle));
      m.hold = m.skittish ? 10 : 30;
      m.safety = true;
      m.lastAngle = radial;
    }
  } else {
    m.frames--;
    t.rotation = actorAngle(t.rotation + m.rate);
    m.lastAngle = actorHeading({ x: 0, y: 0 }, t);
  }
}
/**
 * The piñata's flight: it turns (at its turn rate) to face directly away from the avatar and
 * moves forward at its speed. The field's edge does not stop it from sliding: the direction it
 * aims for loses its outward part at the edge, and the position never leaves the field.
 */
function fleeActor(t: MovingActor, fieldScale: number, speed: number, turn: number, avatar?: Vec) {
  const limit = FIELD_RADIUS * fieldScale - t.radius / 2;
  if (avatar) {
    let away = { x: t.x - avatar.x, y: t.y - avatar.y };
    const gap = vectorLength(away);
    if (gap > 0) away = { x: away.x / gap, y: away.y / gap };
    else away = actorDirection(t.rotation, 1);
    const reach = vectorLength(t);
    if (reach > 0 && reach + speed * 10 >= limit) {
      const nx = t.x / reach,
        ny = t.y / reach,
        outward = away.x * nx + away.y * ny;
      if (outward > 0) {
        away = { x: away.x - outward * nx, y: away.y - outward * ny };
        // Straight against the edge: either way along it, so it never sticks.
        if (vectorLength(away) < 0.1) away = { x: -ny, y: nx };
      }
    }
    const delta = actorAngle(actorHeading({ x: 0, y: 0 }, away) - t.rotation);
    t.rotation = actorAngle(t.rotation + Math.max(-turn, Math.min(turn, delta)));
  }
  const forward = actorDirection(t.rotation, speed);
  t.x += forward.x + t.velocity.x;
  t.y += forward.y + t.velocity.y;
  const reach = vectorLength(t);
  if (reach > limit) {
    t.x *= limit / reach;
    t.y *= limit / reach;
  }
  t.x = displayPixel(t.x);
  t.y = displayPixel(t.y);
}
/** The behavior run sets next-frame swarmPoint. */
export function moveActor(t: MovingActor, fieldScale: number, rng: Random, avatar?: Vec) {
  const m = t.movement,
    sticky = t.status.sticky > 0 ? 0.3 : 1,
    speed = actorSpeed(t) * sticky,
    turn = turnRate(t, sticky, speed);
  // The game's own boss only: the flag set by its encounter, never the shape of the id.
  if (t.boss) {
    if (t.design.id.charAt(1) !== '1') return;
    t.x = t.y = 0;
    const primaries = t.guns?.filter((gun) => Math.floor(gun.part.type / 1000) === 4) ?? [];
    if (primaries[0]?.aim?.rotates)
      for (const gun of primaries) if (gun.aim) gun.aim.rotates = false;
    m.frames--;
    t.rotation = actorAngle(t.rotation + m.rate);
    m.lastAngle = 0;
    // The boss turns by its base speed, without a sticky shot's slowdown.
    if (avatar) planTurn(t, avatar, turnRate(t, 1, actorSpeed(t)));
    dampForce(t);
    return;
  }
  if (t.pinata) {
    fleeActor(t, fieldScale, speed, turn, avatar);
    dampForce(t);
    return;
  }
  if (t.side === 'enemy' && m.stationary) {
    t.x = displayPixel(t.x + t.velocity.x);
    t.y = displayPixel(t.y + t.velocity.y);
    dampForce(t);
    return;
  }
  const forward = actorDirection(t.rotation, speed);
  t.x = displayPixel(t.x + (forward.x + t.velocity.x));
  t.y = displayPixel(t.y + (forward.y + t.velocity.y));
  advanceTurn(t, fieldScale, speed, turn, rng);
  if (m.hold > 0) m.hold--;
  else if (m.swarmPoint) {
    const dx = t.x - m.swarmPoint.x,
      dy = t.y - m.swarmPoint.y;
    if (m.wallFlower || dx * dx + dy * dy > 40000) planTurn(t, m.swarmPoint, turn);
  } else if (m.frames === 0 && rng.int(0, 1000) < 20) {
    // The length function is read rather than called; its NaN test is always false.
    const angle = rng.int(-100, 100);
    m.frames = Math.round(Math.abs(angle) / turn);
    m.rate = turn * (angle / Math.abs(angle));
    m.safety = false;
  }
  dampForce(t);
}
