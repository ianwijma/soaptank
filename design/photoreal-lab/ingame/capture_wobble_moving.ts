// Evidence for decision 245 (photoreal wobble while moving): a large multi-bubble built-in tank
// drives a fixed keyboard script in photoreal mode and a crop round it is taken after every frame.
//   bun design/photoreal-lab/ingame/capture_wobble_moving.ts <base url> <out dir> <label>
// Writes <out dir>/<label>/f###.png and trace.json ({ frame, x, y, vx, vy, rotation, radius }).
// Env: WOBBLE_TANK (a built-in tank name, default Destroyer; "The One Tank" did not move in this script), WOBBLE_DEPTH (default 0).
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: software GL, one at a time.
// Desktop 1280x800. The clock is Playwright's fake clock, 16 ms a frame, so a run is repeatable.
// Script (frames): idle 10, D 50, stop 40, W 40 (turn), A 50 (reverse), stop 40, S+D 30 = 260.
import { chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { builtInTanks } from '../../../e2e/helpers/built-in-tanks';

const [base = 'http://localhost:3917', outDir = 'wobble-out', label = 'before'] = process.argv.slice(2);
const out = `${outDir}/${label}`;
mkdirSync(out, { recursive: true });

const name = process.env.WOBBLE_TANK ?? 'Destroyer';
const design = [...builtInTanks.avatar_defaults, ...builtInTanks.enemy_tanks].find(
  (t) => t.name === name,
);
if (!design) throw new Error(`no built-in tank called ${name}`);

/** [frames, keys held] in order. */
const script: [number, string[]][] = [
  [10, []],
  [50, ['KeyD']],
  [40, []],
  [40, ['KeyW']],
  [50, ['KeyA']],
  [40, []],
  [30, ['KeyS', 'KeyD']],
];

/** Runs `fn` with the world, found through React's fibre like the e2e tests do. */
const withWorld = <A, R>(page: Page, fn: (world: any, arg: A) => R, arg?: A) => // eslint-disable-line @typescript-eslint/no-explicit-any
  page.evaluate(
    ({ source, arg }) => {
      type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
      const host = document.querySelector('.game-canvas');
      const key = host && Object.keys(host).find((n) => n.startsWith('__reactFiber$'));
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

const shell =
  process.env.CHROME_PATH ??
  '/home/ian/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({
  executablePath: existsSync(shell) ? shell : undefined,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install();
  await page.goto(`${base}/?photoreal=1&depth=${process.env.WOBBLE_DEPTH ?? 0}`);
  await page.getByRole('button', { name: 'Play' }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.waitFor({ timeout: 120000 });
  for (let i = 0; i < 120 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
  await play.click();
  await page.locator('.game-canvas canvas').waitFor({ timeout: 120000 });
  await page.addStyleTag({ content: '[data-photoreal-readout]{display:none !important}' });
  await page.waitForTimeout(10000);
  await withWorld(
    page,
    (world, d) => {
      world.invulnerable = true;
      world.rebuildPlayer(d);
    },
    design,
  );
  await page.waitForTimeout(3000);
  const close = page.getByRole('button', { name: 'Close secondary weapon help' });
  await close.click({ timeout: 20000 }).catch(() => console.log('no secondary note'));
  await page.waitForTimeout(5000);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 120000);
  await page.clock.runFor(16);

  const box = (await page.locator('.game-canvas canvas').boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // Mouse still, over the canvas, no fire.
  await page.mouse.move(centre.x, centre.y - 200);
  const radius = await withWorld(page, (world) => world.player.radius as number);
  // The crop must hold the whole tank (plus its wobble): at least 320, else 2.6 x the radius.
  const size = Math.max(320, Math.ceil((radius * 2.6) / 16) * 16);
  console.log('tank', name, 'radius', radius, 'crop', size);
  const cdp = await context.newCDPSession(page);
  const trace: unknown[] = [];
  let held = new Set<string>();
  let frame = 0;
  for (const [count, keys] of script) {
    const want = new Set(keys);
    for (const key of held) if (!want.has(key)) await page.keyboard.up(key);
    for (const key of want) if (!held.has(key)) await page.keyboard.down(key);
    held = want;
    for (let i = 0; i < count; i++, frame++) {
      await page.clock.runFor(16);
      const info = await withWorld(page, (world) => {
        const p = world.player;
        return { x: p.x, y: p.y, rotation: p.rotation, radius: p.radius };
      });
      // The player has no velocity field: it is the step since the last frame, per frame.
      const last = trace.at(-1) as { x: number; y: number } | undefined;
      trace.push({
        frame,
        x: info.x,
        y: info.y,
        vx: last ? info.x - last.x : 0,
        vy: last ? info.y - last.y : 0,
        rotation: info.rotation,
        radius: info.radius,
      });
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: centre.x - size / 2, y: centre.y - size / 2, width: size, height: size, scale: 1 },
      });
      writeFileSync(`${out}/f${String(frame).padStart(3, '0')}.png`, Buffer.from(data, 'base64'));
    }
  }
  for (const key of held) await page.keyboard.up(key);
  writeFileSync(`${out}/trace.json`, JSON.stringify(trace));
  console.log('frames', frame);
} finally {
  await browser.close();
}
