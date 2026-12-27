// What a picture of a tank is asked for, and what a picture maker is (docs/photoreal-only-spec.md,
// section 5). Types and pure helpers only: no Pixi, no DOM, so the queue in
// `components/photoreal-pictures.ts`, the light maker of the test build and the unit tests can use
// them without the GL code.

import { lookIdentity } from '../../core/tank-build';
import type { TankDesign } from '../../core/types';
import { NO_FIELD_LIGHT } from '../../core/world-light';
import { iconScale } from '../part-icon-scale';
import { fixedGunRadius } from './gun-rest';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_OWN,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type ShieldCircle,
} from '../tank-film-hook';
import { tankBubbles, tankShapes, type TankBubble } from '../tank-shapes';

/** The circles of a tank as the film takes them: `FILM_STRIDE` numbers each. */
export interface FilmCircles {
  circles: Float64Array;
  count: number;
  /** The weapon part types among them (2000 and up). */
  weapons: number[];
}

/** The circles of a design as the film takes them (the pose's bubbles when given). */
export function filmCircles(
  design: Pick<TankDesign, 'parts'>,
  bubbles: readonly TankBubble[] = tankBubbles(design),
): FilmCircles {
  const circles = new Float64Array(bubbles.length * FILM_STRIDE),
    weapons = new Set<number>();
  bubbles.forEach((b, i) => {
    const o = i * FILM_STRIDE;
    circles[o + FILM_X] = b.x;
    circles[o + FILM_Y] = b.y;
    circles[o + FILM_R] = b.r;
    circles[o + FILM_PART] = b.part;
    circles[o + FILM_TYPE] = b.type;
    circles[o + FILM_ANGLE] = b.angle;
    circles[o + FILM_ALPHA] = b.alpha;
    circles[o + FILM_OWN] = b.own ? 1 : 0;
    if (b.type >= 2000) weapons.add(b.type);
  });
  return { circles, count: bubbles.length, weapons: [...weapons] };
}

/** The circles a tank view handed the film (its own reused array), as a request takes them. */
export function viewCircles(buffer: Float64Array, count: number): FilmCircles {
  const circles = buffer.slice(0, count * FILM_STRIDE),
    weapons = new Set<number>();
  for (let i = 0; i < count; i++) {
    const type = circles[i * FILM_STRIDE + FILM_TYPE]!;
    if (type >= 2000) weapons.add(type);
  }
  return { circles, count, weapons: [...weapons] };
}

/** The pixels left free round the tank's real bounds: room for the rim light. */
export const PICTURE_MARGIN = 5;
/** A slightly deeper light than shallow water: reads better at chooser size. */
export const PICTURE_LIGHT = 0.55;

/**
 * Where a tank sits in a square of `size` pixels (decision 270): the scale and the centre of its
 * real bounds (its bubbles, not its parts' reach from the origin), so it fills the box and is
 * centred in it, whatever its shape. A tank whose gun would cross the edge is then made smaller by
 * the maker (`fitRequest`, decision 309).
 */
export function pictureFrame(
  design: Pick<TankDesign, 'parts'>,
  size: number,
): { fit: number; cx: number; cy: number } {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const b of tankBubbles(design)) {
    minX = Math.min(minX, b.x - b.r);
    maxX = Math.max(maxX, b.x + b.r);
    minY = Math.min(minY, b.y - b.r);
    maxY = Math.max(maxY, b.y + b.r);
  }
  if (!(maxX > minX && maxY > minY)) return { fit: 1, cx: 0, cy: 0 };
  const span = Math.max(maxX - minX, maxY - minY);
  return {
    fit: Math.min(1.5, (size - 2 * PICTURE_MARGIN) / span),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/**
 * One picture. A live picture (portrait, editor) asks again at every draw with the same `uid`.
 * - `uid` is the tank's identity: the bubble seeds come from it, so a dragged or animated tank keeps
 *   one uid and its film does not change at every step.
 * - `layout` says which parts there are and where: it changes when parts are added, removed, moved
 *   or changed by hand, and stays when only the art moves (an animation). The maker drops what it
 *   kept per tank (neighbours, gun anchors, pop state) when it changes.
 * - Tank space is turned by `rotation`, scaled by `scale` and moved to (`originX`, `originY`), in
 *   CSS pixels from the top left.
 */
export interface PictureRequest {
  uid: number;
  layout: string;
  /** The parts, for the size of each gun (the design's part scale). */
  design: Pick<TankDesign, 'parts'>;
  circles: FilmCircles;
  /** The picture's size in CSS pixels, and the canvas pixels per CSS pixel. */
  width: number;
  height: number;
  pixelRatio: number;
  scale: number;
  originX: number;
  originY: number;
  /** The tank's heading in radians (a live tank's); none for a still. */
  rotation?: number;
  /** A live tank's shield and forcefield circles, in tank space round its origin; none for a still. */
  shields?: readonly ShieldCircle[];
  /** The world light, 1 in light water down to 0 in the abyss. */
  light: number;
  /** Lifts the faint film (cards and icons). */
  thicken: boolean;
  /** Multiplies the picture's opacity, for a tank of a few pixels (the overview map); default 1. */
  strength?: number;
  /**
   * What is behind the tank: nothing, or the editor's sand, which the film then refracts. The
   * picture itself stays transparent either way.
   */
  background: 'none' | SandBehind;
  /** The film's own time in seconds (its slow sheen); the clock when not given. */
  time?: number;
  /** The gun textures that may go up to the GPU in this turn (default 1). */
  uploads?: number;
  /**
   * Who paints (a live picture, a play, a still in the making): its guns are not freed until
   * `PictureMaker.drop` or its next paint with others.
   */
  holder?: number;
  /**
   * Weapon types that are given up: their guns are neither loaded nor waited for, and their
   * bubbles show without one.
   */
  without?: readonly number[];
  /** Shrink and centre what would cross the edge (`fitRequest`), once the guns are in. */
  fit?: FitKind;
  /**
   * The still pose the fit is measured on, while a tank plays: its frames keep the framing of its
   * still picture. The picture's own circles when not given.
   */
  still?: FilmCircles;
}

/** What is fitted: a tank card's picture, the large live one of "My tank", or a part's icon. */
export type FitKind = 'card' | 'portrait' | 'icon';

/** How far a gun model reaches from its pivot as it is turned, per unit of its fixed radius. */
export interface GunBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * What counts as crossing the edge, in CSS pixels. `keep`: what stays this far inside the edge is
 * left as asked. `margin`: the room at the edges once it is fitted (an icon's thickening needs 3).
 * `shadow`: whether a gun's soft shadow must be inside too.
 */
const FITS: Record<FitKind, { keep: number; margin: number; shadow: boolean }> = {
  icon: { keep: 3, margin: 3, shadow: true },
  // A tank that is whole on its card stays exactly as it was; the others shrink no more than needed.
  card: { keep: 0, margin: 1, shadow: false },
  // Room for limbs that move: it is measured on one moment.
  portrait: { keep: 14, margin: 14, shadow: true },
};

/**
 * A picture with nothing across its edge. What the film draws is measured: every bubble, and for a
 * weapon only the bubble that holds its gun, with the gun model round it as it is turned, which
 * reaches further than the old art the size rule was measured on. What fits where it is stays as
 * asked; else it is centred, and made smaller only as far as it must be. `gunBox` answers for a
 * weapon's gun turned by an angle in radians; null when there is none to draw (its bubble counts).
 */
export function fitRequest(
  request: PictureRequest,
  gunBox: (type: number, angle: number, shadow: boolean) => GunBox | null,
): PictureRequest {
  const { width, height, scale, originX, originY } = request,
    circles = request.still ?? request.circles,
    { keep, margin, shadow } = FITS[request.fit ?? 'icon'];
  const boxes: GunBox[] = [],
    guns = new Map<number, { x: number; y: number; r: number; type: number; angle: number }>();
  for (let i = 0; i < circles.count; i++) {
    const at = (field: number) => circles.circles[i * FILM_STRIDE + field]!;
    const circle = {
      x: at(FILM_X),
      y: at(FILM_Y),
      r: at(FILM_R),
      type: at(FILM_TYPE),
      angle: at(FILM_ANGLE),
    };
    // A stored turn can be so large that it has no sine: what it places is nowhere, and not drawn.
    if (!Number.isFinite(circle.x + circle.y + circle.r)) continue;
    if (circle.type < 2000)
      boxes.push({
        minX: circle.x - circle.r,
        maxX: circle.x + circle.r,
        minY: circle.y - circle.r,
        maxY: circle.y + circle.r,
      });
    else if (at(FILM_OWN)) guns.set(at(FILM_PART), circle);
  }
  for (const [index, { x, y, r, type, angle }] of guns) {
    const box = request.without?.includes(type) ? null : gunBox(type, angle, shadow),
      reach = box && Object.values(box).every(Number.isFinite) ? box : null,
      size = fixedGunRadius(type, request.design.parts[index]?.scale, r);
    boxes.push({
      minX: x + Math.min(-r, (reach?.minX ?? 0) * size),
      maxX: x + Math.max(r, (reach?.maxX ?? 0) * size),
      minY: y + Math.min(-r, (reach?.minY ?? 0) * size),
      maxY: y + Math.max(r, (reach?.maxY ?? 0) * size),
    });
  }
  if (!boxes.length) return request;
  const minX = Math.min(...boxes.map((b) => b.minX)),
    maxX = Math.max(...boxes.map((b) => b.maxX)),
    minY = Math.min(...boxes.map((b) => b.minY)),
    maxY = Math.max(...boxes.map((b) => b.maxY));
  if (
    originX + minX * scale >= keep &&
    originX + maxX * scale <= width - keep &&
    originY + minY * scale >= keep &&
    originY + maxY * scale <= height - keep
  )
    return request;
  const fitted = Math.min(
    scale,
    (width - 2 * margin) / (maxX - minX),
    (height - 2 * margin) / (maxY - minY),
  );
  const placed = {
    scale: fitted,
    originX: width / 2 - ((minX + maxX) / 2) * fitted,
    originY: height / 2 - ((minY + maxY) / 2) * fitted,
  };
  return fitted > 0 && Object.values(placed).every(Number.isFinite)
    ? { ...request, ...placed }
    : request;
}

/** A still picture of the sand: its size in CSS pixels and the canvas pixels per CSS pixel. */
export interface SandRequest {
  width: number;
  height: number;
  pixelRatio: number;
}

/** The sand behind a picture, and where in it the picture's top left corner lies. */
export interface SandBehind extends SandRequest {
  offsetX: number;
  offsetY: number;
}

/** A canvas the maker paints into (a card's, or a detached one for the cache). */
export type PictureTarget = HTMLCanvasElement | OffscreenCanvas;

/** `ready`: painted. `waiting`: the guns are still loading, nothing painted. `failed`: a gun failed. */
export type PaintResult = 'ready' | 'waiting' | 'failed';

export interface PictureMaker {
  /**
   * Draws the tank and copies it into `target` (resized to the picture's pixels) in this same task:
   * no readback, no PNG. Throws when the device cannot draw (no context, a lost context); then the
   * maker is to be dropped.
   */
  paint(target: PictureTarget, request: PictureRequest): PaintResult;
  /** Draws the sand (opaque) and copies it into `target`, as `paint` does for a tank. */
  paintSand?(target: PictureTarget, request: SandRequest): PaintResult;
  /** The weapon types that made the last `paint` answer `failed` or `waiting`. */
  lostGuns?(): readonly number[];
  /** Those of them whose load failed. */
  failedGuns?(): readonly number[];
  /** Calls `listener` with each weapon type whose gun has loaded from now on. */
  onGunLoad?(listener: (type: number) => void): void;
  /** `holder` is done: its guns may be freed. Optional: the light maker has none. */
  drop?(holder: number): void;
  /** Frees the GL context and everything made on it. */
  release(): void;
}

/**
 * The device cannot draw: no WebGL2, no context, or a lost one. The queue drops the maker and tries
 * again later; it never marks the game's photoreal as failed.
 */
export class DeviceFailureError extends Error {
  readonly device = true;
  constructor(message: string) {
    super(message);
    this.name = 'DeviceFailureError';
  }
}

/** True for an error that says the device cannot draw (see `DeviceFailureError`). */
export const isDeviceFailure = (error: unknown): boolean =>
  error instanceof Error &&
  ((error as { device?: unknown }).device === true || /context lost/i.test(error.message));

/** A small stable number for a look: the same design look always gets the same bubble seeds. */
export function lookUid(identity: string): number {
  let h = 2166136261;
  for (let i = 0; i < identity.length; i++) h = Math.imul(h ^ identity.charCodeAt(i), 16777619);
  return 1 + ((h >>> 0) % 99991);
}

/** The still picture of a design in a square of `size` CSS pixels at `pixelRatio`. */
export function stillRequest(
  design: Pick<TankDesign, 'parts'>,
  size: number,
  pixelRatio: number,
  uploads = 1,
): PictureRequest {
  const look = lookIdentity(design.parts),
    { fit, cx, cy } = pictureFrame(design, size);
  return {
    uid: lookUid(look),
    layout: look,
    design,
    circles: filmCircles(design),
    width: size,
    height: size,
    pixelRatio,
    scale: fit,
    originX: size / 2 - cx * fit,
    originY: size / 2 - cy * fit,
    light: PICTURE_LIGHT,
    thicken: true,
    background: 'none',
    uploads,
    fit: 'card',
  };
}

/** A live tank's parts as they are now: what is built, and which parts of it are drawn. */
export interface LiveTankParts {
  design: Pick<TankDesign, 'parts'>;
  displayChildren: readonly string[];
  hiddenParts: ReadonlySet<string>;
  removedParts: ReadonlySet<string>;
}

/**
 * The layout of a live tank: it changes when parts are added, removed, moved, hidden or shown,
 * and not while only the art or a gun's heading moves.
 */
export function liveLayout(tank: LiveTankParts): string {
  const drawn = tank.design.parts.map((part) =>
    tank.displayChildren.includes(`part:${part.key}`) &&
    !tank.hiddenParts.has(part.key) &&
    !tank.removedParts.has(part.key)
      ? '1'
      : '0',
  );
  return `${lookIdentity(tank.design.parts)}/${drawn.join('')}`;
}

/**
 * The picture of a live tank as its view placed it: the matrix takes the tank's space into the
 * picture (position, scale and heading). The film is not thickened.
 */
export function liveRequest(live: {
  tank: LiveTankParts & { uid: number };
  circles: FilmCircles;
  matrix: { a: number; b: number; tx: number; ty: number };
  width: number;
  height: number;
  pixelRatio: number;
  light: number;
  shields?: readonly ShieldCircle[];
}): PictureRequest {
  const { tank, matrix, shields } = live;
  return {
    ...(shields?.length ? { shields: shields.map((s) => ({ ...s })) } : {}),
    uid: tank.uid,
    layout: liveLayout(tank),
    design: tank.design,
    circles: live.circles,
    width: live.width,
    height: live.height,
    pixelRatio: live.pixelRatio,
    scale: Math.hypot(matrix.a, matrix.b),
    rotation: Math.atan2(matrix.b, matrix.a),
    originX: matrix.tx,
    originY: matrix.ty,
    light: live.light,
    thicken: false,
    background: 'none',
  };
}

/**
 * The edited tank's uid in the picture maker: one number through every drag and undo, so the film's
 * bubbles keep their look. Outside the numbers `lookUid` gives, so no card shares it.
 */
export const EDITOR_UID = 100003;

/**
 * The editor canvas's picture: the tank as the editor's view shows it, on the sand of the whole
 * screen. Not thickened; the sand is in the light of a run's start.
 */
export function editorRequest(editor: {
  design: Pick<TankDesign, 'parts'>;
  bubbles: readonly TankBubble[];
  view: { zoom: number; centerX: number; centerY: number };
  width: number;
  height: number;
  pixelRatio: number;
  sand: SandBehind;
  time: number;
}): PictureRequest {
  const { design, view, width, height } = editor;
  return {
    uid: EDITOR_UID,
    layout: lookIdentity(design.parts),
    design,
    circles: filmCircles(design, editor.bubbles),
    width,
    height,
    pixelRatio: editor.pixelRatio,
    scale: view.zoom,
    originX: width / 2 - view.centerX * view.zoom,
    originY: height / 2 - view.centerY * view.zoom,
    light: NO_FIELD_LIGHT,
    thicken: true,
    background: editor.sand,
    time: editor.time,
  };
}

/** The overview map's uid in the picture maker: its own, so it does not share the canvas's caches. */
export const MINIMAP_UID = EDITOR_UID + 1;

/** How much more opaque the overview map's tank is, so it reads at a few pixels. */
export const MINIMAP_STRENGTH = 2;

/**
 * The editor's overview map: the still tank as the map places it (`originX`, `originY` of the
 * tank's centre and `scale` CSS pixels per unit). Not thickened (that deepens the colour, which
 * the map's dark panel swallows) but made more opaque, for a tank of a few pixels.
 */
export function minimapRequest(map: {
  design: Pick<TankDesign, 'parts'>;
  width: number;
  height: number;
  pixelRatio: number;
  originX: number;
  originY: number;
  scale: number;
}): PictureRequest {
  const { design } = map;
  return {
    uid: MINIMAP_UID,
    layout: lookIdentity(design.parts),
    design,
    circles: filmCircles(design),
    width: map.width,
    height: map.height,
    pixelRatio: map.pixelRatio,
    scale: map.scale,
    originX: map.originX,
    originY: map.originY,
    light: PICTURE_LIGHT,
    thicken: false,
    strength: MINIMAP_STRENGTH,
    background: 'none',
    time: 0,
  };
}

/**
 * A part's icon: the part alone, its own origin in the middle of a square of `size` CSS pixels, at
 * the size rule of the icons (`iconScale`).
 */
export function iconRequest(
  design: Pick<TankDesign, 'parts'>,
  size: number,
  pixelRatio: number,
  uploads = 1,
): PictureRequest {
  const still = stillRequest(design, size, pixelRatio, uploads);
  return {
    ...still,
    scale: iconScale(design.parts[0]!.type, tankShapes(design), size),
    originX: size / 2,
    originY: size / 2,
    fit: 'icon',
  };
}

/** The same picture, framed the same, at another moment of the tank's animation (its bubbles). */
export function frameRequest(base: PictureRequest, bubbles: readonly TankBubble[]): PictureRequest {
  return {
    ...base,
    circles: filmCircles(base.design, bubbles),
    still: base.still ?? base.circles,
  };
}
