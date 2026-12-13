/*
 * Round 6 bubble study sheets (no boards needed, everything renders live):
 *   bun design/style-lab/bubble-study.ts  -> out/sheets/round6-bubble-study.png and out/sheets/round6-gameplay.png
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { buildTankData } from './build-data';

const root = new URL('./', import.meta.url).pathname;
mkdirSync(`${root}out/sheets/`, { recursive: true });
await Bun.write(`${root}data/tanks.json`, JSON.stringify(buildTankData()));

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const file = Bun.file(`${root}${path === '/' ? 'bubble-study.html' : path.slice(1)}`);
    return (await file.exists()) && !path.includes('..') ? new Response(file) : new Response('Not found', { status: 404 });
  },
});
const sheets = [
  ['study', 'Round 6 — which bubble rendering?', 'round6-bubble-study'],
  ['gameplay', 'Round 6 — gameplay with each bubble rendering', 'round6-gameplay'],
];
const only = process.argv[2];
const browser = await chromium.launch({ args: ['--no-sandbox'] });
let failed = false;
for (const [sheet, title, file] of sheets) {
  if (only && only !== sheet) continue;
  const page = await browser.newPage({ viewport: { width: 3600, height: 2000 } });
  page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
  await page.goto(`http://127.0.0.1:${server.port}/?sheet=${sheet}&title=${encodeURIComponent(title)}`);
  await page.waitForFunction(() => (window as any).__ready || (window as any).__error, null, { timeout: 180000 });
  const err = await page.evaluate(() => (window as any).__error);
  if (err) {
    console.log(`FAILED ${sheet}\n${err}`);
    failed = true;
  } else {
    await page.locator('body').screenshot({ path: `${root}out/sheets/${file}.png` });
    console.log(`wrote ${root}out/sheets/${file}.png`);
  }
  await page.close();
}
await browser.close();
server.stop(true);
if (failed) process.exit(1);
