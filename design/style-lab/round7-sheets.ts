/*
 * Round 7 sheets from boards 18, 22, 23, 25 (render them first: bun design/style-lab/render.ts 23 24 25):
 *   bun design/style-lab/round7-sheets.ts -> out/sheets/round7-start-vs-far.png, round7-before-after.png, round7-effects.png
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const root = new URL('./', import.meta.url).pathname;
mkdirSync(`${root}out/sheets/`, { recursive: true });
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const file = Bun.file(`${root}${path === '/' ? 'round7-sheets.html' : path.slice(1)}`);
    return (await file.exists()) && !path.includes('..') ? new Response(file) : new Response('Not found', { status: 404 });
  },
});
// `bun design/style-lab/round7-sheets.ts 8` writes the round 8 sheets (needs out/round7/ copies of boards 23-25)
const r8 = process.argv[2] === '8';
const sheets = r8
  ? [
    ['start-vs-far', 'Round 8 — Dewdrop bubbles: start of the game vs far out', 'round8-start-vs-far'],
    ['effects', 'Round 8 — hit strip and heavy weapons, light and dark world', 'round8-effects'],
    ['r8-before-after', 'Round 8 — calmer colour in the flash and pop ring (light world)', 'round8-before-after'],
  ]
  : [
    ['start-vs-far', 'Round 7 — Dewdrop bubbles: start of the game vs far out', 'round7-start-vs-far'],
    ['before-after', 'Round 7 — before (round 5) and after (Dewdrop)', 'round7-before-after'],
    ['effects', 'Round 7 — hit strip and heavy weapons, light and dark world', 'round7-effects'],
  ];
const browser = await chromium.launch({ args: ['--no-sandbox'] });
for (const [sheet, title, file] of sheets) {
  const page = await browser.newPage({ viewport: { width: 3600, height: 1500 } });
  await page.goto(`http://127.0.0.1:${server.port}/?sheet=${sheet}&title=${encodeURIComponent(title)}`);
  await page.waitForFunction(() => (window as any).__ready, null, { timeout: 60000 });
  await page.locator('body').screenshot({ path: `${root}out/sheets/${file}.png` });
  console.log(`wrote ${root}out/sheets/${file}.png`);
  await page.close();
}
await browser.close();
server.stop(true);
