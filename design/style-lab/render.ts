/*
 * Renders style boards to design/style-lab/out/<nn>-<slug>.png (2400x1600).
 *   bun design/style-lab/render.ts            all styles
 *   bun design/style-lab/render.ts 01 03-foo  by number prefix or full name
 *   bun design/style-lab/render.ts --serve    just serve the lab (open /?style=01-iridescent-film)
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync } from 'node:fs';
import { buildTankData } from './build-data';

const root = new URL('./', import.meta.url).pathname;
const out = `${root}out/`;
mkdirSync(out, { recursive: true });
await Bun.write(`${root}data/tanks.json`, JSON.stringify(buildTankData()));

const args = process.argv.slice(2);
const all = readdirSync(`${root}styles`)
  .filter((f) => /^\d\d-.+\.js$/.test(f))
  .map((f) => f.replace(/\.js$/, ''))
  .sort();
const wanted = args.filter((a) => !a.startsWith('--'));
const names = wanted.length ? all.filter((n) => wanted.some((w) => n === w || n.startsWith(`${w}-`))) : all;

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: args.includes('--serve') ? 3110 : 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const file = Bun.file(`${root}${path === '/' ? 'index.html' : path.slice(1)}`);
    return (await file.exists()) && !path.includes('..') ? new Response(file) : new Response('Not found', { status: 404 });
  },
});
if (args.includes('--serve')) {
  console.log(`Style lab at http://127.0.0.1:${server.port}/?style=${all[0]}`);
} else {
  if (!names.length) throw new Error(`No style matches ${wanted.join(', ')}. Have: ${all.join(', ')}`);
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  let failed = false;
  for (const name of names) {
    const page = await browser.newPage({ viewport: { width: 2400, height: 1600 } });
    page.on('console', (m) => m.type() === 'error' && console.log(`[${name}] console:`, m.text()));
    await page.goto(`http://127.0.0.1:${server.port}/?style=${name}&shot`);
    await page.waitForFunction(() => (window as any).__ready || (window as any).__error, null, { timeout: 60000 });
    const err = await page.evaluate(() => (window as any).__error);
    if (err) {
      console.log(`[${name}] FAILED\n${err}`);
      failed = true;
    } else {
      await page.locator('#board').screenshot({ path: `${out}${name}.png` });
      console.log(`wrote ${out}${name}.png`);
      // --clip=x,y,w,h writes a full-resolution crop to out/<name>-clip.png (for checking details)
      const clip = args.find((a) => a.startsWith('--clip='));
      if (clip) {
        const [x, y, width, height] = clip.slice(7).split(',').map(Number);
        await page.screenshot({ path: `${out}${name}-clip.png`, clip: { x, y, width, height } });
        console.log(`wrote ${out}${name}-clip.png`);
      }
    }
    await page.close();
  }
  await browser.close();
  server.stop(true);
  if (failed) process.exit(1);
}
