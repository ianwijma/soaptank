// What the new editor's canvas draws around and over the tank: the tier rings, the mirror lines,
// the red outline of parts that are not valid, the selection and its marquee, and the mini-map. Plain 2D canvas calls in CSS
// pixels (`dpr` turns them into device pixels); the tank itself is the photoreal picture
// (`components/editor/editor-tank-picture.ts`). The view transform is `core/editor-view.ts`; nothing here owns state.

import {
  tankToMinimap,
  tankToScreen,
  type Bounds,
  type EditorView,
  type Viewport,
} from '../core/editor-view';
import type { TankPart, Vec } from '../core/types';
import type { TankShape } from './tank-shapes';

/** A line of the mirror: `y` is the horizontal line y = 0, `x` the vertical line x = 0. */
export type MirrorLine = 'x' | 'y';

/**
 * How far each part's artwork reaches from the part's own position, in tank units, read from the
 * shapes drawn for it (a weapon sticks out further than its radius). A part without shapes is not
 * in the result.
 */
export function artworkReach(
  shapes: readonly TankShape[],
  parts: readonly Pick<TankPart, 'key' | 'x' | 'y'>[],
): Map<string, number> {
  const origin = new Map(parts.map((p) => [p.key, p] as const)),
    reach = new Map<string, number>();
  for (const { part, matrix, ellipses } of shapes) {
    const from = origin.get(part);
    if (!from) continue;
    const [a, b, c, d, e, f] = matrix,
      // The leaves are scaled alike in both directions: a part's scale and its art's own.
      scale = Math.hypot(a, b);
    for (const ellipse of ellipses) {
      const x = a * ellipse.x + c * ellipse.y + e,
        y = b * ellipse.x + d * ellipse.y + f,
        size = (Math.max(ellipse.rx, ellipse.ry) + (ellipse.stroke?.width ?? 0) / 2) * scale,
        far = Math.hypot(x - from.x, y - from.y) + size;
      if (Number.isFinite(far)) reach.set(part, Math.max(reach.get(part) ?? 0, far));
    }
  }
  return reach;
}

const INK = '210 251 255';
const rgba = (alpha: number) => `rgb(${INK} / ${alpha})`;

/*
 * On the light sand of the photoreal editor (decision 290) a light line alone cannot be told from
 * the floor, so every line there has a dark edge. The `onSand` argument of the functions below
 * asks for that; the shapes, widths' order and dashes stay as they are without it.
 */
const EDGE = 'rgb(3 22 34 / 0.95)';
const LIGHT = 'rgb(233 252 255)';

/** Strokes the current path; with `edge`, a line of `under` shows `edge` wide on both sides. */
function stroke(ctx: CanvasRenderingContext2D, edge: number, under = EDGE) {
  if (edge > 0) {
    const { lineWidth, strokeStyle } = ctx;
    ctx.lineWidth = lineWidth + edge * 2;
    ctx.strokeStyle = under;
    ctx.stroke();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = strokeStyle;
  }
  ctx.stroke();
}

export interface BackdropOptions {
  /** The radius of each tier's ring, tier 1 first. */
  rings: readonly number[];
  /** The tank's tier (1 to ...): its ring stands out. */
  tier: number;
  /** The mirror lines of the mode in use. */
  lines: readonly MirrorLine[];
}

/** Clears the canvas and draws the tier rings and the mirror lines under the tank. */
export function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  view: Readonly<EditorView>,
  viewport: Viewport,
  dpr: number,
  { rings, tier, lines }: BackdropOptions,
  onSand = false,
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  const middle = tankToScreen(view, viewport, { x: 0, y: 0 });
  rings.forEach((radius, index) => {
    const current = index + 1 === tier;
    ctx.beginPath();
    ctx.arc(middle.x, middle.y, radius * view.zoom, 0, Math.PI * 2);
    if (current) {
      ctx.fillStyle = rgba(0.05);
      ctx.fill();
    }
    ctx.lineWidth = current ? 2 : 1;
    if (onSand) {
      // On sand the rings are dark: the tank's own is wide with light edges, the others thin.
      // (The reverse of the selection's light line with dark edges, so the two are told apart.)
      ctx.lineWidth = current ? 2.5 : 1.25;
      ctx.strokeStyle = current ? EDGE : 'rgb(3 22 34 / 0.8)';
      stroke(ctx, current ? 1 : 0, LIGHT);
    } else {
      ctx.strokeStyle = rgba(current ? 0.5 : 0.2);
      ctx.stroke();
    }
  });
  ctx.save();
  ctx.setLineDash([9, 7]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = onSand ? 'rgb(170 242 255)' : 'rgb(141 233 248 / 0.85)';
  ctx.fillStyle = 'rgb(141 233 248 / 0.95)';
  ctx.font = '13px Verdana, Arial, sans-serif';
  for (const line of lines) {
    ctx.beginPath();
    if (line === 'y') {
      ctx.moveTo(0, middle.y);
      ctx.lineTo(viewport.width, middle.y);
    } else {
      ctx.moveTo(middle.x, 0);
      ctx.lineTo(middle.x, viewport.height);
    }
    stroke(ctx, onSand ? 1 : 0);
  }
  if (lines.length) {
    ctx.setLineDash([]);
    const y = Math.min(viewport.height - 6, Math.max(16, middle.y - 8));
    if (onSand) {
      // The words get a plate of their own: no one colour of text reads on all of the sand.
      ctx.fillStyle = EDGE;
      ctx.beginPath();
      ctx.roundRect(4, y - 14, ctx.measureText('mirror axis').width + 12, 20, 10);
      ctx.fill();
      ctx.fillStyle = 'rgb(170 242 255)';
    }
    ctx.fillText('mirror axis', 10, y);
  }
  ctx.restore();
}

/**
 * How far a part's hit circle reaches (tank units) when it is larger than the art because the part
 * carries a hit size, else 0: a part without one has no ring to show.
 */
export const hitRingRadius = (part: Pick<TankPart, 'radius' | 'scale' | 'hit'>): number =>
  part.hit !== undefined && part.hit > 1 ? Math.abs(part.radius * part.scale) : 0;

/**
 * A thin ring at the hit circle round each part whose hit size is larger than its art (decision
 * 66): the art is drawn as it is, the ring says how far the part can be hit and how far it counts
 * towards the tank's size. A solid warm line, thinner than the selection's, in the weapons' gold.
 */
export function drawHitRings(
  ctx: CanvasRenderingContext2D,
  view: Readonly<EditorView>,
  viewport: Viewport,
  dpr: number,
  parts: readonly Pick<TankPart, 'x' | 'y' | 'radius' | 'scale' | 'hit'>[],
  onSand = false,
) {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 1.5;
  ctx.setLineDash([]);
  ctx.strokeStyle = onSand ? 'rgb(255 214 92)' : 'rgb(255 205 70 / 0.85)';
  for (const part of parts) {
    const radius = hitRingRadius(part) * view.zoom;
    if (radius <= 0) continue;
    const at = tankToScreen(view, viewport, part);
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
    stroke(ctx, onSand ? 1.25 : 0);
  }
  ctx.restore();
}

/** A red dashed outline round each of `parts`, over the tank: they are not valid where they are. */
export function drawInvalidOutlines(
  ctx: CanvasRenderingContext2D,
  view: Readonly<EditorView>,
  viewport: Viewport,
  dpr: number,
  parts: readonly Pick<TankPart, 'key' | 'x' | 'y' | 'radius' | 'scale'>[],
  reach: ReadonlyMap<string, number>,
  onSand = false,
) {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = onSand ? 2.5 : 2;
  ctx.strokeStyle = '#ff6b5a';
  ctx.fillStyle = onSand ? 'rgb(255 70 50 / 0.22)' : 'rgb(255 107 90 / 0.14)';
  for (const part of parts) {
    const at = tankToScreen(view, viewport, part),
      radius = (reach.get(part.key) ?? Math.abs(part.radius * part.scale)) * view.zoom + 4;
    ctx.beginPath();
    ctx.arc(at.x, at.y, Math.max(radius, 6), 0, Math.PI * 2);
    ctx.fill();
    stroke(ctx, onSand ? 1.5 : 0);
  }
  ctx.restore();
}

/**
 * The selection: a ring round each selected part, solid for the one that leads its group and
 * dashed and fainter for its mirror copies (the faded parts of the selection).
 */
export function drawSelection(
  ctx: CanvasRenderingContext2D,
  view: Readonly<EditorView>,
  viewport: Viewport,
  dpr: number,
  parts: readonly Pick<TankPart, 'key' | 'x' | 'y' | 'radius' | 'scale'>[],
  ghosts: ReadonlySet<string>,
  reach: ReadonlyMap<string, number>,
  onSand = false,
) {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 2;
  for (const part of parts) {
    const at = tankToScreen(view, viewport, part),
      radius = Math.max(
        (reach.get(part.key) ?? Math.abs(part.radius * part.scale)) * view.zoom + 5,
        8,
      ),
      copy = ghosts.has(part.key);
    ctx.setLineDash(copy ? [4, 4] : []);
    ctx.strokeStyle = copy ? (onSand ? LIGHT : 'rgb(210 251 255 / 0.6)') : '#ffffff';
    ctx.fillStyle = copy ? 'rgb(210 251 255 / 0.06)' : 'rgb(210 251 255 / 0.14)';
    // The one that leads is the wider line; its copies are thinner and dashed.
    if (onSand) ctx.lineWidth = copy ? 1.5 : 2.5;
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
    ctx.fill();
    stroke(ctx, onSand ? 1.5 : 0);
  }
  ctx.restore();
}

/** The rectangle of a marquee being dragged, between two points in canvas pixels. */
export function drawMarquee(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  from: Vec,
  to: Vec,
  onSand = false,
) {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#d2fbff';
  ctx.fillStyle = 'rgb(210 251 255 / 0.12)';
  const x = Math.min(from.x, to.x),
    y = Math.min(from.y, to.y),
    width = Math.abs(from.x - to.x),
    height = Math.abs(from.y - to.y);
  ctx.fillRect(x, y, width, height);
  if (onSand) {
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    stroke(ctx, 1.5);
  } else ctx.strokeRect(x, y, width, height);
  ctx.restore();
}

/** The colours of a part in the mini-map: bubbles blue, everything else gold, as in the art. */
const MINIMAP_BODY = '#35a9e6';
const MINIMAP_WEAPON = '#d6a900';

/**
 * The mini-map: the largest tier's ring and the tank, scaled into `size` as `world` is (the same
 * layout as `minimapFrame` and `minimapToTank` of `core/editor-view.ts`). The tank is each part as
 * a dot (an old look), or `picture`, the photoreal picture of the whole map (null: none yet).
 */
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  world: Bounds,
  size: Viewport,
  dpr: number,
  ring: number,
  parts: readonly Pick<TankPart, 'key' | 'type' | 'x' | 'y' | 'radius' | 'scale'>[],
  reach: ReadonlyMap<string, number>,
  picture?: CanvasImageSource | null,
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size.width, size.height);
  const middle = tankToMinimap(world, size, { x: 0, y: 0 }),
    edge = tankToMinimap(world, size, { x: ring, y: 0 });
  ctx.beginPath();
  ctx.arc(middle.x, middle.y, Math.abs(edge.x - middle.x), 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = rgba(0.3);
  ctx.stroke();
  if (picture !== undefined) {
    if (picture) ctx.drawImage(picture, 0, 0, size.width, size.height);
    return;
  }
  for (const part of parts) {
    const at = tankToMinimap(world, size, part),
      reached = reach.get(part.key) ?? Math.abs(part.radius * part.scale),
      far = tankToMinimap(world, size, { x: part.x + reached, y: part.y }),
      radius = Math.max(1.2, Math.abs(far.x - at.x));
    ctx.beginPath();
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = part.type < 2000 ? MINIMAP_BODY : MINIMAP_WEAPON;
    ctx.fill();
  }
}
