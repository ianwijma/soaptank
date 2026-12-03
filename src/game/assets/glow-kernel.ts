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

/** A box `size * stride` texture pixels wide: with a stride above 1, see `steppedBox`. */
export interface ScaledBoxKernel extends BoxKernel {
  stride: number;
}

/** Texture pixels per tap never exceed this many tap-widths per stage pixel, so cost stays flat. */
const MAX_TAP_RATIO = 1.5;

/**
 * The kernel for a texture drawn at `resolution` texture pixels per stage pixel. The authored width
 * stays in stage pixels: the box covers `width * resolution` texture pixels. Instead of one tap per
 * texture pixel (cost grows with resolution), taps sit `stride` pixels apart, so `size` stays within
 * 1.5x of that at resolution 1. At resolution 1 the result is `glowKernel(width)` with stride 1.
 * Below 1 a texture pixel is more than a stage pixel, so the box is narrower in texture pixels
 * (stride 1); a box of one texture pixel or less blurs nothing and gives no kernel. A resolution
 * that is not a positive number counts as 1.
 */
export function scaledGlowKernel(width: number, resolution: number): ScaledBoxKernel | undefined {
  const authored = Math.min(255, width);
  if (authored <= 1) return;
  const scale = Number.isFinite(resolution) && resolution > 0 ? resolution : 1;
  if (authored * scale <= 1) return;
  let stride = Math.max(1, Math.ceil(scale / MAX_TAP_RATIO - 1e-9));
  if (authored * scale <= stride) stride = 1;
  const size = (authored * scale) / stride,
    radius = (size - 1) / 2,
    extent = Math.ceil(radius);
  return { size, extent, edge: Math.floor((radius - extent + 1) * 255) / 255, stride };
}

/** The two passes that apply a box with a stride above 1 without skipping any pixel. */
export interface SteppedBox {
  /** First pass, at stride 1: a box of `stride` pixels that also keeps each pixel's own value. */
  pre: BoxKernel;
  /** Second pass: the whole width in texture pixels. */
  width: number;
  /** Pre-pass boxes laid edge to edge on each side of the centre one. */
  steps: number;
  /** Half the width those whole boxes cover. */
  covered: number;
  /** Pixels read one by one on each side, weighted by `edgeTapWeight`; none if `last < first`. */
  first: number;
  last: number;
}

/**
 * Split a box wider than its tap steps into exact passes: an odd number of `stride`-pixel boxes,
 * then the difference to the true width pixel by pixel. Per axis that is about `size + 2 * stride`
 * taps (at most `size + 2 * stride + 5`), and the result is the plain box of every pixel.
 */
export function steppedBox({ size, stride }: ScaledBoxKernel): SteppedBox | undefined {
  if (stride === 1) return;
  const width = size * stride,
    steps = Math.floor(size / 2),
    covered = ((2 * steps + 1) * stride) / 2;
  return {
    pre: { size: stride, extent: Math.floor(stride / 2), edge: stride % 2 ? 1 : 0.5 },
    width,
    steps,
    covered,
    first: Math.floor(Math.min(width / 2, covered) - 0.5) + 1,
    last: Math.ceil(Math.max(width / 2, covered) + 0.5) - 1,
  };
}

/**
 * What the pixel `x` from the centre still needs after the whole boxes: negative where they reach
 * past the width. The shader in `glow-filter.ts` computes the same.
 */
export function edgeTapWeight(x: number, { width, covered }: SteppedBox) {
  const overlap = (half: number) => Math.min(1, Math.max(0, half - x + 0.5));
  return overlap(width / 2) - overlap(covered);
}

// Conservative, explicitly approximate destination-rectangle factors.
const passScales = [1, 2.1, 2.7, 3.1, 3.5, 3.8, 4, 4.2, 4.4, 4.6, 5, 6, 6, 7, 7];
export function glowPadding(filter: GlowFilter): number {
  const scale = passScales[Math.max(1, Math.min(15, filter.passes)) - 1];
  return Math.ceil(Math.trunc(Math.max(0, filter.blurX, filter.blurY) * scale * 20) / 20);
}
