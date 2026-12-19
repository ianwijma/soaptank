// Real "before" captures and the real HUD: the game's renderer at light 1.0 / 0.5 / 0.0, Dewdrop
// look, 3x scale, without the field-centre lettering.
//   cd <repo root> && bun design/photoreal-lab/screens/capture/capture.ts <outdir>
// Writes L10/L05/L00.png, hud-black.png, hud-white.png (the HUD alone on flat backgrounds, so the
// composite can lift it out unchanged) and tanks.json (the bubbles and weapon symbols of the tanks).
// Starts a throwaway server and headless Chromium; both are stopped at the end.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'design/photoreal-lab/out/screens/real';
mkdirSync(out, { recursive: true });
const build = await Bun.build({
  entrypoints: ['design/photoreal-lab/screens/capture/combat.ts'],
  target: 'browser',
});
if (!build.success) throw new AggregateError(build.logs, 'build failed');
const bundle = await build.outputs[0]!.text();
const css = await (
  await Bun.build({ entrypoints: ['src/app/globals.css'], target: 'browser' })
).outputs[0]!.text();
const html = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/game.css">
<style>body{margin:0;background:#000}#stage{width:550px;height:450px;position:relative}canvas{width:550px;height:450px}</style>
<div id="stage"></div><script type="module" src="/c.js"></script>`;
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(req) {
    const p = new URL(req.url).pathname;
    if (p === '/') return new Response(html, { headers: { 'content-type': 'text/html' } });
    if (p === '/game.css') return new Response(css, { headers: { 'content-type': 'text/css' } });
    if (p === '/c.js')
      return new Response(bundle, { headers: { 'content-type': 'application/javascript' } });
    return new Response('nf', { status: 404 });
  },
});
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const jobs: [string, string][] = [
  ['L10', 'light=1'],
  ['L05', 'light=0.5'],
  ['L00', 'light=0'],
  ['hud-black', 'light=1&layer=hud&bg=black'],
  ['hud-white', 'light=1&layer=hud&bg=white'],
];
try {
  for (const [name, query] of jobs) {
    const page = await browser.newPage({
      viewport: { width: 550, height: 450 },
      deviceScaleFactor: 3,
    });
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.goto(`http://127.0.0.1:${server.port}/?look=new&reducedMotion=1&${query}`);
    await page.waitForFunction(
      () => document.body.dataset.ready || document.body.dataset.error,
      null,
      { timeout: 120000 },
    );
    const err = await page.evaluate(() => document.body.dataset.error);
    if (err) throw new Error(err);
    await page.waitForTimeout(500);
    await page.locator('#stage').screenshot({ path: `${out}/${name}.png` });
    if (name === 'L10')
      writeFileSync(`${out}/tanks.json`, (await page.evaluate(() => document.body.dataset.tanks)) ?? '[]');
    console.log('wrote', `${out}/${name}.png`);
    await page.close();
  }
} finally {
  await browser.close();
  server.stop(true);
}
