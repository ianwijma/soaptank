import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { TankDesign } from '../src/game/core/types';
import { STARTER, builtInTank, openCurrentTankEditor, startSeededRun } from './helpers/run-edit';

// The new editor in a run (docs/v2-plan.md, section 8 step 9, row E21; decision 42): "Edit Your
// Current Tank" opens it in run mode. The level's limits hold, there is no Enter tank code, Share,
// Publish or Test in arena, Back returns to the upgrade screen and a save puts the tank into the run.
test.describe.configure({ mode: 'parallel' });

const RUN = '/';
const header = (page: Page) => page.getByLabel('Editor tools');
const upgrade = (page: Page) =>
  page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
const guard: TankDesign = {
  ...STARTER,
  id: 'guard',
  name: 'Guarded Minnow',
  parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'forcefield', type: 5005, x: 0, y: 0 }],
};
/** The first view (the fit of the tank) lands once the canvas has a size: wait until it stays. */
async function viewSettled(page: Page) {
  const canvas = page.locator('.editor-canvas');
  let last = '',
    same = 0;
  await expect
    .poll(
      async () => {
        const now = (await canvas.getAttribute('data-view')) ?? '';
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [300], timeout: 15000 },
    )
    .toBeGreaterThanOrEqual(3);
}
/** A level-6 run with the guarded tank. */
const guardedRun = (page: Page) =>
  startSeededRun(page, [STARTER, ...Array(6).fill(guard)] as TankDesign[], RUN);

test('an edit in a run opens the editor in run mode: no code, Share, Publish or arena test', async ({
  page,
}) => {
  const { edit, errors } = await guardedRun(page);
  const profile = () => page.evaluate(() => localStorage.getItem('soaptank.profile.v1'));
  const before = await profile();
  await openCurrentTankEditor(page, edit);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(header(page).locator('.editor-rename')).toHaveText('Guarded Minnow');
  // What a library edit has and a run's has not.
  for (const name of ['Enter tank code', 'Share', 'Publish', 'Test in arena'])
    await expect(header(page).getByRole('button', { name })).toHaveCount(0);
  await expect(header(page).getByRole('button', { name: /^Save/ })).toBeVisible();
  // The tank is the player's: the player's categories and the level's gun points.
  await expect(page.locator('.editor-pills button')).toHaveText([
    'Body',
    'Primary',
    'Secondary',
    'Passive',
    'Boss',
  ]);
  // No draft is kept for a run, so the bar does not claim one.
  await expect(header(page).getByText('Draft saved')).toHaveCount(0);

  // Back returns to the upgrade screen, with nothing changed, and Back from there to the game.
  await header(page).getByRole('button', { name: 'Upgrade', exact: true }).click();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(upgrade(page)).toBeVisible();
  await upgrade(page).getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(edit).toBeEnabled();
  expect(await profile()).toBe(before);
  expect(errors).toEqual([]);
});

test('a published tank edited in a run shows "Not published": a run’s edit carries no link (decision 194)', async ({
  page,
}) => {
  // The run's tank is the player's own L10000001, which is published (v3).
  const published: TankDesign = { ...guard, id: 'L10000001', name: 'Foam Fortress' };
  const { edit, errors } = await startSeededRun(
    page,
    [STARTER, ...Array(6).fill(published)] as TankDesign[],
    RUN,
    { tanks: [published], published: [{ id: 'pub-1', localId: 'L10000001', version: 3 }] },
  );
  await openCurrentTankEditor(page, edit);
  await expect(header(page).locator('.editor-rename')).toHaveText('Foam Fortress');
  await expect(header(page).locator('.editor-version')).toHaveText('Not published');
  // An edit changes nothing of that: no "changed" mark of a version the run's tank does not follow.
  await expect(header(page).locator('.editor-version')).not.toContainText('v3');
  expect(errors).toEqual([]);
});

test('a save in a run puts the edited tank into the run and leaves the editor', async ({
  page,
}) => {
  // (The guarded tank's force field already needs a larger tier, so no part can be added to it.)
  const minnow: TankDesign = { ...STARTER, id: 'run-minnow', name: 'Run Minnow' };
  const { edit, errors } = await startSeededRun(page, [STARTER, ...Array(6).fill(minnow)], RUN);
  await openCurrentTankEditor(page, edit);
  const placed = page.locator('.editor-count');
  const before = Number(await placed.innerText());
  await viewSettled(page);
  // A new name and one more part, then Save.
  await header(page).locator('.editor-rename').click();
  await header(page).getByRole('textbox', { name: 'Tank name' }).fill('Run Edit');
  await page.keyboard.press('Enter');
  await page
    .getByRole('group', { name: 'Mirror' })
    .getByRole('button', { name: 'No mirror', exact: true })
    .click();
  await page.locator('.editor-card[data-part="1001"]').click();
  const box = (await page.locator('.editor-canvas-draw').boundingBox())!;
  await page
    .locator('.editor-canvas-draw')
    .click({ position: { x: box.width / 2 + 90, y: box.height / 2 + 60 } });
  await expect(page.locator('.editor-available-message')).toHaveCount(0);
  await expect(placed).toHaveText(String(before + 1));
  await header(page).getByRole('button', { name: /^Save/ }).click();
  // The editor is done: the run goes on with the saved tank.
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Tank health')).toContainText('Run Edit:');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
  expect(saved.tanks.map((tank: TankDesign) => tank.name)).toContain('Run Edit');
  expect(errors).toEqual([]);
});

test('a save in a run that the device refuses shows the error, keeps the editor open and the run as it was (decision 230)', async ({
  page,
}) => {
  // The storage refuses every write of the profile while `__refuseProfile` is set.
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (
        (window as unknown as { __refuseProfile?: boolean }).__refuseProfile &&
        key.startsWith('soaptank.profile')
      )
        throw new DOMException('full', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  });
  const refuse = (on: boolean) =>
    page.evaluate((value) => {
      (window as unknown as { __refuseProfile: boolean }).__refuseProfile = value;
    }, on);
  const minnow: TankDesign = { ...STARTER, id: 'run-minnow', name: 'Run Minnow' };
  const { edit, errors } = await startSeededRun(page, [STARTER, ...Array(6).fill(minnow)], RUN);
  const names = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks as { name: string }[]).map(
        (tank) => tank.name,
      ),
    );
  await openCurrentTankEditor(page, edit);
  await header(page).locator('.editor-rename').click();
  await header(page).getByRole('textbox', { name: 'Tank name' }).fill('Run Edit');
  await page.keyboard.press('Enter');

  await refuse(true);
  await header(page).getByRole('button', { name: /^Save/ }).click();
  // The same error as outside a run; the editor stays on unsaved work and nothing was installed.
  await expect(page.locator('.editor-notice')).toHaveText(
    'The tank could not be saved on this device. Try Save again.',
  );
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(header(page).getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  await expect(header(page).getByText('Saved', { exact: true })).toHaveCount(0);
  expect(await names()).not.toContain('Run Edit');

  // A retry the device takes puts the tank into the run and leaves the editor.
  await refuse(false);
  await header(page).getByRole('button', { name: /^Save/ }).click();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByLabel('Tank health')).toContainText('Run Edit:');
  // Once: the refused press left no tank behind, and the retry wrote one.
  expect((await names()).filter((name) => name === 'Run Edit')).toHaveLength(1);
  // The run holds it as its tank (one health bar line, not a second tank).
  await expect(page.getByLabel('Tank health')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("a save in a run is refused above the level's tier, in the editor's own words", async ({
  page,
}) => {
  // A saved tank whose build is tier 4 sits in a level-1 run (the most a level-1 tank may be is
  // tier 2). It is never edited in the editor, so only the save can notice.
  const big = builtInTank((tank) => tank.avatar && tank.classId === 4);
  const { edit, errors } = await startSeededRun(
    page,
    [STARTER, { ...big, id: 'big-at-level-one', classId: 1 }],
    RUN,
  );
  await openCurrentTankEditor(page, edit);
  await expect(page.locator('.editor-screen')).toBeVisible();
  // The editor shows the calculated tier, not the stored one, and the level a player-role tank
  // can be used from.
  await expect(page.locator('.editor-facts')).toContainText('Tier 4');
  await expect(page.locator('.editor-facts')).toContainText(/Usable from level\d/);
  // `aria-disabled` makes Playwright wait for "enabled": the press is forced, as a finger would.
  await header(page).getByRole('button', { name: /^Save/ }).click({ force: true });
  await expect(page.locator('.editor-notice')).toContainText('Exceeds maximum tank size');
  // Nothing was installed: the editor stays.
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(errors).toEqual([]);
});

test("a save in a run judges an enemy-flagged progression tank by the player's gun points", async ({
  page,
}) => {
  // A profile file can hold a design flagged as an enemy in the progression. Edited in a run it is
  // the player's tank: Talon (tier 1, 9 gun points) must not get the enemy budget (19 at level 1).
  const talon = builtInTank((tank) => tank.id === 'E10000046');
  expect(talon.avatar).toBe(false);
  const { edit, errors } = await startSeededRun(page, [STARTER, talon], RUN);
  await openCurrentTankEditor(page, edit);
  await expect(page.locator('.editor-screen')).toBeVisible();
  // Played as the player's here, but not a player-role tank: no usable level.
  await expect(page.locator('.editor-facts')).toContainText('Usable from level—');
  await header(page).getByRole('button', { name: /^Save/ }).click({ force: true });
  await expect(page.locator('.editor-notice')).toContainText('Not enough Gun Points!');
  expect(errors).toEqual([]);
});

test("the editor's keys are the editor's in a run, not the game's", async ({ page }) => {
  const { edit, errors } = await guardedRun(page);
  await openCurrentTankEditor(page, edit);
  await expect(page.locator('.editor-screen')).toBeVisible();
  // The game's window listener must not cancel a button's keyboard activation: Space on the name
  // opens its field, as it does outside a run.
  const name = header(page).locator('.editor-rename');
  await name.focus();
  await page.keyboard.press('Space');
  await expect(header(page).getByRole('textbox', { name: 'Tank name' })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the browser's Back from a run's editor returns to the upgrade screen and adds no history", async ({
  page,
}) => {
  const { edit, errors } = await guardedRun(page);
  await edit.click();
  await expect(upgrade(page)).toBeVisible();
  const entries = () =>
    page.evaluate(() => {
      const navigation = (window as any).navigation;
      return { count: navigation.entries().length as number, index: navigation.currentEntry.index };
    });
  const before = await entries();
  await upgrade(page).getByRole('button', { name: 'Edit Your Current Tank', exact: true }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(upgrade(page)).toBeVisible();
  // The editor's entry is one Forward away; nothing was pushed on top of it.
  expect(await entries()).toEqual({ count: before.count + 1, index: before.index });
  expect(errors).toEqual([]);
});

test('a part id dropped on the canvas is held to the unlocks of the level', async ({ page }) => {
  const parts: { id: number; name: string; tier: number }[] = JSON.parse(
    readFileSync('src/game/data/parts.json', 'utf8'),
  );
  // A primary weapon that a level-1 run has not unlocked.
  const locked = parts.find((part) => Math.floor(part.id / 1000) === 2 && part.tier >= 4)!;
  const minnow: TankDesign = { ...STARTER, id: 'run-minnow', name: 'Run Minnow' };
  const { edit, errors } = await startSeededRun(page, [STARTER, minnow], RUN);
  await openCurrentTankEditor(page, edit);
  await viewSettled(page);
  const placed = page.locator('.editor-count');
  const before = Number(await placed.innerText());
  // The canvas takes drops while a card is armed (a drag arms nothing by itself here).
  await page.locator('.editor-card[data-part="1001"]').click();
  // A drag from another window carries any part id: the canvas does not trust it.
  const transfer = await page.evaluateHandle((id) => {
    const data = new DataTransfer();
    data.setData('application/x-soaptank-part', String(id));
    return data;
  }, locked.id);
  const box = (await page.locator('.editor-canvas-draw').boundingBox())!;
  await page.locator('.editor-canvas-draw').dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: box.x + box.width / 2 + 90,
    clientY: box.y + box.height / 2 + 60,
  });
  await expect(page.locator('.editor-available-message')).toContainText('Unlocks at level');
  await expect(placed).toHaveText(String(before));
  expect(errors).toEqual([]);
});
