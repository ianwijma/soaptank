// A ~6 s phone video of the photoreal arena being cleared (decisions 230 and 231): the last enemy
// of an arena dies, the XP flies to the tank and the arena's rim reacts. It is the run's first new
// field (`stats.visited` is 1), inside the first three that pulse.
//   bun design/photoreal-lab/ingame/capture_arena_cleared.ts <base url> <out dir> [seconds]
// <base url> is a running game (`next dev`; use `localhost`, not `127.0.0.1`). Writes
// <out dir>/arena-cleared.mp4 (H.264, 780 x 1688: the phone's 390 x 844 at pixel ratio 2, 30 fps)
// and <out dir>/arena-cleared-sheet.png (six frames, labelled), plus the frames in
// <out dir>/arena-cleared-frames/. Needs ffmpeg and python3 with Pillow.
// No hook in the game: the tank is steered with the keyboard (cross into the next field, then to
// its wall) and the enemies are killed with the world's own `kill`, reached through React's fibre
// like the e2e tests do (`e2e/helpers/wide-window.ts`), so the game itself completes the field,
// drops the XP and pulls it to the tank. The game runs on Playwright's fake clock, one video frame
// per 1/30 s of game time, so slow software rendering does not show in the video.
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: software GL, one at a time.
import { chromium, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [base = 'http://localhost:3917', out = 'cleared-out', secondsArg = '6'] =
  process.argv.slice(2);
const seconds = Number(secondsArg);
const FPS = 30;
const frames = Math.round(seconds * FPS);
/** Frame at which every enemy but one dies, and the frame the last one dies. */
const KILL_OTHERS = Math.round(0.8 * FPS);
const KILL_LAST = Math.round(1.8 * FPS);
const framesDir = `${out}/arena-cleared-frames`;
rmSync(framesDir, { recursive: true, force: true });
mkdirSync(framesDir, { recursive: true });

interface State {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  enemies: number;
  cleared: boolean;
  visited: number;
  moving: boolean;
  frames: number;
  col: number;
  pickups: number;
}

type Action = 'none' | 'invulnerable' | 'killOthers' | 'killLast';

/** The world's numbers (and the few things done to it), through the same fibre walk as the e2e tests. */
const world = (page: Page, action: Action = 'none') =>
  page.evaluate((action) => {
    type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
    const host = document.querySelector('.game-canvas');
    const key = host && Object.keys(host).find((name) => name.startsWith('__reactFiber$'));
    let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
    for (; fiber; fiber = fiber.return) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = fiber.memoizedProps?.world as any;
      if (w && 'mode' in w) {
        if (action === 'invulnerable') w.invulnerable = true;
        if (action === 'killOthers' || action === 'killLast') {
          // The last one is the live enemy farthest from the tank that is still on the screen (390 x
          // 844 field units), so the XP has a way to fly in view; else the nearest one.
          const live = w.field.enemies.filter((e: { dead: boolean }) => !e.dead);
          const onScreen = live.filter(
            (e: { x: number; y: number }) =>
              Math.abs(e.x - w.player.x) < 170 && Math.abs(e.y - w.player.y) < 380,
          );
          const far = (e: { x: number; y: number }) => Math.hypot(e.x - w.player.x, e.y - w.player.y);
          const last = (onScreen.length ? onScreen : live).sort(
            (a: { x: number; y: number }, b: { x: number; y: number }) => far(b) - far(a),
          )[0];
          for (const e of live)
            if ((action === 'killLast') === (e === last)) w.kill(e);
        }
        return {
          x: w.player.x,
          y: w.player.y,
          vx: w.player.velocity.x,
          vy: w.player.velocity.y,
          radius: w.field.scale ? 423.75 * w.field.scale : 423.75,
          enemies: w.field.enemies.filter((e: { dead: boolean }) => !e.dead).length,
          cleared: w.field.cleared === true,
          visited: w.stats.visited,
          moving: !!w.transit,
          frames: w.stats.frames,
          col: w.mapPosition.col,
          pickups: w.runtimeFor(w.field).pickups.length,
        };
      }
    }
    throw new Error('no run on screen');
  }, action) as Promise<State>;

const browser = await chromium.launch({
  executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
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
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  // The fake clock goes in before the page starts; it flows like the real one until it is held.
  await page.clock.install();
  await page.goto(`${base}/?photoreal=1`);
  await page.getByRole('button', { name: 'Play' }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.waitFor({ timeout: 120000 });
  for (let i = 0; i < 120 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
  await play.click();
  await page.locator('.game-canvas canvas').waitFor({ timeout: 120000 });
  await page.addStyleTag({ content: '[data-photoreal-readout]{display:none !important}' });
  await page.waitForTimeout(10000);
  await world(page, 'invulnerable');

  // Into the next field to the right (a field with enemies), the clock flowing.
  await page.keyboard.down('KeyD');
  let s = await world(page);
  for (let i = 0; i < 600 && !(s.col === 1 && !s.moving && s.enemies > 0); i++) {
    await page.waitForTimeout(250);
    s = await world(page);
  }
  await page.keyboard.up('KeyD');
  console.log('arrived', JSON.stringify(s));
  if (s.col !== 1 || s.enemies === 0) throw new Error('no field with enemies to clear');
  await page.waitForTimeout(1500);

  // Hold the clock; from here every call is one step of game time.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 15000);
  const tick = (ms: number) => page.clock.runFor(ms);
  await tick(16);

  // The tank stands 90 units from the left wall (the one it came through), keys only.
  let held = new Set<string>();
  const hold = async (want: Set<string>) => {
    for (const key of held) if (!want.has(key)) await page.keyboard.up(key);
    for (const key of want) if (!held.has(key)) await page.keyboard.down(key);
    held = want;
  };
  const steer = async (st: State) => {
    const goal = { x: -(st.radius - 90), y: 0 };
    const want = new Set<string>();
    const ux = goal.x - st.x - 12 * st.vx,
      uy = goal.y - st.y - 12 * st.vy;
    if (ux > 8) want.add('KeyD');
    if (ux < -8) want.add('KeyA');
    if (uy > 8) want.add('KeyS');
    if (uy < -8) want.add('KeyW');
    await hold(want);
    return Math.hypot(st.x - goal.x, st.y - goal.y) < 14 && Math.hypot(st.vx, st.vy) < 0.6;
  };
  let settled = 0;
  for (let i = 0; i < 700 && settled < 20; i++) {
    await tick(16);
    s = await world(page);
    settled = (await steer(s)) ? settled + 1 : 0;
  }
  console.log('at the wall', JSON.stringify(s));

  // The video: one frame per 1/30 s of game time. CDP directly: page.screenshot waits for fonts,
  // which never settles on a held clock.
  const cdp = await context.newCDPSession(page);
  for (let frame = 0; frame < frames; frame++) {
    if (frame === KILL_OTHERS) {
      s = await world(page, 'killOthers');
      console.log('frame', frame, 'others killed, enemies left', s.enemies);
    }
    if (frame === KILL_LAST) {
      s = await world(page, 'killLast');
      console.log('frame', frame, 'last killed, enemies left', s.enemies);
    }
    await tick(1000 / FPS);
    s = await world(page);
    await steer(s);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 93 });
    writeFileSync(`${framesDir}/f${String(frame).padStart(4, '0')}.jpg`, Buffer.from(data, 'base64'));
    if (frame % 15 === 0 || frame === KILL_LAST + 2)
      console.log(
        'frame', frame, 'enemies', s.enemies, 'cleared', s.cleared, 'visited', s.visited,
        'pickups', s.pickups,
      );
  }
  await hold(new Set());
  await context.close();
} finally {
  await browser.close();
}

writeFileSync(
  `${framesDir}/marks.json`,
  JSON.stringify({ fps: FPS, frames, killOthers: KILL_OTHERS, killLast: KILL_LAST }),
);
const mp4 = `${out}/arena-cleared.mp4`;
execFileSync(
  'ffmpeg',
  [
    '-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', `${framesDir}/f%04d.jpg`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', mp4,
  ],
  { stdio: 'inherit' },
);
console.log('wrote', mp4);
const sheet = resolve(dirname(fileURLToPath(import.meta.url)), 'arena_cleared_sheet.py');
execFileSync('python3', [sheet, framesDir, `${out}/arena-cleared-sheet.png`], { stdio: 'inherit' });
