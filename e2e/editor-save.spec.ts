import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import {
  expectTankInLibrary,
  leaveEditor,
  openEditor,
  openMyTanks,
  placePart,
} from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { marksOfCode } from './helpers/tank-code';

// The new editor's name and Save (docs/v2-plan.md, section 8 step 9, row E16; decisions 38, 39,
// 41, 50): tap the name to rename, Save writes the tank to the library, the version label says
// "Not published", and a part past the edge blocks saving.
test.describe.configure({ mode: 'parallel' });

const data = builtInTanks;
const starter: TankDesign = data.avatar_defaults[0];

const part = (key: string, over: Partial<TankPart>): TankPart => ({
  key,
  type: 1001,
  twin: '',
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  radius: 7,
  ...over,
});
const tankOf = (id: string, name: string, parts: TankPart[]): TankDesign => ({
  ...starter,
  id,
  name,
  avatar: false,
  sourceCode: undefined,
  parts,
});
const fine = tankOf('save16', 'Save Tank', [
  part('bg', { x: -100, y: -80 }),
  part('solo', { x: -60, y: 10 }),
  part('gun', { type: 4001, x: 20, y: 90 }),
]);
/** The same with a bubble far outside the ring of its tier. */
const FAR = { x: 900, y: 0 };
const past = tankOf('past16', 'Past Tank', [
  part('bg', { x: -100, y: -80 }),
  part('far', { x: FAR.x, y: FAR.y }),
]);

async function openTank(page: Page, tank: TankDesign) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'save.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tank)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(canvas(page)).toBeVisible();
  await expect(canvas(page)).toHaveAttribute('data-parts', String(tank.parts.length));
  // The first view (the fit of the tank) lands once the canvas has a size: wait until it stays.
  let last = '',
    same = 0;
  await expect
    .poll(
      async () => {
        const now = (await canvas(page).getAttribute('data-view')) ?? '';
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [300], timeout: 15000 },
    )
    .toBeGreaterThanOrEqual(3);
}

const canvas = (page: Page) => page.locator('.editor-canvas');
const header = (page: Page) => page.getByLabel('Editor tools');
const nameButton = (page: Page) => header(page).locator('.editor-rename');
const nameField = (page: Page) => header(page).getByRole('textbox', { name: 'Tank name' });
const saveButton = (page: Page) => header(page).getByRole('button', { name: /^Save/ });
const alert = (page: Page) => page.locator('.editor-notice');
async function at(page: Page, point: { x: number; y: number }) {
  const rect = (await page.locator('.editor-canvas-draw').boundingBox())!,
    [zoom, cx, cy] = (await canvas(page).getAttribute('data-view'))!.split(' ').map(Number);
  return {
    x: rect.x + rect.width / 2 + (point.x - cx) * zoom,
    y: rect.y + rect.height / 2 + (point.y - cy) * zoom,
  };
}
/** How many library entries have exactly this name. */
const inLibrary = (page: Page, name: string) =>
  page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText(name, { exact: true }) })
    .count();

test('a tap on the name edits it; Enter takes it, Escape and an empty name keep the old', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, fine);
  await expect(nameButton(page)).toHaveText('Save Tank');
  await expect(header(page).getByText('Not published')).toBeVisible();

  await nameButton(page).click();
  await expect(nameField(page)).toBeFocused();
  await expect(nameField(page)).toHaveValue('Save Tank');
  await nameField(page).fill('Brawler Two');
  await page.keyboard.press('Enter');
  await expect(nameField(page)).toHaveCount(0);
  await expect(nameButton(page)).toHaveText('Brawler Two');
  // The focus stays with the name, so Tab goes on from there.
  await expect(nameButton(page)).toBeFocused();

  // Escape gives the edit up.
  await nameButton(page).click();
  await nameField(page).fill('Never Used');
  await page.keyboard.press('Escape');
  await expect(nameButton(page)).toHaveText('Brawler Two');
  await expect(nameButton(page)).toBeFocused();

  // Letters, digits, space, underscore, hyphen and apostrophe only; a text with others is not taken.
  await nameButton(page).click();
  await nameField(page).fill('Bad<name>');
  await expect(nameField(page)).toHaveValue('Brawler Two');
  // Nothing left keeps the old name.
  await nameField(page).fill('   ');
  await page.keyboard.press('Enter');
  await expect(nameButton(page)).toHaveText('Brawler Two');
  // At most 25 characters.
  await nameButton(page).click();
  await nameField(page).fill('a'.repeat(30));
  await expect(nameField(page)).toHaveValue('a'.repeat(25));
  await page.keyboard.press('Enter');
  await expect(nameButton(page)).toHaveText('a'.repeat(25));
  expect(errors).toEqual([]);
});

test('Save writes the tank to the library under its new name and then says it is saved', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, fine);
  await expect(saveButton(page)).toHaveText('Save');
  await expect(saveButton(page)).toBeEnabled();
  await nameButton(page).click();
  await nameField(page).fill('Brawler Two');
  await page.keyboard.press('Enter');
  await saveButton(page).click();
  await expect(alert(page)).toHaveCount(0);
  await expect(saveButton(page)).toHaveText('Saved');
  await expect(saveButton(page)).toBeDisabled();
  await expect(header(page).getByText('Saved to library')).toBeVisible();
  // The version label stays what it was: nothing is published.
  await expect(header(page).getByText('Not published')).toBeVisible();
  // An enemy tank is stored with the numbers calculated from its build, not the typed-in ones (the
  // profile's own normalising guards this too: `tests/creator-calculated-stats.test.ts`).
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('soaptank.profile.v1') ?? '{"tanks":[]}').tanks.find(
      (tank: { name: string }) => tank.name === 'Brawler Two',
    ),
  );
  // (The calculated numbers of this build: `tankStats` gives tier 1, 1, 1 and 2.8.)
  expect(stored).toMatchObject({ classId: 1, life: 1, reward: 1, speed: 2.8 });

  // The next change makes it saveable again, and the rename too.
  await nameButton(page).click();
  await nameField(page).fill('Brawler Three');
  await page.keyboard.press('Enter');
  await expect(saveButton(page)).toHaveText('Save');
  await expect(header(page).getByText('Saved to library')).toHaveCount(0);

  // The library holds the saved tank.
  await header(page).getByRole('button', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await expectTankInLibrary(page, 'Brawler Two');
  expect(await inLibrary(page, 'Brawler Three')).toBe(0);
  expect(errors).toEqual([]);
});

test('Save stores a name without spaces at its start and end; spaces inside stay (decision 224)', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  // A file with spaces around the name joins the library trimmed, and Save of it stores it trimmed.
  await openTank(page, tankOf('pad224', '  Padded  Tank ', fine.parts));
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  const stored = (name: string) =>
    page.evaluate(
      (wanted) =>
        (
          JSON.parse(localStorage.getItem('soaptank.profile.v1') ?? '{"tanks":[]}').tanks as {
            name: string;
          }[]
        ).filter((tank) => tank.name === wanted).length,
      name,
    );
  // The file's own entry joined the library trimmed too (every way in does), so Save made a second.
  expect(await stored('Padded  Tank')).toBe(2);
  expect(await stored('  Padded  Tank ')).toBe(0);

  // A name typed with spaces around it is taken without them, and saved so.
  await nameButton(page).click();
  await nameField(page).fill('   Typed  Name   ');
  await page.keyboard.press('Enter');
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  expect(await stored('Typed  Name')).toBe(1);
  expect(await stored('   Typed  Name   ')).toBe(0);
  expect(errors).toEqual([]);
});

test('a Save the device refuses shows an error and stays unsaved; a retry that works says Saved (decision 230)', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  // The device's storage refuses every write of the profile while `__refuseProfile` is set.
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
  /** How many library entries the device holds under this name. */
  const held = (name: string) =>
    page.evaluate(
      (wanted) =>
        (
          JSON.parse(localStorage.getItem('soaptank.profile.v1') ?? '{"tanks":[]}').tanks as {
            name: string;
          }[]
        ).filter((tank) => tank.name === wanted).length,
      name,
    );
  await openTank(page, fine);
  // (The imported file's own entry is the one the device holds before Save.)
  expect(await held('Save Tank')).toBe(1);

  await refuse(true);
  await saveButton(page).click();
  // An error in the editor's notice; no "Saved" anywhere; Save can be pressed again.
  await expect(alert(page)).toHaveText(
    'The tank could not be saved on this device. Try Save again.',
  );
  await expect(saveButton(page)).toHaveText('Save');
  await expect(saveButton(page)).toBeEnabled();
  await expect(header(page).getByText('Saved to library')).toHaveCount(0);
  await expect(header(page).getByText('Saved', { exact: true })).toHaveCount(0);
  // The game still warns that the device is not taking writes.
  await expect(page.locator('.save-notice')).toHaveText('LOCAL SAVING UNAVAILABLE');
  expect(await held('Save Tank')).toBe(1);

  // The retry, with the device taking writes again, saves it once.
  await refuse(false);
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  await expect(saveButton(page)).toBeDisabled();
  await expect(header(page).getByText('Saved to library')).toBeVisible();
  await expect(alert(page)).toHaveCount(0);
  await expect(page.locator('.save-notice')).toHaveText('');
  expect(await held('Save Tank')).toBe(2);
  expect(errors).toEqual([]);
});

test('with no usable storage a Save works in memory and says the tank is not stored (decision 230)', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  // The browser's storage cannot be read or written: the profile lives only in this tab.
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    const get = Storage.prototype.getItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith('soaptank.profile')) throw new DOMException('no', 'SecurityError');
      return set.call(this, key, value);
    };
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith('soaptank.profile')) throw new DOMException('no', 'SecurityError');
      return get.call(this, key);
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(page.locator('.save-notice')).toContainText('CHANGES MAY NOT BE SAVED');
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await nameButton(page).click();
  await nameField(page).fill('Tab Tank');
  await page.keyboard.press('Enter');
  await page.getByTestId('editor-roles').getByRole('checkbox', { name: 'by the player' }).uncheck();
  await saveButton(page).click();
  // Saved for the session, with the honest words; not the "try again" of a refused write.
  await expect(saveButton(page)).toHaveText('Saved');
  await expect(alert(page)).toHaveText(
    'The tank is kept until this tab closes. It is not stored on this device.',
  );
  // It is in the library for this session.
  await leaveEditor(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
  await expectTankInLibrary(page, 'Tab Tank');
  expect(errors).toEqual([]);
});

test('an undo back to the saved build says saved again, so it is not saved twice', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, fine);
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');

  const spot = await at(page, { x: -60, y: 10 });
  await page.mouse.click(spot.x, spot.y);
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  await page.keyboard.press('Delete');
  await expect(saveButton(page)).toHaveText('Save');
  await header(page).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(canvas(page)).toHaveAttribute('data-parts', String(fine.parts.length));
  await expect(saveButton(page)).toHaveText('Saved');
  expect(errors).toEqual([]);
});

// Replaces "after a save, a test in the arena and back finds the saved build", which asserted
// `Save` after the way back. That pinned a rebuilt editor that forgot the save, so a second press
// wrote a second library copy of the same build. The plan (E19, "Test … returns to the editor
// exactly as it was") says the opposite: it was saved, and it is saved.
test('after a save, a test in the arena and back leaves the build saved, and no second copy is written', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, fine);
  await nameButton(page).click();
  await nameField(page).fill('Brawler Two');
  await page.keyboard.press('Enter');
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');

  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible({ timeout: 30000 });
  await page.goBack();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(nameButton(page)).toHaveText('Brawler Two');
  // As it was: saved, with nothing to save again.
  await expect(saveButton(page)).toHaveText('Saved');
  await expect(saveButton(page)).toBeDisabled();
  await expect(header(page).getByText('Saved to library')).toBeVisible();
  // The library holds the tank once.
  await header(page).getByRole('button', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(await inLibrary(page, 'Brawler Two')).toBe(1);
  expect(errors).toEqual([]);
});

test('after a save, a test in the arena and back keeps the undo history, and a change is unsaved again', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, fine);
  // One edit before the save: a part removed, which undo takes back.
  const spot = await at(page, { x: -60, y: 10 });
  await page.mouse.click(spot.x, spot.y);
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  await page.keyboard.press('Delete');
  await expect(canvas(page)).toHaveAttribute('data-parts', String(fine.parts.length - 1));
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');

  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible({ timeout: 30000 });
  await page.goBack();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(canvas(page)).toHaveAttribute('data-parts', String(fine.parts.length - 1));
  await expect(saveButton(page)).toHaveText('Saved');
  // The undo history came back with it: undoing the removal makes the build unsaved, redo is saved.
  const undo = header(page).getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(canvas(page)).toHaveAttribute('data-parts', String(fine.parts.length));
  await expect(saveButton(page)).toHaveText('Save');
  await header(page).getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(canvas(page)).toHaveAttribute('data-parts', String(fine.parts.length - 1));
  await expect(saveButton(page)).toHaveText('Saved');
  expect(errors).toEqual([]);
});

test('a change after a save, a test in the arena and back: an undo to the saved build says saved', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, fine);
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  const spot = await at(page, { x: -60, y: 10 });
  await page.mouse.click(spot.x, spot.y);
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  await page.keyboard.press('Delete');
  await expect(saveButton(page)).toHaveText('Save');

  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible({ timeout: 30000 });
  await page.goBack();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(canvas(page)).toHaveAttribute('data-parts', String(fine.parts.length - 1));
  await expect(saveButton(page)).toHaveText('Save');
  // As before the arena: the undo gives back the saved build, which is saved (so no second copy).
  await header(page).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(canvas(page)).toHaveAttribute('data-parts', String(fine.parts.length));
  await expect(saveButton(page)).toHaveText('Saved');
  expect(errors).toEqual([]);
});

test('a part past the edge blocks Save with the reason, until it is moved or removed', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, past);
  await nameButton(page).click();
  await nameField(page).fill('Never Saved');
  await page.keyboard.press('Enter');
  await expect(canvas(page)).toHaveAttribute('data-invalid', '1');
  await expect(saveButton(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(saveButton(page)).toHaveAttribute('title', 'Past the edge: move it inside to save');
  // `aria-disabled` makes Playwright wait for "enabled": the press is forced, as a finger would.
  await saveButton(page).click({ force: true });
  await expect(alert(page)).toHaveText(/Past the edge: move it inside to save/);
  await expect(saveButton(page)).toHaveText('Save');

  // Removing the part makes the tank saveable.
  // The new name can change the top bar's height, and so the canvas's: wait until it has been drawn
  // at its new size, or the press is measured against the old one.
  await expect
    .poll(() =>
      page
        .locator('.editor-canvas-draw')
        .evaluate((node) =>
          Math.abs((node as HTMLCanvasElement).height - node.getBoundingClientRect().height),
        ),
    )
    .toBeLessThan(1);
  const spot = await at(page, FAR);
  await page.mouse.click(spot.x, spot.y);
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  await page.keyboard.press('Delete');
  await expect(canvas(page)).toHaveAttribute('data-invalid', '0');
  await expect(saveButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  await header(page).getByRole('button', { name: 'Library' }).click();
  await expectTankInLibrary(page, 'Never Saved');
  expect(errors).toEqual([]);
});

test('a tank without a bubble is refused with the old save words', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page, tankOf('gun16', 'Gun Only', [part('gun', { type: 4001, x: 20, y: 90 })]));
  await saveButton(page).click({ force: true });
  await expect(alert(page)).toHaveText(/You must have at least 1 bubble to save a tank/);
  await header(page).getByRole('button', { name: 'Library' }).click();
  // Only the imported tank is there: nothing was saved.
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(await inLibrary(page, 'Gun Only')).toBe(1);
  expect(errors).toEqual([]);
});

const roleBoxes = (page: Page) => page.getByTestId('editor-roles');
/** The library tanks of this name (the imported one and the saved one) as stored. */
const libraryTanks = (page: Page, name: string) =>
  page.evaluate(
    (tankName) =>
      (
        JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks as {
          name: string;
          avatar: boolean;
          sourceCode?: string;
        }[]
      ).filter((t) => t.name === tankName),
    name,
  );

test('the role boxes sit under the name; the last one ticked stays, and Save keeps both marks', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, fine);
  const asEnemy = roleBoxes(page).getByRole('checkbox', { name: 'as an enemy' });
  const byPlayer = roleBoxes(page).getByRole('checkbox', { name: 'by the player' });
  // A tank with one role starts with that role ticked.
  await expect(asEnemy).toBeChecked();
  await expect(byPlayer).not.toBeChecked();
  // The last box ticked cannot be cleared: it stays and says why.
  await expect(asEnemy).toHaveAttribute('aria-disabled', 'true');
  await asEnemy.click({ force: true });
  await expect(asEnemy).toBeChecked();
  await expect(alert(page)).toContainText('must be usable as an enemy, by the player, or both');
  // Both ticked is a change to save.
  await byPlayer.check();
  await expect(saveButton(page)).toHaveText(/^Save/);
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  await expect(header(page).locator('.editor-draft')).toHaveText(/^Saved/);
  // The saved tank holds both marks in its code, and its stats role is the player's.
  const saved = (await libraryTanks(page, 'Save Tank')).filter((t) => t.avatar && t.sourceCode);
  expect(saved).toHaveLength(1);
  expect(marksOfCode(saved[0].sourceCode!)).toEqual({ enemy: true, player: true });
  // Unticking one after a Save is a new change.
  await byPlayer.uncheck();
  await expect(saveButton(page)).toBeEnabled();
  await expect(header(page).locator('.editor-draft')).not.toHaveText(/^Saved/);
  expect(errors).toEqual([]);
});

test.describe('on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('rename by a tap on the name; Save is in the menu', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openTank(page, fine);
    await nameButton(page).tap();
    await nameField(page).fill('Phone Brawler');
    await page.keyboard.press('Enter');
    await expect(nameButton(page)).toHaveText('Phone Brawler');
    await page.getByRole('button', { name: 'More' }).tap();
    const item = page.getByRole('menuitem', { name: 'Save', exact: true });
    await expect(item).toBeEnabled();
    await item.tap();
    await expect(page.getByRole('menu')).toHaveCount(0);
    // The bar is narrow: it says "Saved" (the words "to library" are left out).
    await expect(header(page).locator('.editor-draft')).toHaveText(/^Saved/);
    await expect(header(page).locator('.editor-draft')).toBeVisible();
    await page.getByRole('button', { name: 'More' }).tap();
    await expect(page.getByRole('menuitem', { name: 'Saved', exact: true })).toBeDisabled();
    expect(errors).toEqual([]);
  });

  test('the role boxes are two switches in the menu, and one stays on', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openTank(page, fine);
    await page.getByRole('button', { name: 'More' }).tap();
    const menu = page.getByRole('menu', { name: 'More' });
    const asEnemy = menu.getByRole('menuitemcheckbox', { name: 'Usable as an enemy' });
    const byPlayer = menu.getByRole('menuitemcheckbox', { name: 'Usable by the player' });
    await expect(asEnemy).toHaveAttribute('aria-checked', 'true');
    await expect(byPlayer).toHaveAttribute('aria-checked', 'false');
    // A switch keeps the menu open, like Animation.
    await byPlayer.tap();
    await expect(byPlayer).toHaveAttribute('aria-checked', 'true');
    await expect(asEnemy).toHaveAttribute('aria-checked', 'true');
    // Unticking both in turn: the second one cannot go, the tank keeps a role.
    await asEnemy.tap();
    await expect(asEnemy).toHaveAttribute('aria-checked', 'false');
    await expect(byPlayer).toHaveAttribute('aria-disabled', 'true');
    await byPlayer.tap({ force: true });
    await expect(byPlayer).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('menuitem', { name: 'Save', exact: true })).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test('a refused Save from the menu says why and puts the focus back on More', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page, past);
    await page.getByRole('button', { name: 'More' }).tap();
    await page.getByRole('menuitem', { name: 'Save', exact: true }).click({ force: true });
    await expect(alert(page)).toHaveText(/Past the edge: move it inside to save/);
    await expect(page.getByRole('button', { name: 'More' })).toBeFocused();
    expect(errors).toEqual([]);
  });
});
