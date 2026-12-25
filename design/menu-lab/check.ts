// Walks through the prototype as a player would, checks each stop and films it
// (run `bun design/menu-lab/build.ts --serve` first): bun design/menu-lab/check.ts <out dir>
import { chromium } from '@playwright/test';

const out = process.argv[2]!;
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'],
});
const size = { width: 1280, height: 720 };
const context = await browser.newContext({
  viewport: size,
  recordVideo: { dir: out, size },
});
const page = await context.newPage();
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
const at = async (place: string) => {
  await page.waitForSelector(`#p-${place}.here`, { timeout: 5000 });
  await page.waitForTimeout(900);
  console.log('ok', place);
};
await page.goto('http://localhost:3188/?bar=0&mute');
await page.waitForFunction(() => 'ready' in window);
await page.waitForTimeout(3000);
// Pop part of the name, then shoot.
for (const x of [430, 520, 610]) await page.mouse.click(x, 112, { delay: 60 });
for (const [x, y] of [
  [1000, 300],
  [900, 200],
  [300, 300],
] as const) {
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.click(x, y);
  await page.waitForTimeout(350);
}
const press = (name: string, root = '.place.here') =>
  page.locator(root).getByRole('button', { name, exact: true }).click({ force: true });
await press('My tanks');
await at('tanks');
await press('Edit');
await at('editor');
await press('Test in arena');
await at('arena');
await press('Back');
await at('editor');
await press('My tanks');
await at('tanks');
await press('Home');
await at('home');
await page.locator('#menu .bub', { hasText: 'Workshop' }).click({ force: true });
await at('workshop');
await press('Home');
await at('home');
await press('Enemies');
await at('enemies');
await press('Home');
await at('home');
await press('Settings');
await at('settings');
await press('Back');
await at('home');
await press('Play');
await at('game');
const fps = await page.evaluate(
  () =>
    new Promise<number>((done) => {
      let n = 0;
      const start = performance.now();
      const tick = (now: number) =>
        now - start > 1500 ? done((n * 1000) / (now - start)) : (n++, requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    }),
);
console.log('fps in the game scene', Math.round(fps));
await page.keyboard.down('KeyD');
await page.mouse.click(900, 250);
await page.waitForTimeout(700);
await page.keyboard.up('KeyD');
await page.keyboard.press('Escape');
await page.waitForTimeout(1200);
await press('Quit', '#paused');
await at('home');
console.log(
  'widest uncovered strip, px:',
  await page.evaluate(() => (window as never as { worstBare: number }).worstBare.toFixed(1)),
);
await context.close();
await page.video()!.saveAs(`${out}/tour.webm`);
await browser.close();
console.log(errors.length ? `ERRORS ${errors.join('; ')}` : 'no page errors');
