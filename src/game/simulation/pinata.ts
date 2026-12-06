import type { TankDesign } from '../core/types';
import { Random } from '../core/math';
import { playStats } from './play-stats';
import { MAX_REWARD } from './tank-stats';

/** The chance that a normal wave brings one piñata (plan: "2026-12-05: Piñata tank"). */
export const PINATA_CHANCE = 0.5;
/** The piñata is worth this many times the strongest enemy of its wave. */
export const PINATA_REWARD_FACTOR = 3;
/** At most this many bubbles drop from a piñata; the rest of its reward comes in fives. */
export const PINATA_MAX_BUBBLES = 100;

/** Piñatas take their uids from here upward, so they never move the uids of other objects. */
export const PINATA_UID_BASE = 0x40000000;

/** The seed of the piñata's own random stream: the run's seed, mixed so it differs from the others. */
export function pinataSeed(seed: number): number {
  return mixedSeed(seed, 0x2545f491);
}

/**
 * The seed of an own random stream: the run's seed mixed with a number of that stream's own
 * (`salt`), so each own stream differs from the others and from the run's.
 */
export function mixedSeed(seed: number, salt: number): number {
  // The 32-bit finalizer of MurmurHash3: seeds that differ in one bit start streams that do not
  // look alike (a plain xorshift's first draws of neighbouring seeds are nearly the same).
  let h = (seed ^ salt) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0 || 1;
}

/**
 * Whether a wave brings a piñata. It draws from the piñata's own stream, never the world's, so
 * every seeded sequence of the rules stays as it was.
 */
export function rollPinata(rng: Random): boolean {
  return rng.next() < PINATA_CHANCE;
}

/**
 * The reward of a piñata that comes with the wave of these designs: three times the reward of the
 * wave's strongest (highest-reward) enemy, at most `MAX_REWARD`. A wave without enemies gives 0
 * (and no piñata comes).
 */
export function pinataReward(designs: readonly TankDesign[]): number {
  if (!designs.length) return 0;
  const strongest = Math.max(...designs.map((design) => playStats(design).reward));
  return Math.min(MAX_REWARD, PINATA_REWARD_FACTOR * strongest);
}

/**
 * The bubbles a piñata drops: the smallest value (1) each, so the burst is as large as possible;
 * past `PINATA_MAX_BUBBLES` pieces, the rest is split in fives (and the remainder in ones) so the
 * count stays within it. Their values add up to `amount`. Only the top of the reward range (496
 * to 500) cannot fit the limit with ones and fives: it gets the fewest pieces there are, at most
 * three over it.
 */
export function pinataPickupValues(amount: number): number[] {
  amount = Math.max(0, amount | 0);
  if (amount <= PINATA_MAX_BUBBLES) return Array.from({ length: amount }, () => 1);
  // Ones as long as the count allows, then fives: ones + fives <= max and ones + 5 * fives = amount.
  let fives = Math.ceil((amount - PINATA_MAX_BUBBLES) / 4);
  // Above the reward cap (never reached) the limit cannot hold; the value still adds up.
  if (5 * fives > amount) fives = Math.floor(amount / 5);
  const ones = amount - 5 * fives;
  return [...Array.from({ length: ones }, () => 1), ...Array.from({ length: fives }, () => 5)];
}
