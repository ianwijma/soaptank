// The special-shots pictures (decisions 206 to 208): the REAL shot layer drawn on a shallow reef and
// on deep water, at 1x and 3x, by a Pixi page (`special_shots_lab.ts`) that this script bundles and
// serves. Software GL (SwiftShader) only; run it under the capture lock:
//   flock /workspace/build-cache/ian/capture.lock bun design/photoreal-lab/ingame/capture_special_shots.ts <reef.png> <out dir> [side 0|1]
// Writes <water>-<zoom>x.png and layout.json into <out dir>; `special_shots_sheet.py` makes the
// labelled picture. <reef.png> is design/photoreal-lab/out/round3/backgrounds/A-1.png.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CELL_H, CELL_W, COLS, ITEMS, ROWS } from './special_shots_items';

const [reefPath = '', out = 'special-shots-out', sideArg = '0'] = process.argv.slice(2);
if (!reefPath) throw new Error('give the reef background (A-1.png) as the first argument');
const side = Number(sideArg) === 1 ? 1 : 0;
mkdirSync(out, { recursive: true });

const built = await Bun.build({
  entrypoints: [resolve(import.meta.dir, 'special_shots_lab.ts')],
  target: 'browser',
});
if (!built.success) throw new Error(built.logs.join('\n'));
const script = await built.outputs[0]!.text();
const reef = readFileSync(reefPath);

const WATER: Record<string, string> = {
  // A crop of the reef picture, unscaled, behind the canvas.
  shallow: `background: url(/reef.png) -100px -300px no-repeat, #6f8f8c;`,
  // Dark blue with a few soft lighter patches, as the deep floor of the game.
  deep: `background:
    radial-gradient(ellipse 90px 60px at 15% 30%, rgba(40,70,100,0.35), transparent),
    radial-gradient(ellipse 120px 70px at 55% 70%, rgba(40,70,100,0.30), transparent),
    radial-gradient(ellipse 80px 50px at 85% 25%, rgba(40,70,100,0.30), transparent),
    linear-gradient(#0e1826, #08101a);`,
};
const page = (water: string) => `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;background:#000}#stage{position:relative;overflow:hidden;${WATER[water]}}
canvas{position:absolute;left:0;top:0}</style>
<div id="stage"></div><script src="/lab.js"></script>`;

const server = Bun.serve({
  port: 0,
  hostname: 'localhost',
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/lab.js')
      return new Response(script, { headers: { 'content-type': 'text/javascript' } });
    if (url.pathname === '/reef.png')
      return new Response(reef, { headers: { 'content-type': 'image/png' } });
    return new Response(page(url.searchParams.get('water') ?? 'deep'), {
      headers: { 'content-type': 'text/html' },
    });
  },
});

const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const water of ['shallow', 'deep']) {
    for (const zoom of [1, 3]) {
      const context = await browser.newContext({
        viewport: { width: COLS * CELL_W * zoom, height: ROWS * CELL_H * zoom },
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
      });
      try {
        const tab = await context.newPage();
        tab.on('pageerror', (e) => console.log('pageerror', e.message));
        tab.on('console', (m) => {
          if (m.type() === 'error' || m.type() === 'warning')
            console.log(`console.${m.type()}`, m.text().slice(0, 600));
        });
        await tab.goto(`http://localhost:${server.port}/?water=${water}`);
        await tab.waitForFunction(() => typeof window.drawSheet === 'function');
        await tab.evaluate(
          ([z, l, s]) => window.drawSheet(z!, l!, s === 1 ? 1 : 0),
          [zoom, water === 'shallow' ? 1 : 0, side],
        );
        const path = `${out}/${water}-${zoom}x${side ? '-enemy' : ''}.png`;
        await tab.locator('#stage').screenshot({ path, timeout: 120000 });
        console.log('wrote', path);
      } finally {
        await context.close();
      }
    }
  }
  writeFileSync(
    `${out}/layout.json`,
    JSON.stringify({ cols: COLS, cellW: CELL_W, cellH: CELL_H, names: ITEMS.map((i) => i.name) }),
  );
} finally {
  await browser.close();
  await server.stop(true);
}
