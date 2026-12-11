import bodyCircles from '../../../src/game/data/body-circles.json';

/*
 * Pure: limbs, the shorthand of a tank JSON for a run of parts along a path. A limb is turned into
 * plain parts (`expandLimbs`); facts, render and the code only ever see those parts.
 *
 *   "limbs": [ { "path": [[x, y], ...], "kind": "tentacle" | "smooth-tentacle" | "bubbles" | "wiggle",
 *                "scale"?: n | [start, end], "type"?: 1002, "radius"?: [r0, r1], "gap"?: 0,
 *                "mirror"?: true, "key"?: "tailL" } ]
 *
 * The path is a polyline in tank space (the tank faces +x). Every expanded part is keyed
 * `<key>-<i>` (default key `limb<n>`, i from 0 along the path); a mirrored copy of it is
 * `<key>-<i>-mirror`, twinned with it by the tank loader.
 *
 * Tentacle art (read from body-circles.json; parts are drawn at rotation 0 pointing toward -x):
 *   1503 Tentacle         base = the part origin (0, 0), a circle of r 7; tip circle centre at
 *                         x = -41.8 (r 3.5), so the arm is 41.8 px long at scale 1 (about 45 px with
 *                         the tip). 6 circles, tapering from r 7 to r 3.5.
 *   1504 Smooth Tentacle  base = the part origin (r 8.8); tip circle centre at x = -45.55 (r 3.5), so
 *                         45.55 px at scale 1. 7 circles. It also waves sideways by up to ~16 px.
 *   1501 Wiggle Cluster   base = the origin (r 10); the second lobe centre at x = -13.1 (r 7) swings
 *                         +-45 degrees; 13.1 px at scale 1.
 * So a part with direction angle a (the way the path runs) is rotated by a + 180 degrees, and the next
 * part's origin goes where this part's tip centre is: `length * scale` further along the path.
 * Parts are laid on the chord from their base to the point `length * scale` on along the path.
 *
 * Scale is limited to 0.1 to 3.
 */

export type LimbKind = 'tentacle' | 'smooth-tentacle' | 'bubbles' | 'wiggle';

export interface Limb {
  path: [number, number][];
  kind: LimbKind;
  /** One number, or `[at the start, at the end]` of the path (linear taper). Default 1. */
  scale?: number | [number, number];
  /** Bubbles only: the bubble type (default 1002). */
  type?: number;
  /** Bubbles only: radii in px at the start and at the end (default: the type's radius times `scale`). */
  radius?: [number, number];
  /** Bubbles only: extra px between neighbours (default 0: they just touch). */
  gap?: number;
  /** Add y-mirrored copies as twins. */
  mirror?: boolean;
  key?: string;
}

/** A part as the tank loader's `parts` list reads it. */
export interface LimbPart {
  key: string;
  type: number;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  mirror?: boolean;
}

export const MIN_LIMB_SCALE = 0.1;
export const MAX_LIMB_SCALE = 3;
const MAX_PARTS_PER_LIMB = 400;

const ARM_TYPE: Partial<Record<LimbKind, number>> = {
  tentacle: 1503,
  'smooth-tentacle': 1504,
  wiggle: 1501,
};

type CircleList = { x: number; y: number; r: number }[];
const circlesOf = (type: number): CircleList => {
  const list = (bodyCircles as Record<string, CircleList>)[type];
  if (!list?.length) throw new Error(`Part ${type} has no body circles.`);
  return list;
};

/** How far (px at scale 1) the farthest circle centre of an arm part is from its base, toward -x. */
export function armLength(type: number): number {
  return Math.max(...circlesOf(type).map((c) => -c.x));
}

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f || 0;
};
const clampScale = (s: number) => Math.min(MAX_LIMB_SCALE, Math.max(MIN_LIMB_SCALE, s));

/** A polyline with a position by arc length (clamped before the start, extended past the end). */
function pathOf(points: readonly [number, number][]) {
  if (points.length < 2) throw new Error('A limb path needs at least 2 points.');
  const lengths: number[] = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(
      lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
    );
  const total = lengths[lengths.length - 1];
  if (total <= 0) throw new Error('A limb path has no length.');
  const at = (s: number): [number, number] => {
    if (s <= 0) return [points[0][0], points[0][1]];
    let i = 1;
    while (i < points.length - 1 && lengths[i] < s) i++;
    const seg = lengths[i] - lengths[i - 1] || 1;
    const t = (s - lengths[i - 1]) / seg; // may pass 1: extends the last segment
    return [
      points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t,
      points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t,
    ];
  };
  return { total, at };
}

/** Degrees folded to -180..180. */
function fold(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

function scaleAt(limb: Limb, t: number): number {
  const s = limb.scale ?? 1;
  const [a, b] = Array.isArray(s) ? s : [s, s];
  return clampScale(a + (b - a) * Math.min(1, Math.max(0, t)));
}

function armParts(limb: Limb, key: string, type: number): LimbPart[] {
  const path = pathOf(limb.path);
  const base = armLength(type);
  const out: LimbPart[] = [];
  let at = 0;
  while (out.length < MAX_PARTS_PER_LIMB) {
    const scale = scaleAt(limb, at / path.total);
    const length = base * scale;
    // A last stub shorter than 0.4 of a part is left out.
    if (out.length > 0 && path.total - at < 0.4 * length) break;
    const [x0, y0] = path.at(at),
      [x1, y1] = path.at(at + length);
    const angle = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
    out.push({
      key: `${key}-${out.length}`,
      type,
      x: round(x0, 2),
      y: round(y0, 2),
      rotation: round(fold(angle + 180), 2),
      scale: round(scale, 4),
      ...(limb.mirror ? { mirror: true } : {}),
    });
    at += length;
    if (at >= path.total) break;
  }
  return out;
}

function bubbleParts(limb: Limb, key: string): LimbPart[] {
  const type = limb.type ?? 1002;
  const circle = circlesOf(type)[0];
  const path = pathOf(limb.path);
  const [startScale, endScale] = Array.isArray(limb.scale)
    ? limb.scale
    : [limb.scale ?? 1, limb.scale ?? 1];
  const [r0, r1] = limb.radius ?? [circle.r * startScale, circle.r * endScale];
  const radiusAt = (s: number) => {
    const r = r0 + (r1 - r0) * Math.min(1, Math.max(0, s / path.total));
    return Math.min(MAX_LIMB_SCALE, Math.max(MIN_LIMB_SCALE, r / circle.r)) * circle.r;
  };
  const gap = limb.gap ?? 0;
  const out: LimbPart[] = [];
  let at = 0;
  while (at <= path.total + 1e-6 && out.length < MAX_PARTS_PER_LIMB) {
    const r = radiusAt(at),
      scale = r / circle.r;
    const [cx, cy] = path.at(at);
    out.push({
      key: `${key}-${out.length}`,
      type,
      x: round(cx - circle.x * scale, 2),
      y: round(cy - circle.y * scale, 2),
      rotation: 0,
      scale: round(scale, 4),
      ...(limb.mirror ? { mirror: true } : {}),
    });
    // The next centre is r + r' (+ gap) on: r' is the radius there (one refinement is plenty).
    const guess = radiusAt(at + r + gap);
    at += r + radiusAt(at + r + gap + guess) + gap;
  }
  return out;
}

/** The parts of every limb, in order. */
export function expandLimbs(limbs: readonly Limb[]): LimbPart[] {
  return limbs.flatMap((limb, n) => {
    const key = limb.key ?? `limb${n}`;
    if (!Array.isArray(limb.path)) throw new Error(`Limb "${key}" has no path.`);
    if (limb.kind === 'bubbles') return bubbleParts(limb, key);
    const type = ARM_TYPE[limb.kind];
    if (type === undefined) throw new Error(`Limb "${key}": unknown kind "${String(limb.kind)}".`);
    return armParts(limb, key, type);
  });
}
