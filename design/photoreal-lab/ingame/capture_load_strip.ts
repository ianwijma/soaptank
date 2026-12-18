// A strip of frames of a level load with the photoreal switch on, at phone size: the video of the
// page is cut into frames from the moment the game canvas is attached, every STEP ms.
//   flock /workspace/build-cache/ian/capture.lock bun design/photoreal-lab/ingame/capture_load_strip.ts <base url> <out dir> [count] [step ms] [start ms]
// Writes f00.png ... into <out dir> and times.json. `load_strip_sheet.py` makes the labelled picture.
// Software GL (SwiftShader) only; closes the browser at the end.
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';

const [
  base = 'http://127.0.0.1:3147',
  out = 'load-strip-out',
  countArg = '12',
  stepArg = '100',
  startArg = '0',
] = process.argv.slice(2);
const count = Number(countArg),
  step = Number(stepArg),
  start = Number(startArg);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
    recordVideo: { dir: `${out}/video`, size: { width: 390, height: 844 } },
  });
  const page = await context.newPage();
  const born = Date.now();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${base}/?photoreal=1&depth=0`);
  await page.getByRole('button', { name: 'Play' }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.waitFor({ timeout: 90000 });
  for (let i = 0; i < 60 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
  await play.click();
  await page.locator('.game-canvas canvas').waitFor({ state: 'attached', timeout: 120000 });
  const attached = Date.now() - born;
  await page.waitForTimeout(start + count * step + 6000);
  const video = page.video();
  await context.close();
  const file = (await video?.path()) ?? '';
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = (attached + start + i * step) / 1000;
    times.push(t);
    const name = `${out}/f${String(i).padStart(2, '0')}.png`;
    const run = Bun.spawnSync([
      'ffmpeg', '-y', '-loglevel', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', name,
    ]);
    if (run.exitCode !== 0) console.log('ffmpeg failed', run.stderr.toString());
  }
  writeFileSync(`${out}/times.json`, JSON.stringify({ attached, step, start, times }));
  console.log('frames', readdirSync(out).filter((n) => n.endsWith('.png')).length, 'attached at', attached);
} finally {
  await browser.close();
}
