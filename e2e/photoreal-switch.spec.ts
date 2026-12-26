import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { contextsAtRest, expectFewContexts } from './helpers/contexts';
import { gamePicture } from './helpers/game-picture';
import { enterRunFromLanding, useRealPictures, useRealRenderer } from './helpers/photoreal';
import { openGame } from './helpers/journey/app';
import { openSettings, openSettingsGroup } from './helpers/journey/settings';
import { waitForMainMenu } from './helpers/main-menu';
import { withWorld } from './helpers/wide-window';

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });
test.beforeEach(({ page }) => useRealRenderer(page));

const readout = (page: Page) => page.locator('[data-photoreal-readout]');
const position = (page: Page) => page.locator('#map-description');

/**
 * Shrinks the window for the specs that wait on the run itself (a depth jump, a crossing). CI draws
 * with software GL, so a frame costs time in proportion to its pixels, and the rules count frames,
 * not seconds: at 1200x1000 a 4-core runner drew 1 to 2 frames a second, and every wait on the run
 * (and every click, which waits for stable frames) took ten times as long. At 600x400 (one of the
 * window shapes the game supports) the same 4 cores give 13 to 31 frames a second. Issue 454.
 */
const smallWindow = (page: Page) => page.setViewportSize({ width: 600, height: 400 });

/** The `/photoreal/` files a page asked for (the chunk's own name is not one). */
const pictureRequests = (urls: string[]) =>
  urls.filter((url) => new URL(url).pathname.startsWith('/photoreal/'));

/**
 * A new run in a tab that already has a saved run (a New-look run saves): the menu then offers
 * Continue, and a new run goes through New game, its confirmation and PLAY.
 */
async function enterNewRunAgain(page: Page, url: string) {
  await page.goto(url);
  await passStartScreen(page);
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'New game', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Start a new game?', exact: true })
    .getByRole('button', { name: 'NEW GAME', exact: true })
    .click();
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
}

/** The run save of slot 1 as the browser stores it, or null while there is none. */
const savedRun = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase | null>((resolve) => {
      const open = indexedDB.open('soaptank.runs');
      // Only the game may make it: one made here would have no store, and the game would keep it.
      open.onupgradeneeded = () => open.transaction!.abort();
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
    });
    if (!database) return null;
    const text = await new Promise<string | undefined>((resolve, reject) => {
      const get = database.transaction('runs').objectStore('runs').get('1.current');
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    database.close();
    return text ?? null;
  });

/** Picks Classic in the settings, as a player does while the row is still there (step 13). */
async function chooseClassic(page: Page) {
  await openGame(page);
  await openSettings(page);
  await openSettingsGroup(page, 'Picture');
  await page
    .getByRole('dialog', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Classic', exact: true })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-look', 'classic');
}

test('Look Classic: no photoreal module, request, readout or storage', async ({ page }) => {
  await chooseClassic(page);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await enterRunFromLanding(page, '/');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBeUndefined();
  await expect(readout(page)).toHaveCount(0);
  // The files of `/photoreal/` come with every start now (decision 277); the code does not.
  expect(requests.filter((url) => /\/photoreal[.-][^/]*\.js/i.test(url))).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.photoreal'))).toBeNull();
});

test('Look Classic with ?photoreal=1: still no photoreal module, request or readout', async ({
  page,
}) => {
  await chooseClassic(page);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await enterRunFromLanding(page, '/?photoreal=1');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBeUndefined();
  await expect(readout(page)).toHaveCount(0);
  // (The files of `/photoreal/` come with every start, decision 277; the code does not.)
  expect(requests.filter((url) => /\/photoreal[.-][^/]*\.js/i.test(url))).toEqual([]);
});

test('Look New, no parameter: photoreal is attached, there is no readout and the run saves', async ({
  page,
}) => {
  await enterRunFromLanding(page, '/');
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);
  // The HUD came with the first photoreal picture.
  await expect(page.getByLabel('Tank health')).toBeAttached();
  await page.waitForTimeout(1500);
  await expect(readout(page)).toHaveCount(0);
  await expect(page.locator('[data-depth]')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.photoreal'))).toBeNull();
  // The start of the run is a save moment of its own.
  await expect.poll(() => savedRun(page), { timeout: 15000 }).not.toBeNull();
});

// Two tests that a failing photoreal file drops to the New look are gone: decisions 275 and 277 end
// that way out. A file that does not load is tried again without end and the start screen waits
// (`loading-states.spec.ts`). `enterNewRunAgain` below is still used by other tests.

test('Look Classic chosen while paused replaces the held photoreal picture at once', async ({
  page,
}) => {
  test.setTimeout(120000);
  await smallWindow(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await enterRunFromLanding(page, '/');
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);
  await page.waitForTimeout(3000);
  await page.keyboard.press('Escape');
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible();
  // The picture held behind the pause screen is the photoreal one.
  await expect.poll(() => withWorld(page, (world) => world.mode)).toBe('paused');
  const held = await gamePicture(page);
  await paused.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await openSettingsGroup(page, 'Picture');
  await settings.getByRole('button', { name: 'Classic', exact: true }).click();
  // Still paused: photoreal is gone, and the canvas shows a new picture, not the held film.
  expect(await withWorld(page, (world) => world.mode)).toBe('paused');
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 10000 })
    .toBeUndefined();
  await expect
    .poll(async () => (await gamePicture(page)).equals(held), { timeout: 10000 })
    .toBe(false);
  expect(errors).toEqual([]);
});

test('with the switch the readout shows and its numbers change', async ({ page }) => {
  await smallWindow(page);
  await enterRunFromLanding(page, '/?photoreal=1');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  await expect(readout(page)).toHaveAttribute('data-photoreal-readout', '');
  await expect(readout(page)).toHaveAttribute('aria-hidden', 'true');
  const first = await readout(page).innerText();
  expect(first).toContain('depth 0');
  await expect
    .poll(async () => (await readout(page).innerText()) !== first, { timeout: 4000 })
    .toBe(true);
  // The depth buttons jump for real: the map says where the run now stands.
  // (The readout is `aria-hidden`, so its buttons are found by their data, not by role.)
  // A press the run does not answer (the run is still coming up on a slow runner) is pressed again.
  await expect(async () => {
    await readout(page).locator('button[data-depth="40"]').click();
    await expect(position(page)).toContainText('Position (40, 0)', { timeout: 4000 });
  }).toPass({ timeout: 40000 });
  await expect(readout(page)).toContainText('depth 40');
  await expect(async () => {
    await readout(page).locator('button[data-depth="0"]').click();
    await expect(position(page)).toContainText('Position (0, 0)', { timeout: 4000 });
  }).toPass({ timeout: 40000 });
});

test('an enemy met after a crossing has its gun in its first drawn frame', async ({ page }) => {
  test.setTimeout(150000);
  await smallWindow(page);
  await enterRunFromLanding(page, '/?photoreal=1');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  // An enemy with a gun nobody here carries, waiting in the field to the right: made and put away
  // in one go, so it is never drawn before the crossing.
  // It is the player's own tank with an enemy's gun (4001) in place of its own.
  const uid = await withWorld(page, (world) => {
    const own = world.player.design;
    const design = {
      ...own,
      parts: own.parts.map((part: { type: number }) =>
        part.type >= 2000 ? { ...part, type: 4001 } : part,
      ),
    };
    const enemy = world.spawnEnemy(design, { x: 0, y: 0 });
    const here = world.currentWrapper.enemies;
    here.splice(here.indexOf(enemy), 1);
    world.actorParents.detach(enemy);
    world.cache.store({ col: 1, row: 0, scale: 1, enemies: [enemy] }, 1, 0);
    return enemy.uid as number;
  });
  // Time for its gun to come ahead of it: a few frames each.
  const start = await withWorld(page, (world) => world.stats.frames as number);
  await expect
    .poll(() => withWorld(page, (world) => world.stats.frames as number), { timeout: 60000 })
    .toBeGreaterThan(start + 150);
  await page.evaluate(() => (window.__soaptankGunLog = []));
  await withWorld(page, (world) => world.jump({ x: 1, y: 0 }));
  const drawn = () =>
    page.evaluate(
      (uid) =>
        window.__soaptankGunLog!.filter(([tank]) => tank === uid).map(([, , drawn]) => drawn),
      uid,
    );
  await expect.poll(async () => (await drawn()).length, { timeout: 60000 }).toBeGreaterThan(0);
  expect(await drawn()).not.toContain(false);
});

test('with the switch the reef and arena pictures load, within the 20 MB budget', async ({
  page,
}) => {
  const pictures = new Map<string, number>();
  page.on('response', async (response) => {
    const path = new URL(response.url()).pathname;
    if (!path.startsWith('/photoreal/')) return;
    expect(response.status()).toBe(200);
    pictures.set(path, (await response.body()).length);
  });
  await enterRunFromLanding(page, '/?photoreal=1');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  // The reef is loaded when its list and every piece the list names have come.
  await expect
    .poll(() => pictures.has('/photoreal/reef-pieces.json'), { timeout: 15000 })
    .toBe(true);
  const list = (await (await page.request.get('/photoreal/reef-pieces.json')).json()) as {
    pieces: { file: string }[];
  };
  const wanted = list.pieces.map((piece) => `/photoreal/${piece.file}`);
  expect(wanted.length).toBeGreaterThan(20);
  wanted.push('/photoreal/arena-film.webp');
  await expect
    .poll(() => wanted.filter((path) => pictures.has(path)).length, { timeout: 15000 })
    .toBe(wanted.length);
  // Every file comes at the start now (decision 277), so the budget is the whole download: 20 MB
  // (decision 200).
  const bytes = [...pictures.values()].reduce((sum, n) => sum + n, 0);
  expect(bytes).toBeLessThanOrEqual(20 * 1024 * 1024);
});

// (This one and "a test run saves nothing" were too slow for CI at 1200x1000, issue #457.)
test('?depth=40 starts the run at field (40, 0)', async ({ page }) => {
  test.setTimeout(120000);
  await smallWindow(page);
  await enterRunFromLanding(page, '/?photoreal=1&depth=40');
  await expect(readout(page)).toContainText('depth 40', { timeout: 60000 });
  await expect(position(page)).toContainText('Position (40, 0)', { timeout: 30000 });
});

test('a reload without the parameter keeps the switch and ?photoreal=0 turns photoreal off', async ({
  page,
}) => {
  await enterRunFromLanding(page, '/?photoreal=1');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.photoreal'))).toBe('1');
  await enterRunFromLanding(page, '/');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await enterRunFromLanding(page, '/?photoreal=0');
  await page.waitForTimeout(1500);
  await expect(readout(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBeUndefined();
  expect(pictureRequests(requests)).toEqual([]);
  // The override is kept for the tab, whatever the look.
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.photoreal'))).toBe('0');
  await enterNewRunAgain(page, '/');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBeUndefined();
  expect(pictureRequests(requests)).toEqual([]);
});

test('a test run writes no storage and sends no request but reads', async ({ page }) => {
  await smallWindow(page);
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.method() !== 'HEAD')
      writes.push(`${request.method()} ${request.url()}`);
  });
  await page.goto('/?photoreal=1');
  await passStartScreen(page);
  await waitForMainMenu(page);
  const storage = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
  const before = await storage();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  await readout(page).locator('button[data-depth="20"]').click();
  await expect(position(page)).toContainText('Position (20, 0)', { timeout: 15000 });
  await page.waitForTimeout(1500);
  expect(await storage()).toBe(before);
  expect(writes).toEqual([]);
});

test('the readout collapses to the fps on a tap and opens again', async ({ page }) => {
  await enterRunFromLanding(page, '/?photoreal=1');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  const full = (await readout(page).boundingBox())!;
  await readout(page).locator('[data-photoreal-toggle]').click();
  await expect(readout(page)).toContainText('fps');
  await expect(readout(page).locator('pre')).toBeHidden();
  expect((await readout(page).boundingBox())!.height).toBeLessThan(full.height / 2);
  await readout(page).locator('[data-photoreal-toggle]').click();
  await expect(readout(page).locator('pre')).toBeVisible();
});

test('a test run saves nothing', async ({ page }) => {
  test.setTimeout(120000);
  await smallWindow(page);
  await enterRunFromLanding(page, '/?photoreal=1&depth=20');
  await expect(readout(page)).toContainText('depth 20', { timeout: 60000 });
  await page.waitForTimeout(1500);
  const databases = await page.evaluate(async () => {
    const all = (await indexedDB.databases?.()) ?? [];
    return all.map((database) => database.name);
  });
  if (databases.includes('soaptank.runs')) {
    const slots = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open('soaptank.runs');
          open.onsuccess = () => {
            const database = open.result;
            const count = database.transaction('runs').objectStore('runs').count();
            count.onsuccess = () => {
              database.close();
              resolve(count.result);
            };
          };
          open.onerror = () => resolve(-1);
        }),
    );
    expect(slots).toBe(0);
  }
});

/** The journey's probe (set before the run): its phase and step counters, or null. */
const journeyProbe = (page: Page) => page.evaluate(() => window.__soaptankJourney ?? null);

/**
 * Makes the page note, on every frame, each phase the journey is drawn in. The test cannot do it
 * by polling: the neck lasts 12 steps and the ring 60, which a fast run plays in a fraction of a
 * second, less than the gaps between the checks of an `expect`.
 */
const SEEN_PHASES = '__seenJourneyPhases';
const notePhases = () => {
  const seen = new Set<string>();
  Reflect.set(window, '__seenJourneyPhases', seen);
  const note = () => {
    const phase = window.__soaptankJourney?.phase;
    if (phase) seen.add(phase);
    requestAnimationFrame(note);
  };
  requestAnimationFrame(note);
};
const seenPhases = (page: Page) =>
  page.evaluate((key) => [...(Reflect.get(window, key) as Set<string>)], SEEN_PHASES);

/** Holds D (right) until the journey has arrived and rung on, noting the phases it went through. */
async function crossRight(page: Page, nextPosition: string) {
  await page.evaluate((key) => (Reflect.get(window, key) as Set<string>).clear(), SEEN_PHASES);
  await page.keyboard.down('KeyD');
  try {
    await expect(position(page)).toContainText(`Position (${nextPosition}, 0)`, { timeout: 90000 });
    await expect
      .poll(() => seenPhases(page), { timeout: 120000, intervals: [100] })
      .toContain('ring');
  } finally {
    await page.keyboard.up('KeyD');
  }
  return new Set(await seenPhases(page));
}

test('with the switch a crossing plays the pinch-off journey and arrives, at depth 0 and 60', async ({
  page,
}) => {
  test.setTimeout(300000);
  await smallWindow(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(() => {
    window.__soaptankJourneyProbe = true;
  });
  await page.addInitScript(notePhases);
  for (const depth of [0, 60]) {
    await enterRunFromLanding(page, `/?photoreal=1&depth=${depth}`);
    await expect(readout(page)).toBeVisible({ timeout: 30000 });
    await expect(position(page)).toContainText(`Position (${depth}, 0)`, { timeout: 30000 });
    // The spec is about the journey, not about combat: at depth 60 a seeker kills the idle tank
    // during the crossing and the run sends it back (60, 59, 60, 59; issue 454). The test's own tank
    // is made safe in this page's world only; no rule changes for players.
    await withWorld(page, (world) => {
      world.invulnerable = true;
    });
    // The pictures are in once the arena's wall is drawn by the photoreal module.
    await page.waitForTimeout(4000);
    const seen = await crossRight(page, `${depth + 1}`);
    for (const phase of ['neck', 'travel', 'join', 'ring']) expect(seen).toContain(phase);
    // It arrived in the right field, and the film settles: nothing is left of the journey after it.
    await expect(position(page)).toContainText(`Position (${depth + 1}, 0)`);
    await expect.poll(() => journeyProbe(page), { timeout: 60000, intervals: [100] }).toBeNull();
  }
  expect(errors).toEqual([]);
});

test('a player’s own run, with no switch, draws the pinch-off journey on a crossing too', async ({
  page,
}) => {
  test.setTimeout(180000);
  await smallWindow(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__soaptankJourneyProbe = true;
  });
  await page.addInitScript(notePhases);
  await enterRunFromLanding(page, '/');
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);
  // The rules are the ordinary ones: only the picture has the journey.
  expect(
    await withWorld(page, (world) => {
      world.invulnerable = true;
      return world.journey;
    }),
  ).toBe(false);
  await page.waitForTimeout(4000);
  const seen = await crossRight(page, '1');
  // (The neck is three steps here: a slow machine may draw none of them.)
  for (const phase of ['travel', 'join', 'ring']) expect(seen).toContain(phase);
  await expect.poll(() => journeyProbe(page), { timeout: 60000, intervals: [100] }).toBeNull();
  expect(errors).toEqual([]);
});

test('without photoreal a crossing is today’s slide and no journey code runs', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.addInitScript(() => {
    window.__soaptankJourneyProbe = true;
  });
  await enterRunFromLanding(page, '/?photoreal=0');
  await page.waitForTimeout(1500);
  await page.keyboard.down('KeyD');
  try {
    await expect(position(page)).toContainText('Position (1, 0)', { timeout: 90000 });
    await page.waitForTimeout(1500);
  } finally {
    await page.keyboard.up('KeyD');
  }
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBeUndefined();
  expect(await page.evaluate(() => window.__soaptankJourney)).toBeUndefined();
  // The address itself names `photoreal`, so only the paths count. (The files of `/photoreal/` come
  // with every start, decision 277; the code of the photoreal layer and the journey does not.)
  expect(
    requests.filter((url) => {
      const path = new URL(url).pathname;
      return !path.startsWith('/photoreal/') && /photoreal|journey/i.test(path);
    }),
  ).toEqual([]);
});

test('the journey layer with nothing bent draws the arena edge as the arena film does', async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1200, height: 1000 });
  // The reef's caustics and snow run on the page's clock: once the picture has settled the clock
  // is frozen, so the two screenshots differ only by what the journey layer draws.
  await page.addInitScript(() => {
    const real = performance.now.bind(performance);
    performance.now = () => (window as unknown as { __frozenNow?: number }).__frozenNow ?? real();
  });
  await enterRunFromLanding(page, '/?photoreal=1');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  await page.addStyleTag({ content: '[data-photoreal-readout]{display:none !important}' });
  // The pictures load and the arrival settles: the film is drawn and the picture is still.
  await page.waitForTimeout(12000);
  const canvas = page.locator('.game-canvas canvas');
  const box = (await canvas.boundingBox())!;
  const shoot = async () => page.screenshot({ animations: 'disabled' });
  await page.evaluate(() => {
    (window as unknown as { __frozenNow?: number }).__frozenNow = performance.now();
  });
  await page.waitForTimeout(300);
  const plain = await shoot();
  await page.evaluate(() => {
    window.__soaptankJourneyForce = true;
  });
  await page.waitForTimeout(1500);
  const forced = await shoot();
  // The ring of the wall (the arena is 423.75 px of radius round the tank at the start), without
  // the HUD at the top and the bottom.
  const difference = await page.evaluate(
    async ({ plain, forced, box }) => {
      const load = async (bytes: number[]) => {
        const image = await createImageBitmap(
          new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
        );
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [a, b] = [await load(plain), await load(forced)];
      const scale = a.width / window.innerWidth;
      const cx = (box.x + box.width / 2) * scale,
        cy = (box.y + box.height / 2) * scale,
        radius = 423.75 * scale;
      let max = 0,
        counted = 0;
      for (let y = Math.round(cy - radius - 20 * scale); y < cy + radius + 20 * scale; y++)
        for (let x = Math.round(cx - radius - 20 * scale); x < cx + radius + 20 * scale; x++) {
          if (x < 0 || y < 0 || x >= a.width || y >= a.height) continue;
          if (y < 130 * scale || y > a.height - 110 * scale) continue;
          const d = Math.hypot(x - cx, y - cy);
          if (d < radius - 90 * scale || d > radius + 20 * scale) continue;
          counted++;
          const i = (y * a.width + x) * 4;
          for (let c = 0; c < 3; c++)
            max = Math.max(max, Math.abs(a.data[i + c]! - b.data[i + c]!));
        }
      return { max, counted };
    },
    { plain: [...plain], forced: [...forced], box },
  );
  expect(difference.counted).toBeGreaterThan(5000);
  expect(difference.max).toBeLessThanOrEqual(2);
});

/**
 * The page's clock and frames, held by the test: after `__hold()` a frame is drawn only by
 * `__tick()`, a step later, or by `__again()`, for which the clock stands still. The time a frame is
 * given goes on in both: the game leaves out a draw that comes too soon after the last one.
 */
const holdableClock = () => {
  const real = performance.now.bind(performance),
    realFrame = window.requestAnimationFrame.bind(window);
  const queue = new Map<number, FrameRequestCallback>();
  let held = false,
    now = 0,
    frameTime = 0,
    next = 1;
  const frame = () => {
    frameTime += 20;
    const all = [...queue.values()];
    queue.clear();
    for (const callback of all) callback(frameTime);
  };
  performance.now = () => (held ? now : real());
  window.requestAnimationFrame = (callback) => {
    const id = next++;
    queue.set(id, callback);
    if (!held)
      realFrame(() => {
        if (!held && queue.delete(id)) callback(performance.now());
      });
    return id;
  };
  window.cancelAnimationFrame = (id) => void queue.delete(id);
  Object.assign(window, {
    __hold: () => {
      now = frameTime = real();
      held = true;
    },
    __tick: () => {
      now += 20;
      frame();
    },
    __again: frame,
  });
};

for (const depth of [0, 60])
  test(`a crossing keeps the arenas' light, at depth ${depth}: before, on the way and after`, async ({
    page,
  }) => {
    test.setTimeout(300000);
    // One layer unit is one CSS pixel in this window.
    await page.setViewportSize({ width: 1200, height: 1000 });
    await page.addInitScript(holdableClock);
    await page.addInitScript(() => {
      window.__soaptankJourneyProbe = true;
    });
    await enterRunFromLanding(page, `/?photoreal=1&depth=${depth}`);
    await expect(readout(page)).toBeVisible({ timeout: 60000 });
    // Nobody throws the tank back, and no enemy leans on a wall.
    await withWorld(page, (world) => {
      world.invulnerable = true;
      world.currentWrapper.enemies = [];
    });
    await expect(position(page)).toContainText(`Position (${depth}, 0)`, { timeout: 60000 });
    await page.addStyleTag({ content: '[data-photoreal-readout]{display:none !important}' });
    await page.waitForTimeout(6000);
    const tick = () => page.evaluate(() => (window as unknown as { __tick: () => void }).__tick());
    const again = () =>
      page.evaluate(() => (window as unknown as { __again: () => void }).__again());
    const force = (value: boolean | 'off') =>
      page.evaluate((value) => void (window.__soaptankJourneyForce = value), value);
    await page.evaluate(() => (window as unknown as { __hold: () => void }).__hold());
    await tick();
    const box = (await page.locator('.game-canvas canvas').boundingBox())!;

    /**
     * The share of the pixels that differ between this moment as it is drawn and with the arena film
     * in the journey's place, away from the tank's way, in the arena the tank is in or comes to:
     * the whole of it with its wall and halo, or only its inside, where no bend of the film reaches.
     */
    const difference = async (
      part: 'whole' | 'inside',
      journey: boolean,
      plain: boolean | 'off',
    ) => {
      const shots: string[] = [];
      // The world stands still too; one frame of that, and nothing is between two places any more.
      await withWorld(page, (world) => void (world.step = () => {}));
      await again();
      for (const value of [journey, plain]) {
        await force(value);
        await again();
        shots.push((await page.screenshot()).toString('base64'));
      }
      await force(false);
      await withWorld(page, (world) => void delete world.step);
      const arena = await withWorld(page, (world) => {
        const { x, y } = world.transit?.offset ?? { x: 0, y: 0 };
        const { scale } = world.transit?.next ?? world.currentWrapper;
        return { x: x - world.player.x, y: y - world.player.y, r: 423.75 * scale };
      });
      return page.evaluate(
        async ({ shots, arena, box, deep }) => {
          const [a, b] = await Promise.all(
            shots.map(async (png) => {
              const bytes = Uint8Array.from(atob(png), (letter) => letter.charCodeAt(0));
              const image = await createImageBitmap(new Blob([bytes]));
              const canvas = new OffscreenCanvas(image.width, image.height);
              const context = canvas.getContext('2d')!;
              context.drawImage(image, 0, 0);
              return context.getImageData(0, 0, image.width, image.height);
            }),
          );
          const cx = box.x + box.width / 2,
            cy = box.y + box.height / 2;
          let differ = 0,
            counted = 0,
            /** The same round the tank, where the journey's own bubble is. */
            bubble = 0;
          for (let y = 130; y < a!.height - 110; y++)
            for (let x = 0; x < a!.width; x++) {
              const px = x - cx,
                py = y - cy;
              const i = (y * a!.width + x) * 4;
              let d = 0;
              for (let c = 0; c < 3; c++)
                d = Math.max(d, Math.abs(a!.data[i + c]! - b!.data[i + c]!));
              if (Math.hypot(px, py) < 60) bubble = Math.max(bubble, d);
              // The crossing goes up: the tank, its bubble and the bends are on this column.
              if (Math.abs(px) < 200) continue;
              if (arena.r - Math.hypot(px - arena.x, py - arena.y) < deep) continue;
              counted++;
              // (The bright line of a very large wall, 2 px wide, rounds to 3 to 5 levels apart.)
              if (d > 8) differ++;
            }
          return { differ: differ / Math.max(counted, 1), counted, bubble };
        },
        { shots, arena, box, deep: part === 'whole' ? -20 : 0.3 * arena.r },
      );
    };
    const same = (result: { differ: number; counted: number }) => {
      expect(result.counted).toBeGreaterThan(2000);
      expect(result.differ).toBeLessThan(0.0005);
    };
    /** Lets the rules run on without drawing, then draws two steps. */
    const run = async (steps: number) => {
      await withWorld(
        page,
        (world, steps) => {
          const idle = { move: { x: 0, y: 0 }, held: { x: false, y: false } };
          for (let i = 0; i < steps; i++)
            world.step({ ...idle, fire: false, secondary: false, aim: { x: 375, y: 225 } });
        },
        steps,
      );
      await tick();
      await tick();
    };

    // Just before: the journey's layer with nothing bent, against the arena film.
    same(await difference('whole', true, false));
    // On the way, close to the next arena, whose film nothing has bent yet. (The crossing starts at
    // the wall, as a player's does.)
    await withWorld(page, (world) => {
      world.shiftFieldObjects({ x: 0, y: -423.75 * world.currentWrapper.scale });
      world.jump({ x: 0, y: -1 });
      world.transit.next.enemies = [];
    });
    await tick();
    const planned = await withWorld(page, (world) => world.transit.plannedSteps as number);
    // (Two steps of `run`, one before it, and one that the measurement's own frame blends in.)
    await run((await journeyProbe(page))!.events!.touch - 5);
    expect((await journeyProbe(page))?.phase).toBe('travel');
    const travel = await difference('whole', false, 'off');
    same(travel);
    // The two pictures are really two: only one of them has the tank's own bubble.
    expect(travel.bubble).toBeGreaterThan(10);
    // Just arrived.
    await run(await withWorld(page, (world) => world.transit.plannedSteps - world.transit.age));
    expect((await journeyProbe(page))?.phase).toBe('ring');
    same(await difference('inside', false, 'off'));
    // The end of the ring: the arena film is about to take over again, wall and all.
    await run(52);
    const last = (await journeyProbe(page))!;
    expect(last.phase).toBe('ring');
    expect(last.age - planned).toBeGreaterThan(50);
    expect(last.age - planned).toBeLessThan(60);
    same(await difference('whole', false, 'off'));
  });

test('with the switch the upgrade cards show tank pictures of the same size, not empty (decision 237)', async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const menu = await openUpgradeMenu(page);
  const pictures = menu.locator('.upgrade-card canvas.tank-preview');
  await expect.poll(() => pictures.count(), { timeout: 30000 }).toBeGreaterThanOrEqual(2);
  // Every card's picture arrives, has pixels of the tank and keeps the card's size.
  await expect
    .poll(
      () =>
        pictures.evaluateAll((canvases) =>
          canvases.every((node) => {
            const canvas = node as HTMLCanvasElement;
            if (canvas.dataset.picture !== 'ready') return false;
            const { data } = canvas
              .getContext('2d')!
              .getImageData(0, 0, canvas.width, canvas.height);
            return (
              data.some((value, i) => i % 4 === 3 && value > 0) &&
              canvas.getBoundingClientRect().width > 0 &&
              canvas.style.width === '72px' &&
              canvas.style.height === '72px'
            );
          }),
        ),
      { timeout: 60000 },
    )
    .toBe(true);
  expect(errors).toEqual([]);
});

/** A full run with the photoreal switch and the real picture maker, and its upgrade menu open. */
async function openUpgradeMenu(page: Page) {
  await useRealPictures(page);
  await enterRunFromLanding(page, '/?photoreal=1');
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 60000 });
  return menu;
}

test('hovering a photoreal picture in the All tanks list plays it in a canvas (decision 272)', async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const menu = await openUpgradeMenu(page);
  await menu.getByRole('button', { name: /^Browse and search all \d+ tanks/ }).click();
  const panel = menu.getByRole('region', { name: 'All tanks' });
  await expect(panel).toBeVisible();
  for (const head of await panel.locator('.upgrade-group-head').all())
    if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
  const holder = panel.locator('.upgrade-row .tank-card-holder').first();
  const canvas = holder.locator('canvas.tank-preview');
  await expect(canvas).toHaveAttribute('data-picture', 'ready', { timeout: 60000 });
  await holder.hover();
  await expect(holder).toHaveAttribute('data-playing', 'true', { timeout: 30000 });
  // The play paints the card's own canvas, whose pixels change as the tank's art moves.
  // The pointer meets the holder, not the picture in it.
  expect(
    await holder.evaluate((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) === node;
    }),
  ).toBe(true);
  // (The stage may draw the card larger, so the CSS size is read, not the box on screen.)
  expect(await canvas.evaluate((node) => (node as HTMLElement).style.width)).toBe('36px');
  const seen = new Set<string>();
  await expect
    .poll(
      async () => {
        seen.add(await canvas.evaluate((node) => (node as HTMLCanvasElement).toDataURL()));
        return seen.size;
      },
      { timeout: 15000 },
    )
    .toBeGreaterThanOrEqual(2);
  await page.mouse.move(2, 2);
  await expect(holder).toHaveAttribute('data-playing', 'false');
  await expect(canvas).toHaveAttribute('data-picture', 'ready');
  await expect(holder.locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('letting go of the chooser renderer leaves the running game photoreal and drawing', async ({
  page,
}) => {
  test.setTimeout(180000);
  // The page can be hidden and shown by the test (the chooser's renderer is let go when it is hidden).
  await page.addInitScript(() => {
    let hidden = false;
    Object.defineProperty(document, 'visibilityState', {
      get: () => (hidden ? 'hidden' : 'visible'),
    });
    (window as unknown as { __setHidden: (on: boolean) => void }).__setHidden = (on) => {
      hidden = on;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  page.on('console', (message) => {
    if (message.text().startsWith('photoreal:')) problems.push(message.text());
  });
  const menu = await openUpgradeMenu(page);
  // The chooser made its renderer: a card plays in a canvas. Then a card is picked and the run goes on.
  const holder = menu.locator('.upgrade-card .tank-card-holder').first();
  await expect(holder.locator('canvas.tank-preview')).toHaveAttribute('data-picture', 'ready', {
    timeout: 60000,
  });
  await holder.hover();
  await expect(holder).toHaveAttribute('data-playing', 'true', { timeout: 30000 });
  await menu.locator('.upgrade-pick').first().click();
  await expect(menu).toBeHidden({ timeout: 60000 });
  const frames = () => withWorld(page, (world) => world.stats.frames as number);
  const before = await frames();
  // Hidden: the chooser's renderer is destroyed. The game's own renderer shares Pixi's global
  // pools with it, so that must not empty them.
  await page.evaluate(() =>
    (window as unknown as { __setHidden: (on: boolean) => void }).__setHidden(true),
  );
  await page.waitForTimeout(500);
  await page.evaluate(() =>
    (window as unknown as { __setHidden: (on: boolean) => void }).__setHidden(false),
  );
  // The run goes on drawing: frames keep advancing, and the game stays photoreal.
  await expect.poll(frames, { timeout: 60000 }).toBeGreaterThan(before + 20);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  expect(problems).toEqual([]);
});

/**
 * Notes, at every animation frame from now on, what the upgrade cards show and how many GL
 * contexts live; and keeps the contexts made that are not on the page (the picture maker's).
 */
async function watchPictures(page: Page) {
  await page.addInitScript(() => {
    type Seen = {
      contexts: (WebGL2RenderingContext | WebGLRenderingContext)[];
      mostAlive: number;
      /** Card canvases seen loading with something painted on them (an older or old picture). */
      paintedWhileLoading: number;
      loadingSeen: number;
      loaderSeen: number;
      images: number;
      pictureUrls: number;
    };
    const seen: Seen = {
      contexts: [],
      mostAlive: 0,
      paintedWhileLoading: 0,
      loadingSeen: 0,
      loaderSeen: 0,
      images: 0,
      pictureUrls: 0,
    };
    (window as unknown as { __pictures: Seen }).__pictures = seen;
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      const context = (getContext as (...a: unknown[]) => unknown).apply(this, args);
      if (
        context &&
        String(args[0]).startsWith('webgl') &&
        !seen.contexts.includes(context as WebGL2RenderingContext)
      )
        seen.contexts.push(context as WebGL2RenderingContext);
      return context;
    } as typeof getContext;
    // The old look turns its pictures into addresses; a photoreal card never does.
    const toDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      if (document.querySelector('.upgrade-screen')) seen.pictureUrls++;
      return toDataURL.apply(this, args);
    };
    const frame = () => {
      // (Pixi asks the GPU its limits on a context of its own, on a canvas of no size that never
      // draws; it is neither the game's nor the pictures'.)
      seen.mostAlive = Math.max(
        seen.mostAlive,
        // (The UI kit's own is counted by `helpers/contexts.ts`.)
        seen.contexts.filter(
          (context) =>
            !context.isContextLost() &&
            (context.canvas as HTMLCanvasElement).width > 0 &&
            (context.canvas as HTMLCanvasElement).dataset.kitSheet === undefined,
        ).length,
      );
      for (const holder of document.querySelectorAll('.upgrade-card .tank-card-holder')) {
        const canvas = holder.querySelector('canvas')!;
        if (holder.querySelector('img')) seen.images++;
        if (holder.querySelector('.tank-loader')) seen.loaderSeen++;
        if (canvas.dataset.picture !== 'loading') continue;
        seen.loadingSeen++;
        if (!canvas.width) continue;
        const copy = document.createElement('canvas');
        copy.width = copy.height = 24;
        const ctx = copy.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(canvas, 0, 0, 24, 24);
        if (ctx.getImageData(0, 0, 24, 24).data.some((value) => value > 0))
          seen.paintedWhileLoading++;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
const pictureLog = <T>(page: Page, key: string) =>
  page.evaluate(
    (key) => (window as unknown as { __pictures: Record<string, unknown> }).__pictures[key],
    key,
  ) as Promise<T>;

test('a card shows an empty box with a loader until its photoreal picture, never another one', async ({
  page,
}) => {
  test.setTimeout(180000);
  await watchPictures(page);
  const menu = await openUpgradeMenu(page);
  const cards = menu.locator('.upgrade-card canvas.tank-preview');
  await expect.poll(() => cards.count(), { timeout: 30000 }).toBeGreaterThanOrEqual(2);
  for (const card of await cards.all())
    await expect(card).toHaveAttribute('data-picture', 'ready', { timeout: 60000 });
  await expect(menu.locator('.upgrade-card .tank-loader')).toHaveCount(0);
  expect(await pictureLog<number>(page, 'loadingSeen')).toBeGreaterThan(0);
  expect(await pictureLog<number>(page, 'loaderSeen')).toBeGreaterThan(0);
  expect(await pictureLog<number>(page, 'paintedWhileLoading')).toBe(0);
  expect(await pictureLog<number>(page, 'images')).toBe(0);
  expect(await pictureLog<number>(page, 'pictureUrls')).toBe(0);
  await expectFewContexts(page);
});

test('a card whose gun cannot be had ends as a box without a loader, and can be picked', async ({
  page,
}) => {
  test.setTimeout(180000);
  // The gun of one of the first choices (Insidious or Infiltrator); the player's own is 2001.
  await page.route('**/photoreal/guns/2006.glb*', (route) => route.abort());
  const menu = await openUpgradeMenu(page);
  const card = menu
    .locator('.upgrade-card')
    .filter({ has: page.locator('canvas.tank-preview[data-picture="loading"]') });
  // The other choices are drawn; only this one is left.
  await expect(card).toHaveCount(1, { timeout: 60000 });
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator('.tank-loader')).toHaveCount(0, { timeout: 90000 });
  await expect(card.locator('canvas.tank-preview')).toHaveAttribute('data-picture', 'loading');
  await card.locator('.upgrade-pick').click();
  await expect(menu).toBeHidden({ timeout: 60000 });
});

test('a lost picture context is made again, the pictures come and the run goes on', async ({
  page,
}) => {
  test.setTimeout(180000);
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await watchPictures(page);
  const menu = await openUpgradeMenu(page);
  await expect(menu.locator('.upgrade-card canvas.tank-preview').first()).toHaveAttribute(
    'data-picture',
    'ready',
    { timeout: 60000 },
  );
  await contextsAtRest(page);
  const lost = await page.evaluate(() => {
    const { contexts } = (
      window as unknown as { __pictures: { contexts: WebGL2RenderingContext[] } }
    ).__pictures;
    const makers = contexts.filter(
      (gl) =>
        !gl.isContextLost() &&
        !(gl.canvas as HTMLCanvasElement).isConnected &&
        (gl.canvas as HTMLCanvasElement).width > 0,
    );
    for (const gl of makers) gl.getExtension('WEBGL_lose_context')!.loseContext();
    return makers.length;
  });
  expect(lost).toBe(1);
  // The list's rows are new pictures: they need a new maker.
  await menu.getByRole('button', { name: /^Browse and search all \d+ tanks/ }).click();
  const panel = menu.getByRole('region', { name: 'All tanks' });
  for (const head of await panel.locator('.upgrade-group-head').all())
    if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
  await expect(panel.locator('.upgrade-row canvas.tank-preview').first()).toHaveAttribute(
    'data-picture',
    'ready',
    { timeout: 60000 },
  );
  await expectFewContexts(page);
  await panel.locator('.upgrade-row-pick').first().click();
  await expect(menu).toBeHidden({ timeout: 60000 });
  const frames = () => withWorld(page, (world) => world.stats.frames as number);
  const before = await frames();
  await expect.poll(frames, { timeout: 60000 }).toBeGreaterThan(before + 20);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  expect(problems).toEqual([]);
});

test('no picture maker is made while a run plays past 80 % growth; the menu then makes it', async ({
  page,
}) => {
  test.setTimeout(180000);
  await smallWindow(page);
  await watchPictures(page);
  await useRealPictures(page);
  // Every frame is told as 16 ms after the one before, so that anything which waits for frames in
  // time (as drawing ahead did) sees them in software GL too.
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    let real = -1,
      told = 0;
    window.requestAnimationFrame = (run) =>
      request((time) => {
        if (time !== real) {
          real = time;
          told += 16;
        }
        run(told);
      });
  });
  await enterRunFromLanding(page, '/?photoreal=1');
  const contexts = () =>
    page.evaluate(
      () =>
        (window as unknown as { __pictures: { contexts: unknown[] } }).__pictures.contexts.length,
    );
  const frames = () => withWorld(page, (world) => world.stats.frames as number);
  const before = await contexts();
  await withWorld(page, (world) => {
    world.growth = world.growthLength * 0.9;
  });
  const start = await frames();
  await expect.poll(frames, { timeout: 90000 }).toBeGreaterThan(start + 240);
  expect(await contexts()).toBe(before);
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu.locator('.upgrade-card canvas.tank-preview').first()).toHaveAttribute(
    'data-picture',
    'ready',
    { timeout: 60000 },
  );
  expect(await contexts()).toBeGreaterThan(before);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });
  test('a tap on a photoreal picture plays it, and the card is picked once, at once (decisions 272, 274)', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const menu = await openUpgradeMenu(page);
    const holder = menu.locator('.upgrade-card .tank-card-holder').first();
    await expect(holder.locator('canvas.tank-preview')).toHaveAttribute('data-picture', 'ready', {
      timeout: 60000,
    });
    await holder.hover();
    await expect(holder).toHaveAttribute('data-playing', 'true', { timeout: 30000 });
    await page.mouse.move(2, 2);
    await expect(holder).toHaveAttribute('data-playing', 'false');
    // Recorders in the page, so a slow machine cannot hide what happened between two polls. A pick
    // is a click that reaches the card's button (the tap's own click, at once). A frame timeline notes, at every animation
    // frame, whether the menu is open and the picture plays.
    await holder.evaluate((node) => {
      type Log = {
        tapAt: number;
        picks: number[];
        /** For each trusted click (the tap's own): whether the menu was open before and after its dispatch. */
        clicks: { openBefore: boolean; openAfter: boolean }[];
        timeline: { t: number; menuOpen: boolean; playing: boolean }[];
      };
      const log: Log = { tapAt: -1, picks: [], clicks: [], timeline: [] };
      (window as unknown as { __tapLog: Log }).__tapLog = log;
      // The menu takes cards while its foreground says ready; a real pick starts the closing, which
      // takes the cards' input away (`beginClosing`, then a re-render).
      const takesCards = () =>
        document.querySelector('.upgrade-foreground')?.getAttribute('data-upgrade-ready') ===
        'true';
      // A trusted click is the tap's own. The capture listener on the document runs before every
      // handler of the dispatch, the bubbling one on the window after all of them. A real pick
      // stops the menu taking cards (React flushes a click's state update at the end of its
      // dispatch), so a menu that has stopped by then was picked inside the dispatch; a pick that
      // waits (a timer, a forwarded click) leaves it taking cards. This looks at the pick's effect,
      // not at the native click.
      let openBefore = false;
      document.addEventListener(
        'click',
        (e) => {
          if (e.isTrusted) openBefore = takesCards();
        },
        true,
      );
      window.addEventListener('click', (e) => {
        if (e.isTrusted) log.clicks.push({ openBefore, openAfter: takesCards() });
      });
      node.addEventListener(
        'pointerdown',
        () => {
          if (log.tapAt < 0) log.tapAt = performance.now();
        },
        true,
      );
      node.closest('.upgrade-pick')?.addEventListener('click', () => {
        log.picks.push(performance.now());
      });
      const frame = () => {
        log.timeline.push({
          t: performance.now(),
          menuOpen: !!document.querySelector('[role="dialog"][aria-label="Upgrade your tank"]'),
          playing: node.getAttribute('data-playing') === 'true',
        });
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await holder.tap();
    // The pick comes at once, with no wait: counted exactly once.
    await expect
      .poll(
        () =>
          page.evaluate(
            () => (window as unknown as { __tapLog: { picks: number[] } }).__tapLog.picks.length,
          ),
        { timeout: 30000 },
      )
      .toBe(1);
    // The play starts with the tap and shows at the next frame that is drawn. Software GL can take
    // longer for one than the pause below, so wait for the frame before the log is read.
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (
              window as unknown as { __tapLog: { timeline: { playing: boolean }[] } }
            ).__tapLog.timeline.some((s) => s.playing),
          ),
        { timeout: 30000 },
      )
      .toBe(true);
    // Let a wrong second pick show up before counting again.
    await page.waitForTimeout(500);
    const log = await page.evaluate(
      () =>
        (
          window as unknown as {
            __tapLog: {
              tapAt: number;
              picks: number[];
              clicks: { openBefore: boolean; openAfter: boolean }[];
              timeline: { t: number; menuOpen: boolean; playing: boolean }[];
            };
          }
        ).__tapLog,
    );
    expect(log.picks).toHaveLength(1);
    // At once: the menu was open when the tap's click began and closed (the pick's effect) by the
    // end of that same dispatch, not after a wait. No time limit: only the order of events counts.
    expect(log.clicks).toEqual([{ openBefore: true, openAfter: false }]);
    // The tap played the picture too (it was playing at some frame), and picked the card.
    expect(log.timeline.some((s) => s.playing)).toBe(true);
    // The menu closed. It closes over 41 game frames, and CI draws a frame in up to half a second
    // (software GL, see `smallWindow`), so this waits for the frames, not for a time.
    await expect(menu).toBeHidden({ timeout: 60000 });
  });
});
