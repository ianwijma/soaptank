// Real in-game captures of the photoreal test (docs/photoreal-test-spec.md, package 4): the
// running game at depth 0, 20, 40 and 60 on an upright phone, plus one desktop size.
//   bun design/photoreal-lab/ingame/capture_ingame.ts <base url> <out dir> [query]
// <base url> is a running game (`next dev` or `next start`). [query] is added to every address,
// e.g. `photoreal=1`. Writes phone-d<depth>.png and desktop-d<depth>.png into <out dir>; then
// `reef_edge_sheet.py` puts a before and an after folder side by side.
// Starts headless Chromium (software GL, like the e2e tests) and closes it at the end.
import { chromium, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const [base = 'http://127.0.0.1:3137', out = 'ingame-out', query = 'photoreal=1', only = ''] =
  process.argv.slice(2);
/** Optional 4th argument: only these shots, e.g. `phone-d0,desktop-d60`. */
const wanted = only ? new Set(only.split(',')) : null;
mkdirSync(out, { recursive: true });

/**
 * Optional env CAPTURE_SET=hires: the sharpness check sizes instead, a phone at pixel ratio 3 and a
 * 1440p desktop.
 */
const sizes =
  process.env.CAPTURE_SET === 'hires'
    ? [
        { name: 'phone', viewport: { width: 390, height: 844 }, scale: 3, depths: [0, 20, 40, 60] },
        {
          name: 'desktop',
          viewport: { width: 2560, height: 1440 },
          scale: 1,
          depths: only ? [0, 20, 40, 60] : [0, 60],
        },
      ]
    : [
        { name: 'phone', viewport: { width: 390, height: 844 }, scale: 2, depths: [0, 20, 40, 60] },
        { name: 'desktop', viewport: { width: 1440, height: 900 }, scale: 1, depths: [0, 60] },
      ];
type Size = (typeof sizes)[number];

async function enterRun(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole('button', { name: 'Play' }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.waitFor({ timeout: 60000 });
  for (let i = 0; i < 60 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
  await play.click();
  await page.locator('.game-canvas canvas').waitFor({ timeout: 90000 });
}

async function shot(browser: Browser, size: Size, depth: number) {
  const context = await browser.newContext({
    viewport: size.viewport,
    deviceScaleFactor: size.scale,
    isMobile: size.name === 'phone',
    hasTouch: size.name === 'phone',
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await enterRun(page, `${base}/?${query}&depth=${depth}`);
    await page
      .locator('#map-description')
      .filter({ hasText: `Position (${depth}, 0)` })
      .waitFor({ state: 'attached', timeout: 60000 });
    // Arrival, the light settling and the background pictures loading. Software GL draws few
    // frames a second, and the arrival plays out frame by frame: give it time.
    await page.waitForTimeout(16000);
    // Optional env CAPTURE_CLEAN=1: the picture without the photoreal readout
    if (process.env.CAPTURE_CLEAN === '1')
      await page.addStyleTag({ content: '[data-photoreal-readout]{display:none!important}' });
    const path = `${out}/${size.name}-d${depth}.png`;
    // software GL takes long for one frame of a large screen
    await page.screenshot({ path, timeout: 240000 });
    console.log('wrote', path);
  } finally {
    await context.close();
  }
}

// Opt-in real GPU: PHOTOREAL_GPU=1. Default stays SwiftShader (software GL).
const useGpu = process.env.PHOTOREAL_GPU === '1';
const browser = await chromium.launch({
  args: useGpu
    ? ['--no-sandbox', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu']
    : ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
if (useGpu) {
  // A silent fall back to SwiftShader is a failure: print the renderer and stop.
  const probe = await browser.newPage();
  const renderer = await probe.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'no webgl';
  });
  await probe.close();
  console.log('WebGL renderer:', renderer);
  if (/swiftshader|no webgl/i.test(renderer)) {
    console.error('PHOTOREAL_GPU=1 but the renderer is software; stopping.');
    await browser.close();
    process.exit(1);
  }
}
try {
  for (const size of sizes)
    for (const depth of size.depths)
      for (let attempt = 1; !wanted || wanted.has(`${size.name}-d${depth}`); attempt++)
        try {
          await shot(browser, size, depth);
          break;
        } catch (error) {
          // Software GL is slow; a start that timed out is tried once more.
          if (attempt >= 2) throw error;
          console.log('retry', size.name, depth, (error as Error).message.split('\n')[0]);
        }
} finally {
  await browser.close();
}
