// A strip of frames of a level load with the photoreal switch on, at phone size, on the player's
// own path: the menu, a tap on Play, and what the screen shows from there. The video of the page is
// cut into frames every STEP ms, starting just before the menu first changes after the tap.
//   flock /workspace/build-cache/ian/capture.lock bun design/photoreal-lab/ingame/capture_load_strip.ts <base url> <out dir> [count] [step ms] [start ms]
// <base url> is a running game (`next start` of a production build, or a preview). Writes f00.png ...
// into <out dir>. The labelled picture is made from those by hand. Software GL (SwiftShader) only;
// closes the browser at the end.
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync } from 'node:fs';

const [
  base = 'http://127.0.0.1:3147',
  out = 'load-strip-out',
  countArg = '24',
  stepArg = '50',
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
  await page.goto(`${base}/?photoreal=1`);
  const menuPlay = page.getByRole('button', { name: 'Play' });
  await menuPlay.waitFor({ timeout: 90000 });
  // The menu settles, the assets of the game load.
  await page.waitForTimeout(6000);
  let tapped = Date.now() - born;
  await menuPlay.click();
  // Some builds show a second Play (the start of the run) first: that tap is the one that counts.
  const second = page.getByRole('button', { name: 'Play', exact: true });
  const hasSecond = await second
    .waitFor({ timeout: 1500 })
    .then(() => true)
    .catch(() => false);
  if (hasSecond) {
    for (let i = 0; i < 60 && !(await second.isEnabled()); i++) await page.waitForTimeout(500);
    await page.waitForTimeout(3000);
    tapped = Date.now() - born;
    await second.click();
  }
  await page.locator('.game-canvas canvas').waitFor({ state: 'attached', timeout: 120000 });
  await page.waitForTimeout(start + count * step + 8000);
  const video = page.video();
  await context.close();
  const file = (await video?.path()) ?? '';
  // Software GL takes seconds between the tap and the first change of the picture: the strip starts
  // there (a few frames before the first picture that differs much from the menu's).
  const SMALL = 16 * 30,
    raw = Bun.spawnSync([
      'ffmpeg', '-loglevel', 'error', '-i', file, '-vf',
      `fps=${1000 / step},scale=16:30,format=gray`, '-f', 'rawvideo', '-',
    ]).stdout;
  const frames = Math.floor(raw.length / SMALL),
    at = (k: number) => raw.subarray(k * SMALL, (k + 1) * SMALL),
    tappedFrame = Math.min(frames - 1, Math.floor(tapped / step));
  let changed = tappedFrame;
  for (let k = tappedFrame + 1; k < frames; k++) {
    let sum = 0;
    for (let p = 0; p < SMALL; p++) sum += Math.abs(at(k)[p]! - at(tappedFrame)[p]!);
    if (sum / SMALL > 12) {
      changed = k;
      break;
    }
  }
  const from = Math.max(0, changed - 2) * step;
  console.log('tap frame', tappedFrame, 'first change', changed, 'of', frames);
  for (let i = 0; i < count; i++) {
    const t = Math.max(0, (from + start + i * step) / 1000);
    const name = `${out}/f${String(i).padStart(2, '0')}.png`;
    const run = Bun.spawnSync([
      'ffmpeg', '-y', '-loglevel', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', name,
    ]);
    if (run.exitCode !== 0) console.log('ffmpeg failed', run.stderr.toString());
  }
  console.log('frames', readdirSync(out).filter((n) => n.endsWith('.png')).length, 'tapped at', tapped);
} finally {
  await browser.close();
}
