import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';

/**
 * The current run save of slot 1 and the id of its profile, as the browser stores them. The save is
 * null while the game has not made its database yet.
 */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase | null>((resolve) => {
      const open = indexedDB.open('soaptank.runs');
      // Only the game may make it: one made here would have no store, and the game would keep it.
      open.onupgradeneeded = () => open.transaction!.abort();
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
    });
    let text: string | undefined;
    if (database) {
      text = await new Promise<string | undefined>((resolve, reject) => {
        const get = database.transaction('runs').objectStore('runs').get('1.current');
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
      database.close();
    }
    return {
      profileId: JSON.parse(localStorage.getItem('soaptank.profile.v1')!).id as string,
      save: text === undefined ? null : JSON.parse(text),
    };
  });

test('a run is saved to IndexedDB when it is paused', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  // Looking before the game saved anything must not get in its way.
  expect(await page.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  await passStartScreen(page);
  await waitForMainMenu(page);
  expect((await stored(page)).save).toBeNull();
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  // The start of the run is a save moment of its own.
  await expect.poll(async () => (await stored(page)).save?.checkpoint.stats.frames).toBe(0);
  // Some play, so the pause finds a later run than the start did.
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await expect
    .poll(async () => (await stored(page)).save?.checkpoint.stats.frames)
    .toBeGreaterThan(0);
  const { profileId, save } = await stored(page);
  expect(save.profileId).toBe(profileId);
  expect(save.checkpoint.version).toBe(2);
  expect(save.checkpoint.map.position).toEqual({ col: 0, row: 0 });
  // Quitting keeps the save.
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await waitForMainMenu(page);
  expect((await stored(page)).save).toEqual(save);
  expect(errors).toEqual([]);
});
