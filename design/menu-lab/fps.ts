// Frame rate and drawing time per screen, one at a time so that they do not slow each other down
// (run `bun design/menu-lab/build.ts --serve` first): bun design/menu-lab/fps.ts
import { chromium } from '@playwright/test';

const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'],
});
for (const [name, query, width, height, deviceScaleFactor] of [
  ['home', 'place=home', 1920, 1080, 1],
  ['home, phone', 'place=home', 390, 844, 3],
  ['enemies', 'place=enemies', 1920, 1080, 1],
  ['workshop', 'place=workshop', 1920, 1080, 1],
  ['game', 'place=game', 1920, 1080, 1],
  ['paused', 'place=game&paused', 1920, 1080, 1],
] as const) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
  await page.goto(`http://localhost:3188/?bar=0&mute&${query}`);
  await page.waitForFunction(() => 'ready' in window);
  await page.waitForTimeout(1200);
  const [fps, slowest] = await page.evaluate(
    () =>
      new Promise<[number, number]>((done) => {
        let n = 0,
          worst = 0,
          before = performance.now();
        const start = before;
        const tick = (now: number) => {
          worst = Math.max(worst, now - before);
          before = now;
          if (now - start > 2500) done([(n * 1000) / (now - start), worst]);
          else {
            n++;
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      }),
  );
  console.log(`${name}: ${fps.toFixed(0)} fps, slowest frame ${slowest.toFixed(0)} ms`);
  await page.close();
}
await browser.close();
