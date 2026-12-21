// Real in-game step capture of the arena edge bulge with a big tank (decision 236): a built-in
// tank (default The One Tank) drives with D toward the right wall, one picture every few frames.
//   bun design/photoreal-lab/ingame/capture_edge_bulge_big.ts <base url> <out dir>
// Writes <out dir>/f###.png (the whole 1280x800 window) and <out dir>/trace.json
// ({ frame, x, y, radius, wall, transit }). `edge_bulge_big_sheet.py` makes the step sheet.
// Env: EDGE_TANK (a built-in tank name), EDGE_EVERY (frames per picture, default 6).
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: software GL, one at a time.
// The clock is Playwright's fake clock, 16 ms a frame. SwiftShader only.
import { chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { builtInTanks } from '../../../e2e/helpers/built-in-tanks';

const [base = 'http://localhost:3917', out = 'edge-big-out'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const name = process.env.EDGE_TANK ?? 'The One Tank';
const every = Number(process.env.EDGE_EVERY ?? 6);
const design = [...builtInTanks.avatar_defaults, ...builtInTanks.enemy_tanks].find(
  (t) => t.name === name,
);
if (!design) throw new Error(`no built-in tank called ${name}`);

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
  await page.goto(`${base}/?photoreal=1&depth=0`);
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
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 240000);
  await page.clock.runFor(16);

  const box = (await page.locator('.game-canvas canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  const cdp = await context.newCDPSession(page);
  const trace: unknown[] = [];
  await page.keyboard.down('KeyD');
  let ended = 0;
  for (let frame = 0; frame < 1500 && ended < 40; frame++) {
    await page.clock.runFor(16);
    const info = await withWorld(page, (world) => ({
      x: world.player.x as number,
      y: world.player.y as number,
      radius: world.player.radius as number,
      wall: 423.75 * (world.field.scale ? (world.field.scale as number) : 1),
      transit: !!world.transit,
    }));
    trace.push({ frame, ...info });
    if (frame % every === 0) {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(`${out}/f${String(frame).padStart(4, '0')}.png`, Buffer.from(data, 'base64'));
    }
    if (info.transit) ended++;
  }
  await page.keyboard.up('KeyD');
  writeFileSync(`${out}/trace.json`, JSON.stringify(trace));
  console.log('frames', trace.length, 'last', JSON.stringify(trace.at(-1)));
} finally {
  await browser.close();
}
