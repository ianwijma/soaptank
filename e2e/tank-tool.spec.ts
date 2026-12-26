import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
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

/** A tank whose only gun is asked for from files that do not have it; prints what came of it. */
const MISSING_GUN = `
import { loadTank } from './tools/tank-design/lib/tank-load';
import { openPainter } from './tools/tank-design/photoreal/painter';
const { design } = loadTank({ name: 'No gun', parts: [{ type: 1003 }, { type: 2001, x: 20 }] });
const painter = await openPainter({ photorealRoot: process.env.PHOTOREAL_ROOT, gunTimeoutMs: 1500 });
try {
  const png = await painter.paint({ design, width: 260, height: 260, side: 'player', game: false, time: 0 });
  console.log('picture of ' + png.length + ' bytes');
} catch (error) {
  console.log('error: ' + error.message);
} finally {
  await painter.close();
}`;

test('tank:render draws the photoreal picture, not the flat one', async ({}, info) => {
  test.setTimeout(120000);
  const draw = async (name: string, ...args: string[]) => {
    const out = info.outputPath(`${name}.png`);
    await run('bun', ['tools/tank-design/render.ts', ...args, '--out', out], { cwd: root });
    return pixels(out);
  };
  // A built-in tank with weapons, on a sheet, without background or panels.
  const sheet = ['--ids', 'Maelstrom', '--background', 'none', '--cell', '200'];
  const photoreal = await draw('photoreal', ...sheet);
  const enemy = await draw('enemy', ...sheet, '--side', 'enemy');
  const flat = await draw('flat', ...sheet, '--flat');
  expect([photoreal.width, photoreal.height]).toEqual([flat.width, flat.height]);

  // The drawing area of the one cell (the labels are under it).
  let lit = 0,
    film = 0,
    different = 0;
  // Film pixels that are more red than blue: the player's film is blue, the enemy's pink.
  const pink = { player: 0, enemy: 0 };
  for (let y = 10; y < 210; y++)
    for (let x = 10; x < 210; x++) {
      const i = (y * photoreal.width + x) * 4;
      const alpha = photoreal.data[i + 3]!;
      if (alpha > 24) lit++;
      if (alpha > 24 && alpha < 230) {
        film++;
        if (photoreal.data[i]! > photoreal.data[i + 2]!) pink.player++;
        if (enemy.data[i]! > enemy.data[i + 2]!) pink.enemy++;
      }
      const apart = [0, 1, 2, 3].reduce(
        (sum, c) => sum + Math.abs(photoreal.data[i + c]! - flat.data[i + c]!),
        0,
      );
      if (apart > 100) different++;
    }
  expect(lit).toBeGreaterThan(2000);
  expect(film / lit).toBeGreaterThan(0.2);
  expect(different / lit).toBeGreaterThan(0.5);
  expect(pink.player / film).toBeLessThan(0.1);
  expect(pink.enemy / film).toBeGreaterThan(0.5);

  // One tank on the game's sand: opaque, sandy (more red than blue) in every corner, and with the
  // tank's blue film on it.
  const game = await draw('game', 'Maelstrom', '--background', 'game', '--no-label');
  const at = (x: number, y: number) => {
    const i = (y * game.width + x) * 4;
    return { r: game.data[i]!, b: game.data[i + 2]!, a: game.data[i + 3]! };
  };
  const last = game.width - 1;
  for (const [x, y] of [
    [0, 0],
    [last, 0],
    [0, last],
    [last, last],
  ] as const) {
    const corner = at(x, y);
    expect(corner.a).toBe(255);
    expect(corner.r).toBeGreaterThan(corner.b + 10);
  }
  let blue = 0;
  for (let y = 0; y <= last; y++)
    for (let x = 0; x <= last; x++) if (at(x, y).b > at(x, y).r + 10) blue++;
  expect(blue).toBeGreaterThan(2000);

  // A card shows every gun whole (decision 309): Trident's long barrels in front and its gun that
  // points backward end inside the edge, where only a soft shadow may be.
  const card = await draw('card', 'Trident', '--background', 'none', '--size', '390');
  // `rear`: where the gun at the back ends, halfway up the left side. Without that gun about 30
  // pixels there are solid, with it 240.
  const steel = { edge: 0, rear: 0, all: 0 };
  for (let y = 0; y < card.height; y++)
    for (let x = 0; x < card.width; x++) {
      if (card.data[(y * card.width + x) * 4 + 3]! < 245) continue;
      steel.all++;
      if (x === 0 || y === 0 || x === card.width - 1 || y === card.height - 1) steel.edge++;
      if (x < 30 && Math.abs(y - card.height / 2) <= 12) steel.rear++;
    }
  expect(steel.all).toBeGreaterThan(2000);
  expect(steel.rear).toBeGreaterThan(120);
  expect(steel.edge).toBe(0);

  // A gun that cannot be had: an error that names it, never a picture without it.
  const files = info.outputPath('photoreal-files');
  cpSync(`${root}/public/photoreal`, files, { recursive: true });
  rmSync(`${files}/guns/2001.glb`);
  const { stdout } = await run('bun', ['-e', MISSING_GUN], {
    cwd: root,
    env: { ...process.env, PHOTOREAL_ROOT: files },
  });
  rmSync(files, { recursive: true });
  expect(stdout).toMatch(/^error: .*\(weapon types 2001\)/);
});
