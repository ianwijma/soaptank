import type { GlowFilter } from '../core/art/art-types';

export interface BoxKernel {
  size: number;
  extent: number;
  edge: number;
}

/** Fractional box kernel, including fixed-point edge weights. */
export function glowKernel(width: number): BoxKernel | undefined {
  const size = Math.min(255, width);
  if (size <= 1) return;
  const radius = (size - 1) / 2,
    extent = Math.ceil(radius);
  return { size, extent, edge: Math.floor((radius - extent + 1) * 255) / 255 };
}

/** A box kernel in texture pixels: taps sit `stride` texture pixels apart. */
export interface ScaledBoxKernel extends BoxKernel {
  stride: number;
}

/** Texture pixels per tap never exceed this many tap-widths per stage pixel, so cost stays flat. */
const MAX_TAP_RATIO = 1.5;

/**
 * The kernel for a texture drawn at `resolution` texture pixels per stage pixel. The authored width
 * stays in stage pixels: the box covers `width * resolution` texture pixels. Instead of one tap per
 * texture pixel (cost grows with resolution), taps sit `stride` pixels apart, so a sharp texture
 * costs at most 1.5x the taps of resolution 1. At resolution 1 the result is `glowKernel(width)`
 * with stride 1.
 */
export function scaledGlowKernel(width: number, resolution: number): ScaledBoxKernel | undefined {
  const authored = Math.min(255, width);
  if (authored <= 1) return;
  const scale = Number.isFinite(resolution) && resolution > 1 ? resolution : 1;
  let stride = Math.max(1, Math.ceil(scale / MAX_TAP_RATIO - 1e-9));
  if (authored * scale <= stride) stride = 1;
  const size = (authored * scale) / stride,
    radius = (size - 1) / 2,
    extent = Math.ceil(radius);
  return { size, extent, edge: Math.floor((radius - extent + 1) * 255) / 255, stride };
}

// Conservative, explicitly approximate destination-rectangle factors.
const passScales = [1, 2.1, 2.7, 3.1, 3.5, 3.8, 4, 4.2, 4.4, 4.6, 5, 6, 6, 7, 7];
export function glowPadding(filter: GlowFilter): number {
  const scale = passScales[Math.max(1, Math.min(15, filter.passes)) - 1];
  return Math.ceil(Math.trunc(Math.max(0, filter.blurX, filter.blurY) * scale * 20) / 20);
}
