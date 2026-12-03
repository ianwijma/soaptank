import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import {
  ARTWORK_BUCKETS,
  ARTWORK_MEMORY_BUDGET,
  ARTWORK_RELEASE_MARGIN,
  ARTWORK_SCALE,
  artworkBucket,
  artworkBytes,
  artworkTotalBytes,
  fieldDiscScale,
  type ArtworkBucketInput,
  MAX_CANVAS_SIDE,
  OFFSCREEN_ART_RESOLUTION,
  STAGE_ANTIALIAS,
  stageResolution,
} from '../src/game/render/sharpness';

const resolution = (cssScale: number, devicePixelRatio: number, efficient = false) =>
  stageResolution({ cssScale, devicePixelRatio, stageWidth: 550, stageHeight: 450, efficient });

test('the stage resolution is the pixels shown, stepped up to a multiple of 0.25', () => {
  expect(resolution(1, 1)).toBe(1);
  expect(resolution(1, 2)).toBe(2);
  expect(resolution(1.5, 2)).toBe(3); // an exact multiple does not step up again
  expect(resolution(1.2, 1)).toBe(1.25);
  expect(resolution(1.26, 1)).toBe(1.5);
  expect(resolution(1.01, 1)).toBe(1.25);
  expect(resolution(1.3, 1.5)).toBe(2); // 1.95
  expect(resolution(2.2, 1.25)).toBe(2.75); // 2.75 exactly
});

test('the stage resolution never goes below 1', () => {
  expect(resolution(0.5, 1)).toBe(1);
  expect(resolution(0.4, 2)).toBe(1);
  expect(resolution(0, 2)).toBe(1);
  expect(resolution(Number.NaN, 2)).toBe(1);
});

test('the canvas backing store stays within the cap, between steps if needed', () => {
  expect(MAX_CANVAS_SIDE).toBe(4096);
  const cap = MAX_CANVAS_SIDE / 550;
  expect(resolution(20, 2)).toBe(cap);
  expect(cap).not.toBe(Math.round(cap / 0.25) * 0.25);
  expect(Math.ceil(550 * resolution(20, 2))).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
  // The longer side counts: a tall stage is capped by its height.
  expect(
    stageResolution({
      cssScale: 20,
      devicePixelRatio: 2,
      stageWidth: 450,
      stageHeight: 1000,
      efficient: false,
    }),
  ).toBe(MAX_CANVAS_SIDE / 1000);
});

test('Efficiency Mode draws one canvas pixel per stage pixel', () => {
  expect(resolution(3, 2, true)).toBe(1);
  expect(resolution(1, 1, true)).toBe(1);
});

test('the stage is always antialiased', () => {
  expect(STAGE_ANTIALIAS).toBe(true);
});

test('the artwork scale and the offscreen resolution are the constant 2', () => {
  expect(ARTWORK_SCALE).toBe(2);
  expect(OFFSCREEN_ART_RESOLUTION).toBe(2);
});

// The artwork bucket: one pure rule from the canvas resolution, the texture limit and the budget.
// The real pack: 118 pictures, about 44 stage pixels on average (the biggest 88).
const pictures = Array.from({ length: 118 }, () => ({ width: 44, height: 44 }));
const bucketFor = (resolution: number, extra: Partial<ArtworkBucketInput> = {}) =>
  artworkBucket({
    resolution,
    magnification: 1,
    maxTextureSize: 16384,
    sizes: pictures,
    discSide: 860,
    budget: ARTWORK_MEMORY_BUDGET,
    ...extra,
  });

test('the artwork bucket is the smallest one at least the resolution', () => {
  expect(ARTWORK_BUCKETS).toEqual([1, 2, 4, 8]);
  expect(bucketFor(1)).toBe(1);
  expect(bucketFor(1.25)).toBe(2);
  expect(bucketFor(2)).toBe(2);
  expect(bucketFor(2.25)).toBe(4);
  expect(bucketFor(3.5)).toBe(4);
  expect(bucketFor(4)).toBe(4);
  expect(bucketFor(7.4)).toBe(8);
  expect(bucketFor(40)).toBe(8); // never above the largest
});

test('the view zoom counts as magnification', () => {
  expect(bucketFor(2, { magnification: 1.5 })).toBe(4);
  expect(bucketFor(2, { magnification: 0.5 })).toBe(1);
  expect(bucketFor(Number.NaN)).toBe(1);
});

test('no picture may be longer than the GPU texture limit', () => {
  // 44 stage pixels: 8x is 352, 4x is 176, 2x is 88.
  expect(bucketFor(7.4, { maxTextureSize: 352 })).toBe(8);
  expect(bucketFor(7.4, { maxTextureSize: 351 })).toBe(4);
  expect(bucketFor(7.4, { maxTextureSize: 176 })).toBe(4);
  expect(bucketFor(7.4, { maxTextureSize: 175 })).toBe(2);
  expect(bucketFor(7.4, { maxTextureSize: 40 })).toBe(1); // nothing fits: the smallest
  expect(bucketFor(1, { maxTextureSize: 40 })).toBe(1);
});

test('the memory budget forces a lower bucket, counting the base and the field disc', () => {
  const input = (budget: number): ArtworkBucketInput => ({
    resolution: 7.4,
    magnification: 1,
    maxTextureSize: 16384,
    sizes: pictures,
    discSide: 860,
    budget,
  });
  const total = (bucket: number) => artworkTotalBytes(input(0), bucket);
  expect(total(2)).toBeLessThan(total(4));
  expect(total(4)).toBeLessThan(total(8));
  expect(artworkBucket(input(total(8)))).toBe(8);
  expect(artworkBucket(input(total(8) - 1))).toBe(4);
  expect(artworkBucket(input(total(4) - 1))).toBe(2);
  expect(artworkBucket(input(total(2) - 1))).toBe(1);
  // The default budget holds every bucket for this artwork; the disc is most of it at 8.
  expect(total(8)).toBeLessThan(ARTWORK_MEMORY_BUDGET);
  // The base is the 2x artwork: bucket 2 adds nothing to it.
  expect(artworkBytes(pictures, ARTWORK_SCALE)).toBe(118 * 88 * 88 * 4);
});

test('the field disc is the bucket, unless the texture limit is lower', () => {
  expect(fieldDiscScale(8, 860, 16384)).toBe(8);
  expect(fieldDiscScale(8, 860, 4096)).toBe(4.75);
  expect(fieldDiscScale(2, 860, 4096)).toBe(2);
  expect(fieldDiscScale(4, 860, 100)).toBe(1);
});

test('a bigger bucket is taken at once, a smaller one only after a margin', () => {
  expect(bucketFor(2.01, { current: 2 })).toBe(4);
  expect(bucketFor(1.99, { current: 4 })).toBe(4); // a drag back across the line: no change
  expect(bucketFor(1.7, { current: 4 })).toBe(4);
  expect(bucketFor(1.5, { current: 4 })).toBe(2);
  expect(bucketFor(0.5, { current: 4 })).toBe(1);
  expect(bucketFor(1, { current: 2 })).toBe(2); // 1 > 0.8: stays
  expect(bucketFor(0.8, { current: 2 })).toBe(1);
  // A held bucket that no longer fits gives way at once.
  expect(bucketFor(1.7, { current: 4, maxTextureSize: 150 })).toBe(2);
  expect(ARTWORK_RELEASE_MARGIN).toBeLessThan(1);
});

// Sharpness is decided in src/game/render/sharpness.ts. The rendering layer and the components must
// not write their own numbers: a `resolution:` that is a number or a choice between numbers, any use
// of devicePixelRatio, or a hard-wired `scale(2, 2)` / `setTransform(2, ...)` for artwork.
type Rule = 'resolution' | 'devicePixelRatio' | 'artwork-transform';
interface Allowed {
  file: string;
  rule: Rule;
  reason: string;
}
const allowed: Allowed[] = [
  {
    file: 'src/game/assets/raster.ts',
    rule: 'resolution',
    reason: 'emptyRaster is a 1x placeholder, not a sharpness choice',
  },
  {
    file: 'src/components/stage-pointer.ts',
    rule: 'devicePixelRatio',
    reason: 'maps pointer positions to device pixels',
  },
  {
    file: 'src/components/tank-creator.tsx',
    rule: 'artwork-transform',
    reason: 'the editor screen hard-wires 2 until workstream E',
  },
  {
    file: 'src/components/tank-viewer-art.tsx',
    rule: 'artwork-transform',
    reason: 'the viewer screen hard-wires 2 until workstream E',
  },
];

const root = resolve(import.meta.dir, '..');
const directories = [
  join('src', 'game', 'render'),
  join('src', 'game', 'assets'),
  join('src', 'components'),
];

function files(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const isNumber = (node: ts.Node) =>
  ts.isNumericLiteral(node) ||
  (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand));
function numeric(node: ts.Expression): boolean {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  if (isNumber(node)) return true;
  return ts.isConditionalExpression(node) && (numeric(node.whenTrue) || numeric(node.whenFalse));
}

function check(file: string, source: string): { rule: Rule; where: string }[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: { rule: Rule; where: string }[] = [];
  const report = (node: ts.Node, rule: Rule) =>
    found.push({
      rule,
      where: `${file}:${sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1}`,
    });
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === 'resolution' &&
      numeric(node.initializer)
    )
      report(node, 'resolution');
    // `const resolution = 2`
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'resolution' &&
      node.initializer &&
      numeric(node.initializer)
    )
      report(node, 'resolution');
    // `renderer.resize(width, height, 2)`
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'resize' &&
      node.arguments[2] &&
      numeric(node.arguments[2])
    )
      report(node, 'resolution');
    if (ts.isIdentifier(node) && node.text === 'devicePixelRatio') report(node, 'devicePixelRatio');
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text,
        first = node.arguments[0];
      if (
        (name === 'scale' || name === 'setTransform') &&
        first &&
        ts.isNumericLiteral(first) &&
        first.text === '2'
      )
        report(node, 'artwork-transform');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

test('sharpness numbers are decided in sharpness.ts, except the listed files', () => {
  const problems: string[] = [];
  const used = new Set<number>();
  for (const dir of directories)
    for (const file of files(dir)) {
      const path = relative(root, join(root, file)).split('\\').join('/');
      if (path === 'src/game/render/sharpness.ts') continue; // the one place that decides
      for (const { rule, where } of check(path, readFileSync(join(root, file), 'utf8'))) {
        const index = allowed.findIndex((entry) => entry.file === path && entry.rule === rule);
        if (index < 0) problems.push(`${where} writes its own ${rule}`);
        else used.add(index);
      }
    }
  allowed.forEach((entry, index) => {
    if (!used.has(index))
      problems.push(`allow-list entry matches nothing: ${entry.file} (${entry.rule})`);
  });
  expect(problems).toEqual([]);
});

test('the guard flags what it should', () => {
  const rules = (source: string) => check('x.ts', source).map((entry) => entry.rule);
  expect(rules('const a = { resolution: 2 };')).toEqual(['resolution']);
  expect(rules("const a = { resolution: q === 'high' ? 2 : 1 };")).toEqual(['resolution']);
  expect(rules('const a = { resolution: s.resolution };')).toEqual([]);
  expect(rules('const resolution = 2;')).toEqual(['resolution']);
  expect(rules('const resolution = ARTWORK_SCALE;')).toEqual([]);
  expect(rules("renderer.resize(w, h, quality === 'high' ? 2 : 1);")).toEqual(['resolution']);
  expect(rules('renderer.resize(w, h, sharpness.resolution);')).toEqual([]);
  expect(rules('renderer.resize(w, h);')).toEqual([]);
  expect(rules('const r = window.devicePixelRatio;')).toEqual(['devicePixelRatio']);
  expect(rules('ctx.scale(2, 2); ctx.setTransform(2, 0, 0, 2, 0, 0);')).toEqual([
    'artwork-transform',
    'artwork-transform',
  ]);
  expect(rules('ctx.scale(s, s);')).toEqual([]);
});
