import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { ArtLibrary, catalogArt } from '../src/game/core/art/art-library';
import { scriptBounds } from '../src/game/core/art/projectile-bounds';
import { partSnapshot } from '../src/game/assets/part-snapshot';
import { AVATARS, BOSSES, ENEMIES, partById, PARTS, STARTER } from '../src/game/data/catalog';
import {
  LEAVES,
  placedBounds,
  previewScale,
  TankPose,
  tankShapes,
  type TankShape,
} from '../src/game/render/tank-shapes';
import stored from './fixtures/tank-shapes.json';

const BUILT_IN = [...AVATARS, ...ENEMIES, ...BOSSES];
const round = (n: number) => Math.round(n * 1000) / 1000 + 0;
const digest = (shapes: TankShape[]) =>
  createHash('sha256')
    .update(JSON.stringify(shapes, (_, v) => (typeof v === 'number' ? round(v) : v)))
    .digest('hex')
    .slice(0, 16);

test('a tank pose starts at the still shapes, moves on by frames and repeats exactly', () => {
  for (const tank of [STARTER, ...BUILT_IN.slice(0, 6)]) {
    const pose = new TankPose(tank),
      other = new TankPose(tank),
      first = digest(pose.shapes());
    expect(pose.frame).toBe(1);
    expect(first).toBe(digest(tankShapes(tank)));
    const seen = new Set([first]);
    for (let i = 0; i < 40; i++) {
      pose.step();
      other.step();
      seen.add(digest(pose.shapes()));
      // Two poses of the same tank are at the same shapes at the same frame.
      expect(digest(other.shapes())).toBe(digest(pose.shapes()));
    }
    expect(pose.frame).toBe(41);
    // The art moves: after 40 frames the tank has been in more than one pose.
    expect(seen.size).toBeGreaterThan(1);
  }
});

test('a few built-in tanks give their stored shapes', () => {
  for (const example of stored.tanks) {
    const shapes = tankShapes(BUILT_IN.find((t) => t.id === example.id)!);
    expect([example.id, shapes.length, digest(shapes)]).toEqual([
      example.id,
      example.shapes,
      example.digest,
    ]);
  }
  const films = tankShapes(STARTER).flatMap((s) =>
    s.ellipses
      .filter((e) => e.stroke)
      .map((e) => [
        s.part,
        s.matrix.map(round),
        e.x,
        e.y,
        e.rx,
        e.ry,
        e.fill,
        e.stroke!.color,
        e.stroke!.width,
        s.alpha,
      ]),
  );
  expect(films).toEqual(stored.starterFilms);
});

// Half-faded, a film and its glint must still not show through each other.
test('a faded leaf fades as one group, with solid ellipses in it', () => {
  const part = STARTER.parts[0],
    leaf = Number(Object.keys(LEAVES)[0]);
  const faded = new ArtLibrary({
    sprites: new Map([
      [
        partById(part.type)!.symbol,
        {
          id: partById(part.type)!.symbol,
          frameCount: 1,
          placements: [
            {
              frame: 1,
              depth: 1,
              charId: leaf,
              matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
              color: { mult: [1, 1, 1, 0.5], add: [0, 0, 0, 0] },
            },
          ],
        },
      ],
    ]),
  });
  const shapes = tankShapes({ parts: [part] }, faded);
  expect(shapes.map((s) => s.alpha)).toEqual([0.5]);
  expect(shapes[0].ellipses.length).toBeGreaterThan(1);
});

// The independent answer is the rules' own bounds of the same pose, from the declared leaf shapes.
test('the shapes of every catalog part fill the bounds of its pose', () => {
  for (const part of PARTS)
    for (const y of [0, 1]) {
      const pose = partSnapshot(part, catalogArt, 'poster', y);
      const bounds = scriptBounds(
        catalogArt,
        part.symbol,
        pose.age,
        undefined,
        undefined,
        [],
        0,
        pose,
      )!;
      const shapes = tankShapes({
        parts: [{ key: 'p', type: part.id, twin: '', x: 0, y, rotation: 0, scale: 1, radius: 1 }],
      });
      const boxes = shapes.flatMap(({ matrix: [a, b, c, d, e, f], ellipses }) =>
        ellipses.map(({ x, y: cy, rx, ry }) => {
          const px = a * x + c * cy + e,
            py = b * x + d * cy + f - y,
            w = Math.hypot(a * rx, c * ry),
            h = Math.hypot(b * rx, d * ry);
          return [px - w, py - h, px + w, py + h];
        }),
      );
      const width = Math.max(...boxes.map((b) => b[2])) - Math.min(...boxes.map((b) => b[0])),
        height = Math.max(...boxes.map((b) => b[3])) - Math.min(...boxes.map((b) => b[1]));
      const where = `part ${part.id} at y ${y}`;
      expect(Math.min(...boxes.map((b) => b[0])), where).toBeGreaterThan(bounds.x - 1.5);
      expect(Math.min(...boxes.map((b) => b[1])), where).toBeGreaterThan(bounds.y - 1.5);
      expect(Math.max(...boxes.map((b) => b[2])), where).toBeLessThan(
        bounds.x + bounds.width + 1.5,
      );
      expect(Math.max(...boxes.map((b) => b[3])), where).toBeLessThan(
        bounds.y + bounds.height + 1.5,
      );
      expect(width / bounds.width, where).toBeGreaterThan(0.7);
      expect(height / bounds.height, where).toBeGreaterThan(0.7);
    }
});

// The shapes leave out masks, blend modes and filters, because no part timeline uses them.
test('no built-in part timeline needs more than matrices and colours', () => {
  const seen = new Set<number>();
  const visit = (id: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const p of catalogArt.spriteInfo(id)?.placements ?? []) {
      expect([p.clipDepth, p.blendMode, p.filters]).toEqual([undefined, undefined, undefined]);
      if (p.charId !== undefined) visit(p.charId);
    }
  };
  for (const part of PARTS) visit(part.symbol);
});

test('an unknown part type draws nothing', () => {
  expect(tankShapes({ parts: [{ ...STARTER.parts[0], type: 999999 }] })).toEqual([]);
});

test('a placed box turns and scales with its part', () => {
  const part = { ...STARTER.parts[0], x: 10, y: -5, rotation: 90, scale: 2 };
  const box = placedBounds(part, { x: 0, y: 0, width: 4, height: 1 });
  expect([box.x, box.y, box.width, box.height].map(round)).toEqual([8, -5, 2, 8]);
});

test('the preview scale fits the farthest part and stops growing at 1.5', () => {
  const at = (x: number) => previewScale({ parts: [{ ...STARTER.parts[0], x, radius: 0 }] }, 116);
  expect(at(100)).toBe(0.5);
  expect(at(0)).toBe(1.5);
});

// Compiled with the language alone: any use of the DOM, Node or Bun is a type error here.
test('the shape module and everything it imports compile without the DOM', () => {
  const root = resolve(import.meta.dir, '..');
  const program = ts.createProgram([join(root, 'src/game/render/tank-shapes.ts')], {
    lib: ['lib.es2022.d.ts'],
    types: [],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    resolveJsonModule: true,
    esModuleInterop: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  });
  expect(
    ts
      .getPreEmitDiagnostics(program)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')),
  ).toEqual([]);
  // No package either (no Pixi, React or Next), and of TypeScript's own libraries only the
  // language ones: a `/// <reference lib="dom" />` anywhere would bring the DOM back.
  expect(
    program
      .getSourceFiles()
      .map((f) => f.fileName)
      .filter(
        (f) =>
          f.includes('node_modules') && !/\/typescript\/lib\/lib\.(es|decorators)[^/]*$/.test(f),
      ),
  ).toEqual([]);
}, 30_000);
