// The photoreal test's pictures (docs/photoreal-test-spec.md, section 6): within the test's budget
// of 20 MB download (decision 200) and 512 MB graphics memory (decision 203), and fetched by
// nothing but the photoreal module.
import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { ReefPieceSet } from '../src/game/render/photoreal/reef-pieces';

const DIR = join(import.meta.dir, '..', 'public', 'photoreal');
const MB = 1024 * 1024;
const reefPieces = JSON.parse(readFileSync(join(DIR, 'reef-pieces.json'), 'utf8')) as ReefPieceSet;

/** Width and height from a WebP file's header (lossy, lossless or extended). */
function webpSize(bytes: Uint8Array): { width: number; height: number } {
  const text = (from: number, length: number) =>
    String.fromCharCode(...bytes.subarray(from, from + length));
  expect(text(0, 4)).toBe('RIFF');
  expect(text(8, 4)).toBe('WEBP');
  const chunk = text(12, 4);
  const u24 = (at: number) => bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
  if (chunk === 'VP8X') return { width: u24(24) + 1, height: u24(27) + 1 };
  if (chunk === 'VP8L') {
    const bits = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  expect(chunk).toBe('VP8 ');
  return {
    width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff,
    height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff,
  };
}

// The pictures of the folder itself; the live-gun models sit in its `guns` folder.
const files = readdirSync(DIR, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name)
  .sort();
// The live guns' models, one per weapon part, in its `guns` folder.
const gunDir = join(DIR, 'guns');
const gunFiles = readdirSync(gunDir).sort();
const size = (file: string) => webpSize(new Uint8Array(readFileSync(join(DIR, file))));
// The weapon parts: every part from 2000 up, but the behaviour marks (6001 to 6005).
const NO_GUN = [6001, 6002, 6003, 6004, 6005];
const weaponParts = (
  JSON.parse(
    readFileSync(join(import.meta.dir, '..', 'src', 'game', 'data', 'parts.json'), 'utf8'),
  ) as { id: number }[]
)
  .map((part) => part.id)
  .filter((id) => id >= 2000 && !NO_GUN.includes(id));

test('the baked pictures are all there', () => {
  expect(files).toEqual(
    [
      'arena-film.webp',
      'bubbles.json',
      'bubbles.webp',
      'gun-models.json',
      'guns.json',
      'guns.webp',
      'reef-pieces.json',
      ...reefPieces.pieces.map((piece) => piece.file),
    ].sort(),
  );
  expect(size('arena-film.webp')).toEqual({ width: 1024, height: 64 });
  expect(size('guns.webp').width).toBe(2048);
});

test('the reef pieces: whole, small to large, within 3 MB and 64 MB of graphics memory', () => {
  const pieces = reefPieces.pieces;
  expect(reefPieces.pxPerMetre).toBe(232);
  expect(pieces.length).toBeGreaterThanOrEqual(30);
  expect(new Set(pieces.map((piece) => piece.name)).size).toBe(pieces.length);
  let download = 0,
    memory = 0;
  pieces.forEach((piece, i) => {
    expect(piece.file).toBe(`reef-piece-${piece.name}.webp`);
    const { width, height } = size(piece.file);
    // the centre lies inside the picture, and the pictures come smallest first
    expect(piece.centre[0]).toBeGreaterThan(0);
    expect(piece.centre[0]).toBeLessThan(width);
    expect(piece.centre[1]).toBeGreaterThan(0);
    expect(piece.centre[1]).toBeLessThan(height);
    if (i > 0) expect(piece.core).toBeGreaterThanOrEqual(pieces[i - 1]!.core);
    // an alpha picture (VP8X with the alpha flag): nothing is cut by a rectangle
    const bytes = new Uint8Array(readFileSync(join(DIR, piece.file)));
    expect(String.fromCharCode(...bytes.subarray(12, 16))).toBe('VP8X');
    expect(bytes[20]! & 0x10).toBe(0x10);
    download += bytes.length;
    memory += width * height * 4 * (4 / 3);
  });
  // from loose groups of a few corals to mounds half a phone wide (2 texels per stage pixel)
  expect(pieces[0]!.core).toBeLessThan(200);
  expect(pieces[pieces.length - 1]!.core).toBeGreaterThan(700);
  expect(download).toBeLessThanOrEqual(3 * MB);
  expect(memory).toBeLessThanOrEqual(64 * MB);
});

test('the proof folder is gone: the models are served from `guns` through the table', () => {
  expect(existsSync(join(DIR, 'gun-proof'))).toBe(false);
});

test('the whole test downloads at most 20 MB', () => {
  const bytes =
    files.reduce((sum, file) => sum + statSync(join(DIR, file)).size, 0) +
    gunFiles.reduce((sum, file) => sum + statSync(join(gunDir, file)).size, 0);
  expect(bytes).toBeLessThanOrEqual(20 * MB);
});

test('every weapon part has its own live model, and the models stay within 15 MB', () => {
  const table = JSON.parse(readFileSync(join(DIR, 'gun-models.json'), 'utf8')) as {
    base: string;
    models: Record<
      string,
      {
        file: string;
        body: number;
        pivot: [number, number];
        muzzles: [number, number][];
        scale: number;
        tint: string;
      }
    >;
  };
  expect(table.base).toBe('/photoreal/guns/');
  const ids = Object.keys(table.models).sort();
  expect(ids).toEqual(weaponParts.map(String).sort());
  const named = ids.map((id) => table.models[id]!.file);
  expect(new Set(named).size).toBe(ids.length);
  expect(gunFiles).toEqual([...named].sort());
  // no two weapons share a model: every file is different
  const contents = new Set(
    gunFiles.map((file) => readFileSync(join(gunDir, file)).toString('base64')),
  );
  expect(contents.size).toBe(gunFiles.length);
  for (const id of ids) {
    const model = table.models[id]!;
    // a glb 2 whose JSON names the part, a quantized mesh, its three maps as WebP and no tangents
    const bytes = readFileSync(join(gunDir, model.file));
    expect(bytes.readUInt32LE(0)).toBe(0x46546c67); // "glTF"
    expect(bytes.readUInt32LE(4)).toBe(2);
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')) as {
      extensionsRequired: string[];
      nodes: { extras: { part: number; muzzles: number[] }; scale: number[] }[];
      meshes: { primitives: { attributes: Record<string, number> }[] }[];
      images: { mimeType: string }[];
    };
    expect(gltf.extensionsRequired.sort()).toEqual(['EXT_texture_webp', 'KHR_mesh_quantization']);
    expect(gltf.nodes[0]!.extras.part).toBe(Number(id));
    const muzzles = gltf.nodes[0]!.extras.muzzles;
    expect(muzzles).toHaveLength(model.muzzles.length * 2);
    model.muzzles.flat().forEach((v, i) => expect(muzzles[i]!).toBeCloseTo(v, 2));
    expect(Object.keys(gltf.meshes[0]!.primitives[0]!.attributes).sort()).toEqual([
      'NORMAL',
      'POSITION',
      'TEXCOORD_0',
      '_ACCENT',
    ]);
    expect(gltf.images.map((image) => image.mimeType)).toEqual(Array(3).fill('image/webp'));
    // 1 unit = the part's radius: the gun lies within its sprite frame (-1..1.8 forward)
    expect(gltf.nodes[0]!.scale[0]!).toBeLessThan(2);
    expect(model.body).toBeGreaterThan(0);
    expect(model.scale).toBeGreaterThan(0);
    expect(model.pivot).toEqual([0, 0]);
    expect(model.muzzles.length).toBeGreaterThan(0);
  }
  const total = gunFiles.reduce((sum, file) => sum + statSync(join(gunDir, file)).size, 0);
  expect(total).toBeLessThanOrEqual(15 * MB);
});

test('the whole test holds at most 512 MB of graphics memory', () => {
  // RGBA, 4 bytes a texel; a mipmapped texture takes a third more.
  const texture = (file: string, mipmaps: boolean) => {
    const { width, height } = size(file);
    return width * height * 4 * (mipmaps ? 4 / 3 : 1);
  };
  let bytes =
    texture('arena-film.webp', false) + texture('bubbles.webp', true) + texture('guns.webp', true);
  for (const piece of reefPieces.pieces) bytes += texture(piece.file, true);
  // the reef's picture: a 3x phone at 1290 x 2796 pixels, at full resolution
  bytes += 1290 * 2796 * 4;
  expect(bytes).toBeLessThanOrEqual(512 * MB);
});

test('the bubble atlas frame map fits its picture and has every frame', () => {
  const map = JSON.parse(readFileSync(join(DIR, 'bubbles.json'), 'utf8')) as {
    image: string;
    size: [number, number];
    classes: number[];
    frames: Record<string, { x: number; y: number; w: number; h: number; r: number }>;
  };
  expect(map.image).toBe('bubbles.webp');
  const { width, height } = size('bubbles.webp');
  expect(map.size).toEqual([width, height]);
  expect(map.classes).toEqual([12, 24, 48, 96, 192]);
  const names = Object.keys(map.frames);
  for (const r of map.classes) {
    for (const side of ['blue', 'pink'])
      for (const layer of ['film', 'rim']) expect(names).toContain(`${layer}-${side}-${r}`);
    expect(names).toContain(`collar-${r}`);
  }
  for (let i = 0; i < 6; i++) expect(names).toContain(`tiny-${i}`);
  for (let i = 0; i < 4; i++) expect(names).toContain(`drop-${i}`);
  for (const frame of Object.values(map.frames)) {
    expect(frame.x + frame.w).toBeLessThanOrEqual(width);
    expect(frame.y + frame.h).toBeLessThanOrEqual(height);
    expect(2 * frame.r).toBeLessThanOrEqual(Math.min(frame.w, frame.h));
  }
});

test('the gun sprite atlas has its own frame and accent per weapon part, within 1.5 MB', () => {
  type Frame = {
    x: number;
    y: number;
    w: number;
    h: number;
    r: number;
    pivot: [number, number];
    muzzles: [number, number][];
  };
  const map = JSON.parse(readFileSync(join(DIR, 'guns.json'), 'utf8')) as {
    image: string;
    size: [number, number];
    extent: { back: number; front: number; side: number };
    guns: string[];
    frames: Record<string, Frame>;
    parts: Record<string, { gun: string; scale: number; tint: string }>;
    none: number[];
  };
  expect(map.image).toBe('guns.webp');
  const { width, height } = size('guns.webp');
  expect(map.size).toEqual([width, height]);
  expect(statSync(join(DIR, 'guns.webp')).size).toBeLessThanOrEqual(1.5 * MB);
  // one frame per weapon part, named by its ID, none shared
  expect([...map.guns].sort()).toEqual(weaponParts.map(String).sort());
  for (const [id, part] of Object.entries(map.parts)) expect(part.gun).toBe(id);
  const { back, front, side } = map.extent;
  for (const gun of map.guns) {
    for (const name of [gun, `${gun}-accent`]) {
      const frame = map.frames[name]!;
      expect(frame.x + frame.w).toBeLessThanOrEqual(width);
      expect(frame.y + frame.h).toBeLessThanOrEqual(height);
      expect(frame.w).toBe(Math.round((back + front) * frame.r));
      expect(frame.h).toBe(Math.round(2 * side * frame.r));
      expect(frame.pivot).toEqual([Math.round(back * frame.r), Math.round(side * frame.r)]);
      expect(frame.muzzles.length).toBeGreaterThan(0);
      for (const [forward, across] of frame.muzzles) {
        expect(Math.abs(forward)).toBeLessThanOrEqual(front);
        expect(Math.abs(across)).toBeLessThanOrEqual(side);
      }
    }
  }
  // every part from 2000 up has a gun or is a behaviour mark without one
  expect(Object.keys(map.parts).length).toBe(75);
  expect(map.none).toEqual(NO_GUN);
  expect(Object.keys(map.parts).sort()).toEqual(weaponParts.map(String).sort());
  for (const part of Object.values(map.parts)) {
    expect(map.guns).toContain(part.gun);
    expect(part.scale).toBeGreaterThan(0);
    expect(part.tint === 'side' || /^#[0-9a-f]{6}$/.test(part.tint)).toBe(true);
  }
});

test('only the photoreal module asks for its pictures', () => {
  const src = join(import.meta.dir, '..', 'src');
  const askers: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|tsx|js|css)$/.test(entry.name)) {
        const text = readFileSync(path, 'utf8');
        if (
          /['"`]\/photoreal\//.test(text) ||
          /reef-piece|reef-pieces\.json|arena-film\.webp|bubbles\.webp|guns\.webp/.test(text)
        )
          askers.push(relative(src, path));
      }
    }
  };
  walk(src);
  // The file loader is the one place that asks the network for them. The service worker names
  // `/photoreal/` only to answer what the page asks for from the shared cache, and to fetch the
  // files of an update; no other code asks for a picture.
  const allowed = (path: string) =>
    path.startsWith('game/render/photoreal/') || path.startsWith('app/sw.js/');
  expect(askers.filter((path) => !allowed(path))).toEqual([]);
  expect(askers).toContain('game/render/photoreal/assets.ts');
  expect(askers).toContain('game/render/photoreal/file-loader.ts');
  // No code of the photoreal module calls `fetch`: only the loader asks for the files.
  const photorealDir = join(src, 'game/render/photoreal');
  const others = readdirSync(photorealDir).filter(
    (file) => /\.tsx?$/.test(file) && file !== 'file-loader.ts',
  );
  for (const name of others)
    expect([name, /\bfetch\(/.test(readFileSync(join(photorealDir, name), 'utf8'))]).toEqual([
      name,
      false,
    ]);
});
