import { expect, test, type Page } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { useDropLook } from './helpers/photoreal';

test.beforeEach(({ page }) => useDropLook(page));

test('real keyboard events preserve logical aliases, direction priority and Space latches', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?look=classic');
  await page.getByLabel('Fixture').selectOption('hotkey-input');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Ready');
  const stage = page.locator('#stage'),
    surface = page.getByRole('application', { name: 'Hotkey input surface' });
  const sample = async () => {
    await page
      .getByRole('button', { name: 'Sample input frame', exact: true })
      .dispatchEvent('click');
    return JSON.parse((await stage.getAttribute('data-input-proof'))!);
  };
  await surface.focus();
  await page.keyboard.down('ShiftRight');
  // Up and left on one key: one vector of length 1.
  expect(await sample()).toMatchObject({ move: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 } });
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.up('ShiftRight');
  expect(await sample()).toMatchObject({ move: { x: 0, y: 0 } });
  await page.keyboard.up('ShiftLeft');

  await page.keyboard.down('ControlLeft');
  expect(await sample()).toMatchObject({ locks: 1 });
  await page.keyboard.down('ControlRight');
  expect(await sample()).toMatchObject({ locks: 1 });
  await page.keyboard.up('ControlLeft');
  await sample();
  await page.keyboard.up('ControlRight');
  await page.keyboard.down('ControlRight');
  expect(await sample()).toMatchObject({ locks: 2 });
  await page.keyboard.up('ControlRight');

  await page.getByLabel('Input bindings').selectOption('horizontal-space');
  await page.keyboard.down('Space');
  expect(await sample()).toMatchObject({ move: { x: -1, y: 0 }, secondary: false });
  await page.keyboard.up('Space');
  await sample();
  await page.getByLabel('Input bindings').selectOption('vertical-space');
  await page.keyboard.down('Space');
  expect(await sample()).toMatchObject({ move: { x: 0, y: -1 }, secondary: true });
  await page.getByLabel('Input bindings').selectOption('horizontal-space');
  expect(await sample()).toMatchObject({ move: { x: -1, y: 0 }, secondary: true });
  await page.keyboard.up('Space');
  expect(await sample()).toMatchObject({ secondary: false });
  await page.keyboard.press(';');
  expect(await sample()).toMatchObject({ pauses: 1 });
  await page.getByRole('button', { name: 'Clear input', exact: true }).click();
  expect(await sample()).toMatchObject({ move: { x: 0, y: 0 }, secondary: false });
  await page.keyboard.press('ControlLeft');
  expect(await sample()).toMatchObject({ locks: 2 }); // A released key is absent at the next frame.
  expect(errors).toEqual([]);
});

/** The running World, read from the props the game screen was given (the app has no debug hook). */
const worldStats = (page: Page) =>
  page.evaluate(() => {
    type Stats = { shots: number; frames: number };
    type Fiber = { memoizedProps?: { world?: { stats?: Stats } }; return?: Fiber };
    const host = document.querySelector('.game-canvas')!;
    const key = Object.keys(host).find((name) => name.startsWith('__reactFiber$'))!;
    let fiber = (host as unknown as Record<string, Fiber | undefined>)[key];
    for (; fiber; fiber = fiber.return) {
      const stats = fiber.memoizedProps?.world?.stats;
      if (stats) return { shots: stats.shots, frames: stats.frames };
    }
    throw new Error('No World found.');
  });
const shotsFired = async (page: Page) => (await worldStats(page)).shots;

/** Listens after the game does, so it sees what the game made of the event. */
const watchContextMenu = (page: Page) =>
  page.evaluate(() =>
    window.addEventListener('contextmenu', (event) => {
      document.body.dataset.contextMenu = String(event.defaultPrevented);
    }),
  );
/** A point on the game stage and one on the game's picture beside it. */
async function rightClickPlaces(page: Page) {
  const box = (await page.locator('.stage-space').boundingBox())!;
  const y = box.y + box.height / 2;
  expect(box.x).toBeGreaterThan(1);
  return { onStage: { x: box.x + box.width * 0.8, y }, outside: { x: box.x / 2, y } };
}

test('with the right button unbound the context menu is still blocked everywhere', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await watchContextMenu(page);
  const { onStage, outside } = await rightClickPlaces(page);
  for (const place of [onStage, outside]) {
    await page.evaluate(() => delete document.body.dataset.contextMenu);
    await page.mouse.click(place.x, place.y, { button: 'right' });
    await expect(page.locator('body')).toHaveAttribute('data-context-menu', 'true');
  }
});

test('the right button fires once bound, with no context menu; a conflicting bind is refused', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await dialog.getByRole('button', { name: 'HotKey Options' }).click();
  const fire = dialog.getByRole('button', { name: 'Change fire key' });
  await expect(fire).toContainText('LEFT CLICK');
  await fire.click();
  await fire.click({ button: 'right' });
  await expect(fire).toContainText('RIGHT CLICK');
  const map = dialog.getByRole('button', { name: 'Change map key' });
  await map.click();
  await page.keyboard.press('Space');
  await expect(dialog.getByRole('alert')).toHaveText(
    'SPACE stays with Secondary fire. Pick another for Map.',
  );
  await expect(map).toContainText('M');
  await map.click({ button: 'right' });
  await expect(dialog.getByRole('alert')).toHaveText(
    'RIGHT CLICK stays with Fire. Pick another for Map.',
  );
  await dialog.getByRole('button', { name: 'Back to settings' }).click();
  await dialog.getByRole('button', { name: 'DONE' }).click();
  expect(
    await page.evaluate(() => {
      const { h7, h8, h9 } = JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings;
      return [h7, h8, h9];
    }),
  ).toEqual(['Mouse2', 'Space', 'KeyM']);

  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  const canvas = page.locator('.game-canvas canvas');
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await page.locator('.game-canvas').focus();
  await watchContextMenu(page);
  const { onStage, outside } = await rightClickPlaces(page);
  await page.mouse.move(onStage.x, onStage.y);
  const before = await shotsFired(page);
  await page.mouse.down({ button: 'right' });
  await expect.poll(() => shotsFired(page), { timeout: 15000 }).toBeGreaterThan(before);
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('body')).toHaveAttribute('data-context-menu', 'true');
  // Beside the stage, still over the game's picture, the game cancels the menu too (`GameShell`),
  // and the right-click belongs to the game: it does not let go of the fire (decision 235), so the
  // fire keeps going while the button is down.
  await page.mouse.move(outside.x, outside.y);
  await page.evaluate(() => delete document.body.dataset.contextMenu);
  await page.mouse.down({ button: 'right' });
  await expect(page.locator('body')).toHaveAttribute('data-context-menu', 'true');
  const held = await worldStats(page);
  await expect
    .poll(async () => (await worldStats(page)).shots, { timeout: 15000 })
    .toBeGreaterThan(held.shots);
  await page.mouse.up({ button: 'right' });

  // M opens the large map and closes it again.
  const description = page.locator('#map-description');
  await page.locator('.game-canvas').focus();
  await page.keyboard.press('m');
  await expect(description).toContainText('Map: Large');
  await page.keyboard.press('m');
  await expect(description).toContainText('Map: Compact');
  expect(errors).toEqual([]);
});

test('the map and pause work from mouse buttons', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'soaptank.profile.v1',
      JSON.stringify({ version: 3, settings: { h5: 'Mouse1', h9: 'Mouse2' } }),
    ),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  const description = page.locator('#map-description');
  await expect(description).toContainText('Map: Compact');
  await page.mouse.click(900, 700, { button: 'right' });
  await expect(description).toContainText('Map: Large');
  await page.mouse.click(900, 700, { button: 'right' });
  await expect(description).toContainText('Map: Compact');
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await page.mouse.click(900, 700, { button: 'middle' });
  await expect(paused).toBeVisible();
  await paused.click({ button: 'middle', position: { x: 40, y: 40 } });
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('modifier pause binding resumes through the production dialog with either alias', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'soaptank.profile.v1',
      JSON.stringify({ version: 1, settings: { h5: 'ShiftRight' } }),
    ),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.getByRole('application').focus();
  await page.keyboard.press('ShiftRight');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.keyboard.press('ShiftLeft');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
