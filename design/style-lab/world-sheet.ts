/*
 * Progression sheets: the five boards 18-22, one continuous strip and three close-ups.
 *   bun design/style-lab/world-sheet.ts      round 5 (default) -> out/sheets/round5-progression.png, boards from out/
 *   bun design/style-lab/world-sheet.ts 4    round 4 look      -> out/sheets/round4-progression.png, boards from out/round4/
 * Needs the boards (bun design/style-lab/render.ts 18 19 20 21 22). out/round4/ holds the round 4 boards.
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { buildTankData } from './build-data';

const root = new URL('./', import.meta.url).pathname;
const round = process.argv[2] === '4' ? 4 : 5;
const title = round === 4
  ? 'Round 4 — the world gets darker as you travel out; bubbles lose their colour with the light'
  : 'Round 5 — less colour in the light, smooth fade to dark';
const outFile = `${root}out/sheets/round${round}-progression.png`;
mkdirSync(`${root}out/sheets/`, { recursive: true });
await Bun.write(`${root}data/tanks.json`, JSON.stringify(buildTankData()));

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const file = Bun.file(`${root}${path === '/' ? 'world-sheet.html' : path.slice(1)}`);
    return (await file.exists()) && !path.includes('..') ? new Response(file) : new Response('Not found', { status: 404 });
  },
});
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 3600, height: 2000 } });
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
await page.goto(`http://127.0.0.1:${server.port}/?round=${round}&title=${encodeURIComponent(title)}`);
await page.waitForFunction(() => (window as any).__ready || (window as any).__error, null, { timeout: 120000 });
const err = await page.evaluate(() => (window as any).__error);
if (err) console.log(`FAILED\n${err}`);
else {
  await page.locator('body').screenshot({ path: outFile });
  console.log(`wrote ${outFile}`);
}
await browser.close();
server.stop(true);
if (err) process.exit(1);
