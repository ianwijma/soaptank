import { expect, test } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { openViewer } from './helpers/open-viewer';

// Workstream G, "Workshop client": the game is unaffected when the workshop cannot be reached.
// Every request to the workshop's API host is held back and refused as a dead network would, and
// the test counts the ones that were even tried. (The client's own failures are unit tests:
// `tests/workshop-client.test.ts`; the client against the real server: `server/test`.)
const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;

test('the game plays with the workshop unreachable and never calls it on its own', async ({
  page,
}) => {
  const errors: string[] = [],
    tried: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(API_HOST, (route) => {
    tried.push(route.request().url());
    return route.abort('connectionrefused');
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.locator('.game-canvas').focus();
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyD');
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  expect(tried).toEqual([]);
  expect(errors).toEqual([]);
});

test('the online search of the tank viewer says "not connected" without asking the workshop', async ({
  page,
}) => {
  const errors: string[] = [],
    tried: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(API_HOST, (route) => {
    tried.push(route.request().url());
    return route.abort('connectionrefused');
  });
  await openViewer(page, (target) => target.click());
  await page.getByRole('button', { name: 'Search for tanks online', exact: true }).click();
  const message = page.getByRole('dialog', { name: 'Tank viewer message', exact: true });
  await expect(message).toContainText('Community tank search is not connected.');
  // The viewer's button names no tier, and the workshop lists by tier only: nothing is asked.
  expect(tried).toEqual([]);
  expect(errors).toEqual([]);
});
