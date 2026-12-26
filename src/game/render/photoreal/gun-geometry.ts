// The numbers behind a live gun (docs/photoreal-test-spec.md, package 9): the model taken from the
// glb's axes into the game's, its triangles sorted back to front once, the vertex and index data
// the shader reads, a soft footprint for the contact shadow, and where and how big one instance
// is drawn. Pure numbers: no Pixi, no DOM.
//
// Axes. The glb is glTF: +Y up, the barrel along -Z, the side along +X (`gun_proof.py`). The game
// layer is x right, y down, the view from above; so a vertex (gx, gy, gz) is
//   gx = -z (forward, along the barrel), gy = x (sideways, down the screen), gz = y (height, toward
// the viewer). The pivot is the origin and 1 unit is the part's radius. A mirror, not a turn: the
// shader and the sort do not care for winding (the guns are double sided).

import type { GltfMeshData } from './gltf-lite';

/** Floats per vertex: position 3, normal 3, uv 2, accent 1, kind 1 (0 the gun, 1 the shadow quad). */
export const GUN_VERTEX_FLOATS = 10;
/** Floats per instance: x, y, units to pixels, turn; alpha, side, kick (units), spare. */
export const GUN_INSTANCE_FLOATS = 8;
/** The side of the shadow footprint, in texels. */
export const GUN_MASK_SIZE = 64;

export interface GunExtent {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  maxZ: number;
}

export interface GunGeometry {
  /** `GUN_VERTEX_FLOATS` each: the gun's vertices, then the four of the shadow quad. */
  vertices: Float32Array;
  /** The shadow quad's two triangles first, then the gun's, sorted back to front. */
  indices: Uint16Array | Uint32Array;
  /** The gun's triangles (not the quad's). */
  triangles: number;
  /** How far the housing reaches from the pivot, in units (see `bodyRadiusOf`). */
  bodyRadius: number;
  extent: GunExtent;
  /** The corners of its shape from above (see `outlineOf`). */
  outline: Float32Array;
  /** The blurred top-down silhouette, RGBA bytes with the coverage in alpha, `GUN_MASK_SIZE` square. */
  mask: Uint8Array;
}

/** The part of a gun forward of this (in units) is its barrel, not its housing. */
export const BARREL_START = 0.6;

/** A glb vertex into the game's axes. */
export function toGameFrame(x: number, y: number, z: number): [number, number, number] {
  return [-z, x, y];
}

/**
 * The triangle indices ordered back to front for a view from above: the lowest triangles first (by
 * the height of their centre), so drawing them in this order, with no depth buffer, covers the low
 * ones with the high ones. The gun only turns round the view axis, so this holds at every aim.
 * `positions` are in the game's axes (height is z).
 */
export function sortBackToFront<T extends Uint16Array | Uint32Array>(
  positions: Float32Array,
  indices: T,
): T {
  const triangles = indices.length / 3,
    height = new Float32Array(triangles),
    order = new Uint32Array(triangles);
  for (let t = 0; t < triangles; t++) {
    order[t] = t;
    height[t] =
      (positions[indices[t * 3]! * 3 + 2]! +
        positions[indices[t * 3 + 1]! * 3 + 2]! +
        positions[indices[t * 3 + 2]! * 3 + 2]!) /
      3;
  }
  // Stable for equal heights: the file's order breaks ties.
  order.sort((a, b) => height[a]! - height[b]! || a - b);
  const out = new (indices.constructor as new (n: number) => T)(indices.length);
  for (let i = 0; i < triangles; i++)
    for (let k = 0; k < 3; k++) out[i * 3 + k] = indices[order[i]! * 3 + k]!;
  return out;
}

/** The reach of the gun's housing: the farthest a vertex behind `BARREL_START` is from the pivot. */
export function bodyRadiusOf(positions: Float32Array): number {
  let far = 0;
  for (let i = 0; i < positions.length; i += 3)
    if (positions[i]! <= BARREL_START)
      far = Math.max(far, Math.hypot(positions[i]!, positions[i + 1]!));
  return far || 1;
}

/**
 * The convex outline of the gun seen from above, as x, y pairs in units: its few outermost vertices.
 * However the gun is turned, it reaches no further than these.
 */
export function outlineOf(positions: Float32Array): Float32Array {
  const points: [number, number][] = [];
  for (let i = 0; i < positions.length; i += 3) points.push([positions[i]!, positions[i + 1]!]);
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // One side of the outline, from the first point to the last; the other is the same, backwards.
  const side = (from: [number, number][]) => {
    const kept: [number, number][] = [];
    for (const p of from) {
      for (; kept.length > 1; kept.pop()) {
        const a = kept[kept.length - 2]!,
          b = kept[kept.length - 1]!;
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
      }
      kept.push(p);
    }
    return kept;
  };
  return new Float32Array([...side(points), ...side(points.reverse())].flat());
}

/** A blurred top-down silhouette of the triangles, as RGBA bytes (alpha is the coverage). */
export function footprintMask(
  positions: Float32Array,
  indices: ArrayLike<number>,
  extent: GunExtent,
  margin: number,
  size = GUN_MASK_SIZE,
): Uint8Array {
  const w = extent.maxX - extent.minX + 2 * margin,
    h = extent.maxY - extent.minY + 2 * margin,
    cover = new Float32Array(size * size);
  const tx = (x: number) => ((x - extent.minX + margin) / w) * size,
    ty = (y: number) => ((y - extent.minY + margin) / h) * size;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]! * 3,
      b = indices[t + 1]! * 3,
      c = indices[t + 2]! * 3;
    const ax = tx(positions[a]!),
      ay = ty(positions[a + 1]!),
      bx = tx(positions[b]!),
      by = ty(positions[b + 1]!),
      cx = tx(positions[c]!),
      cy = ty(positions[c + 1]!);
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))),
      x1 = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx))),
      y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))),
      y1 = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5,
          py = y + 0.5,
          l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det,
          l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det,
          l3 = 1 - l1 - l2;
        if (l1 >= -0.02 && l2 >= -0.02 && l3 >= -0.02) cover[y * size + x] = 1;
      }
  }
  // Two box blurs each way, a radius of two texels: close to a soft Gaussian.
  const tmp = new Float32Array(size * size);
  const blur = (from: Float32Array, to: Float32Array, horizontal: boolean) => {
    const r = 2;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? x + k : x,
            yy = horizontal ? y : y + k;
          if (xx >= 0 && xx < size && yy >= 0 && yy < size) sum += from[yy * size + xx]!;
        }
        to[y * size + x] = sum / (2 * r + 1);
      }
  };
  blur(cover, tmp, true);
  blur(tmp, cover, false);
  blur(cover, tmp, true);
  blur(tmp, cover, false);
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++)
    out[i * 4 + 3] = Math.round(Math.min(1, cover[i]! * 1.15) * 255);
  return out;
}

/** The gun ready for the GPU, from a parsed glb. */
export function buildGunGeometry(mesh: GltfMeshData): GunGeometry {
  const count = mesh.positions.length / 3,
    positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3);
  const extent: GunExtent = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    maxZ: 0,
  };
  for (let i = 0; i < count; i++) {
    const p = toGameFrame(
        mesh.positions[i * 3]!,
        mesh.positions[i * 3 + 1]!,
        mesh.positions[i * 3 + 2]!,
      ),
      n = toGameFrame(mesh.normals[i * 3]!, mesh.normals[i * 3 + 1]!, mesh.normals[i * 3 + 2]!);
    positions.set(p, i * 3);
    normals.set(n, i * 3);
    extent.minX = Math.min(extent.minX, p[0]);
    extent.maxX = Math.max(extent.maxX, p[0]);
    extent.minY = Math.min(extent.minY, p[1]);
    extent.maxY = Math.max(extent.maxY, p[1]);
    extent.maxZ = Math.max(extent.maxZ, p[2]);
  }
  if (count === 0) Object.assign(extent, { minX: 0, maxX: 0, minY: 0, maxY: 0 });
  const sorted = sortBackToFront(positions, mesh.indices);
  const margin = 0.3,
    vertices = new Float32Array((count + 4) * GUN_VERTEX_FLOATS);
  for (let i = 0; i < count; i++) {
    const o = i * GUN_VERTEX_FLOATS;
    vertices.set(positions.subarray(i * 3, i * 3 + 3), o);
    vertices.set(normals.subarray(i * 3, i * 3 + 3), o + 3);
    vertices[o + 6] = mesh.uvs[i * 2]!;
    vertices[o + 7] = mesh.uvs[i * 2 + 1]!;
    vertices[o + 8] = mesh.accent[i]!;
    vertices[o + 9] = 0;
  }
  // The shadow quad: flat on the ground (height 0), its uv across the footprint.
  const corners = [
    [extent.minX - margin, extent.minY - margin, 0, 0],
    [extent.maxX + margin, extent.minY - margin, 1, 0],
    [extent.maxX + margin, extent.maxY + margin, 1, 1],
    [extent.minX - margin, extent.maxY + margin, 0, 1],
  ] as const;
  corners.forEach(([x, y, u, v], k) => {
    const o = (count + k) * GUN_VERTEX_FLOATS;
    vertices.set([x, y, 0, 0, 0, 1, u, v, 0, 1], o);
  });
  const wide = count + 4 > 65535,
    indices = wide ? new Uint32Array(6 + sorted.length) : new Uint16Array(6 + sorted.length);
  indices.set([count, count + 1, count + 2, count, count + 2, count + 3]);
  indices.set(sorted, 6);
  return {
    vertices,
    indices,
    triangles: sorted.length / 3,
    bodyRadius: bodyRadiusOf(positions),
    extent,
    outline: outlineOf(positions),
    mask: footprintMask(positions, sorted, extent, margin),
  };
}

/**
 * The one enlargement every gun gets (about 25%, decisions 252 and 227). It is the same factor for
 * all, so the guns keep the size ratios of their part radii; a big gun's housing may reach past
 * its one drawn bubble, as the weapon's own art does too.
 */
export const BASE_BOOST = 1.25;

/**
 * Layer pixels per model unit of a gun whose fixed radius (`fixedGunRadius`, in layer pixels) is
 * `radius`. One function for a gun on a tank, a gun that falls loose and the sprite fallback, so a
 * gun never jumps in size when it pops or when the shader fails (decision 227).
 */
export const gunScale = (radius: number): number => radius * BASE_BOOST;

/** How far back along the barrel a gun is kicked `ageMs` after it fired, in units of its radius. */
export const KICK_UNITS = 0.14;
export const KICK_MS = 240;
export function kickAmount(ageMs: number): number {
  if (!(ageMs >= 0) || ageMs >= KICK_MS) return 0;
  const t = ageMs / KICK_MS;
  return KICK_UNITS * (1 - t) * (1 - t) * Math.min(1, ageMs / 20);
}

/** Where and how one gun instance is drawn (layer pixels, radians, units). */
export interface GunPose {
  x: number;
  y: number;
  /** Layer pixels per model unit. */
  scale: number;
  /** The turn: the part's own angle with the tank's, plus the barrel's heading (as the collar). */
  turn: number;
  kick: number;
}

export function gunPose(
  place: { x: number; y: number; radius: number; heading: number },
  ageMs: number,
): GunPose {
  return {
    x: place.x,
    y: place.y,
    scale: gunScale(place.radius),
    turn: place.heading,
    kick: kickAmount(ageMs),
  };
}
