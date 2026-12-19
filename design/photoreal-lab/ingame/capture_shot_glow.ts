// The shot-glow pictures (decision 226): the REAL shot layer drawn on shallow and deep water at 1x and
// 3x, by a Pixi page (`shot_glow_lab.ts`) this script bundles and serves. Software GL (SwiftShader)
// only; run it under the capture lock, once per repo root (HEAD = after, a before-worktree = before):
//   flock /workspace/build-cache/ian/capture.lock bun design/photoreal-lab/ingame/capture_shot_glow.ts <reef.png> <out dir> <repo root>
// Writes <water>-<zoom>x.png into <out dir>; `shot_glow_sheet.py` makes the before | after picture.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CELL_H, CELL_W, COLS, ROWS } from './shot_glow_items';

const [reefPath = '', out = 'shot-glow-out', rootArg = '.'] = process.argv.slice(2);
if (!reefPath) throw new Error('give the reef background (A-1.png) as the first argument');
const root = resolve(rootArg);
mkdirSync(out, { recursive: true });

const built = await Bun.build({
  entrypoints: [resolve(import.meta.dir, 'shot_glow_lab.ts')],
  target: 'browser',
  plugins: [
    {
      name: 'root',
      setup(build) {
        // The lab's own imports of `../../../src/...` come from the chosen repo root.
        build.onResolve({ filter: /^\.\.\/\.\.\/\.\.\/src\// }, (args) => ({
          path: join(root, args.path.slice('../../../'.length)) + '.ts',
        }));
      },
    },
  ],
});
if (!built.success) throw new Error(built.logs.join('\n'));
const script = await built.outputs[0]!.text();
const reef = readFileSync(reefPath);

const WATER: Record<string, string> = {
  shallow: `background: url(/reef.png) -100px -300px no-repeat, #6f8f8c;`,
  deep: `background:
    radial-gradient(ellipse 90px 60px at 15% 30%, rgba(40,70,100,0.35), transparent),
    radial-gradient(ellipse 120px 70px at 55% 70%, rgba(40,70,100,0.30), transparent),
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
        await tab.waitForFunction(() => typeof window.drawGlowSheet === 'function');
        await tab.evaluate(
          ([z, l]) => window.drawGlowSheet(z!, l!),
          [zoom, water === 'shallow' ? 1 : 0],
        );
        const path = `${out}/${water}-${zoom}x.png`;
        await tab.locator('#stage').screenshot({ path, timeout: 120000 });
        console.log('wrote', path);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  await server.stop(true);
}
