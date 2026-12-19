// Real in-game check of decision 237 (photoreal tank pictures in the tank choosers): the run is
// started, the growth bar is filled so the "Upgrade Your Tank" cards open, and the cards and the
// "All tanks" list are photographed on a desktop (1280x800) and a phone (390x844, DPR 2).
//   bun design/photoreal-lab/ingame/capture_choosers.ts <base url> <out dir> [query, default ?photoreal=1]
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: software GL, one at a time.
// Writes cards-desktop.png, list-desktop.png, cards-phone.png, list-phone.png into <out dir>.
import { chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const [base = 'http://localhost:3917', out = 'choosers-out', query = '?photoreal=1'] =
  process.argv.slice(2);
mkdirSync(out, { recursive: true });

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

async function shoot(name: string, viewport: { width: number; height: number }, dpr: number) {
  const phone = name === 'phone';
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: dpr,
    isMobile: phone,
    hasTouch: phone,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  try {
    // The dev server may reload the page while it compiles: try the way in again, up to three times.
    for (let attempt = 1; ; attempt++) {
      try {
        await page.goto(`${base}/${query}`);
        await page.waitForLoadState('networkidle');
        await page.getByRole('button', { name: 'Play' }).click();
        const play = page.getByRole('button', { name: 'Play', exact: true });
        await play.waitFor({ timeout: 60000 });
        for (let i = 0; i < 120 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
        await play.click();
        await page.locator('.game-canvas canvas').waitFor({ timeout: 60000 });
        break;
      } catch (error) {
        if (attempt >= 3) throw error;
        console.log('entry failed, trying again', attempt);
      }
    }
    await page.addStyleTag({ content: '[data-photoreal-readout]{display:none !important}' });
    await page.waitForTimeout(8000);
    await withWorld(page, (world) => {
      world.invulnerable = true;
      world.growth = world.growthLength;
    });
    const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
    await menu.waitFor({ timeout: 60000 });
    // The pictures are drawn in turn on software GL: give them time.
    await page.waitForTimeout(Number(process.env.CHOOSERS_WAIT ?? 20000));
    await menu.screenshot({ path: `${out}/cards-${name}.png` });
    await menu.getByRole('button', { name: /^Browse and search all \d+ tanks/ }).click();
    const panel = menu.getByRole('region', { name: 'All tanks' });
    await panel.waitFor();
    for (const head of await panel.locator('.upgrade-group-head').all())
      if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
    await page.waitForTimeout(Number(process.env.CHOOSERS_WAIT ?? 20000));
    await menu.screenshot({ path: `${out}/list-${name}.png` });
    console.log(name, 'done');
  } catch (error) {
    // Where it stopped, for the next try.
    await page.screenshot({ path: `${out}/stuck-${name}.png` }).catch(() => undefined);
    throw error;
  } finally {
    await context.close();
  }
}

try {
  // CHOOSERS_ONLY=phone (or desktop) takes just that one.
  const only = process.env.CHOOSERS_ONLY;
  if (!only || only === 'desktop') await shoot('desktop', { width: 1280, height: 800 }, 1);
  if (!only || only === 'phone') await shoot('phone', { width: 390, height: 844 }, 2);
} finally {
  await browser.close();
}
