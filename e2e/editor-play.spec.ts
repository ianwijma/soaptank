import { builtInTanks } from './helpers/built-in-tanks';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { openMyTanks } from './helpers/journey/editor';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureTank } from './helpers/tank-code';
import { withWorld } from './helpers/wide-window';

// The editor's "Play" (docs/v2-plan.md, workstream F, "Quick play", row F7): the same quick play the
// menu's Play starts (a run from the basic tank, the enemy sources used last), holding the tank as
// it is in the editor with no save; a build that cannot be played says what is missing; leaving the
// run returns to the editor with its work.
test.describe.configure({ mode: 'parallel' });

const avatars: (TankDesign & { sourceCode?: string })[] = builtInTanks.avatar_defaults;
const starter = avatars[0];
const other = avatars.find((tank) => tank.id === 'A10000057')!;
const base = { ...starter, sourceCode: undefined };
const player: TankDesign = { ...base, id: 'L10000001', name: 'Quick player', avatar: true };

const placed = (page: Page) => page.locator('.editor-count');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const run = (page: Page) => page.locator('.game-canvas canvas');

/** Opens `tank` of the library in the new editor, through the menu and My tanks. */
async function openLibraryEditor(page: Page, tank: TankDesign) {
  await page.addInitScript(
    ({ tank }) => {
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks: [tank],
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      );
    },
    { tank },
  );
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText(tank.name, { exact: true }) })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await expect(page.locator('.editor-screen')).toBeVisible();
}

/** Loads `other`'s code as the editor's work (one undo step, not saved to the library). */
async function loadOther(page: Page) {
  await page.getByRole('button', { name: 'Enter tank code', exact: true }).click();
  const window = page.getByRole('dialog', { name: 'Enter tank code' });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(other.sourceCode!);
  await window.getByRole('button', { name: 'LOAD IN EDITOR' }).click();
  await expect(placed(page)).toHaveText(String(other.parts.length));
}

/** Presses Play: a run begins, as the basic tank at the first level. */
async function playFromEditor(page: Page) {
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(run(page)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.editor-screen')).toHaveCount(0);
}

/** What the run holds of the tank being edited, and what the profile on the device still has. */
async function runHolds(page: Page) {
  return withWorld(page, (world) => ({
    level: world.progression.level as number,
    driven: world.player.design.avatar as boolean,
    first: {
      id: world.avatarLibrary[0].id as string,
      parts: world.avatarLibrary[0].parts.length as number,
    },
  }));
}
const savedParts = (page: Page) =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks[0].parts.length as number,
  );

/** After the run: the editor again, with its unsaved work and undo, and Save still to press. */
async function expectEditorBack(page: Page) {
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(run(page)).toHaveCount(0);
  await expect(placed(page)).toHaveText(String(other.parts.length));
  await expect(undo(page)).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  await undo(page).click();
  await expect(placed(page)).toHaveText(String(starter.parts.length));
}

test('Play starts a run that holds the unsaved work, and the pause menu returns to the editor', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openLibraryEditor(page, player);
  await loadOther(page);

  await playFromEditor(page);
  // Quick play: from the basic tank at the first level, with the work among the tanks it can use.
  const held = await runHolds(page);
  expect(held.level).toBe(0);
  expect(held.driven).toBe(true);
  expect(held.first).toEqual({ id: player.id, parts: other.parts.length });
  // Nothing was saved to get there.
  expect(await savedParts(page)).toBe(starter.parts.length);

  await page.getByRole('button', { name: 'Pause game' }).click();
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await expectEditorBack(page);
  expect(await savedParts(page)).toBe(starter.parts.length);

  // One editor entry in the history: Back leaves the editor for My tanks, not for the run.
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the browser Back leaves the run for the editor, with the work', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openLibraryEditor(page, player);
  await loadOther(page);
  await playFromEditor(page);
  expect((await runHolds(page)).first.parts).toBe(other.parts.length);

  await page.goBack();
  await expectEditorBack(page);
  expect(errors).toEqual([]);
});

test('a build that cannot be played says what is missing and stays in the editor', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  const notice = page.locator('.editor-notice');
  const press = () => page.getByRole('button', { name: 'Play', exact: true }).click();

  // A new tank has both role boxes ticked (decision 169): it is the player's, so it asks for a
  // weapon first. With "by the player" unticked it is an enemy and asks for a bubble.
  await press();
  await expect(notice).toHaveText('You must have at least 1 weapon to play an Avatar tank');
  await page.getByTestId('editor-roles').getByRole('checkbox', { name: 'by the player' }).uncheck();
  await press();
  await expect(notice).toHaveText('You must have at least 1 bubble to play a tank');
  await expect(run(page)).toHaveCount(0);
  await expect(page.locator('.editor-screen')).toBeVisible();

  // A part past the edge is refused as Save and the arena test refuse it.
  const past: TankDesign = structuredClone(starter);
  delete past.sourceCode;
  past.parts[0].x = 1500;
  await page.getByRole('button', { name: 'Enter tank code', exact: true }).click();
  const window = page.getByRole('dialog', { name: 'Enter tank code' });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(encodeFixtureTank(past));
  await window.getByRole('button', { name: 'LOAD IN EDITOR' }).click();
  await expect(placed(page)).toHaveText(String(past.parts.length));
  await press();
  await expect(notice).toHaveText('Past the edge: move it inside to save');
  await expect(run(page)).toHaveCount(0);
  await expect(undo(page)).toBeEnabled();
  expect(errors).toEqual([]);
});

test.describe('on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the bar has a Play button that fits, and the run returns to the editor', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openLibraryEditor(page, player);
    await expect(page.locator('.editor-screen')).toHaveAttribute('data-phone', '');
    const play = page.getByRole('button', { name: 'Play', exact: true });
    await expect(play).toBeVisible();
    // The bar keeps to the window: no button is cut off at the side.
    const bar = (await page.locator('.editor-top-phone').boundingBox())!;
    const rect = (await play.boundingBox())!;
    expect(rect.x + rect.width).toBeLessThanOrEqual(bar.x + bar.width);
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await play.tap();
    await expect(run(page)).toBeVisible({ timeout: 30000 });
    expect((await runHolds(page)).first.id).toBe(player.id);
    await page.goBack();
    await expect(page.locator('.editor-screen')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
