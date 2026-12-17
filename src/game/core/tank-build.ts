import radii from '../data/part-radius.json';
import partData from '../data/parts.json';
import baseLayouts from '../data/part-geometry.json';
import tierSevenLayouts from '../data/part-geometry-tier7.json';
import { sha256Hex } from './sha256';
import type { TankPart } from './types';

/**
 * The part types the game knows. Read from the data, not from the catalog: the catalog builds the
 * built-in tanks from their codes with this module, so it must not be imported from here.
 */
const PART_TYPES: ReadonlySet<number> = new Set(partData.map((part) => part.id));
/** The drawn art bounds of each part type (the renderer's own data), for `orderFreeBuild`. */
const layouts = { ...baseLayouts, ...tierSevenLayouts };

/**
 * The canonical build: what a tank's code and identity are made of. Pure data and pure rules, no
 * browser. The same placement always gives the same numbers, so the same characters follow.
 *
 * Every number is a whole count of a fixed unit, so there is one form of zero and one way to write
 * a value:
 * - position: hundredths of a tank unit (12.35 is 1235), the editor's own counter (decision 48);
 * - rotation: hundredths of a degree, folded into -180 (excluded) to 180 (included);
 * - scale: ten-thousandths (0.8553 is 8553), above 0 and at most 3 (today's library rule);
 * - hit size (optional): millionths of the art's radius (1.317857 is 1317857), more than 1 and at
 *   most 5 (decisions 63 to 65; the built-in tanks' own data may go down to 0.5, decision 84, see
 *   `BUILT_IN_MIN_HIT`). Absent means the hit circle is the art's own, so a part without
 *   one is written exactly as before. A hit size of exactly 1 is no hit size: it is absent.
 *
 * What stays out: name, author and id (they travel beside the code), tier, health, speed, reward
 * and difficulty (calculated from the build), the parts' keys (made again from the order) and each
 * part's radius (looked up from its type, times the hit size if the part has one).
 */
export const POSITION_UNIT = 100;
export const ROTATION_UNIT = 100;
export const SCALE_UNIT = 10000;
/**
 * Fine enough that a hit circle of up to three decimals (the built-in bosses' hand-set radii are
 * quarter hundredths of a tank unit) comes out of the whole count unchanged, see `hitRadius`.
 */
export const HIT_UNIT = 1000000;
/**
 * The smallest hit size, in `HIT_UNIT`s, that a build may hold. Everything that comes from outside
 * the game (a pasted code, a profile, a link, later the server) is read with `PLAYER_MIN_HIT`: a
 * hit circle is never smaller than the art (decision 64). The built-in tanks' own data is read
 * with `BUILT_IN_MIN_HIT` (decision 84): the Boss's hand-set hit circles go down to 62.2 % of
 * their art, and it must play as it always did. Every function below that takes it defaults to
 * the player's floor; only the built-in tank data (`catalog.ts`, the converter) passes the other.
 */
export const PLAYER_MIN_HIT = HIT_UNIT;
export const BUILT_IN_MIN_HIT = HIT_UNIT / 2;
/** Same limits as the library's tank check (`profile-validation.ts`). */
export const BUILD_LIMITS = {
  maxParts: 400,
  maxPosition: 2000 * POSITION_UNIT,
  maxScale: 3 * SCALE_UNIT,
  /** A hit circle is at most five times the art's (decision 64). */
  maxHit: 5 * HIT_UNIT,
  /** Members of one mirror group: a part with its copies (two to four). */
  maxGroup: 4,
} as const;
const HALF_TURN = 180 * ROTATION_UNIT;
const FULL_TURN = 360 * ROTATION_UNIT;

/**
 * All whole numbers. `twin` is the index of the next member of the mirror group, or -1. `hit` is
 * the hit size in `HIT_UNIT`s of the art's radius; the key is left out when the part has none
 * (never `undefined`), so one build has one shape.
 */
export interface BuildPart {
  type: number;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  twin: number;
  hit?: number;
}
/**
 * Two marks, not one role (decision 3b): a tank can be usable as an enemy, by the player, or both.
 * Playing a build still means choosing one role for that run (`designPartsFromBuild` leaves the
 * role to the caller).
 */
export interface BuildMarks {
  enemy: boolean;
  player: boolean;
}
/** Parts in placed order: the order is the render height, front last. */
export interface TankBuild extends BuildMarks {
  parts: BuildPart[];
}

/**
 * Round half away from zero, so a value and its mirror image round alike; never -0. The product of
 * a decimal and its unit can land a hair under a half (0.285 * 100), so it is trimmed to 12
 * significant digits first: the decimal the author meant decides.
 */
function whole(value: number): number {
  const n = Math.sign(value) * Math.round(Number(Math.abs(value).toPrecision(12)));
  return n === 0 ? 0 : n;
}
/** The rounding of a tank code, for whoever shows a number the way the code will hold it. */
export { whole as roundedCount };
/**
 * Any finite angle in degrees, as whole hundredths in (-180, 180]. The angle is first put into one
 * turn (0 to 360) and only then rounded, so equivalent angles (-0.125 and 359.875) give one result.
 */
function foldRotation(degrees: number): number {
  const turn = ((degrees % 360) + 360) % 360;
  let units = whole(turn * ROTATION_UNIT) % FULL_TURN;
  if (units > HALF_TURN) units -= FULL_TURN;
  return units === 0 ? 0 : units;
}

/**
 * The radius of a part at scale 1, the number a tank design stores in `TankPart.radius`. Consumers
 * multiply it by the part's scale, as they do today. Built from the radii the 75 built-in tanks
 * carry (the most common one per type); the types no built-in uses are measured from the art data.
 */
export function partRadius(type: number): number {
  const radius = (radii as Record<string, number>)[type];
  if (radius === undefined) throw new Error(`Unknown part type ${type}.`);
  return radius;
}

/**
 * The hit size of a part as a whole count of `HIT_UNIT`s, or 0 for a part without one. A ratio
 * that rounds to exactly 1 is no hit size either. Limits are the raw ratio's, as for the scale:
 * rounding must not let a value past them.
 */
function hitCount(hit: number | undefined, minHit = PLAYER_MIN_HIT): number {
  if (hit === undefined) return 0;
  if (!Number.isFinite(hit)) throw new Error('A part has a number that is not finite.');
  if (!(hit >= minHit / HIT_UNIT && hit <= BUILD_LIMITS.maxHit / HIT_UNIT))
    throw new Error(`A part has a hit size outside ${(minHit / HIT_UNIT) * 100} to 500 %.`);
  const count = whole(hit * HIT_UNIT);
  return count === HIT_UNIT ? 0 : count;
}

/**
 * The hit circle of a part at scale 1, the number a tank design stores in `TankPart.radius`: the
 * art's radius times the part's hit size (a ratio, 1 for none), rounded to a thousandth of a tank
 * unit. The ratio is taken as the build holds it, so the editor and a decoded code agree to the
 * last digit. Every consumer of a part's radius (collision, body extent, the editor's limits)
 * reads that number, so none of them needs to know about hit sizes.
 */
export function hitRadius(type: number, hit?: number, minHit = PLAYER_MIN_HIT): number {
  const art = partRadius(type);
  const count = hitCount(hit, minHit);
  return count === 0 ? art : Math.round(((art * count) / HIT_UNIT) * 1000) / 1000;
}

/**
 * Why a build cannot be a tank, or null. A canonical build always passes; a decoded one must.
 * Mirror groups are cycles of `twin` links (each part's twin is the next member), two to four long.
 */
export function buildProblem(build: TankBuild, minHit = PLAYER_MIN_HIT): string | null {
  if (typeof build.enemy !== 'boolean' || typeof build.player !== 'boolean')
    return 'A tank needs its two marks, usable as enemy and usable by player.';
  const { parts } = build;
  if (!Array.isArray(parts) || parts.length < 1) return 'A tank needs at least one part.';
  if (parts.length > BUILD_LIMITS.maxParts)
    return `A tank can have at most ${BUILD_LIMITS.maxParts} parts.`;
  for (const part of parts) {
    if (!PART_TYPES.has(part.type) || !(part.type in radii))
      return `Unknown part type ${part.type}.`;
    for (const value of [part.x, part.y, part.rotation, part.scale, part.twin])
      if (!Number.isSafeInteger(value)) return 'A part has a number that is not a whole count.';
    if ([part.x, part.y, part.rotation, part.scale, part.twin].some((n) => Object.is(n, -0)))
      return 'A part has a negative zero.';
    if (Math.abs(part.x) > BUILD_LIMITS.maxPosition || Math.abs(part.y) > BUILD_LIMITS.maxPosition)
      return 'A part is too far from the tank centre.';
    if (part.rotation <= -HALF_TURN || part.rotation > HALF_TURN)
      return 'A part has a rotation outside -180 to 180 degrees.';
    if (part.scale < 1 || part.scale > BUILD_LIMITS.maxScale)
      return 'A part has a scale outside above 0 to 300 %.';
    if (part.twin < -1 || part.twin >= parts.length)
      return 'A part is twinned with a part that is not there.';
    if (part.hit !== undefined) {
      if (!Number.isSafeInteger(part.hit)) return 'A part has a number that is not a whole count.';
      if (part.hit === HIT_UNIT || part.hit < minHit || part.hit > BUILD_LIMITS.maxHit)
        return minHit === PLAYER_MIN_HIT
          ? "A part's hit size must be more than 100 % and at most 500 %."
          : `A part's hit size must be from ${(minHit / HIT_UNIT) * 100} to 500 %, but not exactly 100 %.`;
    }
  }
  return twinProblem(parts);
}

function twinProblem(parts: readonly BuildPart[]): string | null {
  const taken = new Set<number>();
  for (const [index, part] of parts.entries()) {
    if (part.twin < 0) continue;
    if (part.twin === index) return 'A part cannot be its own twin.';
    if (taken.has(part.twin)) return 'Two parts name the same twin.';
    taken.add(part.twin);
  }
  for (const [index, part] of parts.entries()) {
    if (part.twin < 0) continue;
    let size = 1;
    for (let at = part.twin; at !== index; at = parts[at].twin, size++)
      if (at < 0 || size >= BUILD_LIMITS.maxGroup)
        return `A mirror group is a loop of two to ${BUILD_LIMITS.maxGroup} parts.`;
  }
  return null;
}

/**
 * The canonical build of a tank's parts. Values are rounded to the fixed units and rotations are
 * folded; abusive values (not a number, far away, no or huge scale, twins that are not a loop of
 * two to four) are refused with a message, never repaired.
 */
export function canonicalBuild(
  parts: readonly TankPart[],
  marks: BuildMarks,
  minHit = PLAYER_MIN_HIT,
): TankBuild {
  const index = new Map<string, number>();
  for (const [at, part] of parts.entries()) {
    if (index.has(part.key)) throw new Error('Two parts have the same key.');
    index.set(part.key, at);
  }
  const build: TankBuild = {
    enemy: marks.enemy,
    player: marks.player,
    parts: parts.map((part) => {
      for (const value of [part.x, part.y, part.rotation, part.scale])
        if (!Number.isFinite(value)) throw new Error('A part has a number that is not finite.');
      // Limits are the library's, on the raw numbers: rounding must not let a value past them.
      if (Math.abs(part.x) > BUILD_LIMITS.maxPosition / POSITION_UNIT)
        throw new Error('A part is too far from the tank centre.');
      if (Math.abs(part.y) > BUILD_LIMITS.maxPosition / POSITION_UNIT)
        throw new Error('A part is too far from the tank centre.');
      if (!(part.scale > 0 && part.scale <= BUILD_LIMITS.maxScale / SCALE_UNIT))
        throw new Error('A part has a scale outside above 0 to 300 %.');
      const twin = part.twin === '' ? -1 : index.get(part.twin);
      if (twin === undefined) throw new Error('A part is twinned with a part that is not there.');
      const hit = hitCount(part.hit, minHit);
      return {
        type: part.type,
        x: whole(part.x * POSITION_UNIT),
        y: whole(part.y * POSITION_UNIT),
        rotation: foldRotation(part.rotation),
        scale: whole(part.scale * SCALE_UNIT),
        twin,
        ...(hit > 0 && { hit }),
      };
    }),
  };
  const problem = buildProblem(build, minHit);
  if (problem) throw new Error(problem);
  return build;
}

/**
 * Today's designs hold one role flag: a player tank is marked usable by the player, any other
 * usable as an enemy. A tank marked both comes from the editor, not from a design.
 */
export function marksOfDesign(avatar: boolean): BuildMarks {
  return { enemy: !avatar, player: avatar };
}

/** The tank parts of a build, ready for a design. Keys are made from the order, so they are stable. */
export function designPartsFromBuild(build: TankBuild, minHit = PLAYER_MIN_HIT): TankPart[] {
  const problem = buildProblem(build, minHit);
  if (problem) throw new Error(problem);
  const keyOf = (index: number) => `part-${index}`;
  return build.parts.map((part, index) => ({
    key: keyOf(index),
    type: part.type,
    twin: part.twin < 0 ? '' : keyOf(part.twin),
    x: part.x / POSITION_UNIT,
    y: part.y / POSITION_UNIT,
    rotation: part.rotation / ROTATION_UNIT,
    scale: part.scale / SCALE_UNIT,
    radius: hitRadius(part.type, part.hit === undefined ? undefined : part.hit / HIT_UNIT, minHit),
    ...(part.hit !== undefined && { hit: part.hit / HIT_UNIT }),
  }));
}

/** The first 128 bits of the SHA-256 of an ASCII text, as 32 hex characters. */
const hash128 = (text: string) => sha256Hex(text).slice(0, 32);

/**
 * The identity of a build: a hash of its canonical data (marks, then every part's numbers, twins
 * and order), 32 hex characters. The same build always has the same identity and any change to it
 * has another, so it tells whether a library entry is unchanged. It is taken from the data, before
 * any code text or compression. The `build1` tag lets a later rule change it on purpose.
 *
 * A part's hit size is written after its twin, only when it has one. A build without hit sizes
 * therefore keeps the identity it had before they existed (library ids are made from it), and two
 * builds that differ only in a hit size differ.
 */
export function buildIdentity(build: TankBuild): string {
  const problem = buildProblem(build);
  if (problem) throw new Error(`A build with a problem has no identity: ${problem}`);
  const marks = `${build.enemy ? 1 : 0}${build.player ? 1 : 0}`;
  return hash128(
    `build1|${marks}|${build.parts.map((p) => `${p.type} ${p.x} ${p.y} ${p.rotation} ${p.scale} ${p.twin}${p.hit === undefined ? '' : ` h${p.hit}`}`).join(';')}`,
  );
}

/**
 * The identity of what a tank looks like: each part's type, place, turn and scale in drawing order.
 * Marks, twins, hit sizes (the hit circle is not drawn art), keys and names are not in it, and unlike a build's identity it never refuses (a
 * drawing is made of whatever numbers the tank holds). It is the key of a drawn picture.
 *
 * Numbers a build could hold are rounded as a build rounds them (a part 0.004 away draws the same
 * picture). Numbers it could not hold (far away, no or huge scale, turns of more than a hundred
 * revolutions, not a number) are written as they are, so two different drawings never share a key.
 */
export function lookIdentity(
  parts: readonly Pick<TankPart, 'type' | 'x' | 'y' | 'rotation' | 'scale'>[],
): string {
  const inBuild = (p: (typeof parts)[number]) =>
    Math.abs(p.x) <= BUILD_LIMITS.maxPosition / POSITION_UNIT &&
    Math.abs(p.y) <= BUILD_LIMITS.maxPosition / POSITION_UNIT &&
    Math.abs(p.rotation) <= 36000 &&
    p.scale > 0 &&
    p.scale <= BUILD_LIMITS.maxScale / SCALE_UNIT;
  return hash128(
    `look1|${parts
      .map((p) =>
        inBuild(p)
          ? `${p.type} ${whole(p.x * POSITION_UNIT)} ${whole(p.y * POSITION_UNIT)} ${foldRotation(p.rotation)} ${whole(p.scale * SCALE_UNIT)}`
          : `raw ${p.type} ${p.x} ${p.y} ${p.rotation} ${p.scale}`,
      )
      .join(';')}`,
  );
}

/** The parts whose place in the list changes nothing when they are not drawn over a neighbour. */
const ORDER_FREE_PARTS: ReadonlySet<number> = new Set([5001, 5002]);
/** Drawn circles of two parts must be this far apart (tank units) before they swap. */
const ORDER_FREE_MARGIN = 1;

/**
 * The circle a part is drawn in (tank units): the part's origin as centre and, as radius, the
 * distance to its art box's centre plus the box's half-diagonal, times the scale. It holds the box
 * at any turn. Undefined when the art's bounds are not known (the part then counts as overlapping).
 */
function drawnRadius(part: BuildPart): number | undefined {
  const art = (
    layouts as Record<string, { bounds: { x: number; y: number; width: number; height: number } }>
  )[part.type];
  if (!art) return undefined;
  const { x, y, width, height } = art.bounds;
  const cx = x + width / 2,
    cy = y + height / 2;
  const reach = Math.sqrt(cx * cx + cy * cy) + Math.sqrt(width * width + height * height) / 2;
  return (reach * part.scale) / SCALE_UNIT;
}

/**
 * Whether two parts next to each other in the list may swap places without changing the tank. The
 * order of parts matters almost everywhere: draw order (an overlap), the gun list and its firing
 * order and random draws (simulation/tank.ts:91, weapons.ts:41), degradation's scan in mount order
 * over the body parts, where a part that is not a body still counts as a step
 * (simulation/degradation.ts:56), and a hit point equally near two parts goes to the first one
 * (hit-location.ts:12). So only a very small set swaps, and only when every one of those is
 * proven not to matter:
 * 1. neither is a body (type 2000 and up) and one is a Radar or Health Readout, which only count a
 *    counter down in `tickGuns` for the player, never a gun for an enemy or an ally and never
 *    random;
 * 2. their drawn circles (`drawnRadius`) do not touch, with a margin, so no overlap is drawn;
 * 3. their squared distances from the tank's centre differ, so no hit point ties.
 */
function commutes(a: BuildPart, b: BuildPart): boolean {
  if (a.type < 2000 || b.type < 2000) return false;
  if (!ORDER_FREE_PARTS.has(a.type) && !ORDER_FREE_PARTS.has(b.type)) return false;
  const ra = drawnRadius(a),
    rb = drawnRadius(b);
  if (ra === undefined || rb === undefined) return false;
  if (a.x * a.x + a.y * a.y === b.x * b.x + b.y * b.y) return false;
  const dx = a.x - b.x,
    dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy) / POSITION_UNIT > ra + rb + ORDER_FREE_MARGIN;
}

/**
 * The build with its parts in one order among all the orders that make the same tank (the
 * lexicographic normal form of the trace, `commutes` being the only swaps): the order of the
 * parts that cannot move is kept, the others take the smallest of their sort key first. Twins
 * follow their parts. Used for the identity of "the same tank held twice" (decision 179), never
 * for a code or for Share's identity, which keep the placed order.
 */
export function orderFreeBuild(build: TankBuild): TankBuild {
  // Most tanks hold no part that can move: their order is already the one order.
  if (!build.parts.some((part) => ORDER_FREE_PARTS.has(part.type))) return build;
  const left = build.parts.map((_, index) => index);
  const order: number[] = [];
  const key = (i: number) => {
    const p = build.parts[i];
    return [p.type, p.x, p.y, p.rotation, p.scale, p.hit ?? 0, i];
  };
  while (left.length > 0) {
    let best = -1;
    for (const [at, i] of left.entries()) {
      // Free to go first only when it swaps with every part before it that is still waiting.
      if (!left.slice(0, at).every((j) => commutes(build.parts[j], build.parts[i]))) continue;
      if (best < 0) best = at;
      else {
        const a = key(i),
          b = key(left[best]);
        const diff = a.findIndex((n, k) => n !== b[k]);
        if (a[diff] < b[diff]) best = at;
      }
    }
    order.push(left.splice(best, 1)[0]);
  }
  const place = new Map(order.map((from, to) => [from, to]));
  return {
    ...build,
    parts: order.map((from) => {
      const part = build.parts[from];
      return { ...part, twin: part.twin < 0 ? -1 : (place.get(part.twin) ?? part.twin) };
    }),
  };
}
