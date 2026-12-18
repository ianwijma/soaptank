// Real in-game captures of the photoreal pinch-off journey (docs/photoreal-journey-spec.md, package 7b):
// the running game, an upright phone, one crossing steered by the keyboard from a depth jump.
//   bun design/photoreal-lab/ingame/capture_journey.ts <base url> <out dir> <what> [depths] [dpr]
// <base url> is a running game (`next dev` or `next start`); use `localhost`, not `127.0.0.1`, with
// `next dev`. <what>:
//   stills   six moments (press, neck, pinch off, travel, join, ring on) of the journey at each depth,
//            and the same six progress points of today's crossing (the build without `?photoreal`),
//            as <out>/stills-d<depth>/{journey,today}-<n>-<name>.png plus moments.json
//   video    one crossing per depth, one picture per rule step, as <out>/video-d<depth>/f<n>.png
// The game is run on Playwright's fake clock, 16 ms a call, so a crossing is step accurate and the same
// every time; the journey's own counters (`window.__soaptankJourney`, set by the probe flag) say which
// step a picture is. `journey_sheet.py` then makes `journey.webp` and `journey.mp4`.
// Starts headless Chromium (software GL, like the e2e tests) and closes it at the end.
import { chromium, type Browser, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const [
  base = 'http://localhost:3417',
  out = 'journey-out',
  what = 'stills',
  depthList = '0,40',
  dprArg = '3',
] = process.argv.slice(2);
const depths = depthList.split(',').map(Number);
const dpr = Number(dprArg);
mkdirSync(out, { recursive: true });

/** The journey's own probe (see `index.ts`): what the picture shows. */
interface Probe {
  phase: string;
  age: number;
  planned: number;
  tiny: number;
  events: { pinch: number; touch: number; pop: number; mergeEnd: number } | null;
  rb: number;
  bump: number;
}

const smootherstep = (t: number) => t * t * t * (t * (6 * t - 15) + 10);

async function open(browser: Browser, depth: number, photoreal: boolean, scale = dpr) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: scale,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  await context.addInitScript(() => {
    (window as unknown as { __soaptankJourneyProbe: boolean }).__soaptankJourneyProbe = true;
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('console error', m.text().slice(0, 300));
  });
  // The fake clock goes in before the page starts, so the game's frames run on it; it flows like
  // the real one until it is paused for the crossing.
  await page.clock.install();
  await page.goto(`${base}/?${photoreal ? 'photoreal=1&' : ''}depth=${depth}`);
  await page.getByRole('button', { name: 'Play' }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.waitFor({ timeout: 120000 });
  for (let i = 0; i < 120 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
  await play.click();
  await page.locator('.game-canvas canvas').waitFor({ timeout: 120000 });
  // The readout is the test's own overlay, not part of the picture.
  await page.addStyleTag({ content: '[data-photoreal-readout]{display:none !important}' });
  // Arrival, the light settling and the pictures loading, with the clock flowing; then it is held.
  await page.waitForTimeout(12000);
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 15000);
  await page.clock.runFor(16);
  return { context, page };
}

/**
 * A picture of the page. With the clock held a screenshot sometimes waits for a frame that never
 * comes: one more 16 ms call makes one, and the picture is tried again.
 */
async function snap(page: Page, path: string) {
  // A loaded machine with software GL takes minutes for one picture: the timeout is long.
  for (let attempt = 1; ; attempt++)
    try {
      await page.screenshot({ path, timeout: 300000 });
      return;
    } catch (error) {
      if (attempt >= 4) throw error;
      await page.clock.runFor(16);
    }
}

const probe = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __soaptankJourney?: Probe | null }).__soaptankJourney ?? null,
  );
const position = (page: Page) => page.locator('#map-description').innerText();

interface Moment {
  name: string;
  tick: number;
  age: number;
  /** How far along the way the tank is (0..1): the same progress point is shot in today's crossing. */
  progress: number;
}

/** The photoreal crossing, shot at six moments (or on every rule step with `every`). */
async function journey(browser: Browser, depth: number, dir: string, every = false) {
  const { context, page } = await open(browser, depth, true, every ? Math.min(dpr, 2) : dpr);
  mkdirSync(dir, { recursive: true });
  const moments: Moment[] = [];
  const done = new Set<string>();
  let tick = 0,
    jumpTick = -1,
    lastStep = -1,
    arriveTick = -1,
    lastPhase = '',
    frame = 0;
  await page.keyboard.down('KeyD');
  try {
    for (; tick < 4000; tick++) {
      await page.clock.runFor(16);
      const j = await probe(page);
      // JOURNEY_FROM=<tick> (video only): one picture per rule step (0.8 steps a 16 ms tick) from that
      // tick on, the run up to the wall included, until JOURNEY_TAIL (default 75) steps after arrival.
      // Without it the video starts at the jump. Logs the tick of each change of phase.
      if (every && process.env.JOURNEY_FROM !== undefined) {
        if (j && j.phase !== lastPhase) {
          lastPhase = j.phase;
          console.log('phase', j.phase, 'tick', tick, 'next frame', frame, 'age', j.age.toFixed(2));
        }
        if (j && j.phase !== 'press' && jumpTick < 0) jumpTick = tick;
        if (j && j.age >= j.planned && j.planned > 0 && arriveTick < 0) {
          arriveTick = tick;
          console.log('arrival (age >= planned) tick', tick, 'next frame', frame);
        }
        const key = Math.floor(tick * 0.8);
        if (tick >= Number(process.env.JOURNEY_FROM) && key !== lastStep) {
          lastStep = key;
          await snap(page, `${dir}/f${String(frame++).padStart(4, '0')}.png`);
        }
        const tail = Number(process.env.JOURNEY_TAIL ?? 75);
        if (arriveTick >= 0 && tick > arriveTick + tail / 0.8) break;
        continue;
      }
      if (!j) continue;
      if (j.phase !== 'press' && jumpTick < 0) jumpTick = tick;
      const progress = j.phase === 'press' ? 0 : smootherstep(Math.min(1, j.age / j.planned));
      const shoot = async (name: string) => {
        if (done.has(name)) return;
        done.add(name);
        const n = String(done.size).padStart(2, '0');
        const file = `${dir}/journey-${n}-${name}.png`;
        await snap(page, file);
        moments.push({ name, tick, age: j.age, progress });
        console.log('shot', name, tick, j.phase, j.age.toFixed(1));
      };
      if (every) {
        const step = j.phase === 'press' ? -1 : Math.floor(j.age);
        // JOURNEY_STRIDE=2 takes every second step (the video then plays each at two steps' length).
        const stride = Math.max(1, Number(process.env.JOURNEY_STRIDE ?? 1));
        if (j.phase !== 'press' && step !== lastStep && step % stride === 0) {
          lastStep = step;
          await snap(page, `${dir}/f${String(frame++).padStart(4, '0')}.png`);
        }
        if (j.phase === 'ring' && j.age > j.planned + 24) break;
        continue;
      }
      const e = j.events;
      // The journey layer is off before the jump: the first moment is the press the motion package
      // draws, one step before the journey takes over from it.
      if (j.age >= 1) await shoot('press');
      if (e && j.phase !== 'ring' && j.age >= e.pinch * 0.8 && j.age < e.pinch) await shoot('neck');
      if (e && j.age >= e.pinch + 5) await shoot('pinch off');
      if (e && j.age >= (e.pinch + e.touch) / 2) await shoot('travel');
      if (e && j.age >= e.pop + 4) await shoot('join');
      if (j.phase === 'ring' && j.age >= j.planned + 25) await shoot('ring on');
      if (done.size === 6) break;
    }
  } finally {
    await page.keyboard.up('KeyD');
  }
  console.log('journey depth', depth, 'jump tick', jumpTick, 'ticks', tick, 'frames', frame);
  await context.close();
  return { moments, jumpTick };
}

/** Today's crossing (no `?photoreal`), shot at the progress points of the journey's moments. */
async function today(
  browser: Browser,
  depth: number,
  dir: string,
  moments: Moment[],
  jumpTick: number,
) {
  const { context, page } = await open(browser, depth, false);
  mkdirSync(dir, { recursive: true });
  // The rules' ordinary crossing eases 9 % of the rest a step to within 5 px: progress p after n steps
  // is 1 - 0.91^n. A fake-clock call is 16 ms, 0.8 of a step.
  const stepsFor = (p: number) => Math.round(Math.log(1 - Math.min(p, 0.995)) / Math.log(0.91));
  const wanted = moments.map((m, i) => ({
    name: m.name,
    n: String(i + 1).padStart(2, '0'),
    tick: m.name === 'press' ? m.tick : jumpTick + Math.round(stepsFor(m.progress) / 0.8),
    progress: m.progress,
  }));
  await page.keyboard.down('KeyD');
  try {
    let next = 0;
    const last = Math.max(...wanted.map((w) => w.tick));
    for (let tick = 0; tick <= last && next < wanted.length; tick++) {
      await page.clock.runFor(16);
      for (; next < wanted.length && wanted[next]!.tick <= tick; next++) {
        const w = wanted[next]!;
        await snap(page, `${dir}/today-${w.n}-${w.name}.png`);
        console.log('today', w.name, tick, await position(page));
      }
    }
  } finally {
    await page.keyboard.up('KeyD');
  }
  await context.close();
}

/**
 * The tank runs at the wall, then turns back before the jump: the press the motion package draws
 * (no journey, no bubble) and its spring-back. `jumpTick` is the tick the same run jumps on. With
 * `every` it takes a picture every `stride` ticks (the video's turn-back clip); else two stills.
 */
async function turnBack(
  browser: Browser,
  depth: number,
  dir: string,
  jumpTick: number,
  every: boolean,
) {
  const { context, page } = await open(browser, depth, true, every ? Math.min(dpr, 2) : dpr);
  mkdirSync(dir, { recursive: true });
  // The tank keeps its momentum after the key goes up: at `release` (about 20 ticks before the jump
  // would happen) D is let go and the opposite key, A, is held for BACK ticks to turn it back.
  const release = jumpTick - Number(process.env.JOURNEY_RELEASE ?? 20);
  const back = Number(process.env.JOURNEY_BACK ?? 35);
  const stride = Math.max(1, Number(process.env.JOURNEY_STRIDE ?? 3));
  let frame = 0,
    left = false;
  await page.keyboard.down('KeyD');
  try {
    for (let tick = 0; tick < release + back + 40; tick++) {
      if (tick === release) {
        await page.keyboard.up('KeyD');
        await page.keyboard.down('KeyA');
      }
      if (tick === release + back) await page.keyboard.up('KeyA');
      await page.clock.runFor(16);
      const j = await probe(page);
      if (j && !left) {
        left = true;
        console.log('turn-back: the journey began at tick', tick, '(release earlier)');
      }
      if (every) {
        if (tick >= release - 24 && (tick - release) % stride === 0)
          await snap(page, `${dir}/f${String(frame++).padStart(4, '0')}.png`);
      } else if (tick === release + 4) await snap(page, `${dir}/journey-00-contact.png`);
      else if (tick === release + back + 10) await snap(page, `${dir}/journey-00-spring back.png`);
    }
  } finally {
    await page.keyboard.up('KeyD').catch(() => {});
    await page.keyboard.up('KeyA').catch(() => {});
  }
  console.log('turn-back depth', depth, 'release tick', release, 'journey began', left);
  await context.close();
}

const browser = await chromium.launch({
  executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
  // Opt-in real GPU: PHOTOREAL_GPU=1. Default stays SwiftShader (software GL).
  args:
    process.env.PHOTOREAL_GPU === '1'
      ? ['--no-sandbox', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu']
      : ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
if (process.env.PHOTOREAL_GPU === '1') {
  // A silent fall back to SwiftShader is a failure: print the renderer and stop.
  const probe = await browser.newPage();
  const renderer = await probe.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'no webgl';
  });
  await probe.close();
  console.log('WebGL renderer:', renderer);
  if (/swiftshader|no webgl/i.test(renderer)) {
    console.error('PHOTOREAL_GPU=1 but the renderer is software; stopping.');
    await browser.close();
    process.exit(1);
  }
}
try {
  for (const depth of depths) {
    if (what === 'video') {
      const { jumpTick } = await journey(browser, depth, `${out}/video-d${depth}`, true);
      // JOURNEY_TURNBACK=1: the clip of a tank that runs at the wall and turns back (depth 0 only).
      if (process.env.JOURNEY_TURNBACK === '1' && depth === 0)
        await turnBack(browser, depth, `${out}/turnback-d${depth}`, jumpTick, true);
      continue;
    }
    const dir = `${out}/stills-d${depth}`;
    const { moments, jumpTick } = await journey(browser, depth, dir);
    writeFileSync(`${dir}/moments.json`, JSON.stringify({ depth, jumpTick, moments }, null, 1));
    if (process.env.JOURNEY_CONTACT !== '0') await turnBack(browser, depth, dir, jumpTick, false);
    if (what === 'stills' && process.env.JOURNEY_TODAY !== '0')
      await today(browser, depth, dir, moments, jumpTick);
  }
} finally {
  await browser.close();
}
