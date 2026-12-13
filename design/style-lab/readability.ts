/*
 * Round 3 readability sheet: the same tank, enemy, shots and pickups on the light centre, halfway and dark edge of
 * each glow-background style -> design/style-lab/out/sheets/round3-readability.png
 *   bun design/style-lab/readability.ts
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { buildTankData } from './build-data';

const root = new URL('./', import.meta.url).pathname;
mkdirSync(`${root}out/sheets/`, { recursive: true });
await Bun.write(`${root}data/tanks.json`, JSON.stringify(buildTankData()));

const rows = [['15-deep-glow-a', '15 As is'], ['16-deep-glow-b', '16 Dark rim'], ['17-deep-glow-c', '17 Tinted body']];
const title = 'Round 3 — Deep on a light-centre background: which bubble treatment?';

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const file = Bun.file(`${root}${path === '/' ? 'readability.html' : path.slice(1)}`);
    return (await file.exists()) && !path.includes('..') ? new Response(file) : new Response('Not found', { status: 404 });
  },
});
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 3600, height: 2000 } });
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
await page.goto(`http://127.0.0.1:${server.port}/?title=${encodeURIComponent(title)}&rows=${encodeURIComponent(JSON.stringify(rows))}`);
await page.waitForFunction(() => (window as any).__ready || (window as any).__error, null, { timeout: 60000 });
const err = await page.evaluate(() => (window as any).__error);
if (err) console.log(`FAILED\n${err}`);
else {
  await page.locator('body').screenshot({ path: `${root}out/sheets/round3-readability.png` });
  console.log(`wrote ${root}out/sheets/round3-readability.png`);
}
await browser.close();
server.stop(true);
if (err) process.exit(1);
