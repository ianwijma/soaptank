import type { TankDesign, TankPart } from '../core/types';
import type { Bounds } from '../core/art/art-types';
import { ARTWORK_SCALE } from '../render/sharpness';

export interface Raster extends Bounds {
  canvas: HTMLCanvasElement;
  resolution: number;
  /** The canvas's pixel copy. Not made at load: `rasterPixels` reads it from the canvas the
   * first time the creator's hit test asks, and keeps it. */
  pixels?: Uint8ClampedArray;
  /** A PNG data URL of the canvas, for `<image>` inside composed SVG. Not made at load:
   * `rasterUrl` encodes it the first time a composition embeds the raster, and keeps it. */
  url?: string;
}
/** The raster's pixel copy, taken from its canvas on first use. */
export function rasterPixels(r: Raster): Uint8ClampedArray {
  return (r.pixels ??= r.canvas
    .getContext('2d', { willReadFrequently: true })!
    .getImageData(0, 0, r.canvas.width, r.canvas.height).data);
}
/** The raster's PNG data URL, encoded from its canvas on first use. */
export function rasterUrl(r: Raster): string {
  return (r.url ??= r.canvas.toDataURL('image/png'));
}
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Free a raster's pixels now: the canvas backing store goes, the object stays inert. */
export function releaseRaster(r: Raster) {
  r.canvas.width = r.canvas.height = 0;
  r.pixels = undefined;
  r.url = undefined;
}
/** Wrap composed symbol markup in a padded `<svg>` and rasterize it. */
export async function rasterComposed(
  compiled: { body: string; bounds: Bounds } | null,
  scale = ARTWORK_SCALE,
) {
  if (!compiled) return null;
  const b = compiled.bounds;
  if (b.width <= 0 || b.height <= 0 || b.width > 2500 || b.height > 2500) return null;
  const pad = 2,
    bounds = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${bounds.width}" height="${bounds.height}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}">${compiled.body}</svg>`;
  return rasterSvg(svg, bounds, scale);
}
export function drawPlacedRaster(ctx: CanvasRenderingContext2D, r: Raster, p: TankPart) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate((p.rotation * Math.PI) / 180);
  ctx.scale(p.scale, p.scale);
  ctx.drawImage(r.canvas, r.x, r.y, r.width, r.height);
  ctx.restore();
}
export function tankPreview(
  design: TankDesign,
  size: number,
  drawPart: (ctx: CanvasRenderingContext2D, p: TankPart) => void,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * ARTWORK_SCALE;
  const ctx = canvas.getContext('2d')!;
  const extent = Math.max(
    24,
    ...design.parts.map((p) => Math.hypot(p.x, p.y) + p.radius * p.scale),
  );
  const s = Math.min(1.5, (size - 16) / (extent * 2));
  ctx.translate(size, size);
  ctx.scale(s * ARTWORK_SCALE, s * ARTWORK_SCALE);
  for (const p of design.parts) drawPart(ctx, p);
  return canvas.toDataURL('image/png');
}
export function alphaHit(r: Raster, x: number, y: number) {
  const px = Math.floor((x - r.x) * r.resolution),
    py = Math.floor((y - r.y) * r.resolution);
  return (
    px >= 0 &&
    py >= 0 &&
    px < r.canvas.width &&
    py < r.canvas.height &&
    (rasterPixels(r)[(py * r.canvas.width + px) * 4 + 3] ?? 0) > 16
  );
}
/** An authored empty frame stays empty; never substitute a generic body. */
export function emptyRaster(): Raster {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  return {
    canvas,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    resolution: 1,
  };
}
export async function rasterSvg(
  svg: string,
  bounds: Bounds,
  resolution = ARTWORK_SCALE,
): Promise<Raster> {
  // The SVG text is only needed to decode the image; the raster keeps neither it nor a copy.
  const img = new Image();
  img.src = svgUrl(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(bounds.width * resolution);
  canvas.height = Math.ceil(bounds.height * resolution);
  // Only the base copy is read back (hit tests); other scales stay free to live on the GPU.
  const ctx = canvas.getContext('2d', { willReadFrequently: resolution === ARTWORK_SCALE })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { ...bounds, canvas, resolution };
}
