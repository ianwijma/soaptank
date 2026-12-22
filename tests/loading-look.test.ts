import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  LOADING_ICON,
  LOADING_LOOK,
  LOADING_REEF_UPRIGHT,
  LOADING_REEF_WIDE,
} from '../src/components/loading-pictures';
import { STARTUP_IMAGES } from '../src/app/startup-images';

// The loading screen's look (decisions 278 and 289, step 2b of docs/photoreal-only-spec.md): its
// pictures stay small, are in the service worker's list, and the values are in the stylesheet.

const root = join(import.meta.dir, '..');
const file = (address: string) => join(root, 'public', address);
const text = (path: string) => readFileSync(join(root, path), 'utf8');
const percent = (value: number) => String(Number((value * 100).toFixed(1)));

test('the icon is a transparent 768 px picture of at most 100 KB', async () => {
  const path = file(LOADING_ICON);
  expect(readFileSync(path).length).toBeLessThanOrEqual(100 * 1024);
  const { data, info } = await sharp(path)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([768, 768]);
  // No square behind the art: the four corners are clear.
  for (const [x, y] of [
    [0, 0],
    [767, 0],
    [0, 767],
    [767, 767],
  ] as const)
    expect(data[(y * 768 + x) * 4 + 3]).toBe(0);
});

test('the sharp reefs are at most 150 KB each, one tall and one wide', async () => {
  for (const [address, wide] of [
    [LOADING_REEF_UPRIGHT, false],
    [LOADING_REEF_WIDE, true],
  ] as const) {
    expect(readFileSync(file(address)).length).toBeLessThanOrEqual(150 * 1024);
    const { width, height } = await sharp(file(address)).metadata();
    expect(width! > height!).toBe(wide);
  }
});

test('the small reefs are in the stylesheet, about 40 px wide and at most 3 KB each', async () => {
  const css = text('src/app/loading-reef.css');
  for (const name of ['upright', 'wide']) {
    const match = css.match(
      new RegExp(`--loading-reef-small-${name}: url\\('data:image/webp;base64,([^']+)'\\)`),
    );
    expect(match).not.toBeNull();
    const bytes = Buffer.from(match![1]!, 'base64');
    expect(bytes.length).toBeLessThanOrEqual(3 * 1024);
    expect((await sharp(bytes).metadata()).width).toBe(40);
  }
});

test('the worker keeps the icon and both reefs for offline starts', () => {
  const worker = text('src/app/sw.js/route.ts');
  for (const address of [LOADING_ICON, LOADING_REEF_UPRIGHT, LOADING_REEF_WIDE])
    expect(worker).toContain(`'${address}'`);
});

test('the stylesheet holds the values of decisions 278 and 289', () => {
  const css = text('src/app/globals.css');
  const { brightness, saturate, blur, overlay } = LOADING_LOOK;
  // Reef: as bright as the starting area (289), blur 1.25 px (screen pixels).
  expect(css).toContain(
    `filter: brightness(${brightness}) saturate(${saturate}) blur(calc(${blur} * var(--u)))`,
  );
  // Overlay: only the strip at the bottom is dark, from the top clear down to `from`.
  const colour = overlay.colour.join(' ');
  const gradient = (stops: { from: number; to: number }) =>
    new RegExp(
      `\\.loading-overlay \\{[^}]*linear-gradient\\(\\s*180deg,\\s*rgb\\(${colour} / 0%\\) 0%,\\s*` +
        `rgb\\(${colour} / 0%\\) ${percent(stops.from)}%,\\s*` +
        `rgb\\(${colour} / ${percent(overlay.alpha)}%\\) ${percent(stops.to)}%,\\s*` +
        `rgb\\(${colour} / ${percent(overlay.alpha)}%\\) 100%\\s*\\)`,
    );
  const [tall, short] = css.split('@media (max-height: 520px) {\n  ');
  expect(tall).toMatch(gradient(overlay.tall));
  // An upright window at most 780 px high has its own strip, and the launch pictures of those
  // phones (667 and 736 px high) draw it.
  expect(tall).toContain('@media (max-height: 780px) and (orientation: portrait) {');
  expect(tall.slice(tall.indexOf('max-height: 780px'))).toMatch(gradient(overlay.low));
  expect(short).toMatch(gradient(overlay.short));
  // Icon: 62 % of the width, middle at 45 % of the height, at most 40 % of the height.
  expect(css).toMatch(/\.loading-icon \{[^}]*top: 45%;[^}]*min\(62dvw, 40dvh\)/);
});

test('the launch pictures have new addresses, and the old ones still answer', () => {
  for (const image of STARTUP_IMAGES) {
    // v0.6.0's address (cached "immutable" for a year on devices) is kept as `legacyFile`.
    expect(image.legacyFile).toBe(`${image.width}x${image.height}.png`);
    expect(image.file).toBe(`${image.width}x${image.height}-2.png`);
    expect(image.file).not.toBe(image.legacyFile);
  }
  // Both addresses are built, and the old one is not cached for a year.
  const route = text('src/app/startup/[file]/route.ts');
  expect(route).toContain('{ file: legacyFile }');
  expect(route).toContain("'public, no-transform, max-age=3600'");
});

test('the launch pictures draw the look of the stylesheet', () => {
  const route = text('src/app/startup/[file]/route.ts');
  expect(route).toContain('LOADING_LOOK');
  // The icon: the same 62 % and 45 %, and the short window's 36 % and 36 %.
  expect(route).toContain('{ width: 0.62, height: 0.4, centreY: 0.45 }');
  expect(route).toContain('{ height: 0.36, centreY: 0.36 }');
  // The overlay picks its strip by the same heights as the stylesheet: 520, then 780 upright.
  expect(route).toContain('screenHeight <= 520');
  expect(route).toContain('screenHeight <= 780');
  expect(route).toContain('OVERLAY.low');
});

// The game's starting area, measured on the real photoreal game right after a new run starts (a
// 390x844 phone, software GL, decision 289): the mean luminance (0.2126 R + 0.7152 G + 0.0722 B of
// the picture's own values) of the reef's part of the screen, minus the HUD and the help words.
const GAME_START_LUMINANCE = 140.7;

test('the reef is as bright as the starting area of the game (289)', async () => {
  const width = 390,
    height = 844;
  const { data } = await sharp(file(LOADING_REEF_UPRIGHT))
    .resize(width, height, { fit: 'cover' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { brightness, saturate, overlay } = LOADING_LOOK;
  const matrix = [
    [0.213 + 0.787 * saturate, 0.715 - 0.715 * saturate, 0.072 - 0.072 * saturate],
    [0.213 - 0.213 * saturate, 0.715 + 0.285 * saturate, 0.072 - 0.072 * saturate],
    [0.213 - 0.213 * saturate, 0.715 - 0.715 * saturate, 0.072 + 0.928 * saturate],
  ];
  let sum = 0,
    count = 0;
  // From 110 to 650 px down, the icon (a circle about 135 px round the middle at 45 %) left out.
  for (let y = 110; y < 650; y++)
    for (let x = 0; x < width; x++) {
      if (Math.hypot(x - width / 2, y - 0.45 * height) < 135) continue;
      const i = (y * width + x) * 3;
      const share =
        overlay.alpha *
        Math.min(
          1,
          Math.max(0, (y / height - overlay.tall.from) / (overlay.tall.to - overlay.tall.from)),
        );
      const [r, g, b] = matrix.map(
        (row, c) =>
          Math.min(
            255,
            brightness * (row[0]! * data[i]! + row[1]! * data[i + 1]! + row[2]! * data[i + 2]!),
          ) *
            (1 - share) +
          overlay.colour[c]! * share,
      );
      sum += 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      count++;
    }
  expect(Math.abs(sum / count - GAME_START_LUMINANCE)).toBeLessThan(6);
});
