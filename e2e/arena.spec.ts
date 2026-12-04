import { expect, test, type Page } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { withWorld } from './helpers/wide-window';

// The test arena (docs/v2-plan.md, workstream F): an area of the one game frame at `/arena`.
// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

const markPage = (page: Page) =>
  page.evaluate(() => void Object.assign(window, { frameMarker: 'same frame' }));
const marker = (page: Page) =>
  page.evaluate(() => (window as unknown as { frameMarker?: string }).frameMarker);
const path = (page: Page) => new URL(page.url()).pathname;
const panel = (page: Page) => page.getByRole('region', { name: 'Test arena' });
const readout = (page: Page, label: string) =>
  panel(page).locator('dl > div', { hasText: label }).locator('dd');
const button = (page: Page, name: string) => panel(page).getByRole('button', { name });
const frames = (page: Page) => withWorld(page, (world) => world.stats.frames as number);

async function arenaShown(page: Page) {
  await expect(panel(page)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
}
async function enter(page: Page) {
  await page.getByRole('button', { name: 'Test arena', exact: true }).click();
  await arenaShown(page);
}

/** The run save of slot 1, or null; looking never makes the game's database. */
const runSave = (page: Page) =>
  page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((database) => database.name === 'soaptank.runs'))
      return null;
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('soaptank.runs');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const text = await new Promise<string | undefined>((resolve, reject) => {
      const get = database.transaction('runs').objectStore('runs').get('1.current');
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    database.close();
    return text ?? null;
  });
/** What a run writes into the profile. */
const earned = (page: Page) =>
  page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('soaptank.profile.v1')!);
    return [profile.progression, profile.achievements, profile.highestLevel];
  });

/** Where a point of the field, given from the player, is on the screen. */
async function onScreen(page: Page, from: { x: number; y: number }) {
  const width = await withWorld(page, (world) => world.viewArea.width as number);
  const box = (await page.locator('.game-canvas canvas').boundingBox())!;
  const scale = box.width / width;
  return { x: box.x + box.width / 2 + from.x * scale, y: box.y + box.height / 2 + from.y * scale };
}

/** World steps taken in a second and a half. */
async function pace(page: Page) {
  const start = await frames(page);
  await page.waitForTimeout(1500);
  return (await frames(page)) - start;
}

test('the arena opens from the menu, drives, counts damage, slows down and saves nothing', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  const before = await earned(page);
  await markPage(page);
  await enter(page);
  expect(path(page)).toBe('/arena');
  expect(await marker(page)).toBe('same frame');
  expect(await withWorld(page, (world) => world.arena)).toBe(true);
  await expect(readout(page, 'Top speed')).toHaveText('6.00');
  await expect(readout(page, 'Acceleration')).toHaveText('0.60');
  await expect(readout(page, 'Braking')).toHaveText('0.09');
  await expect(readout(page, 'Speed').first()).toHaveText('0.00');

  // The damage target counts what the player's shots do to it. First, while the player is still
  // in the middle of the field, in range of where the target goes.
  await expect(readout(page, 'Total damage')).toHaveText('–');
  await button(page, 'Place target').click();
  await expect(readout(page, 'Total damage')).toHaveText('0');
  const aim = await withWorld(page, (world) => ({
    x: (world.practiceTarget.tank.x - world.player.x) as number,
    y: (world.practiceTarget.tank.y - world.player.y) as number,
  }));
  const point = await onScreen(page, aim);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect
    .poll(async () => Number(await readout(page, 'Total damage').textContent()), { timeout: 15000 })
    .toBeGreaterThan(0);
  await page.mouse.up();
  await expect(readout(page, 'Last hit')).not.toHaveText('0');
  await button(page, 'Remove target').click();
  await expect(readout(page, 'Total damage')).toHaveText('–');

  // Driving shows in the readout. The keyboard is the game's again after a click on the panel.
  await page.keyboard.down('KeyD');
  await expect
    .poll(async () => Number(await readout(page, 'Speed').first().textContent()))
    .toBeGreaterThan(3);
  await page.keyboard.up('KeyD');
  await expect(readout(page, 'Speed').first()).toHaveText('0.00', { timeout: 15000 });

  // Invulnerable: a hit does nothing.
  await button(page, 'Invulnerable').click();
  await expect(button(page, 'Invulnerable')).toHaveAttribute('aria-pressed', 'true');
  expect(
    await withWorld(page, (world) => {
      world.damage(world.player, 10);
      return world.player.life === world.player.maxLife;
    }),
  ).toBe(true);

  // A chosen built-in enemy is spawned.
  await panel(page).getByRole('combobox', { name: 'Enemy' }).selectOption({ index: 1 });
  const chosen = await panel(page).getByRole('combobox', { name: 'Enemy' }).inputValue();
  await button(page, 'Spawn enemy').click();
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { id: string } }) => tank.design.id),
      ),
    )
    .toEqual([chosen]);

  // Slow motion steps the world less often.
  const normal = await pace(page);
  await button(page, 'Slow motion').click();
  const slow = await pace(page);
  expect(slow).toBeGreaterThan(0);
  expect(slow * 2).toBeLessThan(normal);

  // Left through the pause menu: the same frame, and nothing was written.
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(panel(page)).toHaveCount(0);
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
  expect(await runSave(page)).toBeNull();
  expect(await earned(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('Back leaves the arena; Forward and the address open a fresh one', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await markPage(page);
  await enter(page);
  await button(page, 'Place target').click();
  await button(page, 'Slow motion').click();
  await page.goBack();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  await expect(page.locator('.game-canvas')).toHaveCount(0);
  await page.goForward();
  await arenaShown(page);
  expect(path(page)).toBe('/arena');
  expect(await marker(page)).toBe('same frame');
  await expect(readout(page, 'Total damage')).toHaveText('–');
  await expect(button(page, 'Slow motion')).toHaveAttribute('aria-pressed', 'false');
  expect(await runSave(page)).toBeNull();
  // A page loaded on the address shows the arena once Play was pressed.
  await page.goto('/arena');
  await page.getByRole('button', { name: 'Play' }).click();
  await arenaShown(page);
  expect(path(page)).toBe('/arena');
  expect(errors).toEqual([]);
});
