import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  LOADING_ICON,
  LOADING_REEF_UPRIGHT,
  LOADING_REEF_WIDE,
} from '../src/components/loading-pictures';

// The loading screen's look (decision 278, step 2b of docs/photoreal-only-spec.md): its pictures
// stay small, are in the service worker's list, and the approved values are in the stylesheet.

const root = join(import.meta.dir, '..');
const file = (address: string) => join(root, 'public', address);
const text = (path: string) => readFileSync(join(root, path), 'utf8');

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

test('the stylesheet holds the approved values of decision 278', () => {
  const css = text('src/app/globals.css');
  // Reef: brightness 0.81, blur 1.25 px (screen pixels).
  expect(css).toMatch(/filter: brightness\(0\.81\) blur\(calc\(1\.25 \* var\(--u\)\)\)/);
  // Overlay, top to bottom.
  expect(css).toMatch(
    /linear-gradient\(\s*180deg,\s*rgb\(4 28 42 \/ 17\.5%\) 0%,\s*rgb\(4 28 42 \/ 27\.5%\) 45%,\s*rgb\(4 24 36 \/ 88%\) 100%\s*\)/,
  );
  // Icon: 62 % of the width, middle at 45 % of the height, at most 40 % of the height.
  expect(css).toMatch(/\.loading-icon \{[^}]*top: 45%;[^}]*min\(62dvw, 40dvh\)/);
});
