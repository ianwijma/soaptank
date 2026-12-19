// Real in-game check of decision 232 (the shield bubble reacts where a shot hits it) and of the
// shield jump of decision 235: a built-in tank with a shield gun (3010) holds fire so its shield is
// up, enemies shoot at it, and a crop round the tank is taken after every frame in which an enemy
// shot is near the shield. A log of those frames says in which one the shot was stopped.
//   bun design/photoreal-lab/ingame/capture_shield_hit.ts <base url> <out dir> <label> [frames]
// Env: SHIELD_TANK (a built-in tank name, default Tripod), SHIELD_DEPTH (default 0),
// SHIELD_MODE=idle: no enemy, no fire; 12 crops one frame apart plus the radius the rules give.
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: software GL, one at a time.
// Desktop 1280x800. The clock is Playwright's fake clock, 16 ms a call, so a run is repeatable.
import { chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { builtInTanks } from '../../../e2e/helpers/built-in-tanks';

const [base = 'http://localhost:3917', out = 'shield-out', label = 'after', framesArg = '240'] =
  process.argv.slice(2);
const frames = Number(framesArg);
const idle = process.env.SHIELD_MODE === 'idle';
mkdirSync(out, { recursive: true });

const name = process.env.SHIELD_TANK ?? 'Tripod';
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
  await page.goto(`${base}/?photoreal=1&depth=${process.env.SHIELD_DEPTH ?? 0}`);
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
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60000);
  await page.clock.runFor(16);
  if (!idle) {
    // Two enemies close by, one each side, so shots come in from both.
    await withWorld(
      page,
      (world, d) => {
        const p = world.player;
        world.spawnEnemy(d, { x: p.x - 230, y: p.y + 20 });
        world.spawnEnemy(d, { x: p.x + 230, y: p.y - 40 });
      },
      builtInTanks.enemy_tanks[Number(process.env.SHIELD_ENEMY ?? 0)],
    );
  }
  const cdp = await context.newCDPSession(page);
  const box = (await page.locator('.game-canvas canvas').boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (!idle) {
    await page.mouse.move(centre.x, centre.y - 200);
    await page.mouse.down();
    // The shield may be the secondary weapon (space bar): hold both.
    await page.keyboard.down('Space');
  }
  const log: unknown[] = [];
  for (let f = 0; f < frames; f++) {
    await page.clock.runFor(16);
    const info = await withWorld(page, (world) => {
      const p = world.player;
      const near = world.bullets
        .filter((b: { enemy: boolean; dead: boolean }) => b.enemy && !b.dead)
        .map((b: { x: number; y: number }) => Math.hypot(b.x - p.x, b.y - p.y));
      return {
        shield: p.shield,
        shieldDiameter: p.shieldDiameter ?? null,
        radius: p.radius,
        forcefield: world.poses.forcefieldRadius ? world.poses.forcefieldRadius(p) : null,
        nearest: near.length ? Math.round(Math.min(...near)) : null,
        frame: world.stats.frames,
      };
    });
    log.push(info);
    const watch = idle || (info.shield > 0 && info.nearest !== null && info.nearest < 140);
    if (watch || (!idle && log.length > 1 && (log.at(-2) as { watch?: boolean }).watch)) {
      (info as { watch?: boolean }).watch = true;
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: centre.x - 160, y: centre.y - 160, width: 320, height: 320, scale: 1 },
      });
      writeFileSync(`${out}/shield-${label}-${String(f).padStart(3, '0')}.png`, Buffer.from(data, 'base64'));
    }
    if (idle && f >= 11) break;
  }
  await page.mouse.up();
  writeFileSync(`${out}/shield-${label}.json`, JSON.stringify(log));
  console.log('frames logged', log.length);
} finally {
  await browser.close();
}
