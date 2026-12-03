import { expect, test } from './helpers/frame-paced-test';
import { readFileSync } from 'node:fs';
import { waitForMainMenu } from './helpers/main-menu';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { dimmedAndUndimmed } from './helpers/brightness';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import type { TankDesign } from '../src/game/core/types';

const avatars: TankDesign[] = JSON.parse(
  readFileSync('src/game/data/tanks.json', 'utf8'),
).avatar_defaults;

test(`upgrade menu keeps the live game canvas visible under a dim layer and blocks input`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const starter = avatars[0];
  await page.addInitScript(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      version: 1,
      creatorHelpSeen: true,
      tankViewerHelpSeen: true,
      secondaryHelpSeen: true,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: DEFAULT_SETTINGS,
      progression: [starter, avatars.find((t) => t.name === 'Sturdy')!, starter],
    },
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Actual size', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  const canvas = page.locator('.game-canvas canvas').first();
  await expect(canvas).toBeVisible();
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  const canvasHandle = await canvas.elementHandle();
  const sameCanvas = () =>
    canvas.evaluate((node, original) => node === original, canvasHandle) as Promise<boolean>;
  const map = page.getByRole('button', { name: 'Change map size', exact: true }),
    edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  const mapText = () => page.locator('#map-description').textContent();
  const mapBefore = await mapText();
  // Where the HUD buttons are, before the menu covers them.
  const mapBox = (await map.boundingBox())!,
    editBox = (await edit.boundingBox())!;
  await page.locator('.game-canvas').evaluate((node) => {
    const seen: string[] = ((window as unknown as { leaked: string[] }).leaked = []);
    for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'keyup'])
      node.addEventListener(type, () => seen.push(type), true);
  });
  const leaked = () => page.evaluate(() => (window as unknown as { leaked: string[] }).leaked);

  await edit.click();
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true }),
    dim = page.locator('.upgrade-dim');
  await expect(menu).toBeVisible();

  // No bitmap canvas replaces the game view: only the renderer's own canvas, still the same one.
  await expect(page.locator('.upgrade-bitmap')).toHaveCount(0);
  await expect(menu.locator('.upgrade-foreground > canvas')).toHaveCount(0);
  await expect(canvas).toBeVisible();
  expect(await sameCanvas()).toBe(true);

  // The dim covers the whole game view, and the 550x450 menu is centred on it.
  const view = (await page.locator('.game-canvas').boundingBox())!;
  expect((await dim.boundingBox())!).toEqual(view);
  const box = (await menu.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(view.x + view.width / 2, 0);
  expect(box.y + box.height / 2).toBeCloseTo(view.y + view.height / 2, 0);

  // It comes in with the menu's counter and settles at exactly 50%.
  const opacity = async () => Number(await dim.evaluate((node) => getComputedStyle(node).opacity));
  await expect(dim).toHaveAttribute('data-dim-progress', '39', { timeout: 15000 });
  expect(await opacity()).toBeCloseTo(0.5, 5);
  expect(await sameCanvas()).toBe(true);

  // A game area the menu does not cover is half as bright under the dim, and not black.
  await page.mouse.move(0, 0);
  const area = [200, 440, 150, 8];
  const { dimmed, undimmed } = await dimmedAndUndimmed(
    page,
    dim,
    () => page.locator('.stage-space').screenshot(),
    area,
  );
  expect(undimmed).toBeGreaterThan(10);
  expect(dimmed).toBeLessThan(undimmed * 0.6);
  expect(dimmed).toBeGreaterThan(undimmed * 0.4);

  // The map and edit buttons sit under the dim; the dialog's scrim takes the pointer first.
  for (const hud of [mapBox, editBox]) {
    const at = { x: hud.x + hud.width / 2, y: hud.y + hud.height / 2 };
    expect(
      await page.evaluate(
        ({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.modal-scrim'),
        at,
      ),
    ).toBe(true);
    await page.mouse.click(at.x, at.y);
  }
  for (const key of ['KeyW', 'Space', 'KeyP', 'KeyM']) await page.keyboard.press(key);
  expect(await leaked()).toEqual([]);
  expect(await mapText()).toBe(mapBefore);
  // The same menu is still open: the Edit click did not start a new one (a new menu restarts at 0).
  await expect(dim).toHaveAttribute('data-dim-progress', '39');
  await expect(menu).toBeVisible();
  expect(errors).toEqual([]);
});
