import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign } from '../src/game/core/types';
import { openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { useTestRenderer } from './helpers/photoreal';
import { encodeFixtureBuild } from './helpers/tank-code';

/** A checkpoint of slot 1, or null while there is none. */
const checkpoint = (page: Page, which = 'current') =>
  page.evaluate(async (name) => {
    const database = await new Promise<IDBDatabase | null>((resolve) => {
      const open = indexedDB.open('soaptank.runs');
      // Only the game may make it.
      open.onupgradeneeded = () => open.transaction!.abort();
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
    });
    if (!database) return null;
    const text = await new Promise<string | undefined>((resolve, reject) => {
      const get = database.transaction('runs').objectStore('runs').get(`1.${name}`);
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    database.close();
    return text === undefined ? null : JSON.parse(text).checkpoint;
  }, which);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const map = (page: Page) => page.locator('#map-description');

/** The run is on screen and takes input. */
async function expectRunStarted(page: Page) {
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel('Tank health')).toBeAttached();
}

async function startRun(page: Page) {
  await button(page, 'PLAY').click();
  await expectRunStarted(page);
}

async function pause(page: Page) {
  await button(page, 'Pause game').click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
}

async function quit(page: Page) {
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await waitForMainMenu(page);
}

type MainName = { name: string; at: number };
/** Notes every name the menu's main button takes, and when, from the next page load on. */
async function watchMainButton(page: Page) {
  await page.addInitScript(() => {
    const names: { name: string; at: number }[] = [];
    (window as unknown as { mainNames: typeof names }).mainNames = names;
    new MutationObserver(() => {
      const name = document
        .querySelector('[data-menu-control="play_btn"]')
        ?.getAttribute('aria-label');
      if (name && names.at(-1)?.name !== name) names.push({ name, at: performance.now() });
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
}
const mainNames = (page: Page) =>
  page.evaluate(() => (window as unknown as { mainNames: MainName[] }).mainNames);
const notice = (page: Page) => page.locator('.save-notice');

/** A new profile's first run, paused once and left, so that slot 1 holds its save. */
async function leaveSavedRun(page: Page, { myEnemies = false, subscribed = false } = {}) {
  await openGame(page);
  await button(page, 'Enemy sources').click();
  if (myEnemies) await page.getByRole('checkbox', { name: /My enemy tanks/ }).check();
  if (subscribed) await page.getByRole('checkbox', { name: /Subscribed tanks/ }).check();
  await startRun(page);
  await page.waitForTimeout(1000);
  await pause(page);
  await expect.poll(async () => (await checkpoint(page))?.stats.frames).toBeGreaterThan(0);
  await quit(page);
}

test('Continue goes back to the saved field, level and place after a reload', async ({ page }) => {
  test.slow();
  const errors = watchForPageErrors(page);
  // It proves the light renderer through a drive, a field crossing, pause, save, reload, Continue.
  await useTestRenderer(page);
  await openGame(page);
  // Without a save, once it has been looked for: Play, and no New game.
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(button(page, 'New game')).toHaveCount(0);
  // Play starts the run at once (quick play: the sources used last).
  await button(page, 'Play').click();
  await expectRunStarted(page);
  await expect(page.locator('.game-canvas canvas')).toHaveAttribute('data-test-look');
  // Drive out of the start field: arriving in the next one is a save moment.
  await page.locator('.game-canvas').focus();
  await page.keyboard.down('KeyD');
  await expect(map(page)).toContainText('Position (1, 0)', { timeout: 45000 });
  await page.keyboard.up('KeyD');
  await expect.poll(async () => (await checkpoint(page))?.map.position.col).toBe(1);
  await pause(page);
  // The pause saves once more, with the tank where it stopped.
  await expect.poll(async () => (await checkpoint(page))?.stats.frames).toBeGreaterThan(0);
  await quit(page);
  const saved = await checkpoint(page);

  await watchMainButton(page);
  await reloadGame(page);
  await expect(button(page, 'New game')).toBeVisible();
  // It does not read Play while the save is being looked for. Only a read that took the menu's
  // whole second of patience may show Play before Continue, so a slow machine passes too.
  const names = await mainNames(page);
  expect(names[0].name).toBe('Looking for a saved run');
  expect(names.at(-1)!.name).toBe('Continue');
  for (const early of names.filter(({ name }) => name === 'Play'))
    expect(early.at - names[0].at).toBeGreaterThanOrEqual(900);
  await button(page, 'Continue').click();
  await expectRunStarted(page);
  await expect(map(page)).toContainText('Position (1, 0)', { timeout: 30000 });
  await pause(page);
  // The pause saves the continued run, which has stood still since: the same field and place.
  await expect
    .poll(async () => (await checkpoint(page)).stats.frames)
    .toBeGreaterThan(saved.stats.frames);
  const resumed = await checkpoint(page);
  expect(resumed.map.position).toEqual(saved.map.position);
  expect(resumed.level).toBe(saved.level);
  // The tank may coast a little between the click and the pause.
  expect(Math.abs(resumed.tank.x - saved.tank.x)).toBeLessThan(5);
  expect(Math.abs(resumed.tank.y - saved.tank.y)).toBeLessThan(5);
  expect(resumed.tank.rotation).toBeCloseTo(saved.tank.rotation, 0);
  expect(errors).toEqual([]);
});

test('New game asks first; cancel keeps the save and confirming replaces it', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await leaveSavedRun(page);
  const saved = await checkpoint(page);

  const ask = page.getByRole('dialog', { name: 'Start a new game?', exact: true });
  await button(page, 'New game').click();
  await ask.getByRole('button', { name: 'CANCEL' }).click();
  await expect(ask).toHaveCount(0);
  await waitForMainMenu(page);
  expect(await checkpoint(page)).toEqual(saved);

  // Backing out after the confirmation, at the choice of tanks, keeps it too.
  await button(page, 'New game').click();
  await ask.getByRole('button', { name: 'NEW GAME' }).click();
  const sources = page.getByRole('dialog', { name: 'Enemy sources' });
  await sources.getByRole('button', { name: 'Close' }).click();
  await waitForMainMenu(page);
  expect(await checkpoint(page)).toEqual(saved);
  await expect(button(page, 'Continue')).toBeVisible();

  await button(page, 'New game').click();
  await ask.getByRole('button', { name: 'NEW GAME' }).click();
  await startRun(page);
  // The new run's first save, with nothing of the old one behind it.
  await expect
    .poll(async () => (await checkpoint(page))?.stats.frames ?? Infinity)
    .toBeLessThan(saved.stats.frames);
  expect(await checkpoint(page, 'backup')).toBeNull();
  expect(errors).toEqual([]);
});

// Review of the quick play: the Enemy sources button over a saved run must not start an unsaved run
// beside it, so it asks first, as New game does (docs/v2-plan.md says nothing of this case).
test('Enemy sources over a saved run asks first, like New game; cancel keeps the save', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await leaveSavedRun(page);
  const saved = await checkpoint(page);

  const ask = page.getByRole('dialog', { name: 'Start a new game?', exact: true });
  await button(page, 'Enemy sources').click();
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'CANCEL' }).click();
  await expect(ask).toHaveCount(0);
  await waitForMainMenu(page);
  expect(await checkpoint(page)).toEqual(saved);
  await expect(button(page, 'Continue')).toBeVisible();

  // Confirmed, the screen opens and its PLAY replaces the save, which is saved again.
  await button(page, 'Enemy sources').click();
  await ask.getByRole('button', { name: 'NEW GAME' }).click();
  await startRun(page);
  await expect
    .poll(async () => (await checkpoint(page))?.stats.frames ?? Infinity)
    .toBeLessThan(saved.stats.frames);
  await expect(notice(page)).toBeEmpty();
  expect(errors).toEqual([]);
});

/** The stored texts of slot 1: the current checkpoint and its backup. */
const records = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('soaptank.runs');
      open.onsuccess = () => resolve(open.result);
    });
    const store = database.transaction('runs').objectStore('runs');
    const texts = await Promise.all(
      ['1.current', '1.backup'].map(
        (key) =>
          new Promise<string | undefined>((resolve) => {
            const get = store.get(key);
            get.onsuccess = () => resolve(get.result);
          }),
      ),
    );
    database.close();
    return texts;
  });

/**
 * Damages slot 1's save, or raises or lowers the save-format version of its current checkpoint,
 * as a newer or older game would have written it. The game's version is 1, so older is 0.
 */
const spoil = (page: Page, how: 'damaged' | 'older' | 'newer') =>
  page.evaluate(async (kind) => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('soaptank.runs');
      open.onsuccess = () => resolve(open.result);
    });
    await new Promise<void>((resolve) => {
      const transaction = database.transaction('runs', 'readwrite');
      const store = transaction.objectStore('runs');
      const get = store.get('1.current');
      get.onsuccess = () => {
        if (kind === 'damaged') {
          // Neither the current checkpoint nor the backup can be read.
          store.put('{damaged', '1.current');
          store.put('{damaged', '1.backup');
          return;
        }
        const save = JSON.parse(get.result);
        save.checkpoint.version += kind === 'newer' ? 1 : -1;
        store.put(JSON.stringify(save), '1.current');
      };
      transaction.oncomplete = () => resolve();
    });
    database.close();
  }, how);

test('a damaged save is reported, kept until New game, and then replaced', async ({ page }) => {
  test.slow();
  const errors = watchForPageErrors(page);
  await leaveSavedRun(page);
  await spoil(page, 'damaged');
  const before = await records(page);

  await reloadGame(page);
  await expect(notice(page)).toContainText('SAVED RUN COULD NOT BE READ');
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(button(page, 'New game')).toBeVisible();

  // Play still plays, says that the run is not saved, and leaves the save as it is.
  await button(page, 'Play').click();
  await expectRunStarted(page);
  await expect(notice(page)).toHaveText('THIS RUN IS NOT SAVED');
  await page.waitForTimeout(1000);
  await pause(page);
  await page.waitForTimeout(500);
  await quit(page);
  await expect(notice(page)).toContainText('SAVED RUN COULD NOT BE READ');
  expect(await records(page)).toEqual(before);

  // New game asks, replaces it, and saving works again.
  await button(page, 'New game').click();
  await page
    .getByRole('dialog', { name: 'Start a new game?', exact: true })
    .getByRole('button', { name: 'NEW GAME' })
    .click();
  await startRun(page);
  await expect.poll(async () => (await records(page))[0]).not.toBe(before[0]);
  await expect(notice(page)).toBeEmpty();
  await pause(page);
  await quit(page);
  await expect(button(page, 'Continue')).toBeVisible();
  await expect(notice(page)).toBeEmpty();
  expect(errors).toEqual([]);
});

const tanks: { avatar_defaults: TankDesign[]; enemy_tanks: TankDesign[] } = builtInTanks;
/** The player's tank of level 0 and level 1, as a profile keeps them. */
const avatars = tanks.avatar_defaults;
const progression = [avatars[0], avatars.find((tank) => tank.name === 'Sturdy')!];
const enemy = { ...tanks.enemy_tanks[0], id: 'my-enemy', name: 'My guard' };

test('a save of an older version restarts from the profile’s tanks, and is replaced', async ({
  page,
}) => {
  test.slow();
  const errors = watchForPageErrors(page);
  await page.addInitScript(
    (profile) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
    },
    { version: 3, progression, tanks: [enemy] },
  );
  // The run that is saved starts as the basic tank, at level 0: not what the profile keeps.
  await leaveSavedRun(page, { myEnemies: true });
  expect((await checkpoint(page)).level).toBe(0);
  expect((await checkpoint(page)).enemySources.localTanks).toHaveLength(1);
  // The run's choice is kept in its save, and the profile keeps it for the next run.
  expect((await checkpoint(page)).enemySources).toMatchObject({
    mix: 'mixed',
    sources: ['library'],
  });
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).enemySources,
    ),
  ).toEqual({ mix: 'mixed', sources: ['library'] });
  await spoil(page, 'older');
  const before = await records(page);
  // The enemy tank has changed since: the restarted run takes it as it is now.
  await page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('soaptank.profile.v1')!);
    profile.tanks[0].name = 'My renamed guard';
    localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
  });

  await reloadGame(page);
  await expect(notice(page)).toContainText('THE GAME WAS UPDATED');
  await expect(button(page, 'Continue')).toBeEnabled();
  await expect(button(page, 'New game')).toBeVisible();
  // Nothing is replaced before Continue is pressed.
  expect(await records(page)).toEqual(before);

  await button(page, 'Continue').click();
  await expectRunStarted(page);
  await expect(page.getByLabel('Tank health')).toContainText('Sturdy:');
  await expect(map(page)).toContainText('Position (0, 0)');
  await expect(notice(page)).toBeEmpty();
  // The new run's save has taken the old one's place, with nothing of it behind.
  await expect.poll(async () => (await records(page))[0]).not.toBe(before[0]);
  const saved = await checkpoint(page);
  expect(saved.level).toBe(1);
  expect(saved.history.map((tank: TankDesign) => tank.name)).toEqual(
    progression.map((tank) => tank.name),
  );
  expect(saved.enemySources.localTanks.map((tank: TankDesign) => tank.name)).toEqual([
    'My renamed guard',
  ]);
  expect(await checkpoint(page, 'backup')).toBeNull();

  await pause(page);
  await quit(page);
  await expect(button(page, 'Continue')).toBeVisible();
  await expect(notice(page)).toBeEmpty();
  expect(errors).toEqual([]);
});

test('a restart after an update keeps every chosen enemy source, the subscribed one too', async ({
  page,
}) => {
  test.slow();
  const errors = watchForPageErrors(page);
  // The workshop is out of reach: the start-up check for removed tanks must not drop the tank.
  await page.route(/^https:\/\/api-soaptank\.wijma\.cloud\//, (route) =>
    route.abort('connectionrefused'),
  );
  await page.addInitScript(
    (profile) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      progression,
      tanks: [],
      achievements: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions: [
        {
          id: 'followed-1',
          version: 1,
          code: encodeFixtureBuild(tanks.enemy_tanks[1]),
          name: 'Followed foe',
          handle: 'ann',
          latestVersion: 1,
          seenVersion: 1,
          uses: 1,
        },
      ],
    },
  );
  await leaveSavedRun(page, { subscribed: true });
  expect((await checkpoint(page)).enemySources).toMatchObject({
    mix: 'mixed',
    sources: ['subscribed'],
  });
  await spoil(page, 'older');
  await reloadGame(page);
  await expect(notice(page)).toContainText('THE GAME WAS UPDATED');
  await button(page, 'Continue').click();
  await expectRunStarted(page);
  // The restarted run has the same sources, and the tank the profile holds now.
  await expect
    .poll(async () => (await checkpoint(page))?.enemySources.sources)
    .toEqual(['subscribed']);
  const saved = await checkpoint(page);
  expect(saved.enemySources.mix).toBe('mixed');
  expect(saved.enemySources.localTanks.map((tank: TankDesign) => tank.name)).toEqual([
    'Followed foe',
  ]);
  expect(errors).toEqual([]);
});

test('a save of a newer version is reported and never replaced without asking', async ({
  page,
}) => {
  test.slow();
  const errors = watchForPageErrors(page);
  await leaveSavedRun(page);
  expect((await records(page))[1]).toBeDefined();
  await spoil(page, 'newer');
  const before = await records(page);

  // With a backup this game can read, Continue plays it, and nothing is written.
  await reloadGame(page);
  await expect(notice(page)).toContainText('NEWER VERSION · CONTINUE PLAYS ITS BACKUP');
  await expect(button(page, 'New game')).toBeVisible();
  await button(page, 'Continue').click();
  await expectRunStarted(page);
  await expect(notice(page)).toHaveText('THIS RUN IS NOT SAVED');
  await page.waitForTimeout(1000);
  await pause(page);
  await page.waitForTimeout(500);
  await quit(page);
  expect(await records(page)).toEqual(before);

  // Without one there is nothing to continue: Play, which saves nothing, and New game.
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('soaptank.runs');
      open.onsuccess = () => resolve(open.result);
    });
    await new Promise<void>((resolve) => {
      const transaction = database.transaction('runs', 'readwrite');
      transaction.objectStore('runs').delete('1.backup');
      transaction.oncomplete = () => resolve();
    });
    database.close();
  });
  const alone = await records(page);
  await reloadGame(page);
  await expect(notice(page)).toContainText('NEWER VERSION · PLAY WILL NOT SAVE');
  await expect(button(page, 'Continue')).toHaveCount(0);
  await button(page, 'Play').click();
  await expectRunStarted(page);
  await expect(notice(page)).toHaveText('THIS RUN IS NOT SAVED');
  await pause(page);
  await page.waitForTimeout(500);
  await quit(page);
  expect(await records(page)).toEqual(alone);

  await button(page, 'New game').click();
  await page
    .getByRole('dialog', { name: 'Start a new game?', exact: true })
    .getByRole('button', { name: 'NEW GAME' })
    .click();
  await startRun(page);
  await expect.poll(async () => (await records(page))[0]).not.toBe(alone[0]);
  await expect(notice(page)).toBeEmpty();
  expect(errors).toEqual([]);
});

test('Continue goes by what a slow second read finds, not by what the menu saw', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await leaveSavedRun(page);
  await spoil(page, 'older');
  await reloadGame(page);
  await expect(notice(page)).toContainText('THE GAME WAS UPDATED');
  await expect(button(page, 'Continue')).toBeEnabled();
  // Another tab, on a newer version, writes its save. Its transaction stays open for 4 seconds,
  // so the read that Continue makes waits for it.
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('soaptank.runs');
      open.onsuccess = () => resolve(open.result);
    });
    await new Promise<void>((started) => {
      const transaction = database.transaction('runs', 'readwrite');
      const store = transaction.objectStore('runs');
      const get = store.get('1.current');
      get.onsuccess = () => {
        const save = JSON.parse(get.result);
        save.checkpoint.version = 3;
        store.put(JSON.stringify(save), '1.current');
        store.delete('1.backup');
        const until = performance.now() + 4000;
        const hold = () => {
          const again = store.get('1.current');
          again.onsuccess = () => {
            if (performance.now() < until) hold();
          };
        };
        hold();
        started();
      };
      transaction.oncomplete = () => database.close();
    });
  });
  await button(page, 'Continue').click();
  // No restart from the stale answer: the menu shows what is there now.
  await expect(notice(page)).toContainText('NEWER VERSION · PLAY WILL NOT SAVE', {
    timeout: 20000,
  });
  await expect(page.locator('.game-canvas')).toHaveCount(0);
  expect(JSON.parse((await records(page))[0]!).checkpoint.version).toBe(3);
  expect(errors).toEqual([]);
});

test('a store that does not answer holds up Play only briefly', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) =>
      // A request that never answers.
      name === 'soaptank.runs' ? ({} as IDBOpenDBRequest) : open(name, version);
  });
  await watchMainButton(page);
  await openGame(page);
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(button(page, 'New game')).toHaveCount(0);
  await expect(notice(page)).toContainText('SAVED RUN NOT AVAILABLE');
  const [looking, play] = await mainNames(page);
  expect([looking.name, play.name]).toEqual(['Looking for a saved run', 'Play']);
  // Before the store itself gives up, after 5 seconds.
  expect(play.at - looking.at).toBeLessThan(4500);
  await button(page, 'Play').click();
  await expectRunStarted(page);
  // Once the store has given up, the run says that it is not saved.
  await expect(notice(page)).toHaveText('THIS RUN IS NOT SAVED', { timeout: 20000 });
  expect(errors).toEqual([]);
});
