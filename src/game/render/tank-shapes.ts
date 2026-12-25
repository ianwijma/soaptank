import { composeColor, IDENTITY_COLOR, type ColorTransform } from '../assets/color-transform';
import { partSnapshot } from '../assets/part-snapshot';
import type { ArtClip, ArtClipView } from '../core/art/art-clip';
import { catalogArt, type ArtLibrary } from '../core/art/art-library';
import type { Rect, TankDesign, TankPart } from '../core/types';
import { partById } from '../data/catalog';
import leafFacts from '../data/part-leaves.json';

/*
 * Tank data to draw shapes. No DOM, canvas or Pixi: the same code can run in a browser, in a test
 * and on a server.
 */

/** A canvas or SVG `matrix(a, b, c, d, e, f)`, in pixels. */
export type ShapeMatrix = readonly [number, number, number, number, number, number];
export type Rgb = readonly [number, number, number];
export interface Ellipse {
  x: number;
  y: number;
  rx: number;
  ry: number;
  /** Radians. */
  rotation: number;
  fill: Rgb;
  stroke?: { color: Rgb; width: number };
}
/**
 * One leaf of a tank. Draw its ellipses under `matrix` (tank space) as one picture and fade that
 * picture by `alpha`: fading each ellipse would show them through each other.
 */
export interface TankShape {
  /** The key of the part it belongs to. */
  part: string;
  matrix: ShapeMatrix;
  alpha: number;
  /** Back to front. */
  ellipses: Ellipse[];
}

export interface LeafCircle {
  x: number;
  y: number;
  rx: number;
  ry: number;
  lineWidth: number;
  glints: { x: number; y: number; rx: number; ry: number; rotation: number; color: number }[];
}
export interface LeafFacts {
  colors: { base: number };
  rim: number;
  circles: LeafCircle[];
}
/** The leaf shapes everything is made of, by symbol id. */
export const LEAVES = leafFacts as Record<number, LeafFacts>;

/**
 * A bubble of a leaf as ellipses, back to front: the film with its rim, then its glints. `tint` is
 * a multiplier and an offset for every colour channel.
 */
export function bubbleEllipses(
  leaf: LeafFacts,
  bubble: Pick<LeafCircle, 'x' | 'y' | 'rx' | 'ry' | 'lineWidth'>,
  glints: LeafCircle['glints'],
  tint: readonly number[] = [1, 0],
): Ellipse[] {
  const color = (n: number) =>
    [n >> 16, (n >> 8) & 255, n & 255].map((c) =>
      Math.max(0, Math.min(255, c * tint[0] + tint[1])),
    ) as unknown as Rgb;
  const { x, y, rx, ry, lineWidth } = bubble;
  return [
    {
      x,
      y,
      rx,
      ry,
      rotation: 0,
      fill: color(leaf.colors.base),
      ...(lineWidth > 0 ? { stroke: { color: color(leaf.rim), width: lineWidth } } : {}),
    },
    ...glints.map((g) => ({
      x: g.x,
      y: g.y,
      rx: g.rx,
      ry: g.ry,
      rotation: g.rotation,
      fill: color(g.color),
    })),
  ];
}

const multiply = (p: ShapeMatrix, c: ShapeMatrix): ShapeMatrix => [
  p[0] * c[0] + p[2] * c[1],
  p[1] * c[0] + p[3] * c[1],
  p[0] * c[2] + p[2] * c[3],
  p[1] * c[2] + p[3] * c[3],
  p[0] * c[4] + p[2] * c[5] + p[4],
  p[1] * c[4] + p[3] * c[5] + p[5],
];

/** Where a mounted part stands in its tank. */
export function partMatrix(p: Pick<TankPart, 'x' | 'y' | 'rotation' | 'scale'>): ShapeMatrix {
  const angle = (p.rotation * Math.PI) / 180,
    c = Math.cos(angle) * p.scale,
    s = Math.sin(angle) * p.scale;
  return [c, s, -s, c, p.x, p.y];
}

/** The tank-space box around a box given in a part's own space. */
export function placedBounds(part: TankPart, box: Rect): Rect {
  const [a, b, c, d, e, f] = partMatrix(part);
  const corners = [box.x, box.x + box.width].flatMap((x) =>
    [box.y, box.y + box.height].map((y) => ({ x: e + x * a + y * c, y: f + x * b + y * d })),
  );
  const x = Math.min(...corners.map((p) => p.x)),
    y = Math.min(...corners.map((p) => p.y));
  return {
    x,
    y,
    width: Math.max(...corners.map((p) => p.x)) - x,
    height: Math.max(...corners.map((p) => p.y)) - y,
  };
}

/** The scale at which a still picture of the tank fits a square of `size` pixels. */
export function previewScale(design: Pick<TankDesign, 'parts'>, size: number) {
  const extent = Math.max(
    24,
    ...design.parts.map((p) => Math.hypot(p.x, p.y) + p.radius * p.scale),
  );
  return Math.min(1.5, (size - 16) / (extent * 2));
}

function clipShapes(
  clip: ArtClipView,
  part: string,
  matrix: ShapeMatrix,
  color: ColorTransform,
  out: TankShape[],
) {
  const leaf = LEAVES[clip.id];
  if (leaf) {
    const { mult, add } = color,
      alpha = Math.max(0, Math.min(1, mult[3] + add[3] / 255));
    if (!alpha) return;
    const tinted = (rgb: Rgb) =>
      rgb.map((c, i) => Math.max(0, Math.min(255, c * mult[i] + add[i]))) as unknown as Rgb;
    const ellipses = leaf.circles
      .flatMap((circle) => bubbleEllipses(leaf, circle, circle.glints))
      .map((e) => ({
        ...e,
        fill: tinted(e.fill),
        ...(e.stroke ? { stroke: { ...e.stroke, color: tinted(e.stroke.color) } } : {}),
      }));
    out.push({ part, matrix, alpha, ellipses });
    return;
  }
  for (const p of clip.placements) {
    const child = clip.children.get(p.depth)?.clip;
    if (!child) continue;
    const m = p.matrix;
    clipShapes(
      child,
      part,
      multiply(matrix, [m.a, m.b, m.c, m.d, m.tx / 20, m.ty / 20]),
      p.color ? composeColor(color, p.color) : color,
      out,
    );
  }
}

/**
 * A tank that can be drawn at a frame and moved on by one frame. Every part starts at the first
 * frame of its timeline, with phases that depend only on the part's type, so the same data always
 * gives the same shapes at the same frame. A part type the catalog does not know draws nothing.
 * Frames are counted, not timed: how often to step is up to the caller.
 */
export class TankPose {
  private readonly parts: { part: TankPart; index: number; clip: ArtClip }[] = [];
  private age = 1;
  constructor(design: Pick<TankDesign, 'parts'>, art: ArtLibrary = catalogArt) {
    design.parts.forEach((part, index) => {
      const definition = partById(part.type);
      if (definition)
        this.parts.push({ part, index, clip: partSnapshot(definition, art, 'poster', part.y) });
    });
  }
  /** The frame the tank is at; the first frame is 1. */
  get frame() {
    return this.age;
  }
  /** The tank as leaves of ellipses, back to front, at the current frame. */
  shapes(): TankShape[] {
    const out: TankShape[] = [];
    for (const { part, clip } of this.parts)
      clipShapes(clip, part.key, partMatrix(part), IDENTITY_COLOR, out);
    return out;
  }
  /** The tank as bubbles, part by part in design order, at the current frame (see `tankBubbles`). */
  bubbles(): TankBubble[] {
    const out: TankBubble[] = [];
    for (const { part, index, clip } of this.parts) {
      const angle = (part.rotation * Math.PI) / 180,
        gun = gunBubble(part.type);
      let holder: ArtClipView | undefined = gun && clip;
      for (const depth of gun?.path ?? []) holder = holder?.children.get(depth)?.clip;
      clipBubbles(clip, partMatrix(part), IDENTITY_COLOR, (circle, m, alpha, leaf) => {
        out.push({
          x: m[0] * circle.x + m[2] * circle.y + m[4],
          y: m[1] * circle.x + m[3] * circle.y + m[5],
          r: Math.sqrt(Math.abs((m[0] * m[3] - m[1] * m[2]) * circle.rx * circle.ry)),
          part: index,
          type: part.type,
          angle,
          alpha,
          ...(leaf === holder && circle === LEAVES[leaf.id]!.circles[gun!.circle]
            ? { own: true }
            : {}),
        });
      });
    }
    return out;
  }
  /** Move every part on by one frame. */
  step() {
    this.age++;
    for (const { part, clip } of this.parts) clip.advance(this.age, part.y);
  }
}

/** One bubble of a tank as the photoreal film takes it: centre and radius in tank space. */
export interface TankBubble {
  x: number;
  y: number;
  r: number;
  /** The index of the part in the design's `parts`. */
  part: number;
  /** The part's type id. */
  type: number;
  /** The part's own rotation in radians (a gun's barrel heading). */
  angle: number;
  alpha: number;
  /** Set on the bubble of a weapon part that holds its gun (see `gunBubble`). */
  own?: boolean;
}

/** Which bubble of a part's art: the depths from the part's clip down to a leaf, and its circle. */
export interface BubblePath {
  path: readonly number[];
  circle: number;
}
const gunBubbles = new Map<number, BubblePath | undefined>();

/**
 * The bubble of a weapon part that holds its gun in the photoreal look: the biggest one of the part
 * at rest. Found once per part type, by its place in the art and not by its size of the moment: the
 * art breathes, so bubbles of near equal size trade places (decision 235), and some art adds or
 * takes away bubbles as it plays (the Massive Cannon's charge, the Sapper Drone). Undefined for a
 * part that is no weapon or has no bubbles.
 */
export function gunBubble(type: number): BubblePath | undefined {
  if (gunBubbles.has(type)) return gunBubbles.get(type);
  const definition = type >= 2000 ? partById(type) : undefined;
  let found: BubblePath | undefined,
    biggest = 0;
  const visit = (clip: ArtClipView, area: number, path: readonly number[]) => {
    const leaf = LEAVES[clip.id];
    leaf?.circles.forEach((c, circle) => {
      const size = area * c.rx * c.ry;
      if (size > biggest) {
        biggest = size;
        found = { path, circle };
      }
    });
    if (leaf) return;
    for (const { depth, matrix: m } of clip.placements) {
      const child = clip.children.get(depth)?.clip;
      if (child) visit(child, area * Math.abs(m.a * m.d - m.b * m.c), [...path, depth]);
    }
  };
  if (definition) visit(partSnapshot(definition, catalogArt), 1, []);
  gunBubbles.set(type, found);
  return found;
}

function clipBubbles(
  clip: ArtClipView,
  matrix: ShapeMatrix,
  color: ColorTransform,
  into: (circle: LeafCircle, matrix: ShapeMatrix, alpha: number, leaf: ArtClipView) => void,
) {
  const leaf = LEAVES[clip.id];
  if (leaf) {
    const { mult, add } = color,
      alpha = Math.max(0, Math.min(1, mult[3] + add[3] / 255));
    if (!alpha) return;
    for (const circle of leaf.circles) into(circle, matrix, alpha, clip);
    return;
  }
  for (const p of clip.placements) {
    const child = clip.children.get(p.depth)?.clip;
    if (!child) continue;
    const m = p.matrix;
    clipBubbles(
      child,
      multiply(matrix, [m.a, m.b, m.c, m.d, m.tx / 20, m.ty / 20]),
      p.color ? composeColor(color, p.color) : color,
      into,
    );
  }
}

/**
 * The still pose of a tank as bubbles (centre, radius in tank space), part by part in design
 * order: what a tank view hands the photoreal film. The radius is the one the view gives
 * (`sqrt(|det| rx ry)` of the leaf's matrix). A part type the catalog does not know has none.
 */
export function tankBubbles(
  design: Pick<TankDesign, 'parts'>,
  art: ArtLibrary = catalogArt,
): TankBubble[] {
  return new TankPose(design, art).bubbles();
}

/** The still pose of a tank: its first frame. */
export function tankShapes(
  design: Pick<TankDesign, 'parts'>,
  art: ArtLibrary = catalogArt,
): TankShape[] {
  return new TankPose(design, art).shapes();
}
