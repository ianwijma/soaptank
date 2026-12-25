/**
 * What something paints in the photoreal picture: the ground is opaque, so it is the pixels that
 * differ from the same scene without it. Callers pin the render time and reduced motion (the
 * page's `?renderTime=` and `?reducedMotion=1`); `control` proves the scene then holds still.
 * Fixture bundle only.
 */
import { Rectangle } from 'pixi.js';
import type { Settings } from '../../src/game/core/types';
import type { GameRenderer } from '../../src/game/render/pixi-renderer';
import type { World } from '../../src/game/simulation/world';
import { captureCanvas } from './pixi-capture';

/** A rectangle of the shot layer's pixels (field pixels under each field's transform), on stage. */
export function onStage(renderer: GameRenderer, local: Rectangle) {
  const from = renderer.projectiles.toGlobal({ x: local.x, y: local.y }),
    to = renderer.projectiles.toGlobal({ x: local.x + local.width, y: local.y + local.height });
  return new Rectangle(from.x, from.y, to.x - from.x, to.y - from.y);
}

export const stageCrop = (renderer: GameRenderer, frame: Rectangle, resolution = 2) =>
  captureCanvas(renderer.app.renderer, {
    target: renderer.app.stage,
    frame,
    resolution,
  }) as HTMLCanvasElement;

export const bytesOf = (canvas: HTMLCanvasElement) =>
  canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;

/** Pixels whose colour differs between two pictures of one size. */
export function changedPixels(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let count = 0;
  for (let i = 0; i < a.length; i += 4)
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) count++;
  return count;
}

export function hashBytes(bytes: Uint8ClampedArray) {
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return hash >>> 0;
}

/**
 * The stage rectangle with and without the world's shots. `ink` is what the shots paint,
 * `control` the difference between two pictures without them (0 for a still scene), and
 * `again` the hash of a second picture with them (equal to `hash` unless the shots animate by
 * drawn frames, as beams do).
 */
export function shotPicture(
  renderer: GameRenderer,
  world: World,
  settings: Settings,
  frame: Rectangle,
  resolution = 2,
) {
  const draw = () => {
    renderer.draw(world, settings);
    return stageCrop(renderer, frame, resolution);
  };
  const bullets = world.bullets;
  world.bullets = [];
  const first = bytesOf(draw()),
    bare = draw();
  world.bullets = bullets;
  const shown = draw(),
    pixels = bytesOf(shown),
    without = bytesOf(bare);
  return {
    shown,
    bare,
    ink: changedPixels(pixels, without),
    control: changedPixels(first, without),
    hash: hashBytes(pixels),
    again: hashBytes(bytesOf(draw())),
  };
}

/** Paints a shot picture into a gallery panel and counts the pixels of the panel the shots gave. */
export function paintPanel(
  context: CanvasRenderingContext2D,
  picture: { shown: HTMLCanvasElement; bare: HTMLCanvasElement },
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const read = (canvas: HTMLCanvasElement) => {
    context.drawImage(canvas, x, y, width, height);
    return context.getImageData(x, y, width, Math.floor(height)).data;
  };
  const without = read(picture.bare);
  return changedPixels(read(picture.shown), without);
}
