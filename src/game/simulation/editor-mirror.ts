import type { TankPart } from '../core/types';
import { displayRotation } from '../core/display-values';
import { POSITION_UNIT, roundedCount } from '../core/tank-build';

/**
 * Mirror groups. A group is a cycle of `twin` keys (A to B to C to D to A); a pair A and B,
 * where each names the other, is a cycle of two and is today's data unchanged. The part
 * shape, the tank code, drafts and checkpoints do not change.
 */
export type MirrorMode = 'off' | 'top-bottom' | 'left-right' | 'four-way';
export const MIRROR_MODES: readonly MirrorMode[] = ['off', 'top-bottom', 'left-right', 'four-way'];

/** The old creator passes a flag: true is the top-bottom mirror of today. */
export const mirrorMode = (mode: MirrorMode | boolean): MirrorMode =>
  mode === true ? 'top-bottom' : mode === false ? 'off' : mode;

/** One mirror copy: `y` flips y, `x` flips x, `xy` flips both (a half turn). */
export type MirrorOp = 'y' | 'x' | 'xy';
/** Copies of a part in cycle order: the group is A, then these, then back to A. */
const CYCLE: readonly MirrorOp[] = ['y', 'xy', 'x'];
/** Which flips each mode makes. */
export const modeOps = (mode: MirrorMode): MirrorOp[] =>
  mode === 'top-bottom'
    ? ['y']
    : mode === 'left-right'
      ? ['x']
      : mode === 'four-way'
        ? [...CYCLE]
        : [];
/** The mirror lines a mode has: `y` is the line y = 0 (copies swap top and bottom). */
export const modeAxes = (mode: MirrorMode): ('x' | 'y')[] =>
  mode === 'top-bottom'
    ? ['y']
    : mode === 'left-right'
      ? ['x']
      : mode === 'four-way'
        ? ['y', 'x']
        : [];

/** Positions are whole hundredths (a count); the editor no longer rounds to twentieths. */
export const roundPosition = (value: number) =>
  roundedCount(value * POSITION_UNIT) / POSITION_UNIT || 0;
const SAME = 0.005;
const near = (a: number, b: number) => Math.abs(a - b) < SAME;
/** Two parts lie on top of each other. */
export const sameSpot = (a: Pick<TankPart, 'x' | 'y'>, b: Pick<TankPart, 'x' | 'y'>) =>
  near(a.x, b.x) && near(a.y, b.y);

/** Position and rotation of a copy. Top-bottom: r to -r. Left-right: r to 180 - r. Both: r + 180. */
export function mirrored(
  part: Pick<TankPart, 'x' | 'y' | 'rotation'>,
  op: MirrorOp,
  round: (value: number) => number = roundPosition,
) {
  return {
    x: op === 'y' ? part.x : round(-part.x),
    y: op === 'x' ? part.y : round(-part.y),
    rotation: displayRotation(
      op === 'y' ? 360 - part.rotation : op === 'x' ? 180 - part.rotation : part.rotation + 180,
    ),
  };
}

/** The keys of the cycle that `key` belongs to, starting at `key`. A broken chain is one part. */
export function groupKeys(parts: TankPart[], key: string): string[] {
  const start = parts.find((p) => p.key === key);
  if (!start) return [];
  const keys = [key];
  let next = start.twin;
  while (next && next !== key) {
    if (keys.includes(next)) return [key];
    const part = parts.find((p) => p.key === next);
    if (!part) return [key];
    keys.push(next);
    next = part.twin;
  }
  return next === key ? keys : [key];
}
export const groupMembers = (parts: TankPart[], key: string) =>
  groupKeys(parts, key).flatMap((k) => parts.filter((p) => p.key === k));
/** The member drawn first (lowest in the order): what a list row stands for. */
export const groupAnchor = (parts: TankPart[], key: string) => {
  const keys = new Set(groupKeys(parts, key));
  return parts.find((p) => keys.has(p.key))?.key ?? key;
};

/**
 * The mode of the group of `key`, read from its shape. A pair is top-bottom or left-right by
 * where its partner is; three or four members are four-way. A four-way group that sits on one
 * mirror line has two members and reads as the mode its copy shows.
 */
export function groupMode(parts: TankPart[], key: string): MirrorMode {
  const members = groupMembers(parts, key);
  if (members.length < 2) return 'off';
  if (members.length > 2) return 'four-way';
  const [a, b] = members;
  const flipY = near(a.x, b.x) && near(a.y, -b.y),
    flipX = near(a.y, b.y) && near(a.x, -b.x);
  return flipY
    ? 'top-bottom'
    : flipX
      ? 'left-right'
      : near(a.x, -b.x) && near(a.y, -b.y)
        ? 'four-way'
        : 'top-bottom';
}

interface Copy {
  op: MirrorOp;
  x: number;
  y: number;
  rotation: number;
}
/** The copies a part should have: one per op, none on top of the part or of another copy. */
function wantedCopies(part: TankPart, mode: MirrorMode, round = roundPosition): Copy[] {
  const found: Copy[] = [];
  // A plain flip wins over a half turn where both land on the same spot (a part on a line).
  for (const op of ['y', 'x', 'xy'] as const) {
    if (!modeOps(mode).includes(op)) continue;
    const copy = { op, ...mirrored(part, op, round) };
    if (near(copy.x, part.x) && near(copy.y, part.y)) continue;
    if (found.some((c) => near(c.x, copy.x) && near(c.y, copy.y))) continue;
    found.push(copy);
  }
  return CYCLE.flatMap((op) => found.filter((c) => c.op === op));
}

/** A key for a new copy that no part uses. */
function freshKey(parts: TankPart[], base: string, taken: Set<string>) {
  let n = 1;
  let key = `${base}-twin`;
  while (parts.some((p) => p.key === key) || taken.has(key)) key = `${base}-twin-${++n}`;
  taken.add(key);
  return key;
}

/**
 * Turn every other member of the group of `anchor` the way a mirror image of the anchor turns,
 * by where the member lies (across y, across x, or both). Positions and the cycle stay.
 */
export function alignRotations(parts: TankPart[], anchor: string): TankPart[] {
  const base = parts.find((p) => p.key === anchor);
  if (!base) return parts;
  const members = new Set(groupKeys(parts, anchor));
  return parts.map((p) => {
    if (p.key === anchor || !members.has(p.key)) return p;
    const op: MirrorOp = near(p.x, base.x) ? 'y' : near(p.y, base.y) ? 'x' : 'xy';
    const rotation = mirrored(base, op).rotation;
    return rotation === p.rotation ? p : { ...p, rotation };
  });
}

/** Parts for a new placement: the part and its copies, linked as one cycle. */
export function placementGroup(
  base: TankPart,
  mode: MirrorMode,
  newKey?: (base: string) => string,
  round = roundPosition,
): TankPart[] {
  let made = 0;
  const nameCopy = newKey ?? ((b: string) => `${b}-twin${++made > 1 ? `-${made}` : ''}`);
  const copies = wantedCopies(base, mode, round).map((c) => ({
    ...base,
    key: nameCopy(base.key),
    x: c.x,
    y: c.y,
    rotation: c.rotation,
  }));
  const group = [base, ...copies];
  if (group.length < 2) return [{ ...base, twin: '' }];
  return group.map((p, i) => ({ ...p, twin: group[(i + 1) % group.length].key }));
}

/** Add the copies a group is missing for `mode`, next to its last member. Nothing is removed. */
export function completeGroup(
  parts: TankPart[],
  key: string,
  mode: MirrorMode,
  newKey?: (base: string) => string,
  round = roundPosition,
): { parts: TankPart[]; added: string[] } {
  const taken = new Set<string>();
  const nameCopy = newKey ?? ((base: string) => freshKey(parts, base, taken));
  const members = groupMembers(parts, key);
  const kept = members.find((p) => p.key === key);
  if (!kept) return { parts, added: [] };
  const missing = wantedCopies(kept, mode, round).filter(
    (c) => !members.some((m) => near(m.x, c.x) && near(m.y, c.y)),
  );
  if (!missing.length) return { parts, added: [] };
  const created = missing.map((c) => ({
    ...kept,
    key: nameCopy(key),
    x: c.x,
    y: c.y,
    rotation: c.rotation,
    twin: '',
  }));
  const ring = [...members, ...created];
  const relink = new Map(ring.map((p, i) => [p.key, ring[(i + 1) % ring.length].key]));
  const last = Math.max(...members.map((m) => parts.indexOf(m)));
  const result: TankPart[] = [];
  parts.forEach((p, i) => {
    result.push(relink.has(p.key) ? { ...p, twin: relink.get(p.key) ?? '' } : p);
    if (i === last) result.push(...created.map((c) => ({ ...c, twin: relink.get(c.key) ?? '' })));
  });
  return { parts: result, added: created.map((c) => c.key) };
}

/**
 * Make each group match `mode` (row 47). `keys` names one kept member per group: the part that
 * was clicked, or `groupAnchor` of a list row. Its position and rotation stay; copies are added
 * where the mode needs one and removed where it does not. A second key of the same group is
 * ignored. New copies sit next to the group, so its members stay adjacent.
 */
export function setGroupMode(parts: TankPart[], keys: string[], mode: MirrorMode): TankPart[] {
  let result = parts;
  const done = new Set<string>();
  for (const key of keys) {
    if (done.has(key)) continue;
    const members = groupKeys(result, key);
    members.forEach((k) => done.add(k));
    const kept = result.find((p) => p.key === key);
    if (!kept) continue;
    const wanted = wantedCopies(kept, mode);
    const group = groupMembers(result, key);
    const stale = group.filter(
      (m) => m.key !== key && !wanted.some((c) => near(m.x, c.x) && near(m.y, c.y)),
    );
    result = removeFromGroups(
      result,
      stale.map((m) => m.key),
    );
    result = completeGroup(result, key, mode).parts;
  }
  return result;
}

/**
 * Remove parts and repair the cycles they were in: a remaining member whose twin is gone points
 * at the next remaining member, and a lone member has no twin.
 */
export function removeFromGroups(parts: TankPart[], keys: string[]): TankPart[] {
  const removed = new Set(keys);
  const byKey = new Map(parts.map((p) => [p.key, p]));
  const next = (from: TankPart) => {
    const seen = new Set([from.key]);
    let key = from.twin;
    while (key && removed.has(key) && !seen.has(key)) {
      seen.add(key);
      key = byKey.get(key)?.twin ?? '';
    }
    return key && !removed.has(key) && key !== from.key ? key : '';
  };
  return parts
    .filter((p) => !removed.has(p.key))
    .map((p) => (removed.has(p.twin) ? { ...p, twin: next(p) } : p));
}
