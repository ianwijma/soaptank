// The gun-sizes pictures (decision 227): the REAL gun layer and shot layer, six weapons at one scale,
// drawn by a Pixi page (`gun_sizes_lab.ts`) this script bundles and serves. Software GL (SwiftShader)
// only; run it under the capture lock, once per repo root (HEAD = after, a before-worktree = before):
//   flock /workspace/build-cache/ian/capture.lock bun design/photoreal-lab/ingame/capture_gun_sizes.ts <out dir> <repo root> <tag> <modes: new,photo>
// Writes <tag>-<mode>.png and layout.json into <out dir>; `gun_sizes_sheet.py` makes the labelled
// picture (New look | photoreal before | photoreal after).
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CELL_H, CELL_W, WEAPONS_SHOWN, ZOOM } from './gun_sizes_items';

const [out = 'gun-sizes-out', rootArg = '.', tag = 'after', modesArg = 'new,photo'] =
  process.argv.slice(2);
const root = resolve(rootArg);
const modes = modesArg.split(',');
mkdirSync(out, { recursive: true });

const lab = resolve(import.meta.dir, 'gun_sizes_lab.ts');
const built = await Bun.build({
  entrypoints: [lab],
  target: 'browser',
  plugins: [
    {
      name: 'root',
      setup(build) {
        // The lab's own imports of `../../../src/...` come from the chosen repo root.
        build.onResolve({ filter: /^\.\.\/\.\.\/\.\.\/src\// }, (args) => {
          if (args.importer !== lab) return undefined;
          return { path: Bun.resolveSync(`./${args.path.slice('../../../'.length)}`, root) };
        });
      },
    },
  ],
});
if (!built.success) throw new Error(built.logs.join('\n'));
const script = await built.outputs[0]!.text();
const publicDir = resolve(import.meta.dir, '../../../public');

const page = `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;background:#000}
#stage{position:relative;overflow:hidden;background:#6f8f8c}canvas{position:absolute;left:0;top:0}</style>
<div id="stage"></div><script src="/lab.js"></script>`;

const server = Bun.serve({
  port: 0,
  hostname: 'localhost',
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/lab.js')
      return new Response(script, { headers: { 'content-type': 'text/javascript' } });
    if (url.pathname.startsWith('/photoreal/')) {
      const file = Bun.file(join(publicDir, url.pathname));
      return new Response(file);
    }
    return new Response(page, { headers: { 'content-type': 'text/html' } });
  },
});

const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const mode of modes) {
    const context = await browser.newContext({
      viewport: { width: Math.round(CELL_W * ZOOM), height: Math.round(CELL_H * ZOOM * WEAPONS_SHOWN.length) },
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
      await tab.goto(`http://localhost:${server.port}/`);
      await tab.waitForFunction(() => typeof window.drawColumn === 'function');
      await tab.evaluate((m) => window.drawColumn(m as 'new' | 'photo' | 'exact'), mode);
      const path = `${out}/${tag}-${mode}.png`;
      await tab.locator('#stage').screenshot({ path, timeout: 120000 });
      console.log('wrote', path);
    } finally {
      await context.close();
    }
  }
  writeFileSync(
    `${out}/layout.json`,
    JSON.stringify({ cellW: CELL_W * ZOOM, cellH: CELL_H * ZOOM, ids: WEAPONS_SHOWN }),
  );
} finally {
  await browser.close();
  await server.stop(true);
}
