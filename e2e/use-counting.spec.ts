import { expect, test, type Page, type Route } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { encodeFixtureBuild } from './helpers/tank-code';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { setStageScale } from './helpers/stage-scale';
import { withWorld } from './helpers/wide-window';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { PROFILE_VERSION } from '../src/game/core/profile-version';
import type { TankDesign } from '../src/game/core/types';

// Workstream G, G9 (client half): a run tells the workshop which of its tanks it used. The enemy
// sources switched on count when the run starts, the player's tank when it is taken on an upgrade
// screen; once per tank per run, per version, chosen or from a pack. It is silent without the
// network and never reaches the game.
const API = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const STORE = 'soaptank.uses.v1';

const held = (id: string, name: string, code: string, extra: object = {}) => ({
  id,
  version: 2,
  code,
  name,
  handle: 'ann',
  latestVersion: 2,
  seenVersion: 2,
  uses: 1,
  ...extra,
});
const FOES = [
  held('foe-one', 'Followed foe 1', encodeFixtureBuild(builtInTanks.enemy_tanks[0])),
  held('foe-two', 'Followed foe 2', encodeFixtureBuild(builtInTanks.enemy_tanks[1]), {
    pack: '2026-12-04',
  }),
];

interface Reported {
  device: string;
  runs: { run: string; ranAt: number; uses: { tank: string; version: number; kind: string }[] }[];
}

/** Answers every call to the workshop's API; records what was posted to `/uses`. */
async function listen(page: Page, answer: 'ok' | 'down' = 'ok') {
  const reports: Reported[] = [];
  await page.route(API, async (route: Route) => {
    const request = route.request();
    if (answer === 'down') return route.abort('connectionrefused');
    const cors = {
      'Access-Control-Allow-Origin': request.headers()['origin'] ?? '*',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (request.method() === 'POST' && request.url().endsWith('/uses')) {
      reports.push(request.postDataJSON() as Reported);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: cors,
        body: '{"counted":1,"duplicates":0,"ignored":0}',
      });
    }
    // The start-up check for removed tanks: nothing here knows these made-up tanks.
    return route.abort('connectionrefused');
  });
  return reports;
}

async function seed(page: Page, profile: object) {
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      // The current version: an older one would move the classic look to the new one (decision 171).
      version: PROFILE_VERSION,
      creatorHelpSeen: true,
      tankViewerHelpSeen: true,
      secondaryHelpSeen: true,
      tanks: [],
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: { ...DEFAULT_SETTINGS, look: 'classic' },
      ...profile,
    },
  );
}

const sources = (page: Page) => page.getByRole('dialog', { name: 'Enemy sources' });

async function playWithSubscribed(page: Page, on: boolean) {
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  if (on) {
    await sources(page)
      .getByRole('checkbox', { name: /Subscribed tanks/ })
      .check();
    // The pack's tanks are their own source (decision 173): chosen and pack tanks are both on.
    await sources(page)
      .getByRole('checkbox', { name: /Weekly pack/ })
      .check();
  }
  await sources(page).getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
}

const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), STORE);

test('a run counts the tanks of the enemy sources switched on, per version, chosen or from a pack', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const reports = await listen(page);
  await seed(page, { subscriptions: FOES });
  await playWithSubscribed(page, true);
  await expect.poll(() => reports.length, { timeout: 30000 }).toBe(1);
  const [report] = reports;
  expect(report.device).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(report.runs).toHaveLength(1);
  expect(report.runs[0].run).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(Math.abs(report.runs[0].ranAt - Date.now())).toBeLessThan(5 * 60 * 1000);
  expect(report.runs[0].uses).toEqual([
    { tank: 'foe-one', version: 2, kind: 'chosen' },
    { tank: 'foe-two', version: 2, kind: 'pack' },
  ]);
  // The server took it: nothing waits.
  await expect.poll(async () => (await stored(page)).runs[0].sent).toBe(2);
  expect(errors).toEqual([]);
});

test('with the Subscribed tanks source off, a run sends nothing', async ({ page }) => {
  const errors = watchForPageErrors(page);
  const reports = await listen(page);
  await seed(page, { subscriptions: FOES });
  await playWithSubscribed(page, false);
  // Longer than the wait before a report goes out.
  await page.waitForTimeout(7000);
  expect(reports).toEqual([]);
  // The run has an id of its own for a later upgrade, and no use.
  expect((await stored(page)).runs.map((run: { uses: unknown[] }) => run.uses)).toEqual([[]]);
  expect(errors).toEqual([]);
});

test('a run with no workshop tank at all sends nothing and writes nothing', async ({ page }) => {
  const errors = watchForPageErrors(page);
  const reports = await listen(page);
  await seed(page, {});
  await playWithSubscribed(page, false);
  await page.waitForTimeout(7000);
  expect(reports).toEqual([]);
  expect(await stored(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('the game plays on, silently, when the workshop cannot be reached, and the use is sent later', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await listen(page, 'down');
  await seed(page, { subscriptions: FOES });
  await playWithSubscribed(page, true);
  await page.waitForTimeout(7000);
  // The run is on, nothing was said, and the use waits on the device.
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const waiting = await stored(page);
  expect(waiting.runs).toHaveLength(1);
  expect(waiting.runs[0].sent).toBe(0);
  expect(waiting.runs[0].uses).toHaveLength(2);
  expect(errors).toEqual([]);

  // The next visit finds the workshop and sends the same run, with the same id.
  const runId = waiting.runs[0].run;
  await page.unroute(API);
  const reports = await listen(page);
  await page.reload();
  await expect.poll(() => reports.length, { timeout: 30000 }).toBe(1);
  expect(reports[0].runs[0].run).toBe(runId);
  expect(reports[0].device).toBe(waiting.device);
});

test('a tank taken on an upgrade screen counts for the run, once', async ({ page }) => {
  test.setTimeout(120000);
  const errors = watchForPageErrors(page);
  const reports = await listen(page);
  const starter: TankDesign = builtInTanks.avatar_defaults[0];
  // Another build than the starter the run drives: the same build is the same tank (decision 179),
  // which Suggested never offers while it is driven.
  const followed = {
    ...starter,
    parts: starter.parts.map((part, index) => (index === 0 ? { ...part, x: part.x + 1 } : part)),
  };
  const driver = held('driver-one', 'Followed driver', encodeFixtureBuild(followed), {
    version: 3,
    latestVersion: 3,
    seenVersion: 3,
  });
  await seed(page, {
    subscriptions: [driver],
    // Starred, so the upgrade screen suggests it.
    favoriteTanks: ['workshop:driver-one'],
    progression: [starter],
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await setStageScale(page, 1);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await sources(page).getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await page.locator('.game-canvas').focus();
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 30000 });
  // Nothing was counted at the start (no workshop tank in its sources).
  expect(reports).toEqual([]);
  await menu.getByRole('button', { name: 'Choose Followed driver' }).first().click();
  await expect.poll(() => reports.length, { timeout: 30000 }).toBe(1);
  expect(reports[0].runs).toHaveLength(1);
  expect(reports[0].runs[0].uses).toEqual([{ tank: 'driver-one', version: 3, kind: 'chosen' }]);
  expect(errors).toEqual([]);
});
