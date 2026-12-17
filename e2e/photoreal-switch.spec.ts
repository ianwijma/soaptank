import { expect, test, type Page } from '@playwright/test';
import { enterRunFromLanding } from './helpers/photoreal';

const readout = (page: Page) => page.locator('[data-photoreal-readout]');
const position = (page: Page) => page.locator('#map-description');

test('without the switch there is no photoreal module, request or readout', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await enterRunFromLanding(page, '/');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBeUndefined();
  await expect(readout(page)).toHaveCount(0);
  expect(requests.filter((url) => /photoreal/i.test(url))).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.photoreal'))).toBeNull();
});

test('with the switch the readout shows and its numbers change', async ({ page }) => {
  await enterRunFromLanding(page, '/?photoreal=1');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  await expect(readout(page)).toHaveAttribute('data-photoreal-readout', '');
  await expect(readout(page)).toHaveAttribute('aria-hidden', 'true');
  const first = await readout(page).innerText();
  expect(first).toContain('route A');
  expect(first).toContain('depth 0');
  await expect
    .poll(async () => (await readout(page).innerText()) !== first, { timeout: 4000 })
    .toBe(true);
  // The depth buttons jump for real: the map says where the run now stands.
  // (The readout is `aria-hidden`, so its buttons are found by their data, not by role.)
  await readout(page).locator('button[data-depth="40"]').click();
  await expect(position(page)).toContainText('Position (40, 0)', { timeout: 15000 });
  await expect(readout(page)).toContainText('depth 40');
  await readout(page).locator('button[data-depth="0"]').click();
  await expect(position(page)).toContainText('Position (0, 0)', { timeout: 15000 });
});

test('?depth=40 starts the run at field (40, 0)', async ({ page }) => {
  await enterRunFromLanding(page, '/?photoreal=1&depth=40');
  await expect(readout(page)).toContainText('depth 40', { timeout: 30000 });
  await expect(position(page)).toContainText('Position (40, 0)');
});

test('a reload without the parameter keeps the switch and ?photoreal=0 removes it', async ({
  page,
}) => {
  await enterRunFromLanding(page, '/?photoreal=1');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.photoreal'))).toBe('1');
  await enterRunFromLanding(page, '/');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  await enterRunFromLanding(page, '/?photoreal=0');
  await page.waitForTimeout(1500);
  await expect(readout(page)).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.photoreal'))).toBeNull();
});

test('a test run saves nothing', async ({ page }) => {
  await enterRunFromLanding(page, '/?photoreal=1&depth=20');
  await expect(readout(page)).toContainText('depth 20', { timeout: 30000 });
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
