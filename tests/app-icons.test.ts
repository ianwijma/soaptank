import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import manifest from '../src/app/manifest';

const app = join(import.meta.dir, '../src/app');
const worker = readFileSync(join(app, 'sw.js/route.ts'), 'utf8');

async function expectOpaqueSquare(path: string, side: number) {
  const image = sharp(path);
  const { width, height } = await image.metadata();
  expect([width, height]).toEqual([side, side]);
  expect((await image.stats()).isOpaque).toBe(true);
}

test('every manifest icon is an existing, opaque PNG of the stated size, and is precached', async () => {
  const icons = manifest().icons!;
  expect(icons.length).toBeGreaterThan(0);
  for (const icon of icons) {
    const file = join(app, icon.src.replace(/^\//, ''));
    expect(existsSync(file)).toBe(true);
    await expectOpaqueSquare(file, Number(icon.sizes!.split('x')[0]));
    expect(worker).toContain(`'${icon.src}'`);
  }
});

test('the iPhone icon is 180x180 and opaque, and both page icons are precached', async () => {
  await expectOpaqueSquare(join(app, 'apple-icon.png'), 180);
  expect(worker).toContain(`'/apple-icon.png'`);
  expect(worker).toContain(`'/favicon.ico'`);
});

test('the maskable icon has opaque corners', async () => {
  const { data, info } = await sharp(join(app, 'icons/soaptank-maskable-512.png'))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (const [x, y] of [
    [0, 0],
    [info.width - 1, 0],
    [0, info.height - 1],
    [info.width - 1, info.height - 1],
  ] as const)
    expect(data[(y * info.width + x) * 4 + 3]).toBe(255);
});

test('favicon.ico holds PNG entries of 16, 32 and 48 pixels', () => {
  const ico = readFileSync(join(app, 'favicon.ico'));
  expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
  const count = ico.readUInt16LE(4);
  const sizes: number[] = [];
  for (let i = 0; i < count; i++) {
    const entry = 6 + 16 * i;
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const png = ico.subarray(offset, offset + length);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(ico[entry] as number);
    sizes.push(ico[entry] as number);
  }
  expect(sizes).toEqual([16, 32, 48]);
});
