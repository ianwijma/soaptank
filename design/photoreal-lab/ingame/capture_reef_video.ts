// A short video of the photoreal reef (round 6) in the running game: an upright phone at one depth,
// the tank driving out toward the arena's edge and along it, so the reef slides by with its
// parallax and the caustics, haze and particles move.
//   PHOTOREAL_GPU=1 bun design/photoreal-lab/ingame/capture_reef_video.ts <base url> <out dir> [depth] [seconds]
// Writes screencast frames f0000.jpg ... and fps.txt into <out dir>; then
//   ffmpeg -framerate $(cat <out dir>/fps.txt) -i <out dir>/f%04d.jpg -c:v libx264 -pix_fmt yuv420p reef.mp4
// Use a localhost base url: the dev server blocks 127.0.0.1 as a dev origin.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const [base = 'http://localhost:3201', out = 'reef-video', depthArg = '0', secondsArg = '8'] =
  process.argv.slice(2);
const depth = Number(depthArg);
const seconds = Number(secondsArg);
mkdirSync(out, { recursive: true });

const useGpu = process.env.PHOTOREAL_GPU === '1';
const browser = await chromium.launch({
  args: useGpu
    ? ['--no-sandbox', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu']
    : ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  // CAPTURE_STEP_FPS=30: record step by step on a fake clock (one frame per 1/30 s of game time),
  // so slow software rendering does not show in the video.
  const stepFps = Number(process.env.CAPTURE_STEP_FPS ?? 0);
  if (stepFps) await page.clock.install();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${base}/?photoreal=1&depth=${depth}`);
  await page.getByRole('button', { name: 'Play' }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.waitFor({ timeout: 60000 });
  for (let i = 0; i < 60 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
  await play.click();
  await page.locator('.game-canvas canvas').waitFor({ timeout: 90000 });
  await page
    .locator('#map-description')
    .filter({ hasText: `Position (${depth}, 0)` })
    .waitFor({ state: 'attached', timeout: 60000 });
  await page.waitForTimeout(8000);
  const readout = await page.locator('[data-photoreal-readout]').innerText();
  console.log('readout', readout.replace(/\s+/g, ' '));
  await page.addStyleTag({ content: '[data-photoreal-readout]{display:none!important}' });
  // the drive: right toward the edge, then down along it, then a little back
  const plan: [number, string][] = [
    [0.4, ''],
    [0.75, 'KeyD'],
    [1.0, 'KeyS'],
  ];
  const cdp = await context.newCDPSession(page);
  if (stepFps) {
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
    const frames = Math.round(seconds * stepFps);
    let held = '';
    for (let frame = 0; frame < frames; frame++) {
      const t = frame / frames;
      const key = plan.find(([until]) => t < until)?.[1] ?? '';
      if (key !== held) {
        if (held) await page.keyboard.up(held);
        if (key) await page.keyboard.down(key);
        held = key;
      }
      await page.clock.runFor(1000 / stepFps);
      // CDP directly: page.screenshot waits for fonts, which never settles on a paused clock
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      writeFileSync(`${out}/f${String(frame).padStart(4, '0')}.jpg`, Buffer.from(data, 'base64'));
      if (frame % 15 === 0) console.log('frame', frame, '/', frames);
    }
    if (held) await page.keyboard.up(held);
    writeFileSync(`${out}/fps.txt`, String(stepFps));
    await context.close();
    await browser.close();
    process.exit(0);
  }
  // screencast frames at device resolution: much faster than one screenshot per frame
  let frame = 0;
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    writeFileSync(`${out}/f${String(frame++).padStart(4, '0')}.jpg`, Buffer.from(data, 'base64'));
    void cdp.send('Page.screencastFrameAck', { sessionId });
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 92,
    maxWidth: 780,
    maxHeight: 1688,
  });
  const start = Date.now();
  let held = '';
  while ((Date.now() - start) / 1000 < seconds) {
    const t = (Date.now() - start) / 1000 / seconds;
    const key = plan.find(([until]) => t < until)?.[1] ?? '';
    if (key !== held) {
      if (held) await page.keyboard.up(held);
      if (key) await page.keyboard.down(key);
      held = key;
    }
    await page.waitForTimeout(50);
  }
  if (held) await page.keyboard.up(held);
  await cdp.send('Page.stopScreencast');
  const fps = frame / ((Date.now() - start) / 1000);
  writeFileSync(`${out}/fps.txt`, fps.toFixed(2));
  console.log('frames', frame, 'fps', fps.toFixed(2));
  await context.close();
} finally {
  await browser.close();
}
