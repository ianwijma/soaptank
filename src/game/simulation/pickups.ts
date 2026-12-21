import { BULLET_RADIUS } from '../core/constants';
import * as exactMath from '../core/exact-math';
import { direction, distance, length } from '../core/math';
import type { Field, Pickup, Vec } from '../core/types';
import { healTank } from './tank';
import type { World } from './world';
import { pinataPickupValues } from './pinata';

/** The scatter speed range (pixels per frame) of a piñata's bubbles; a normal drop is 4 to 22. */
const PINATA_SCATTER_MIN = 10;
const PINATA_SCATTER_MAX = 40;

/** Life bubble spawning, including its denomination rules, which are intentionally uneven. */
export function pickupValues(amount: number) {
  amount |= 0;
  const values: number[] = [];
  const add = (count: number, value: number) => {
    for (let i = 0; i < count; i++) values.push(value);
  };
  if (amount < 5) add(amount, 1);
  else if (amount < 50) {
    const fives = Math.floor(amount / 5),
      remainder = amount % 5;
    // A nonzero remainder replaces the last five with five singles, in addition
    // to the remainder.
    add(fives - (fives > 1 && remainder > 0 ? 1 : 0), 5);
    if (fives > 1 && remainder > 0) add(5, 1);
    add(remainder, 1);
  } else {
    add(Math.floor(amount / 50), 50);
    const fives = Math.floor((amount % 50) / 5);
    add(fives, 5);
    // The one-value count is the five-count % 5 rather than the remaining value % 5; the
    // visible result is that some amounts spawn extra one-value bubbles. Intentional.
    add(fives % 5, 1);
  }
  return values;
}

export function spawnPickups(
  world: World,
  pos: Vec,
  amount: number,
  into = world.pickups,
  forced = false,
  field: Field = world.field,
  /** A piñata's burst: many one-value bubbles, thrown wider and faster than a normal drop. */
  burst = false,
) {
  for (const value of burst ? pinataPickupValues(amount) : pickupValues(amount)) {
    const speed = burst
        ? world.rng.int(PINATA_SCATTER_MIN, PINATA_SCATTER_MAX)
        : world.rng.int(4, 22),
      rotation = world.rng.int(-180, 180);
    const velocity = direction(rotation, speed);
    // The pickup's constructor draws speed; Spawn then writes pose, adds the child,
    // calls Setup and appends the pickup to the list. Frame1 registration timing is unresolved.
    const pickup: Pickup = {
      uid: world.nextId(),
      x: 0,
      y: 0,
      value: 1,
      rotation: 0,
      vx: velocity.x,
      vy: velocity.y,
      scattering: true,
      collected: false,
      forced: false,
      dead: false,
    };
    world.pickupDisplays.construct(pickup, value);
    pickup.x = pos.x;
    pickup.y = pos.y;
    pickup.rotation = rotation;
    world.pickupDisplays.attach(pickup, field);
    world.pickupDisplays.setup(pickup, value, field, world.player);
    into.push(pickup);
    if (forced) {
      pickup.forced = true;
      pickup.scattering = false;
    }
  }
}

/**
 * A collected bubble refills the player's health first; only the part health has no room for
 * fills the growth bar, which stops at its length (plan: "Health first").
 */
export function splitBubble(
  value: number,
  health: { life: number; maxLife: number },
  growth: number,
  growthLength: number,
) {
  // A negative value changes nothing: it never lowers health or growth.
  const amount = Math.max(0, value | 0),
    toHealth = Math.max(0, Math.min(amount, health.maxLife - health.life));
  return { toHealth, growth: Math.min(growthLength, growth + amount - toHealth) };
}

export function collectBubble(world: World, value: number) {
  const split = splitBubble(value, world.player, world.growth, world.growthLength);
  healTank(world.player, split.toHealth);
  world.growth = split.growth;
}

/** Field collision runs before any pickup movement, even during scattering. */
export function collectPickups(world: World) {
  const runtime = world.runtimeFor(world.field);
  const contacts = world.pickups.filter(
    (pickup) =>
      !pickup.dead && (pickup.collected || world.hitTest(world.player, pickup.x, pickup.y)),
  );
  for (const pickup of contacts) {
    pickup.dead = true;
    collectBubble(world, pickup.value);
    world.stats.collected++;
    if (runtime.collectTimer === -1) {
      world.emit('collect');
      runtime.collectTimer = 4;
    }
    removePickup(world, pickup, world.field);
  }
}

/** Removal scans by reference; stale callback vectors cannot remove a different parent's child. */
function removePickup(world: World, pickup: Pickup, field: Field) {
  const vector = world.runtimeFor(field).pickups;
  const index = vector.indexOf(pickup);
  if (index === -1) return;
  vector.splice(index, 1);
  world.pickupDisplays.remove(pickup, field);
}

export function movePickup(world: World, pickup: Pickup) {
  // The pickup is clamped to the field that owns it (the one being ticked): a field restored for
  // a crossing runs before promotion, and the outgoing field may be of another size.
  // A pickup past the border is not removed: it is put back on the border and its velocity is
  // reflected off it (same speed), when it was heading outward.
  const radius = BULLET_RADIUS * world.field.scale,
    reach = length(pickup);
  if (reach > radius) {
    const nx = pickup.x / reach,
      ny = pickup.y / reach,
      outward = pickup.vx * nx + pickup.vy * ny;
    pickup.x = nx * radius;
    pickup.y = ny * radius;
    if (outward > 0) {
      pickup.vx -= 2 * outward * nx;
      pickup.vy -= 2 * outward * ny;
    }
  }
  if (pickup.forced) pickup.scattering = false;
  if (pickup.scattering) {
    pickup.vx *= 0.9;
    pickup.vy *= 0.9;
    pickup.x += pickup.vx;
    pickup.y += pickup.vy;
    if (exactMath.hypot(pickup.vx, pickup.vy) < 0.5) pickup.scattering = false;
  }
  if (pickup.scattering) return;
  const gap = distance(pickup, world.player);
  // Acquisition is always 100px. Class changes pull speed, not acquisition range.
  if (!pickup.forced && gap >= 100) return;
  if (gap < 10) pickup.collected = true;
  const classId = world.player.design.classId;
  const speed = pickup.forced ? 14 : (1 - gap / (100 * (classId * classId * classId))) * 7;
  if (gap) {
    pickup.vx = ((world.player.x - pickup.x) / gap) * speed;
    pickup.vy = ((world.player.y - pickup.y) / gap) * speed;
  } else pickup.vx = pickup.vy = 0;
  pickup.x += pickup.vx;
  pickup.y += pickup.vy;
}

export function tickPickups(world: World) {
  collectPickups(world);
  // Movement never removes a pickup (bubbles bounce at the border); collection above does.
  for (let index = 0; index < world.pickups.length; index++) {
    const pickup = world.pickups[index];
    movePickup(world, pickup);
  }
}
