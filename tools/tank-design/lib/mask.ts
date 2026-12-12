/*
 * Pure: binary masks from pixel data, and the helpers the bubble fitter uses (distance transform,
 * area, bounding box, IoU, hole filling). No fs, no sharp, no DOM: a mask is plain data.
 */

/** A binary picture: `data[y * width + x]` is 1 (shape) or 0 (background). */
export interface Mask {
  width: number;
  height: number;
  data: Uint8Array;
}

export type MaskMode = 'alpha' | 'dark' | 'light';

export interface MaskOptions {
  /** `alpha`: opaque pixels are the shape. `dark` / `light`: dark (or light) pixels are. Default auto. */
  mode?: MaskMode | 'auto';
  /**
   * Alpha mode: the opacity (0 to 1) above which a pixel is shape, default 0.5. Luminance modes:
   * the luminance (0 to 1) that splits the two, default Otsu's threshold.
   */
  threshold?: number;
  /** Fill the holes (background not connected to the border). Default false. */
  fillHoles?: boolean;
  /** Crop to the bounding box of the shape. Default true. */
  crop?: boolean;
  /** Background cells kept around the cropped shape. Default 0. */
  pad?: number;
}

export interface MaskResult {
  mask: Mask;
  /** The mode that was used (the detected one if `auto`). */
  mode: MaskMode;
  /** The threshold that was used (0 to 1). */
  threshold: number;
}

export function emptyMask(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height) };
}

export function maskArea(mask: Mask): number {
  let n = 0;
  for (let i = 0; i < mask.data.length; i++) n += mask.data[i];
  return n;
}

/** Bounding box (inclusive pixel indices) of the shape, or null when it is empty. */
export function maskBBox(mask: Mask): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = mask.width,
    y0 = mask.height,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < mask.height; y++)
    for (let x = 0; x < mask.width; x++)
      if (mask.data[y * mask.width + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** The mask cut to the bounding box of its shape plus `pad` background cells. */
export function cropMask(mask: Mask, pad = 0): Mask {
  const box = maskBBox(mask);
  if (!box) return emptyMask(1, 1);
  const width = box.x1 - box.x0 + 1 + 2 * pad,
    height = box.y1 - box.y0 + 1 + 2 * pad;
  const out = emptyMask(width, height);
  for (let y = box.y0; y <= box.y1; y++)
    for (let x = box.x0; x <= box.x1; x++)
      out.data[(y - box.y0 + pad) * width + (x - box.x0 + pad)] = mask.data[y * mask.width + x];
  return out;
}

/** Background regions that do not touch the border become shape. */
export function fillMaskHoles(mask: Mask): Mask {
  const { width, height } = mask;
  const outside = new Uint8Array(width * height);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    const i = y * width + x;
    if (!mask.data[i] && !outside[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < width; x++) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    push(0, y);
    push(width - 1, y);
  }
  while (stack.length) {
    const i = stack.pop()!,
      x = i % width,
      y = (i - x) / width;
    if (x > 0) push(x - 1, y);
    if (x < width - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < height - 1) push(x, y + 1);
  }
  const out = emptyMask(width, height);
  for (let i = 0; i < out.data.length; i++) out.data[i] = outside[i] ? 0 : 1;
  return out;
}

/** Intersection over union of two masks of the same size (1 when both are empty). */
export function maskIoU(a: Mask, b: Mask): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Masks differ in size.');
  let both = 0,
    either = 0;
  for (let i = 0; i < a.data.length; i++) {
    if (a.data[i] && b.data[i]) both++;
    if (a.data[i] || b.data[i]) either++;
  }
  return either === 0 ? 1 : both / either;
}

const INF = 1e20;

/** Felzenszwalb's 1-D squared distance transform, in place on `f` (length n). */
function transform1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
  for (let q = 0; q < n; q++) f[q] = d[q];
}

/**
 * Euclidean distance (in cells, centre to centre) of every cell to the nearest cell of the other
 * kind. Default: for a shape cell, the distance to the nearest background cell (0 on background);
 * cells outside the picture count as background, so a shape that touches the edge is thin there.
 * `outside: true`: for a background cell, the distance to the nearest shape cell (0 on shape).
 */
export function distanceTransform(mask: Mask, options: { outside?: boolean } = {}): Float32Array {
  const { width, height } = mask,
    outside = options.outside === true;
  // Features are the cells the distance is measured to.
  const w = outside ? width : width + 2,
    h = outside ? height : height + 2,
    shift = outside ? 0 : 1;
  const grid = new Float64Array(w * h).fill(outside ? INF : 0);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const on = mask.data[y * width + x] === 1;
      grid[(y + shift) * w + x + shift] = outside ? (on ? 0 : INF) : on ? INF : 0;
    }
  const n = Math.max(w, h);
  const column = new Float64Array(n),
    d = new Float64Array(n),
    v = new Int32Array(n),
    z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) column[y] = grid[y * w + x];
    transform1d(column, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = column[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) column[x] = grid[y * w + x];
    transform1d(column, w, d, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = column[x];
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const squared = grid[(y + shift) * w + x + shift];
      out[y * width + x] = squared >= INF / 2 ? 1e9 : Math.sqrt(squared);
    }
  return out;
}

const luminanceOf = (r: number, g: number, b: number) =>
  (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Otsu's threshold of luminances in 0 to 1. */
function otsu(values: Float32Array): number {
  const bins = new Float64Array(256);
  for (const value of values) bins[Math.min(255, Math.max(0, Math.round(value * 255)))]++;
  const total = values.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * bins[i];
  let sumB = 0,
    weightB = 0,
    best = -1,
    threshold = 128;
  for (let i = 0; i < 256; i++) {
    weightB += bins[i];
    if (weightB === 0) continue;
    const weightF = total - weightB;
    if (weightF === 0) break;
    sumB += i * bins[i];
    const between = weightB * weightF * (sumB / weightB - (sum - sumB) / weightF) ** 2;
    if (between > best) {
      best = between;
      threshold = i;
    }
  }
  return (threshold + 0.5) / 255;
}

/**
 * A binary mask from RGBA pixels. Auto mode: a picture with real transparency is read by its alpha;
 * otherwise by luminance, where the border decides whether the shape is darker or lighter than the
 * background.
 */
export function maskFromRgba(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  options: MaskOptions = {},
): MaskResult {
  if (rgba.length < width * height * 4) throw new Error('Not enough pixel data for the size.');
  const count = width * height;
  let mode: MaskMode;
  if (options.mode && options.mode !== 'auto') mode = options.mode;
  else {
    let translucent = 0;
    for (let i = 0; i < count; i++) if (rgba[i * 4 + 3] < 250) translucent++;
    if (translucent > count * 0.01) mode = 'alpha';
    else {
      const border: number[] = [];
      const add = (x: number, y: number) => {
        const i = (y * width + x) * 4;
        border.push(luminanceOf(rgba[i], rgba[i + 1], rgba[i + 2]));
      };
      for (let x = 0; x < width; x++) {
        add(x, 0);
        add(x, height - 1);
      }
      for (let y = 0; y < height; y++) {
        add(0, y);
        add(width - 1, y);
      }
      border.sort((a, b) => a - b);
      mode = border[border.length >> 1] > 0.5 ? 'dark' : 'light';
    }
  }
  const data = new Uint8Array(count);
  let threshold: number;
  if (mode === 'alpha') {
    threshold = options.threshold ?? 0.5;
    for (let i = 0; i < count; i++) data[i] = rgba[i * 4 + 3] / 255 > threshold ? 1 : 0;
  } else {
    const lum = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      // Transparent pixels read as the light page they would sit on.
      const a = rgba[i * 4 + 3] / 255;
      lum[i] =
        luminanceOf(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) * a +
        (1 - a) * (mode === 'dark' ? 1 : 0);
    }
    threshold = options.threshold ?? otsu(lum);
    for (let i = 0; i < count; i++)
      data[i] = (mode === 'dark' ? lum[i] < threshold : lum[i] > threshold) ? 1 : 0;
  }
  let mask: Mask = { width, height, data };
  if (options.fillHoles) mask = fillMaskHoles(mask);
  if (options.crop !== false) mask = cropMask(mask, options.pad ?? 0);
  return { mask, mode, threshold };
}
