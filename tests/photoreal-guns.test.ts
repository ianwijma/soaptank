import { expect, spyOn, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Container } from 'pixi.js';
import { GunArtFilter, barrelHeading, forEachCollar } from '../src/game/render/photoreal/collars';
import { partLayout } from '../src/game/assets/part-art';
import { clusterExtent, gunFit, tableExtent } from '../src/game/render/photoreal/gun-rest';
import { parseGlb, readAccessor, readGltfMesh } from '../src/game/render/photoreal/gltf-lite';
import {
  GUN_MASK_SIZE,
  GUN_VERTEX_FLOATS,
  KICK_MS,
  KICK_UNITS,
  buildGunGeometry,
  gunPose,
  modelExtent,
  kickAmount,
  sortBackToFront,
  toGameFrame,
} from '../src/game/render/photoreal/gun-geometry';
import {
  GunCache,
  GunModels,
  parseGunManifest,
  type CachedGun,
} from '../src/game/render/photoreal/gun-cache';
import { GunLive, gunModeFromSearch } from '../src/game/render/photoreal/gun-live';
import { GUN_FRAGMENT, GUN_VERTEX } from '../src/game/render/photoreal/gun-live-shader-source';
import { countUniformVectors } from '../src/game/render/photoreal/film-shader-source';
import { memoryMegabytes, readoutText } from '../src/game/render/photoreal/readout';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
  type FilmTank,
} from '../src/game/render/tank-film-hook';

// A tiny .glb built by hand: a quad of four vertices, quantized the way KHR_mesh_quantization
// does (normalized shorts for positions, normalized bytes for normals, normalized unsigned shorts
// for uvs, a normalized unsigned byte `_ACCENT`), the node holding the scale and offset, the
// normals interleaved with padding (a bufferView stride), u16 indices, and one embedded image.
function tinyGlb(required = ['KHR_mesh_quantization']): ArrayBuffer {
  // A flat quad in the model's x-z plane (so it has an area seen from above), facing up (+Y).
  const pos = new Int16Array([
    -32767, 0, -32767, 32767, 0, -32767, 32767, 0, 32767, -32767, 0, 32767,
  ]);
  // Normals as bytes, x y z and one byte of padding: a stride of 4.
  const nor = new Int8Array([0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0]);
  const uv = new Uint16Array([0, 0, 65535, 0, 65535, 65535, 0, 65535]);
  const accent = new Uint8Array([0, 255, 255, 0]);
  const index = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const image = new Uint8Array([82, 73, 70, 70]);
  const parts = [pos, nor, uv, accent, index, image].map(
    (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
  );
  let at = 0;
  const views = parts.map((p) => {
    const view = { buffer: 0, byteOffset: at, byteLength: p.byteLength };
    at += (p.byteLength + 3) & ~3;
    return view;
  });
  const bin = new Uint8Array(at);
  parts.forEach((p, i) => bin.set(p, views[i]!.byteOffset));
  (views[1] as Record<string, number>).byteStride = 4;
  const json = {
    asset: { version: '2.0' },
    extensionsUsed: ['KHR_mesh_quantization', 'EXT_texture_webp'],
    extensionsRequired: required,
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      {
        mesh: 0,
        translation: [10, 0, 0],
        scale: [2, 2, 2],
        extras: { part: 2001, muzzles: [1.5, 0] },
      },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, _ACCENT: 3 },
            indices: 4,
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        normalTexture: { index: 0 },
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicRoughnessTexture: { index: 0 },
        },
      },
    ],
    textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }],
    images: [{ bufferView: 5, mimeType: 'image/webp' }],
    accessors: [
      { bufferView: 0, componentType: 5122, normalized: true, count: 4, type: 'VEC3' },
      { bufferView: 1, componentType: 5120, normalized: true, count: 4, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, normalized: true, count: 4, type: 'VEC2' },
      { bufferView: 3, componentType: 5121, normalized: true, count: 4, type: 'SCALAR' },
      { bufferView: 4, componentType: 5123, count: 6, type: 'SCALAR' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonBytes = new Uint8Array((text.length + 3) & ~3).fill(32);
  jsonBytes.set(text);
  const total = 12 + 8 + jsonBytes.length + 8 + bin.length;
  const out = new ArrayBuffer(total),
    view = new DataView(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, jsonBytes.length).set(jsonBytes);
  const binAt = 20 + jsonBytes.length;
  view.setUint32(binAt, bin.length, true);
  view.setUint32(binAt + 4, 0x004e4942, true);
  new Uint8Array(out, binAt + 8, bin.length).set(bin);
  return out;
}

test('the glb reader splits the chunks and refuses what it cannot read', () => {
  const doc = parseGlb(tinyGlb());
  expect(doc.json.meshes).toHaveLength(1);
  expect(doc.bin.length).toBeGreaterThan(50);
  expect(() => parseGlb(new ArrayBuffer(8))).toThrow();
  const broken = new Uint8Array(tinyGlb());
  broken[0] = 0;
  expect(() => parseGlb(broken)).toThrow(/not a glb/);
  // An extension the reader lacks and the file requires is named, not drawn wrong.
  expect(() => parseGlb(tinyGlb(['KHR_texture_basisu']))).toThrow(/needs KHR_texture_basisu/);
});

test('quantized accessors, a stride, the node transform and the accent attribute are read', () => {
  const doc = parseGlb(tinyGlb());
  const normals = readAccessor(doc, 1);
  expect(normals.size).toBe(3);
  expect(Array.from(normals.data.slice(0, 3))).toEqual([0, 1, 0]);
  expect(Array.from(normals.data.slice(3, 6))).toEqual([0, 1, 0]);
  const mesh = readGltfMesh(tinyGlb());
  // Normalized shorts are +-1, the node scales by 2 and moves 10 along x.
  expect(Array.from(mesh.positions.slice(0, 3))).toEqual([8, 0, -2]);
  expect(Array.from(mesh.positions.slice(3, 6))).toEqual([12, 0, -2]);
  expect(mesh.positions[8]).toBeCloseTo(2, 5);
  expect(Array.from(mesh.uvs.slice(0, 4))).toEqual([0, 0, 1, 0]);
  expect(Array.from(mesh.accent)).toEqual([0, 1, 1, 0]);
  expect(Array.from(mesh.indices)).toEqual([0, 1, 2, 0, 2, 3]);
  expect(mesh.indices).toBeInstanceOf(Uint16Array);
  expect(mesh.extras.part).toBe(2001);
  expect(mesh.extras.muzzles).toEqual([1.5, 0]);
  // The embedded image, through EXT_texture_webp, for all three maps of the material.
  expect(mesh.base?.mime).toBe('image/webp');
  expect(Array.from(mesh.base?.bytes ?? [])).toEqual([82, 73, 70, 70]);
  expect(mesh.normal?.bytes).toBeDefined();
  expect(mesh.orm?.bytes).toBeDefined();
});

test('the model is taken into the game axes and its triangles are sorted back to front', () => {
  // glTF: barrel along -Z, side +X, up +Y. Game: x forward, y down the screen, z toward the viewer.
  expect(toGameFrame(0, 0, -1.42)).toEqual([1.42, 0, 0]);
  expect(toGameFrame(0.5, 0.25, 0)).toEqual([-0, 0.5, 0.25]);
  // Three triangles at heights 0.9, 0.1 and 0.5: the lowest is drawn first.
  const positions = new Float32Array([
    0, 0, 0.9, 1, 0, 0.9, 0, 1, 0.9, 0, 0, 0.1, 1, 0, 0.1, 0, 1, 0.1, 0, 0, 0.5, 1, 0, 0.5, 0, 1,
    0.5,
  ]);
  const sorted = sortBackToFront(positions, new Uint16Array([0, 1, 2, 3, 4, 5, 6, 7, 8]));
  expect(Array.from(sorted)).toEqual([3, 4, 5, 6, 7, 8, 0, 1, 2]);
  // Equal heights keep the file's order.
  const flat = sortBackToFront(positions.fill(0.3, 2), new Uint32Array([6, 7, 8, 0, 1, 2]));
  expect(flat).toBeInstanceOf(Uint32Array);
});

test('the gun geometry holds the model, its shadow quad first, and a footprint', () => {
  const g = buildGunGeometry(readGltfMesh(tinyGlb()));
  expect(g.triangles).toBe(2);
  expect(g.vertices.length).toBe((4 + 4) * GUN_VERTEX_FLOATS);
  // The shadow quad (vertices 4 to 7) is the first two triangles, then the model's.
  expect(Array.from(g.indices.slice(0, 6))).toEqual([4, 5, 6, 4, 6, 7]);
  expect(g.indices).toHaveLength(6 + 6);
  // Its vertices are kind 1; the model's are kind 0 and carry the accent.
  expect(g.vertices[5 * GUN_VERTEX_FLOATS + 9]).toBe(1);
  expect(g.vertices[GUN_VERTEX_FLOATS + 9]).toBe(0);
  expect(g.vertices[GUN_VERTEX_FLOATS + 8]).toBe(1);
  expect(g.mask).toHaveLength(GUN_MASK_SIZE * GUN_MASK_SIZE * 4);
  let covered = 0;
  for (let i = 3; i < g.mask.length; i += 4) if (g.mask[i]! > 128) covered++;
  expect(covered).toBeGreaterThan(100);
  expect(covered).toBeLessThan(GUN_MASK_SIZE * GUN_MASK_SIZE);
  expect(g.bodyRadius).toBeGreaterThan(0);
});

// What a cache entry is for the tests: a number of bytes and a flag.
function fakeGun(bytes: number): CachedGun & { freed: boolean } {
  return {
    bytes,
    freed: false,
    destroy() {
      this.freed = true;
    },
  };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('the cache loads a weapon once, counts its bytes and frees it when it is not wanted', async () => {
  const made: ReturnType<typeof fakeGun>[] = [];
  let loads = 0;
  const cache = new GunCache(
    async () => {
      loads++;
      const gun = fakeGun(1000 * loads);
      made.push(gun);
      return gun;
    },
    { freeAfterMs: 1000, has: (id) => id === 2001 || id === 2011 },
  );
  // A weapon with no model is never loaded: it keeps the ring.
  expect(cache.want(2002, 0)).toBeNull();
  expect(cache.state(2002)).toBe('none');
  expect(loads).toBe(0);
  // The first ask starts the load and answers null; the next answer is the entry.
  expect(cache.want(2001, 0)).toBeNull();
  expect(cache.state(2001)).toBe('loading');
  await flush();
  expect(cache.want(2001, 10)).toBe(made[0]!);
  expect(loads).toBe(1);
  expect(cache.want(2011, 10)).toBeNull();
  await flush();
  expect(cache.want(2011, 20)).toBe(made[1]!);
  expect(cache.bytes).toBe(1000 + 2000);
  expect(cache.loaded).toBe(2);
  // 2011 stays wanted; 2001 is not, and goes after the time.
  expect(cache.want(2011, 1500)).toBe(made[1]!);
  expect(cache.sweep(1500)).toBe(1);
  expect(made[0]!.freed).toBe(true);
  expect(made[1]!.freed).toBe(false);
  expect(cache.bytes).toBe(2000);
  expect(cache.state(2001)).toBe('none');
  // A long run does not grow: everything unwanted is gone.
  expect(cache.sweep(10000)).toBe(1);
  expect(cache.bytes).toBe(0);
  expect(cache.loaded).toBe(0);
  // A gun freed while its load was running is freed on arrival.
  let release: (gun: CachedGun) => void = () => {};
  const slow = new GunCache(() => new Promise<CachedGun>((resolve) => (release = resolve)), {
    freeAfterMs: 10,
    has: () => true,
  });
  slow.want(2001, 0);
  slow.sweep(100);
  const late = fakeGun(5);
  release(late);
  await flush();
  expect(late.freed).toBe(true);
  expect(slow.bytes).toBe(0);
  // Destroying the cache frees what it holds.
  cache.want(2001, 20000);
  await flush();
  const held = made[made.length - 1]!;
  cache.destroy();
  expect(held.freed).toBe(true);
  expect(cache.want(2001, 30000)).toBeNull();
});

test('a failed load keeps the ring and is tried again later', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  let attempts = 0;
  const cache = new GunCache(
    async () => {
      attempts++;
      if (attempts === 1) throw new Error('offline');
      return fakeGun(7);
    },
    { retryAfterMs: 1000, has: () => true },
  );
  expect(cache.want(2001, 0)).toBeNull();
  await flush();
  expect(cache.state(2001)).toBe('failed');
  expect(cache.want(2001, 500)).toBeNull();
  expect(attempts).toBe(1);
  expect(cache.want(2001, 1500)).toBeNull();
  await flush();
  expect(attempts).toBe(2);
  expect(cache.want(2001, 1600)).not.toBeNull();
  warn.mockRestore();
});

const PHOTOREAL = join(import.meta.dir, '..', 'public', 'photoreal');
const table = parseGunManifest(
  JSON.parse(readFileSync(join(PHOTOREAL, 'gun-models.json'), 'utf8')),
)!;

test('every weapon of the model table has a glb that parses, a sprite frame, and a valid tint', () => {
  expect(table).not.toBeNull();
  const ids = Object.keys(table.models);
  expect(ids.length).toBe(75);
  const sprites = JSON.parse(readFileSync(join(PHOTOREAL, 'guns.json'), 'utf8')) as {
    frames: Record<string, unknown>;
    parts: Record<string, { gun: string }>;
  };
  const models = new GunModels();
  models.set(table);
  const failed: string[] = [];
  for (const id of ids) {
    const file = join(
      PHOTOREAL,
      table.base.replace('/photoreal/', ''),
      table.models[id]!.file ?? `${id}.glb`,
    );
    try {
      expect(existsSync(file)).toBe(true);
      const mesh = readGltfMesh(new Uint8Array(readFileSync(file)).buffer);
      const geometry = buildGunGeometry(mesh);
      expect(geometry.triangles).toBeGreaterThan(50);
      expect(mesh.base && mesh.normal && mesh.orm).toBeTruthy();
      expect(geometry.bodyRadius).toBeGreaterThan(0.2);
      // The table's housing reach is the model's own (within rounding).
      expect(Math.abs(geometry.bodyRadius - models.body(Number(id)))).toBeLessThan(0.02);
      const tint = table.models[id]!.tint ?? 'side';
      expect(tint === 'side' || /^#[0-9a-f]{6}$/i.test(tint)).toBe(true);
      expect(models.scale(Number(id))).toBeGreaterThanOrEqual(1);
      const gun = sprites.parts[id]?.gun ?? id;
      expect(sprites.frames[gun]).toBeDefined();
      expect(sprites.frames[`${gun}-accent`]).toBeDefined();
    } catch (error) {
      failed.push(`${id}: ${(error as Error).message.split('\n')[0]}`);
    }
  }
  expect(failed).toEqual([]);
});

test('weapon parts without a model keep the ring', () => {
  expect(models75().has(2001)).toBe(true);
  expect(models75().has(1003)).toBe(false);
  expect(models75().has(6001)).toBe(false);
});

function models75() {
  const models = new GunModels();
  models.set(table);
  return models;
}

const tank = (side: FilmTank['side'] = 'player'): FilmTank => ({ uid: 7, side });
function gunCircles(type: number) {
  const circles = new Float64Array(2 * FILM_STRIDE);
  circles[FILM_X] = 10;
  circles[FILM_Y] = 20;
  circles[FILM_R] = 8;
  circles[FILM_PART] = 3;
  circles[FILM_TYPE] = type;
  circles[FILM_ANGLE] = Math.PI / 2;
  circles[FILM_ALPHA] = 0.75;
  return circles;
}
const flat: FilmMatrix = { a: 2, b: 0, c: 0, d: 2, tx: 100, ty: 0 };

test('with the ring mode, for a weapon without a model, or after a failed load, the ring stays', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  // Ring mode: nothing is drawn by the layer and no part is covered.
  const ring = new GunLive('ring');
  ring.begin();
  expect(ring.addTank(tank(), flat, gunCircles(2001), 1)).toBeNull();
  ring.end();
  expect(ring.bytes).toBe(0);
  ring.destroy();
  // Without a GL context `live` falls back to the sprites; a weapon with no model is not loaded.
  const sprite = new GunLive('live');
  expect(sprite.mode).toBe('sprite');
  sprite.begin();
  expect(sprite.addTank(tank(), flat, gunCircles(2002), 1)).toBeNull();
  // A weapon with a model whose files cannot be fetched here: the first draw has none yet, and
  // after the failure the ring stays (the part is not covered).
  expect(sprite.addTank(tank(), flat, gunCircles(2001), 1)).toBeNull();
  await flush();
  await flush();
  sprite.begin();
  expect(sprite.addTank(tank(), flat, gunCircles(2001), 1)).toBeNull();
  sprite.end();
  expect(sprite.bytes).toBe(0);
  sprite.destroy();
  warn.mockRestore();
});

test('the aim is the part angle with the tank turn and the barrel heading, as the collar', () => {
  const circles = gunCircles(2001);
  const seen: {
    x: number;
    y: number;
    radius: number;
    heading: number;
    part: number;
    type: number;
    alpha: number;
  }[] = [];
  forEachCollar(flat, circles, 1, (place) => seen.push({ ...place }));
  expect(seen).toHaveLength(1);
  expect(seen[0]!.part).toBe(3);
  expect(seen[0]!.type).toBe(2001);
  expect(seen[0]!.alpha).toBe(0.75);
  const pose = gunPose(seen[0]!, -1);
  expect(pose.turn).toBeCloseTo(Math.PI / 2 + barrelHeading(2001));
  expect(pose.x).toBe(120);
  expect(pose.y).toBe(40);
  // A tank turned a quarter turn adds it.
  const turned: FilmMatrix = { a: 0, b: 1, c: -1, d: 0, tx: 0, ty: 0 };
  forEachCollar(turned, circles, 1, (place) => seen.push({ ...place }));
  expect(gunPose(seen[1]!, -1).turn).toBeCloseTo(Math.PI + barrelHeading(2001));
});

test('a gun keeps its size while its bubble breathes, and follows the bubble place', () => {
  const base = gunCircles(2001);
  const sizes: number[] = [];
  const xs: number[] = [];
  for (const breath of [-0.1, 0, 0.12]) {
    const moved = Float64Array.from(base);
    moved[FILM_R] = base[FILM_R]! * (1 + breath);
    moved[FILM_X] = base[FILM_X]! + 5 * breath;
    forEachCollar(
      flat,
      moved,
      1,
      (place) => {
        sizes.push(gunPose(place, -1).scale);
        xs.push(place.x);
      },
      base,
    );
  }
  expect(sizes[0]).toBe(sizes[1]);
  expect(sizes[2]).toBe(sizes[1]);
  expect(xs[0]).not.toBe(xs[2]);
});

/** The model box of weapon `id` in model units, from its glb. */
function meshExtent(id: number) {
  const file = join(
    PHOTOREAL,
    table.base.replace('/photoreal/', ''),
    table.models[id]!.file ?? `${id}.glb`,
  );
  return modelExtent(
    buildGunGeometry(readGltfMesh(new Uint8Array(readFileSync(file)).buffer)).extent,
  );
}

test('a gun has a fixed size from the New-look cluster, whatever its animated bubble does', () => {
  const model = { length: 2, height: 1, cx: 0.5, cy: 0 },
    cluster = clusterExtent(2001)!;
  // Nothing in the size takes the animated circle: the fire clip scales the bubble by a quarter.
  const fit = gunFit(2001, 1.2, model, 0)!;
  expect(fit.unit).toBeCloseTo((Math.max(cluster.length, cluster.height) / 2) * 1.2, 9);
  expect(gunFit(2001, 1.2, model, 0)).toEqual(fit);
  // The longer side goes to the longer side, whichever axes they are on.
  expect(gunFit(2001, 1, { ...model, length: 1, height: 2 }, 0)!.unit).toBeCloseTo(
    fit.unit / 1.2,
    9,
  );
  // No layout, no model box or no scale: no fit (the caller keeps the circle's).
  expect(gunFit(1, 1.2, model, 0)).toBeUndefined();
  expect(gunFit(2001, 1.2, null, 0)).toBeUndefined();
  expect(gunFit(2001, 0, model, 0)).toBeUndefined();
  expect(gunFit(2001, 1.2, { length: 0, height: 0, cx: 0, cy: 0 }, 0)).toBeUndefined();
});

/**
 * The cluster of weapon `id` measured here, not by `clusterExtent`: its circles from the layout,
 * turned by minus the barrel heading, as a box and the first biggest circle's centre.
 */
function measuredCluster(id: number) {
  const heading = barrelHeading(id),
    c = Math.cos(-heading),
    s = Math.sin(-heading);
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity,
    big = { r: -1, x: 0, y: 0 };
  for (const b of partLayout(id)!.bubbles) {
    const m = b.matrix,
      wx = m.a * b.x + m.c * b.y + m.tx / 20,
      wy = m.b * b.x + m.d * b.y + m.ty / 20,
      r = Math.sqrt(Math.abs((m.a * m.d - m.b * m.c) * b.rx * b.ry)),
      x = c * wx - s * wy,
      y = s * wx + c * wy;
    x0 = Math.min(x0, x - r);
    x1 = Math.max(x1, x + r);
    y0 = Math.min(y0, y - r);
    y1 = Math.max(y1, y + r);
    if (r > big.r) big = { r, x, y };
  }
  return { x0, x1, y0, y1, big };
}

test('every gun covers its New-look cluster: longer side within 10%, centres together (decision 228)', () => {
  const k = 1.5 * 2,
    heading = 0.7,
    off: string[] = [];
  for (const id of Object.keys(table.models).map(Number)) {
    const cl = measuredCluster(id),
      file = join(
        PHOTOREAL,
        table.base.replace('/photoreal/', ''),
        table.models[id]!.file ?? `${id}.glb`,
      ),
      geometry = buildGunGeometry(readGltfMesh(new Uint8Array(readFileSync(file)).buffer)),
      model = modelExtent(geometry.extent),
      fit = gunFit(id, k, model, heading)!;
    // The drawn gun: the gun's vertices only (not the shadow quad), scaled by the pose, turned by
    // the heading, its pivot on the biggest circle's centre plus the fit's shift.
    const pose = gunPose({ x: 0, y: 0, radius: fit.unit, heading }, -1),
      vertices = geometry.vertices,
      n = vertices.length / GUN_VERTEX_FLOATS - 4,
      ch = Math.cos(heading),
      sh = Math.sin(heading),
      pivotX = ch * cl.big.x * k - sh * cl.big.y * k,
      pivotY = sh * cl.big.x * k + ch * cl.big.y * k;
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const vx = vertices[i * GUN_VERTEX_FLOATS]! * pose.scale,
        vy = vertices[i * GUN_VERTEX_FLOATS + 1]! * pose.scale,
        wx = pivotX + fit.x + ch * vx - sh * vy,
        wy = pivotY + fit.y + sh * vx + ch * vy,
        // back into the barrel's frame to compare with the cluster's box
        bx = ch * wx + sh * wy,
        by = -sh * wx + ch * wy;
      x0 = Math.min(x0, bx);
      x1 = Math.max(x1, bx);
      y0 = Math.min(y0, by);
      y1 = Math.max(y1, by);
    }
    const drawnLong = Math.max(x1 - x0, y1 - y0),
      wantLong = Math.max(cl.x1 - cl.x0, cl.y1 - cl.y0) * k,
      centre = Math.hypot(
        (x0 + x1) / 2 - ((cl.x0 + cl.x1) / 2) * k,
        (y0 + y1) / 2 - ((cl.y0 + cl.y1) / 2) * k,
      );
    if (Math.abs(drawnLong / wantLong - 1) > 0.1 || centre > 0.1 * wantLong) off.push(String(id));
  }
  expect(off).toEqual([]);
  // The big cannon is clearly bigger than the Machine Gun, as in the New look.
  const size = (id: number) =>
    gunFit(id, 1, meshExtent(id), 0)!.unit * Math.max(meshExtent(id).length, meshExtent(id).height);
  expect(size(3008)).toBeGreaterThan(1.5 * size(2003));
  // The table the sprite route reads is the models' own boxes, with their centres.
  for (const id of Object.keys(table.models)) {
    const t = tableExtent(Number(id))!,
      m = meshExtent(Number(id));
    for (const key of ['length', 'height', 'cx', 'cy'] as const)
      expect(Math.abs(t[key] - m[key])).toBeLessThan(0.002);
  }
});

test('recoil is a short kick back that is gone after its time, and the pose takes its size as given', () => {
  expect(kickAmount(-5)).toBe(0);
  expect(kickAmount(0)).toBe(0);
  expect(kickAmount(KICK_MS)).toBe(0);
  expect(kickAmount(KICK_MS + 100)).toBe(0);
  const peak = Math.max(...Array.from({ length: KICK_MS }, (_, ms) => kickAmount(ms)));
  expect(peak).toBeGreaterThan(KICK_UNITS * 0.5);
  expect(peak).toBeLessThanOrEqual(KICK_UNITS);
  // The pose's scale is the gun's layer pixels per unit as given: no per-gun fit or enlargement.
  for (const radius of [5, 20, 44, 120])
    expect(gunPose({ x: 0, y: 0, radius, heading: 0 }, -1).scale).toBe(radius);
});

test('the shader sources are WebGL2, use few uniforms and the attributes the geometry has', () => {
  expect(GUN_VERTEX.startsWith('#version 300 es')).toBe(true);
  expect(GUN_FRAGMENT.startsWith('#version 300 es')).toBe(true);
  expect(countUniformVectors(GUN_VERTEX)).toBeLessThan(24);
  expect(countUniformVectors(GUN_FRAGMENT)).toBeLessThan(8);
  for (const name of ['aPosition', 'aNormal', 'aUv', 'aKind', 'aI0', 'aI1'])
    expect(GUN_VERTEX).toContain(
      `in ${name === 'aPosition' ? 'vec3' : name === 'aNormal' ? 'vec3' : name === 'aUv' ? 'vec2' : name === 'aKind' ? 'vec2' : 'vec4'} ${name};`,
    );
  // No depth buffer, no tangents: the frame comes from derivatives.
  expect(GUN_FRAGMENT).toContain('dFdx');
  expect(GUN_VERTEX).not.toContain('aTangent');
});

test('the address picks how the guns are drawn, live by default', () => {
  expect(gunModeFromSearch('')).toBe('live');
  expect(gunModeFromSearch('?photoreal=1&guns=sprite')).toBe('sprite');
  expect(gunModeFromSearch('?guns=ring')).toBe('ring');
  expect(gunModeFromSearch('?guns=banana')).toBe('live');
});

test('the readout shows the estimated graphics memory and how the guns are drawn', () => {
  const base = { fps: 60, worstMs: 8, drawCalls: 12, bubbles: 40, route: 'B', depth: 0 } as const;
  expect(readoutText(base)).not.toContain('gfx');
  const text = readoutText({ ...base, memoryMb: 63.44, guns: { mode: 'live', triangles: 9990 } });
  expect(text).toContain('gfx ~63.4 MB');
  expect(text).toContain('guns live 9990 tri');
  expect(
    memoryMegabytes({ reef: 1024 * 1024, film: 1024 * 1024, atlas: 2 * 1024 * 1024, guns: 0 }),
  ).toBe(4);
  // The layer's root is a plain container the films add to their own.
  expect(new GunLive('ring').root).toBeInstanceOf(Container);
});

test('where a model is drawn only the weapon part biggest bubble goes to the film, else all circles', () => {
  // body (2 circles), weapon 2005 (a small, the big, two small ones), weapon 2001 (one circle).
  const rows = [
    [0, 0, 20, 0, 1001, 0, 1],
    [5, 5, 8, 0, 1001, 0, 1],
    [30, 0, 3, 1, 2005, 0, 1],
    [32, 4, 12, 1, 2005, 0, 1],
    [36, 9, 3, 1, 2005, 0, 1],
    [40, 9, 4, 1, 2005, 0, 1],
    [-30, 0, 9, 2, 2001, 0, 1],
  ];
  const circles = new Float64Array(rows.flat());
  const filter = new GunArtFilter();
  // No model: the very same list, all seven circles.
  const none = filter.apply(circles, rows.length, () => false);
  expect(none.circles).toBe(circles);
  expect(none.count).toBe(7);
  // A model for 2005 only: its three small circles go, the big one, the body and 2001 stay.
  const some = filter.apply(circles, rows.length, (type) => type === 2005);
  expect(some.count).toBe(4);
  const kept = Array.from({ length: some.count }, (_, i) => [
    some.circles[i * FILM_STRIDE + FILM_PART],
    some.circles[i * FILM_STRIDE + FILM_R],
  ]);
  expect(kept).toEqual([
    [0, 20],
    [0, 8],
    [1, 12],
    [2, 9],
  ]);
  // The view's own list is not changed.
  expect(Array.from(circles)).toEqual(rows.flat());
  // Models for both weapons: one circle each, the body whole.
  expect(filter.apply(circles, rows.length, (type) => type >= 2000).count).toBe(4);
  // A part with only its own bubble loses nothing (the same list comes back).
  const single = new Float64Array(rows[6]!);
  expect(filter.apply(single, 1, () => true).circles).toBe(single);
  // The layer reports a model drawn only when it is loaded and up (never for the ring route).
  expect(new GunLive('ring').modelDrawn(2005)).toBe(false);
});

test('the model table: no weapon has a model until a table is read, nothing is hard-coded per gun', () => {
  const models = new GunModels();
  expect(models.has(2001)).toBe(false);
  expect(models.has(4001)).toBe(false);
  const manifest = parseGunManifest({
    base: '/photoreal/guns/',
    models: { '4001': { body: 0.9 }, '2001': { body: 0.6, file: 'basic.glb' }, '9': { nope: 1 } },
  });
  expect(manifest).not.toBeNull();
  models.set(manifest!);
  expect(models.has(4001)).toBe(true);
  expect(models.has(2011)).toBe(false);
  expect(models.has(9)).toBe(false);
  // A fixed accent colour is read as packed colour plus one; "side" and nothing are the side's.
  const tinted = parseGunManifest({
    base: '/x/',
    models: {
      '1': { body: 1, tint: '#9be3ff', scale: 1.2 },
      '2': { body: 1, tint: 'side' },
      '3': { body: 1 },
    },
  })!;
  models.set(tinted);
  expect(models.accent(1)).toBe(0x9be3ff + 1);
  expect(models.accent(2)).toBe(0);
  expect(models.accent(3)).toBe(0);
  expect(models.scale(1)).toBe(1.2);
  expect(models.scale(3)).toBe(1);
  models.set(manifest!);
  expect(models.url(4001)).toBe('/photoreal/guns/4001.glb');
  expect(models.url(2001)).toBe('/photoreal/guns/basic.glb');
  expect(models.body(4001)).toBe(0.9);
  expect(parseGunManifest({ base: 3 })).toBeNull();
  expect(parseGunManifest(null)).toBeNull();
});

test('a gun that fired is matched to one gun of its tank, by direction from the tank centre', () => {
  const live = new GunLive('live'),
    tank = { uid: 7, side: 'enemy' as const, x: 100, y: 100 },
    circles = new Float64Array(FILM_STRIDE * 2);
  // Two guns of one weapon, one left of the centre, one right of it.
  const put = (i: number, x: number, part: number) => {
    const o = i * FILM_STRIDE;
    circles.set([x, 0, 10, part, 2001, 0, 1], o);
  };
  put(0, -30, 1);
  put(1, 30, 2);
  const matrix: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 100, ty: 100 };
  live.noteShots([{ uid: 1, owner: 7, partType: 2001, age: 0, x: 130, y: 100 }]);
  (live as unknown as { matchKicks: (...a: unknown[]) => void }).matchKicks(
    tank,
    matrix,
    circles,
    2,
  );
  const recent = (live as unknown as { recent: { part?: number }[] }).recent;
  expect(recent.length).toBe(1);
  expect(recent[0]!.part).toBe(2);
});
