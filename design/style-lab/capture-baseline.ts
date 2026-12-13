/*
 * Captures the real game ("before") into design/style-lab/out/baseline/.
 * Needs `bun run dev` on :3000. Run: bun design/style-lab/capture-baseline.ts
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = new URL('./out/baseline/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? 'http://localhost:3000';
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(base);
await page.getByRole('button', { name: 'Play' }).click();
await page.locator('.main-menu').waitFor();
await page.waitForFunction(
  () => document.querySelector('.main-menu')?.getAttribute('data-menu-parked') === 'false',
  null,
  { timeout: 60000 },
);
// Guide dialog may appear on first run.
const guide = page.getByRole('dialog', { name: 'Tank creator guide' });
for (let i = 0; i < 6 && (await guide.isVisible()); i++)
  await guide.getByRole('button', { name: 'Next creator guide page' }).click();
await page.waitForTimeout(2500);
await page.locator('.main-stage').first().screenshot({ path: `${out}main-menu.png` }).catch(async () => {
  await page.screenshot({ path: `${out}main-menu.png` });
});
await page.screenshot({ path: `${out}main-menu-page.png` });

await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
await page.getByRole('dialog', { name: 'Enemy sources' }).getByRole('button', { name: 'PLAY', exact: true }).click();
const canvas = page.locator('.game-canvas');
await canvas.locator('canvas').waitFor();
await canvas.focus();
const box = (await canvas.boundingBox())!;
await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.45);
await page.mouse.down();
await page.keyboard.down('KeyD');
await page.waitForTimeout(5000);
await page.screenshot({ path: `${out}gameplay-page.png` });
await canvas.screenshot({ path: `${out}gameplay.png` });
await page.waitForTimeout(3000);
await canvas.screenshot({ path: `${out}gameplay-2.png` });
await page.mouse.up();
await page.keyboard.up('KeyD');
await browser.close();
