import { waitForMainMenu } from './helpers/main-menu';
import { test, expect, type Page } from '@playwright/test';
import { watchAudio, musicPlaying, musicState, suspendAudio, soundPlayed } from './helpers/audio';
import { useDropLook } from './helpers/photoreal';

// The drop-style New look: these checks time the first picture (spec 12.4).
test.beforeEach(({ page }) => useDropLook(page));
async function play(page: Page) {
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
}
test('sound, gesture resume, P/Escape, draw size, guide and centered creator button', async ({
  page,
}) => {
  await watchAudio(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.main-menu')).toHaveAttribute('data-menu-parked', 'false');
  const create = page.getByRole('button', { name: 'Enemy tank creator' });
  const box = await create.boundingBox(),
    icon = await create.locator('svg').boundingBox();
  expect(Math.abs(box!.x + box!.width / 2 - icon!.x - icon!.width / 2)).toBeLessThan(1);
  expect(Math.abs(box!.y + box!.height / 2 - icon!.y - icon!.height / 2)).toBeLessThan(1);
  const playBox = await page.getByRole('button', { name: 'Play', exact: true }).boundingBox();
  const libraryBox = await page
    .getByRole('button', { name: 'My tanks', exact: true })
    .boundingBox();
  expect(box!.x).toBeGreaterThan(playBox!.x + playBox!.width);
  expect(libraryBox!.x + libraryBox!.width).toBeLessThan(playBox!.x);
  await page.screenshot();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('slider', { name: 'Draw size' }).fill('1.5');
  await expect(page.getByRole('slider', { name: 'Draw size' })).toHaveAttribute(
    'aria-valuetext',
    '1.5×',
  );
  await page.screenshot();
  await page.getByRole('button', { name: 'DONE' }).click();
  await play(page);
  await expect.poll(async () => (await musicState(page)).length).toBe(2);
  await expect.poll(() => musicPlaying(page)).toBe(true);
  await page.getByRole('button', { name: 'Pause game' }).focus();
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await suspendAudio(page);
  expect(await musicPlaying(page)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toHaveCount(0);
  await expect.poll(() => musicPlaying(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const bounds = await page.locator('.game-canvas').boundingBox();
  await page.mouse.move(bounds!.x + bounds!.width * 0.8, bounds!.y + bounds!.height * 0.5);
  await page.mouse.down();
  await expect.poll(() => soundPlayed(page)).toBe(true);
  await page.mouse.up();
  await page.screenshot();
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings.drawSize,
    ),
  ).toBe(1.5);
});

test('cleared origin can be revisited and its traveled map edge is drawn once', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await play(page);
  await page.locator('.game-canvas').focus();
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(2900);
  await page.keyboard.up('KeyD');
  const map = page.getByRole('button', { name: 'Change map size' });
  await map.click();
  await expect(page.locator('#map-description')).toContainText('Map: Large. Position (1, 0)');
  await expect(page.locator('#map-description')).toContainText('1 traveled paths');
  await expect(page.getByLabel('Field guide')).toHaveText('Soap Tank');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(2500);
  await page.keyboard.up('KeyA');
  await expect(page.locator('#map-description')).toContainText('Position (0, 0)');
  await expect(page.locator('#map-description')).toContainText('1 traveled paths');
  await expect(page.getByLabel('Field guide')).toContainText(
    'You have jumped to a new bubblefield!',
  );
  await map.click();
  await expect(page.locator('#map-description')).toContainText('Map: Hidden');
  await map.press('Enter');
  await expect(page.locator('#map-description')).toContainText('Map: Compact');
});
