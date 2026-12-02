import type { TankDesign, TankPart } from '../core/types';
import type { Bounds } from '../core/art/art-types';
import { ARTWORK_SCALE } from '../render/sharpness';

export interface Raster extends Bounds {
  canvas: HTMLCanvasElement;
  pixels: Uint8ClampedArray;
  resolution: number;
  url: string;
}
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Wrap composed symbol markup in a padded `<svg>` and rasterize it. */
export async function rasterComposed(compiled: { body: string; bounds: Bounds } | null) {
  if (!compiled) return null;
  const b = compiled.bounds;
  if (b.width <= 0 || b.height <= 0 || b.width > 2500 || b.height > 2500) return null;
  const pad = 2,
    bounds = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${bounds.width}" height="${bounds.height}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}">${compiled.body}</svg>`;
  return rasterSvg(svg, bounds);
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
    (r.pixels[(py * r.canvas.width + px) * 4 + 3] ?? 0) > 16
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
    pixels: new Uint8ClampedArray(4),
    resolution: 1,
    url: canvas.toDataURL(),
  };
}
export async function rasterSvg(svg: string, bounds: Bounds): Promise<Raster> {
  const url = svgUrl(svg),
    img = new Image();
  img.src = url;
  await img.decode();
  const resolution = ARTWORK_SCALE,
    canvas = document.createElement('canvas');
  canvas.width = Math.ceil(bounds.width * resolution);
  canvas.height = Math.ceil(bounds.height * resolution);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return {
    ...bounds,
    canvas,
    pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    resolution,
    url,
  };
}
