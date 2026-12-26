import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';

// `tank:render` run as a user runs it: it starts its own browser, so no page of the game is needed.
const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));

async function pixels(file: string) {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, ...info };
}

test('tank:render draws the photoreal picture, not the flat one', async ({}, info) => {
  test.setTimeout(120000);
  const draw = async (name: string, ...more: string[]) => {
    const out = info.outputPath(`${name}.png`);
    // A built-in tank with weapons, on a sheet, without background or panels.
    await run(
      'bun',
      [
        'tools/tank-design/render.ts',
        ...['--ids', 'Maelstrom', '--background', 'none', '--cell', '200', '--out', out],
        ...more,
      ],
      { cwd: root },
    );
    return pixels(out);
  };
  const photoreal = await draw('photoreal');
  const flat = await draw('flat', '--flat');
  expect([photoreal.width, photoreal.height]).toEqual([flat.width, flat.height]);

  // The drawing area of the one cell (the labels are under it).
  let lit = 0,
    film = 0,
    different = 0;
  for (let y = 10; y < 210; y++)
    for (let x = 10; x < 210; x++) {
      const i = (y * photoreal.width + x) * 4;
      const alpha = photoreal.data[i + 3]!;
      if (alpha > 24) lit++;
      if (alpha > 24 && alpha < 230) film++;
      const apart = [0, 1, 2, 3].reduce(
        (sum, c) => sum + Math.abs(photoreal.data[i + c]! - flat.data[i + c]!),
        0,
      );
      if (apart > 100) different++;
    }
  expect(lit).toBeGreaterThan(2000);
  expect(film / lit).toBeGreaterThan(0.2);
  expect(different / lit).toBeGreaterThan(0.5);
});
