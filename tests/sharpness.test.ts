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
  artworkHeldBytes,
  artworkPeakBytes,
  type ArtworkBucketInput,
  canvasSideLimit,
  FALLBACK_MAX_CANVAS_SIDE,
  MAX_CANVAS_SIDE_BOUND,
  MIN_STAGE_RESOLUTION,
  OFFSCREEN_ART_RESOLUTION,
  OFFSCREEN_MAX_RESOLUTION,
  OFFSCREEN_RESOLUTION_STEP,
  offscreenResolution,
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

test('below draw size 1 the resolution is the device pixels per stage pixel, stepped up', () => {
  expect(resolution(0.5, 1)).toBe(0.5);
  expect(resolution(0.75, 1)).toBe(0.75);
  expect(resolution(0.5, 2)).toBe(1);
  expect(resolution(0.75, 2)).toBe(1.5);
  expect(resolution(0.6, 1)).toBe(0.75); // stepped up, never smaller than shown
  expect(resolution(0.4, 2)).toBe(1); // 0.8 steps up to 1
  expect(resolution(0.4, 1)).toBe(0.5);
  // The small named minimum.
  expect(MIN_STAGE_RESOLUTION).toBe(0.25);
  expect(resolution(0.1, 1)).toBe(0.25);
  expect(resolution(0.25, 1)).toBe(0.25);
  // What is not a number is drawn as 1.
  expect(resolution(0, 2)).toBe(1);
  expect(resolution(Number.NaN, 2)).toBe(1);
});

test('a window never gets more canvas pixels than device pixels at a small draw size', () => {
  // 1920x1080 at draw size 0.5, pixel ratio 1: a 3840x2160 view, a 1920x1080 canvas (it was 3840x2160).
  const r = wide(0.5, 1, 3840, 2160, 16384);
  expect(r).toBe(0.5);
  expect(3840 * r).toBe(1920);
  expect(2160 * r).toBe(1080);
  // At pixel ratio 2 it is the screen's own pixels.
  expect(3840 * wide(0.5, 2, 3840, 2160, 16384)).toBe(3840);
});

const wide = (
  cssScale: number,
  devicePixelRatio: number,
  stageWidth: number,
  stageHeight: number,
  maxCanvasSide?: number,
) =>
  stageResolution({
    cssScale,
    devicePixelRatio,
    stageWidth,
    stageHeight,
    efficient: false,
    maxCanvasSide,
  });

test('the canvas backing store stays within the cap, between steps if needed', () => {
  // Without a GPU limit the named fallback counts.
  expect(FALLBACK_MAX_CANVAS_SIDE).toBe(4096);
  expect(canvasSideLimit()).toBe(FALLBACK_MAX_CANVAS_SIDE);
  const cap = FALLBACK_MAX_CANVAS_SIDE / 550;
  expect(resolution(20, 2)).toBe(cap);
  expect(cap).not.toBe(Math.round(cap / 0.25) * 0.25);
  expect(Math.ceil(550 * resolution(20, 2))).toBeLessThanOrEqual(FALLBACK_MAX_CANVAS_SIDE);
  // The longer side counts: a tall stage is capped by its height.
  expect(wide(20, 2, 450, 1000)).toBe(FALLBACK_MAX_CANVAS_SIDE / 1000);
});

test('the cap is the GPU limit, up to a named bound of 8192', () => {
  expect(MAX_CANVAS_SIDE_BOUND).toBe(8192);
  expect(canvasSideLimit(16384)).toBe(8192);
  expect(canvasSideLimit(8192)).toBe(8192);
  expect(canvasSideLimit(2048)).toBe(2048);
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
    expect(canvasSideLimit(bad)).toBe(FALLBACK_MAX_CANVAS_SIDE);
  // A 5K screen (2560x1440 CSS pixels at pixel ratio 2) at draw size 2 shows 1280x720 stage pixels:
  // resolution 4, the full sharpness (it was 3.2 under the old 4096 cap).
  expect(wide(2, 2, 1280, 720, 16384)).toBe(4);
  expect(wide(2, 2, 1280, 720)).toBe(3.2); // the fallback still limits an unknown GPU
  // A GPU that only does 4096 limits it as before.
  expect(wide(2, 2, 1280, 720, 4096)).toBe(3.2);
  // Draw size 3 on a 5K screen: 853.3 stage pixels, wanted 6 (the 4096 cap gave 4.8).
  expect(wide(3, 2, 2560 / 3, 1440 / 3, 16384)).toBe(6);
  expect(wide(3, 2, 2560 / 3, 1440 / 3)).toBe(4096 / (2560 / 3));
});

test('the minimum never passes the cap', () => {
  // Draw size 0.5 on a 3840x2160 window: 7680x4320 stage pixels, 3840x2160 canvas pixels.
  expect(wide(0.5, 1, 7680, 4320, 16384)).toBe(0.5);
  // A GPU of 2048 caps it lower still.
  expect(wide(0.5, 1, 7680, 4320, 2048)).toBe(2048 / 7680);
  expect(wide(0.5, 1, 7680, 4320, 4096)).toBe(0.5);
  // Larger than the bound at its resolution: the bound.
  expect(wide(0.5, 2, 20480, 11520, 16384)).toBe(8192 / 20480);
  expect(Math.ceil(20480 * wide(0.5, 2, 20480, 11520, 16384))).toBeLessThanOrEqual(8192);
});

test('Efficiency Mode is one canvas pixel per stage pixel, never more than the normal result', () => {
  expect(resolution(3, 2, true)).toBe(1);
  expect(resolution(1, 1, true)).toBe(1);
  expect(resolution(0.5, 1, true)).toBe(0.5);
  expect(resolution(0.75, 1, true)).toBe(0.75);
  expect(resolution(0.5, 2, true)).toBe(1);
  expect(resolution(1.5, 1, true)).toBe(1);
  // A cap below 1 holds for Efficiency Mode too.
  expect(wide(2, 2, 8192, 4320, 4096)).toBe(0.5);
  expect(
    stageResolution({
      cssScale: 2,
      devicePixelRatio: 2,
      stageWidth: 8192,
      stageHeight: 4320,
      efficient: true,
      maxCanvasSide: 4096,
    }),
  ).toBe(0.5);
});

test('the stage is always antialiased', () => {
  expect(STAGE_ANTIALIAS).toBe(true);
});

test('the offscreen apps follow the stage rule in steps of 0.5, from 2 to 4', () => {
  const app = (cssScale: number, devicePixelRatio: number, efficient = false, side = 550) =>
    offscreenResolution({
      cssScale,
      devicePixelRatio,
      efficient,
      stageWidth: side,
      stageHeight: side,
    });
  expect(app(1, 1)).toBe(2);
  expect(app(2, 1)).toBe(2);
  expect(app(2, 2)).toBe(4);
  expect(app(1.2, 2)).toBe(2.5);
  expect(app(2, 2, true)).toBe(2);
  // Rounded up, so a canvas is never drawn smaller than shown, and its sides are whole pixels.
  expect(OFFSCREEN_RESOLUTION_STEP).toBe(0.5);
  expect(app(2.2, 1)).toBe(2.5); // the stage's 2.25
  expect(app(1.3, 2)).toBe(3); // the stage's 2.75
  expect(app(1.75, 2)).toBe(3.5); // an exact multiple does not step up
  // The cap: a 4K screen, and a 5K screen at 2x.
  expect(OFFSCREEN_MAX_RESOLUTION).toBe(4);
  expect(app(4.8, 1)).toBe(4);
  expect(app(3.2, 2)).toBe(4);
  expect(app(20, 2)).toBe(4);
});

test('the artwork scale and the offscreen resolution are the constant 2', () => {
  expect(ARTWORK_SCALE).toBe(2);
  expect(OFFSCREEN_ART_RESOLUTION).toBe(2);
});

// The artwork bucket: one pure rule from the canvas resolution, the texture limit and the budget.
// A bucket draws the leaf pictures: here 25 of them, 44 stage pixels square.
const pictures = Array.from({ length: 25 }, () => ({ width: 44, height: 44 }));
const need = (extra: Partial<ArtworkBucketInput> = {}): ArtworkBucketInput => ({
  resolution: 1,
  magnification: 1,
  maxTextureSize: 16384,
  sizes: pictures,
  baseBytes: 3_500_000,
  budget: ARTWORK_MEMORY_BUDGET,
  ...extra,
});
const bucketFor = (resolution: number, extra: Partial<ArtworkBucketInput> = {}) =>
  artworkBucket(need({ resolution, ...extra }));

test('the artwork bucket is the smallest one at least the resolution, never below the base', () => {
  expect(ARTWORK_BUCKETS).toEqual([ARTWORK_SCALE, 4, 8]);
  expect(bucketFor(0.25)).toBe(2); // a resolution below 1 uses the base copy, held anyway
  expect(bucketFor(0.5)).toBe(2);
  expect(bucketFor(1)).toBe(2);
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
  expect(bucketFor(4, { magnification: 0.5 })).toBe(2);
  expect(bucketFor(Number.NaN)).toBe(2);
});

test('no picture may be longer than the GPU texture limit', () => {
  // 44 stage pixels: 8x is 352, 4x is 176, 2x is 88.
  expect(bucketFor(7.4, { maxTextureSize: 352 })).toBe(8);
  expect(bucketFor(7.4, { maxTextureSize: 351 })).toBe(4);
  expect(bucketFor(7.4, { maxTextureSize: 176 })).toBe(4);
  expect(bucketFor(7.4, { maxTextureSize: 175 })).toBe(2);
  expect(bucketFor(7.4, { maxTextureSize: 40 })).toBe(2); // nothing fits: the base
});

test('the budget counts the base, canvases, GPU copies with mipmaps and the peak of a change', () => {
  const input = need();
  const at = (scale: number) => artworkBytes(pictures, scale),
    gpu = (scale: number) => Math.ceil((at(scale) * 4) / 3);
  expect(at(2)).toBe(25 * 88 * 88 * 4);
  // The base's canvases are the base; drawing from it adds only the GPU copies.
  expect(artworkHeldBytes(input, 2)).toBe(input.baseBytes + gpu(2));
  expect(artworkHeldBytes(input, 4)).toBe(input.baseBytes + at(4) + gpu(4));
  expect(artworkHeldBytes(input, 8)).toBe(input.baseBytes + at(8) + gpu(8));
  // A change holds the old bucket beside the new one.
  expect(artworkPeakBytes(input, 2)).toBe(artworkHeldBytes(input, 2));
  expect(artworkPeakBytes(input, 4)).toBe(artworkHeldBytes(input, 4) + gpu(2));
  expect(artworkPeakBytes(input, 8)).toBe(artworkHeldBytes(input, 8) + at(4) + gpu(4));
  for (const [budget, bucket] of [
    [artworkPeakBytes(input, 8), 8],
    [artworkPeakBytes(input, 8) - 1, 4],
    [artworkPeakBytes(input, 4) - 1, 2],
    [0, 2], // the base is held whatever the budget says
  ])
    expect(artworkBucket(need({ resolution: 7.4, budget }))).toBe(bucket);
});

test('a bigger bucket is taken at once, a smaller one only after a margin', () => {
  expect(bucketFor(2.01, { current: 2 })).toBe(4);
  expect(bucketFor(1.99, { current: 4 })).toBe(4); // a drag back across the line: no change
  expect(bucketFor(1.7, { current: 4 })).toBe(4);
  expect(bucketFor(1.5, { current: 4 })).toBe(2);
  expect(bucketFor(3.3, { current: 8 })).toBe(8);
  expect(bucketFor(3.2, { current: 8 })).toBe(4);
  expect(bucketFor(0.5, { current: 4 })).toBe(2);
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
