// Real in-game check of decisions 240 and 242 (the piñata: Chunky pony shape, green glowing film).
// A piñata is put on the field next to two pink enemies near the player, on an upright phone, and
// a picture is taken at shallow (depth 0) and deep (depth 60) water.
//   bun design/photoreal-lab/ingame/capture_pinata.ts <base url> <out dir>
// Env PINATA_NEW=1: the New look (no photoreal) instead of the photoreal one (files `new-...`).
// Env PINATA_DEPTHS=0,60: which depths to take (default both).
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: software GL, one at a time.
// Phone 390x844 at pixel ratio 2. The clock is Playwright's fake clock, so a run is repeatable.
// The piñata design is read from the working tree (src/game/data/catalog.ts), so the same script
// shows the body of the day: run it before and after a change.
import { chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { PINATA } from '../../../src/game/data/catalog';
import { builtInTanks } from '../../../e2e/helpers/built-in-tanks';

const [base = 'http://127.0.0.1:3917', out = 'pinata-out'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const newLook = process.env.PINATA_NEW === '1';
const prefix = newLook ? 'new' : 'photoreal';
const pinata = JSON.parse(JSON.stringify(PINATA));
const enemy =
  builtInTanks.enemy_tanks.find((t) => t.id === 'E10000027') ?? builtInTanks.enemy_tanks[0];
console.log('pinata parts', PINATA.parts.length);

/** Runs `fn` with the world, found through React's fibre like the e2e tests do. */
const withWorld = <A, R>(page: Page, fn: (world: any, arg: A) => R, arg?: A) =>
  // eslint-disable-line @typescript-eslint/no-explicit-any
  page.evaluate(
    ({ source, arg }) => {
      type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
      const host = document.querySelector('.game-canvas');
      const key = host && Object.keys(host).find((name) => name.startsWith('__reactFiber$'));
      let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
      for (; fiber; fiber = fiber.return) {
        const world = fiber.memoizedProps?.world as Record<string, unknown> | undefined;
        if (world && 'mode' in world)
          return new Function('world', 'arg', `return (${source})(world, arg)`)(world, arg);
      }
      throw new Error('no run on screen');
    },
    { source: fn.toString(), arg },
  ) as Promise<R>;

const browser = await chromium.launch({
  executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const depth of (process.env.PINATA_DEPTHS ?? '0,60').split(',').map(Number)) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    });
    try {
      const page = await context.newPage();
      page.on('pageerror', (e) => console.log('pageerror', e.message));
      await page.clock.install();
      await page.goto(`${base}/${newLook ? '?' : '?photoreal=1&'}depth=${depth}`);
      await page.getByRole('button', { name: 'Play' }).click();
      const play = page.getByRole('button', { name: 'Play', exact: true });
      // The New look may go straight into the run; else a second Play (the photoreal loading screen).
      const canvas = page.locator('.game-canvas canvas');
      await canvas.waitFor({ timeout: newLook ? 20000 : 1 }).catch(async () => {
        await play.waitFor({ timeout: 120000 });
        for (let i = 0; i < 120 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
        await play.click();
      });
      await page.locator('.game-canvas canvas').waitFor({ timeout: 300000 });
      await page.addStyleTag({ content: '[data-photoreal-readout]{display:none !important}' });
      await page.waitForTimeout(16000);
      // The depth jump of a deep run is a journey: wait until the run is playing again.
      for (let i = 0; i < 90; i++) {
        if ((await withWorld(page, (world) => world.mode)) === 'playing') break;
        await page.waitForTimeout(2000);
      }
      await page.waitForTimeout(3000);
      const placed = await withWorld(
        page,
        (world, arg) => {
          world.invulnerable = true;
          const p = world.player;
          const at = (dx: number, dy: number) => ({ x: p.x + dx, y: p.y + dy });
          const bonus = world.spawnEnemy(arg.pinata, at(0, -75));
          bonus.pinata = true;
          bonus.rotation = 0;
          const design = {
            ...arg.enemy,
            parts: arg.enemy.parts.filter((x: { type: number }) => x.type < 2000),
          };
          world.spawnEnemy(design, at(-85, -20));
          world.spawnEnemy(design, at(80, -125));
          return {
            player: [Math.round(p.x), Math.round(p.y)],
            mode: world.mode,
            bubbles: bonus.parts?.length,
          };
        },
        { pinata, enemy },
      );
      console.log('depth', depth, JSON.stringify(placed));
      // Time stands still from here: the tanks stay where they were put.
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60000);
      for (let f = 0; f < 2; f++) {
        await page.clock.runFor(f === 0 ? 16 : 480);
        await page.waitForTimeout(1500);
        const path = `${out}/${prefix}-d${depth}-${f}.png`;
        await page.screenshot({ path, timeout: 240000 });
        console.log('wrote', path);
      }
    } finally {
      await context.close();
    }
  }
  writeFileSync(`${out}/${prefix}.json`, JSON.stringify({ parts: PINATA.parts.length }));
} finally {
  await browser.close();
}
