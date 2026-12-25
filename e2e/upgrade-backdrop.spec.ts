import { expect, test } from './helpers/frame-paced-test';
import { passStartScreen } from './helpers/start-screen';
import { readFileSync } from 'node:fs';
import { builtInTanks } from './helpers/built-in-tanks';
import { waitForMainMenu } from './helpers/main-menu';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { dimmedAndUndimmed, meanColor } from './helpers/brightness';
import { gamePicture } from './helpers/game-picture';
import { useRealRenderer } from './helpers/photoreal';
import { photorealFiles } from './helpers/photoreal-files';
import { setStageScale } from './helpers/stage-scale';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { PROFILE_VERSION } from '../src/game/core/profile-version';
import type { TankDesign } from '../src/game/core/types';

const avatars: TankDesign[] = builtInTanks.avatar_defaults;
// The Edit button's hit bounds in the compact map's layout.
const editBounds: { x: number } = JSON.parse(
  readFileSync('src/game/data/hud-geometry.json', 'utf8'),
).edit.modes[0].bounds;

test(`upgrade menu keeps the live game canvas visible under a dim layer and blocks input`, async ({
  page,
}) => {
  test.setTimeout(240000);
  // The picture is held by the real renderer. The window is as low as the menu's sides can be read
  // in: software GL draws the photoreal picture slowly.
  await page.setViewportSize({ width: 1100, height: 500 });
  await useRealRenderer(page);
  const starter = avatars[0];
  await page.addInitScript(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      version: PROFILE_VERSION,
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
  await passStartScreen(page);
  await waitForMainMenu(page);
  await setStageScale(page, 1);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  const canvas = page.locator('.game-canvas canvas').first();
  // The real renderer's first picture can take well over 5 s on a runner.
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  const canvasHandle = await canvas.elementHandle();
  const sameCanvas = () =>
    canvas.evaluate((node, original) => node === original, canvasHandle) as Promise<boolean>;
  const map = page.getByRole('button', { name: 'Change map size', exact: true }),
    edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  const mapText = () => page.locator('#map-description').textContent();
  const mapBefore = await mapText();
  // The Edit button slides in again after the field travel. Part way in, its centre is left of the
  // stage, where it is clipped away: wait until it is at rest (the slider's x within 2 of 24).
  await expect(edit).toBeEnabled({ timeout: 15000 });
  await expect
    .poll(() => edit.evaluate((node) => parseFloat((node as HTMLElement).style.left)), {
      timeout: 15000,
    })
    .toBeGreaterThan(22 + editBounds.x);
  // Where the HUD buttons are, before the menu covers them.
  const mapBox = (await map.boundingBox())!,
    editBox = (await edit.boundingBox())!;
  const centre = (box: typeof mapBox) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  // A click on each of these points reaches its button now.
  for (const [button, box] of [
    [map, mapBox],
    [edit, editBox],
  ] as const)
    expect(
      await button.evaluate(
        (node, { x, y }) => document.elementFromPoint(x, y) === node,
        centre(box),
      ),
    ).toBe(true);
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

  // The dim covers the whole game view (the canvas, which covers the window), and the menu fills
  // that view too (its content keeps to a column in the middle).
  const view = (await page.locator('.game-canvas canvas').boundingBox())!;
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
  // The menu fills the view but keeps its content to a 760 px column, so the window's left edge
  // is game picture and dim only.
  const area = [20, 440, 150, 8];
  const { dimmed, undimmed } = await dimmedAndUndimmed(page, dim, () => page.screenshot(), area);
  expect(undimmed).toBeGreaterThan(10);
  expect(dimmed).toBeLessThan(undimmed * 0.6);
  expect(dimmed).toBeGreaterThan(undimmed * 0.4);

  // The map and edit buttons sit under the dim; the dialog's scrim takes the pointer first.
  for (const hud of [mapBox, editBox]) {
    const at = centre(hud);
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

  // The picture under the menu holds while the stage clock runs on (about half a second here).
  const stageFrames = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let left = 30;
          const tick = () => (left-- ? requestAnimationFrame(tick) : resolve());
          requestAnimationFrame(tick);
        }),
    );
  await page.mouse.move(0, 0);
  const held = await gamePicture(page);
  await stageFrames();
  expect((await gamePicture(page)).equals(held)).toBe(true);

  // It is still the same picture behind the menu's child screens.
  await menu
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
  await expect(dim).toHaveAttribute('data-upgrade-child', 'creator');
  await expect(page.locator('.editor-screen')).toBeVisible();
  await stageFrames();
  expect((await gamePicture(page)).equals(held)).toBe(true);

  // However the menu closes, the picture follows the world again.
  const runsAgain = async (before: Buffer) => {
    await expect(dim).toHaveCount(0);
    await expect.poll(async () => (await gamePicture(page)).equals(before)).toBe(false);
    const running = await gamePicture(page);
    await expect.poll(async () => (await gamePicture(page)).equals(running)).toBe(false);
  };
  // The new editor's Back returns to the upgrade screen (decision 42); that screen's Back closes it.
  await page
    .getByLabel('Editor tools')
    .getByRole('button', { name: 'Upgrade', exact: true })
    .click();
  const back = menu.getByRole('button', { name: 'Back', exact: true });
  await back.click();
  await runsAgain(held);
  for (const close of [
    // Pressed on a menu button: the screenshots above hid the page, which drops the focus.
    () => back.press('Escape'),
    () => back.click(),
  ]) {
    await edit.click();
    await expect(dim).toHaveAttribute('data-dim-progress', '39', { timeout: 15000 });
    await page.mouse.move(0, 0);
    const picture = await gamePicture(page);
    await stageFrames();
    expect((await gamePicture(page)).equals(picture)).toBe(true);
    await close();
    await runsAgain(picture);
  }
  expect(errors).toEqual([]);
});

test(`the automatic upgrade menu holds the picture, shows the chosen tank and lets go`, async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const fetched = photorealFiles(page);
  // A pinned clock and no motion: only the world's own frames may change the picture.
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('main-effects');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  // The fixture's own output: while the run starts, the loading screen has a status region too.
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  await expect(page.locator('#stage')).toHaveAttribute('data-picture', 'ready', { timeout: 30000 });
  expect(fetched()).toBeGreaterThan(0);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const read = async () => JSON.parse((await status.getAttribute('data-main-effects'))!);
  const press = (name: string) =>
    page.getByRole('button', { name, exact: true }).dispatchEvent('click');
  await press('Manual clock');
  // A ground area clear of the tank, the burst and the HUD, and its colour before any flash.
  const area = [400, 250, 130, 100];
  const unflashed = await meanColor(page, await gamePicture(page), area);
  await press('Add burst');
  // The menu is born on the first frame, with a full red flash on screen.
  await press('Capture next upgrade');
  await press('Advance 1 frame');
  await expect.poll(async () => (await read()).mode).toBe('upgrade');

  // The flash is not part of the held picture: it fades on its own canvas, above it.
  const born = await gamePicture(page);
  // (The reef's sand is warm by itself, so the colour is compared with the one before.)
  (await meanColor(page, born, area)).forEach((channel, i) =>
    expect(Math.abs(channel - unflashed[i]!), `channel ${i}`).toBeLessThanOrEqual(3),
  );
  const artAge = (await read()).avatarArtAge;
  await press('Advance 30 frames');
  await expect.poll(async () => (await read()).avatarArtAge).toBe(artAge + 30);
  expect((await read()).gameFrames).toBe(1);
  expect((await read()).alpha).toEqual([]);
  expect((await gamePicture(page)).equals(born)).toBe(true);

  // A choice shows the new tank at once, and the picture holds while the menu closes over it.
  await press('Choose upgrade');
  await press('Advance 1 frame');
  const chosen = await gamePicture(page);
  expect(chosen.equals(born)).toBe(false);
  await press('Advance 30 frames');
  await expect.poll(async () => (await read()).mode).toBe('upgrade');
  expect((await gamePicture(page)).equals(chosen)).toBe(true);

  // The menu's counter runs out, and the picture follows the world again.
  await press('Advance 30 frames');
  await expect.poll(async () => (await read()).mode).toBe('playing');
  const running = await gamePicture(page);
  // Control: the running world drawn again without a step is the same picture.
  await press('Redraw');
  expect((await gamePicture(page)).equals(running)).toBe(true);
  await press('Advance 30 frames');
  expect((await gamePicture(page)).equals(running)).toBe(false);
  expect(errors).toEqual([]);
});
