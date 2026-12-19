// Real in-game captures of the photoreal arena rim (decision 230): the running game on an upright
// phone (390x844, pixel ratio 2), the tank driven to the arena wall by the keyboard and firing along
// it, one picture per depth.
//   bun design/photoreal-lab/ingame/capture_arena_edge.ts <base url> <out dir> <label> [depths]
// <base url> is a running game (`next dev`; use `localhost`, not `127.0.0.1`). Writes
// <out dir>/edge-<label>-d<depth>.png for depth 0, 20, 40 and 60 (or the comma list in [depths]).
// `arena_edge_sheet.py` then puts a before and an after label side by side.
// No hook in the game: the run is steered with the keys W A S D and the mouse (aim and fire), and
// read from the world through React's fibre like the e2e tests do (`e2e/helpers/wide-window.ts`).
// The game runs on Playwright's fake clock, 16 ms a call, so a picture is the same every run.
// Run it as `flock /workspace/build-cache/ian/capture.lock bun ...`: software GL, one at a time.
// Env: EDGE_SIDE=right|left|top|bottom (default right), EDGE_GAP=<field units from the wall>.
import { chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const [
  base = 'http://localhost:3917',
  out = 'edge-out',
  label = 'after',
  depthList = '0,20,40,60',
] = process.argv.slice(2);
const depths = depthList.split(',').map(Number);
mkdirSync(out, { recursive: true });

/** Which side of the arena the tank goes to: the unit vector from the field's centre to the wall. */
const side = ({ right: [1, 0], left: [-1, 0], top: [0, -1], bottom: [0, 1] } as const)[
  (process.env.EDGE_SIDE ?? 'right') as 'right'
];
/** How far from the wall the tank stands, in field units (the field's radius is 423.75). */
const gap = Number(process.env.EDGE_GAP ?? 80);

interface State {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  field: number;
  shots: number;
  frames: number;
  position: string;
  crossing: boolean;
}

/** The world's numbers, read through the same fibre walk the e2e tests use. */
const read = (page: Page, set?: { invulnerable: boolean }) =>
  page.evaluate((set) => {
    type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
    const host = document.querySelector('.game-canvas');
    const key = host && Object.keys(host).find((name) => name.startsWith('__reactFiber$'));
    let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
    for (; fiber; fiber = fiber.return) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const world = fiber.memoizedProps?.world as any;
      if (world && 'mode' in world) {
        if (set) world.invulnerable = set.invulnerable;
        return {
          x: world.player.x,
          y: world.player.y,
          vx: world.player.velocity.x,
          vy: world.player.velocity.y,
          radius: world.field.scale ? 423.75 * world.field.scale : 423.75,
          field: world.field.enemies.length,
          shots: world.bullets.filter((b: { enemy: boolean; dead: boolean }) => !b.enemy && !b.dead)
            .length,
          frames: world.stats.frames,
          position: JSON.stringify(world.mapPosition),
          // The depth jump is a crossing: until it is over the tank's numbers are not the field's.
          crossing:
            !!world.transit ||
            // an overlay (upgrade, pause, win, ...) dims the screen
            world.flow.state !== 'playing' ||
            Math.hypot(world.player.x, world.player.y) >
              423.75 * (world.field.scale ? world.field.scale : 1),
        };
      }
    }
    throw new Error('no run on screen');
  }, set) as Promise<State>;

async function shoot(browser: Awaited<ReturnType<typeof chromium.launch>>, depth: number) {
  // EDGE_DESKTOP=1: a 1280x800 desktop window (pixel ratio 1) in place of the upright phone.
  const desktop = process.env.EDGE_DESKTOP === '1';
  const context = await browser.newContext({
    viewport: desktop ? { width: 1280, height: 800 } : { width: 390, height: 844 },
    deviceScaleFactor: desktop ? 1 : 2,
    isMobile: !desktop,
    hasTouch: !desktop,
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    // The fake clock goes in before the page starts; it flows like the real one until it is held.
    await page.clock.install();
    await page.goto(`${base}/?photoreal=1&depth=${depth}`);
    await page.getByRole('button', { name: 'Play' }).click();
    const play = page.getByRole('button', { name: 'Play', exact: true });
    await play.waitFor({ timeout: 120000 });
    for (let i = 0; i < 120 && !(await play.isEnabled()); i++) await page.waitForTimeout(500);
    await play.click();
    await page.locator('.game-canvas canvas').waitFor({ timeout: 120000 });
    await page
      .locator('#map-description')
      .filter({ hasText: `Position (${depth}, 0)` })
      .waitFor({ state: 'attached', timeout: 120000 });
    // The readout is the test's own overlay, not part of the picture.
    await page.addStyleTag({ content: '[data-photoreal-readout]{display:none !important}' });
    // Arrival and the pictures loading, with the clock flowing; then it is held.
    await page.waitForTimeout(12000);
    // A deep field has enemies; the tank takes no damage so the picture is not a death screen.
    await read(page, { invulnerable: true });
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 15000);
    await page.clock.runFor(16);

    const box = (await page.locator('.game-canvas canvas').boundingBox())!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Aim along the wall, leaning a little toward it: the shots run beside the rim and reach it
    // further on. "Along" is the side's tangent (counter-clockwise), "toward" its normal.
    const tangent = { x: -side[1], y: side[0] };
    const lean = Number(process.env.EDGE_LEAN ?? 0.3);
    const aim = {
      x: centre.x + 300 * (tangent.x + lean * side[0]),
      y: centre.y + 300 * (tangent.y + lean * side[1]),
    };
    await page.mouse.move(aim.x, aim.y);
    await page.mouse.down();

    // Where the tank should stand: `gap` units inside the wall, on the chosen side.
    let held = new Set<string>();
    const keyFor = (axis: 'x' | 'y', u: number) =>
      u > 8 ? (axis === 'x' ? 'KeyD' : 'KeyS') : u < -8 ? (axis === 'x' ? 'KeyA' : 'KeyW') : '';
    const press = async (want: Set<string>) => {
      for (const key of held) if (!want.has(key)) await page.keyboard.up(key);
      for (const key of want) if (!held.has(key)) await page.keyboard.down(key);
      held = want;
    };
    let settled = 0,
      tick = 0,
      state = await read(page);
    const picture = `${out}/edge-${label}-d${depth}.png`;
    const cdp = await context.newCDPSession(page);
    for (; tick < 900; tick++) {
      await page.clock.runFor(16);
      state = await read(page);
      if (state.radius > 520 && process.env.EDGE_ANY_SIZE !== '1')
        // a much larger field than the usual one (radius 424): no like-for-like picture, try again
        throw new Error(`field too large (radius ${state.radius.toFixed(0)})`);
      if (state.crossing) {
        // still arriving (the depth jump), or already over the wall: no keys, wait
        settled = 0;
        await press(new Set());
        continue;
      }
      const want = new Set<string>();
      const goal = { x: side[0] * (state.radius - gap), y: side[1] * (state.radius - gap) };
      // Steer on the axis that matters; the other axis is held at 0 so the tank does not drift along.
      for (const axis of ['x', 'y'] as const) {
        const u =
          (goal[axis] - state[axis]) - 12 * (axis === 'x' ? state.vx : state.vy);
        const k = keyFor(axis, u);
        if (k) want.add(k);
      }
      await press(want);
      const near =
        Math.hypot(state.x - goal.x, state.y - goal.y) < 14 && Math.hypot(state.vx, state.vy) < 0.6;
      settled = near ? settled + 1 : 0;
      // Settled at the wall for a while, with a few of the tank's own shots in the air. The start
      // tank fires slowly: with two shots in the air the picture is taken after a while, with
      // fewer at the latest after 260 settled ticks.
      if (
        settled > 25 &&
        (state.shots >= 3 || (state.shots >= 2 && settled > 50) || settled > 260)
      )
        break;
      if (tick % 100 === 0)
        console.log('tick', tick, 'x', state.x.toFixed(0), 'y', state.y.toFixed(0), 'shots', state.shots);
    }
    await press(new Set());
    if (settled <= 25 || state.shots < 2) console.log('WARNING not settled or few shots', state);
    // A picture straight from the page's compositor: with the clock held `page.screenshot` can wait
    // for a frame that never comes.
    await page.clock.runFor(16);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(picture, Buffer.from(data, 'base64'));
    console.log('wrote', picture, 'tick', tick, 'shots', state.shots, 'at', state.x.toFixed(0), state.y.toFixed(0));
    await page.mouse.up();
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({
  executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const depth of depths)
    for (let attempt = 1; ; attempt++)
      try {
        await shoot(browser, depth);
        break;
      } catch (error) {
        // Software GL is slow; a start that timed out is tried once more.
        if (attempt >= Number(process.env.EDGE_TRIES ?? 3)) throw error;
        console.log('retry', depth, (error as Error).message.split('\n')[0]);
      }
} finally {
  await browser.close();
}
