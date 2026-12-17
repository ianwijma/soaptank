import { expect, test, type Page } from '@playwright/test';
import { enterRunFromLanding } from './helpers/photoreal';
import { waitForMainMenu } from './helpers/main-menu';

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
  // The live film shader is the default route (decision 194).
  expect(first).toContain('route B');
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

test('film=sprite draws the tanks with the baked sprites (route A) and says why', async ({
  page,
}) => {
  await enterRunFromLanding(page, '/?photoreal=1&film=sprite');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  await expect(readout(page)).toContainText('route A (film=sprite)');
});

test('film=shader draws the tanks with the live film shader (route B), not the sprites', async ({
  page,
}) => {
  await enterRunFromLanding(page, '/?photoreal=1&film=shader');
  await expect(readout(page)).toBeVisible({ timeout: 30000 });
  await expect(readout(page)).toContainText('route B');
  await expect(readout(page)).not.toContainText('route A');
});

test('with the switch the reef and arena pictures load, within the 2 MB budget', async ({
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
  const wanted = [0, 1, 2, 3, 4].map((i) => `/photoreal/reef-${i}.webp`);
  wanted.push('/photoreal/arena-film.webp');
  await expect
    .poll(() => wanted.filter((path) => pictures.has(path)).length, { timeout: 15000 })
    .toBe(wanted.length);
  const bytes = [...pictures.values()].reduce((sum, n) => sum + n, 0);
  expect(bytes).toBeLessThanOrEqual(2 * 1024 * 1024);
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

test('a test run writes no storage and sends no request but reads', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.method() !== 'HEAD')
      writes.push(`${request.method()} ${request.url()}`);
  });
  await page.goto('/?photoreal=1');
  await page.getByRole('button', { name: 'Play' }).click();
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
