// Measurement for decision 235 (right mouse button, desktop, photoreal): the secondary weapon on the
// right button; left and right held together, repeated right clicks, and right clicks beside the
// stage, all while D is held. Prints what moved and fired, and whether a context menu got through.
//   bun design/photoreal-lab/ingame/measure_right_mouse.ts <base url>
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: software GL, one at a time.
// Real clock (no fake clock), desktop 1280x800, SwiftShader.
import { chromium, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { builtInTanks } from '../../../e2e/helpers/built-in-tanks';

const [base = 'http://localhost:3917'] = process.argv.slice(2);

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

const designs = [...builtInTanks.avatar_defaults, ...builtInTanks.enemy_tanks];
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
  // Secondary weapon on the right button (Mouse2); fire stays on the left (Mouse0).
  await page.addInitScript(() =>
    localStorage.setItem(
      'soaptank.profile.v1',
      JSON.stringify({ version: 3, settings: { h8: 'Mouse2' } }),
    ),
  );
  await page.goto(`${base}/?photoreal=1&depth=0`);
  await page.getByRole('button', { name: 'Play' }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.waitFor({ timeout: 120000 });
  for (let i = 0; i < 120 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
  await play.click();
  await page.locator('.game-canvas canvas').waitFor({ timeout: 120000 });
  await page.waitForTimeout(8000);
  // A tank with a secondary gun; count its shots and the primary shots separately.
  let used = '';
  for (const d of designs) {
    const has = await withWorld(
      page,
      (world, design) => {
        world.invulnerable = true;
        world.rebuildPlayer(design);
        return world.player.guns.some((g: any) => Math.floor(g.part.type / 1000) === 3); // eslint-disable-line @typescript-eslint/no-explicit-any
      },
      d,
    );
    if (has) {
      used = d.name;
      break;
    }
  }
  console.log('tank with a secondary gun:', used || 'NONE');
  await withWorld(page, (world) => {
    const w = world as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    w.__count = { secondary: 0, primary: 0 };
    const orig = w.fireGun.bind(w);
    w.fireGun = (tank: any, gun: any, input: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      w.__count[Math.floor(gun.part.type / 1000) === 3 ? 'secondary' : 'primary']++;
      return orig(tank, gun, input);
    };
  });
  await page.waitForTimeout(3000);
  await page
    .getByRole('button', { name: 'Close secondary weapon help' })
    .click({ timeout: 8000 })
    .catch(() => console.log('no secondary note'));
  await page.evaluate(() =>
    window.addEventListener('contextmenu', (e) => {
      const w = window as unknown as { __menus: boolean[] };
      (w.__menus ??= []).push(e.defaultPrevented);
    }),
  );
  const box = (await page.locator('.stage-space').boundingBox())!;
  const onStage = { x: box.x + box.width * 0.8, y: box.y + box.height * 0.3 };
  const outside = { x: box.x / 2, y: box.y + box.height * 0.3 };
  console.log('stage', JSON.stringify(box));

  const snap = () =>
    withWorld(page, (world) => ({
      x: world.player.x as number,
      y: world.player.y as number,
      secondary: world.__count.secondary as number,
      primary: world.__count.primary as number,
    }));
  const menus = () =>
    page.evaluate(() => (window as unknown as { __menus?: boolean[] }).__menus ?? []);
  const report = async (label: string, a: Awaited<ReturnType<typeof snap>>) => {
    const b = await snap();
    console.log(
      label.padEnd(34),
      'moved',
      Math.hypot(b.x - a.x, b.y - a.y).toFixed(0),
      'primary',
      b.primary - a.primary,
      'secondary',
      b.secondary - a.secondary,
      'menus(prevented)',
      JSON.stringify(await menus()),
    );
  };
  const pause = (ms: number) => page.waitForTimeout(ms);
  const aim = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.2 };
  await page.mouse.move(aim.x, aim.y);

  // 0 baseline: left only + D.
  let a = await snap();
  await page.keyboard.down('KeyD');
  await page.mouse.down({ button: 'left' });
  await pause(5000);
  await report('left + D (baseline)', a);

  // 1 right held on top of left.
  a = await snap();
  await page.mouse.down({ button: 'right' });
  await pause(5000);
  await report('left + right held + D', a);
  a = await snap();
  await page.mouse.up({ button: 'right' });
  await pause(5000);
  await report('right released, left still held', a);

  // 2 repeated right clicks while left and D are held.
  a = await snap();
  for (let i = 0; i < 12; i++) {
    await page.mouse.down({ button: 'right' });
    await pause(60);
    await page.mouse.up({ button: 'right' });
    await pause(60);
  }
  await pause(1000);
  await report('12 right clicks, left + D held', a);

  // 3 right clicks beside the stage (outside), then on the stage, left + D held.
  for (const [label, place] of [
    ['right clicks beside the stage', outside],
    ['right clicks on the stage', onStage],
  ] as const) {
    a = await snap();
    await page.mouse.move(place.x, place.y);
    for (let i = 0; i < 4; i++) {
      await page.mouse.down({ button: 'right' });
      await pause(120);
      await page.mouse.up({ button: 'right' });
      await pause(120);
    }
    await pause(1000);
    await report(`${label}, left + D held`, a);
  }

  // 4 after all that: release left, press it again; WASD and fire still work.
  await page.mouse.up({ button: 'left' });
  await page.keyboard.up('KeyD');
  await page.mouse.move(aim.x, aim.y);
  a = await snap();
  await page.keyboard.down('KeyS');
  await page.mouse.down({ button: 'left' });
  await pause(5000);
  await report('after all: left + S', a);
  await page.mouse.up({ button: 'left' });
  await page.keyboard.up('KeyS');
  const hud = await page.evaluate(() => document.querySelectorAll('[role="dialog"]').length);
  console.log('dialogs open at the end', hud);
} finally {
  await browser.close();
}
