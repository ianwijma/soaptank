/**
 * The white textures the hit and heavy-burst effects are drawn with, baked on a 2D canvas; every
 * colour comes from the sprite's tint. Render only.
 */
import type { Texture } from 'pixi.js';

/** Turns a baked canvas into a texture (swapped in tests, which have no canvas). */
export type MakeTexture = (canvas: HTMLCanvasElement) => Texture;

const makeCanvas = (
  width: number,
  height: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('The effect textures need a 2D canvas');
  return [canvas, g];
};

/** Circle outline texture: its drawn radius, so a sprite scale is radius / this. */
export const RING_TEX_R = 45;
export function bakeRing(): HTMLCanvasElement {
  const size = 112,
    [canvas, g] = makeCanvas(size, size);
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(size / 2, size / 2, RING_TEX_R, 0, Math.PI * 2);
  g.stroke();
  return canvas;
}

/**
 * The mock's core gradient (white at the centre, the colour at 0.6 by 0.3 of the radius, then 0),
 * baked once as two white layers: a hot core and a soft body. The soft body is tinted by its
 * sprite, so no texture depends on the colour.
 */
export function bakeGlowCore(): HTMLCanvasElement {
  const size = 64,
    [canvas, g] = makeCanvas(size, size),
    gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,245,252,1)');
  gr.addColorStop(0.3, 'rgba(255,245,252,0)');
  gr.addColorStop(1, 'rgba(255,245,252,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}
export function bakeGlowSoft(): HTMLCanvasElement {
  const size = 64,
    [canvas, g] = makeCanvas(size, size),
    gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.6)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/** A small round droplet: a white disc with a soft edge. */
export function bakeDrop(): HTMLCanvasElement {
  const size = 16,
    [canvas, g] = makeCanvas(size, size),
    gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.55, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return canvas;
}
