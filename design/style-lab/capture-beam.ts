/*
 * Beam frame of the real game from the visual fixtures server (`bun run fixtures`, port 3102).
 * Run: bun design/style-lab/capture-beam.ts [fixture-id ...]
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = new URL('./out/baseline/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const fixtures = process.argv.slice(2).length ? process.argv.slice(2) : ['beam-contracts', 'healing'];
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 700, height: 900 }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('pageerror', e.message));
for (const id of fixtures) {
  await page.goto('http://127.0.0.1:3102');
  await page.selectOption('#fixture', id);
  await page.click('#start');
  await page.waitForTimeout(2500);
  await page.locator('#stage').screenshot({ path: `${out}beam-${id}.png` });
  console.log(id, await page.locator('#status').innerText());
}
await browser.close();
