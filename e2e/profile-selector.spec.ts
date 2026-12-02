import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign } from '../src/game/core/types';
import { waitForMainMenu } from './helpers/main-menu';
import { quitToMainMenu, startNewGame } from './helpers/journey/play';
import {
  chooseSetting,
  closeSettings,
  expectSetting,
  openSettings,
} from './helpers/journey/settings';
import { expectTankInLibrary, openMyTanks } from './helpers/journey/editor';

// The profile selector on the start screen, and the way back to it from the menu (plan, section 2,
// "Decided on 2026-12-03, for step 6"). Controls: each slot is a radio in the labelled group
// "Profiles"; the actions of a slot are buttons in a group named after it ("Profile Ian"), so no
// button's name contains a profile name such as "Player" (every browser test finds Play by the
// name "Play", which "Player" would also match).
const SLOT_KEY = (slot: number) =>
  slot === 1 ? 'soaptank.profile.v1' : `soaptank.profile.v1.${slot}`;
const tanks = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'));
const STARTER: TankDesign = tanks.avatar_defaults[0];
const localTank = {
  ...(tanks.enemy_tanks[0] as TankDesign),
  id: 'L10000099',
  name: 'AAA Local Tank',
};

const selector = (page: Page) => page.getByRole('radiogroup', { name: 'Profiles', exact: true });
const radio = (page: Page, slot: number) => page.locator(`[role="radio"][data-slot="${slot}"]`);
const actions = (page: Page, label: string) =>
  page.getByRole('group', { name: label, exact: true });
const playButton = (page: Page) => page.getByRole('button', { name: 'Play', exact: true });
const profilesButton = (page: Page) => page.getByRole('button', { name: 'Profiles', exact: true });
const stored = (page: Page, slot: number) =>
  page.evaluate((key) => localStorage.getItem(key), SLOT_KEY(slot));
const markPage = (page: Page) => page.evaluate(() => ((window as any).frameMarker = 'same frame'));
const marker = (page: Page) => page.evaluate(() => (window as any).frameMarker);

/** Put text in a storage key before the page loads, unless the page already stored something. */
const seed = (page: Page, items: Record<string, string>) =>
  page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries))
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }, items);
const profileRecord = (extra: object) =>
  JSON.stringify({
    version: 1,
    tankViewerHelpSeen: true,
    creatorHelpSeen: true,
    secondaryHelpSeen: true,
    tanks: [],
    achievements: [],
    progression: [],
    nextTankId: 10000100,
    settings: {},
    ...extra,
  });

async function openGame(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await expect(selector(page)).toBeVisible();
  return errors;
}
async function play(page: Page) {
  await playButton(page).click();
  await waitForMainMenu(page);
}
async function switchProfile(page: Page) {
  await profilesButton(page).click();
  await expect(selector(page)).toBeVisible();
}
/** What is left of the panel in the stage: it must sit inside the 550 x 450 area, unscrolled. */
async function expectFitsStage(page: Page) {
  const fit = await page.evaluate(() => {
    const gate = document.querySelector<HTMLElement>('.asset-gate')!;
    const panel = document.querySelector<HTMLElement>('.asset-panel')!;
    return {
      bottom: panel.offsetTop + panel.offsetHeight,
      // The panel itself does not scroll (the gate's own scroll height counts its drawn bubbles).
      scrolls: panel.scrollHeight > panel.clientHeight,
      height: gate.clientHeight,
    };
  });
  expect(fit.height).toBe(450);
  expect(fit.bottom).toBeLessThanOrEqual(450);
  expect(fit.scrolls).toBe(false);
}

test('a fresh browser lists six empty slots and Play is one click', async ({ page }) => {
  const errors = await openGame(page);
  await expect(selector(page).getByRole('radio')).toHaveCount(6);
  for (let slot = 1; slot <= 6; slot++) {
    await expect(radio(page, slot)).toHaveText(`Slot ${slot}`);
    await expect(
      actions(page, `Slot ${slot}`).getByRole('button', { name: 'Upload' }),
    ).toBeVisible();
  }
  await expect(selector(page).getByText('Empty')).toHaveCount(6);
  // With nothing selected yet the first empty slot is selected.
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true');
  await expect(radio(page, 2)).toHaveAttribute('aria-checked', 'false');
  await expectFitsStage(page);
  await playButton(page).click(); // the one click
  await waitForMainMenu(page);
  // Play created the profile in the selected slot and stamped it.
  expect(JSON.parse((await stored(page, 1))!)).toMatchObject({ version: 2, name: 'Player' });
  expect(await page.evaluate(() => localStorage.getItem('soaptank.profile.v1.selected'))).toBe('1');
  expect(errors).toEqual([]);
});

test('two profiles are listed with their summaries and the menu switches without a reload', async ({
  page,
}) => {
  await seed(page, {
    [SLOT_KEY(1)]: profileRecord({ tanks: [localTank], progression: [STARTER, STARTER] }),
  });
  const errors = await openGame(page);
  // The profile in slot 1 loads, so it is the one selected.
  await expect(radio(page, 1)).toHaveText('Player');
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true');
  await play(page);
  await markPage(page);
  expect(await profilesButton(page).count()).toBe(1);
  // Profile one's own settings, tanks and session-only choices.
  await openSettings(page);
  await chooseSetting(page, 'Music', 'Off');
  await closeSettings(page);
  await openMyTanks(page);
  await expectTankInLibrary(page, 'AAA Local Tank');
  expect(await profilesButton(page).count()).toBe(0); // only the menu offers it
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const sources = page.getByRole('dialog', { name: 'Choose your tanks' });
  await sources.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await sources.getByRole('checkbox', { name: /My enemy tanks/ }).check();
  await sources.getByRole('button', { name: 'Close' }).click();

  await switchProfile(page);
  expect(await marker(page)).toBe('same frame');
  // The summary: highest level, saved tanks and when it was last played.
  await expect(selector(page)).toContainText(
    /Level 1 · 1 saved tank · Played \d{1,2} [A-Z][a-z]{2} \d{4}/,
  );
  await expect(radio(page, 2)).toHaveText('Slot 2');
  await expect(radio(page, 1)).toBeFocused(); // the keyboard starts on the chosen slot
  await radio(page, 2).click();
  await expect(radio(page, 2)).toHaveAttribute('aria-checked', 'true');
  await play(page); // the artwork is not built again: the menu is back at once
  expect(await marker(page)).toBe('same frame');
  expect(await page.evaluate(() => localStorage.getItem('soaptank.profile.v1.selected'))).toBe('2');
  // Nothing of profile one: music is on again, no tanks, and the sources dialog starts clean.
  await openSettings(page);
  await expectSetting(page, 'Music', 'On');
  await closeSettings(page);
  await openMyTanks(page);
  await expect(page.locator('.saved-tanks article')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(
    sources.getByRole('checkbox', { name: 'Use saved avatars from previous game' }),
  ).toBeDisabled();
  await expect(
    sources.getByRole('checkbox', { name: 'Use saved avatars from previous game' }),
  ).not.toBeChecked();
  await expect(sources.getByRole('checkbox', { name: /My enemy tanks/ })).not.toBeChecked();
  await expect(sources.getByRole('checkbox', { name: /My enemy tanks/ })).toBeDisabled();
  await sources.getByRole('button', { name: 'Close' }).click();

  // Both are listed, and profile one comes back with its own settings and tanks.
  await switchProfile(page);
  await expect(selector(page)).toContainText('Level 1 · 1 saved tank');
  await expect(selector(page)).toContainText('Level 0 · 0 saved tanks');
  await expect(radio(page, 2)).toHaveAttribute('aria-checked', 'true'); // the one used last
  await radio(page, 1).click();
  await play(page);
  await openSettings(page);
  await expectSetting(page, 'Music', 'Off');
  await closeSettings(page);
  await openMyTanks(page);
  await expectTankInLibrary(page, 'AAA Local Tank');
  expect(await marker(page)).toBe('same frame');
  expect(errors).toEqual([]);
});

test('the menu is the only place that offers the selector, not a run', async ({ page }) => {
  const errors = await openGame(page);
  expect(await profilesButton(page).count()).toBe(0); // not on the start screen itself
  await play(page);
  await markPage(page);
  await startNewGame(page);
  expect(await profilesButton(page).count()).toBe(0);
  await quitToMainMenu(page);
  await switchProfile(page);
  await play(page);
  expect(await marker(page)).toBe('same frame');
  expect(new URL(page.url()).pathname).toBe('/'); // the selector has no address of its own
  expect(errors).toEqual([]);
});

test('rename keeps 1 to 40 characters and need not be unique; duplicate fills the first empty slot', async ({
  page,
}) => {
  await openGame(page);
  await play(page);
  await switchProfile(page);
  const rename = actions(page, 'Profile Player').getByRole('button', { name: 'Rename' });
  await rename.click();
  const dialog = page.getByRole('dialog', { name: 'Rename Profile Player' });
  await expect(dialog.getByLabel('Profile name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(rename).toBeFocused(); // focus returns to the control that opened it
  await rename.click();
  const field = dialog.getByLabel('Profile name');
  await expect(field).toHaveAttribute('maxlength', '40');
  await field.fill('   ');
  await dialog.getByRole('button', { name: 'SAVE' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('A name has 1 to 40 characters.');
  expect(JSON.parse((await stored(page, 1))!).name).toBe('Player'); // nothing changed
  await field.fill('Ian');
  await field.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(radio(page, 1)).toHaveText('Ian');
  expect(JSON.parse((await stored(page, 1))!).name).toBe('Ian');

  await actions(page, 'Profile Ian').getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied into slot 2.' })).toBeVisible();
  await expect(radio(page, 2)).toHaveText('Ian'); // names need not be unique
  await expect(actions(page, 'Profile Ian')).toHaveCount(2);
  const [one, two] = [JSON.parse((await stored(page, 1))!), JSON.parse((await stored(page, 2))!)];
  expect(two.name).toBe('Ian');
  expect(two.id).not.toBe(one.id); // a copy is a different profile
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true'); // the selection stays
});

test('with no empty slot upload and duplicate are unavailable and a profile must be deleted first', async ({
  page,
}) => {
  await openGame(page);
  await play(page);
  await switchProfile(page);
  for (let copy = 2; copy <= 6; copy++) {
    await actions(page, 'Profile Player')
      .first()
      .getByRole('button', { name: 'Duplicate' })
      .click();
    await expect(radio(page, copy)).toHaveText('Player');
  }
  const notice = 'Every slot is in use. Delete a profile to make room.';
  await expect(selector(page).locator('..').getByText(notice)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload' })).toHaveCount(0);
  const duplicates = actions(page, 'Profile Player').getByRole('button', { name: 'Duplicate' });
  await expect(duplicates).toHaveCount(6);
  for (const button of await duplicates.all()) await expect(button).toBeDisabled();
  await expect(duplicates.first()).toHaveAccessibleDescription(notice);
  await duplicates.first().click({ force: true });
  await expect(selector(page).getByText('Empty')).toHaveCount(0);
  await expectFitsStage(page);
  // Deleting one makes room again.
  await actions(page, 'Profile Player').nth(5).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'DELETE' }).click();
  await expect(radio(page, 6)).toHaveText('Slot 6');
  await expect(duplicates.first()).toBeEnabled();
  await expect(page.getByText(notice)).toHaveCount(0);
});

test('a profile is downloaded as a .soapprofile file and uploaded into an empty slot', async ({
  page,
}) => {
  await openGame(page);
  await play(page);
  await switchProfile(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    actions(page, 'Profile Player').getByRole('button', { name: 'Download' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('player.soapprofile');
  const path = (await download.path())!;
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ version: 2, name: 'Player' });
  const alert = page.locator('.profile-selector').getByRole('alert');
  // A bad file shows its reason and changes nothing.
  const bad = { name: 'bad.soapprofile', mimeType: 'text/plain', buffer: Buffer.from('nope') };
  const [badChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    actions(page, 'Slot 2').getByRole('button', { name: 'Upload' }).click(),
  ]);
  expect(badChooser.isMultiple()).toBe(false);
  await badChooser.setFiles(bad);
  await expect(alert).toHaveText('This file is not valid JSON text, so it is not a profile.');
  expect(await stored(page, 2)).toBeNull();
  await expect(radio(page, 2)).toHaveText('Slot 2');
  // The downloaded file loads into an empty slot.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    actions(page, 'Slot 2').getByRole('button', { name: 'Upload' }).click(),
  ]);
  await chooser.setFiles(path);
  await expect(radio(page, 2)).toHaveText('Player');
  await expect(
    page.getByRole('status').filter({ hasText: 'Loaded the file into slot 2.' }),
  ).toBeVisible();
  expect(JSON.parse((await stored(page, 2))!)).toMatchObject({ version: 2, name: 'Player' });
  await expect(alert).toHaveCount(0);
});

test('delete asks first, names the profile and offers the download', async ({ page }) => {
  await openGame(page);
  await play(page);
  await switchProfile(page);
  await actions(page, 'Profile Player').getByRole('button', { name: 'Duplicate' }).click();
  await expect(radio(page, 2)).toHaveText('Player');
  await radio(page, 2).click();
  const remove = actions(page, 'Profile Player').nth(1).getByRole('button', { name: 'Delete' });
  const dialog = page.getByRole('dialog', { name: 'Delete Profile Player?' });
  // Cancel keeps it.
  await remove.click();
  await expect(dialog).toContainText('“Player” will be removed from this browser.');
  await dialog.getByRole('button', { name: 'CANCEL' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(await stored(page, 2)).not.toBeNull();
  // Escape keeps it too, and Tab stays inside the dialog.
  await remove.click();
  for (let press = 0; press < 6; press++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await stored(page, 2)).not.toBeNull();
  // The dialog offers the download, and the profile is still there after it.
  await remove.click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'DOWNLOAD' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.soapprofile$/);
  await expect(dialog).toBeVisible();
  expect(await stored(page, 2)).not.toBeNull();
  await dialog.getByRole('button', { name: 'DELETE' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await stored(page, 2)).toBeNull();
  await expect(radio(page, 2)).toHaveText('Slot 2');
  await expect(radio(page, 2)).toBeFocused();
  // Deleting the selected profile chooses again: slot one is the one that loads.
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true');
  expect(await stored(page, 1)).not.toBeNull();
});

const FUTURE = JSON.stringify({ version: 999, name: 'From the future' });

test('a broken slot is marked, cannot be played, can be downloaded and deleted and is never changed', async ({
  page,
}) => {
  await seed(page, { [SLOT_KEY(3)]: FUTURE });
  const errors = await openGame(page);
  const row = actions(page, 'Broken profile in slot 3');
  await expect(radio(page, 3)).toHaveText('Slot 3');
  await expect(selector(page).getByText('BROKEN')).toBeVisible(); // text, not colour alone
  await expect(selector(page).getByText('Made by a newer version of the game.')).toBeVisible();
  await expect(radio(page, 3)).toHaveAttribute('aria-disabled', 'true');
  await expect(radio(page, 3)).toHaveAccessibleDescription(/Made by a newer version/);
  await expect(row.getByRole('button')).toHaveText(['Download', 'Delete']);
  // It cannot be selected: the preselected empty slot stays selected, and Play plays that one.
  await radio(page, 3).click({ force: true }); // it is aria-disabled, so a plain click waits
  await expect(radio(page, 3)).toHaveAttribute('aria-checked', 'false');
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true');
  await play(page);
  expect(await stored(page, 3)).toBe(FUTURE);
  expect(await page.evaluate(() => localStorage.getItem('soaptank.profile.v1.selected'))).toBe('1');
  // It can be downloaded byte for byte...
  await switchProfile(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    row.getByRole('button', { name: 'Download' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('profile-3-broken.soapprofile');
  expect(readFileSync((await download.path())!, 'utf8')).toBe(FUTURE);
  expect(await stored(page, 3)).toBe(FUTURE);
  // ...and deleted after the question.
  await row.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Broken profile in slot 3?' });
  await expect(dialog).toContainText('This profile cannot be loaded.');
  await dialog.getByRole('button', { name: 'DELETE' }).click();
  await expect(radio(page, 3)).toHaveText('Slot 3');
  await expect(selector(page).getByText('BROKEN')).toHaveCount(0);
  expect(await stored(page, 3)).toBeNull();
  expect(errors).toEqual([]);
});

test('when the last-used profile is broken it is marked and the player chooses', async ({
  page,
}) => {
  await seed(page, { [SLOT_KEY(3)]: FUTURE, 'soaptank.profile.v1.selected': '3' });
  const errors = await openGame(page);
  await expect(selector(page).getByText('BROKEN')).toBeVisible();
  await expect(selector(page).locator('[aria-checked="true"]')).toHaveCount(0);
  await expect(playButton(page)).toBeDisabled();
  await expect(page.getByText('Choose a profile to play.')).toBeVisible();
  await radio(page, 2).click();
  await expect(playButton(page)).toBeEnabled();
  await play(page);
  expect(await stored(page, 3)).toBe(FUTURE);
  expect(errors).toEqual([]);
});

test('the selector works by keyboard alone and keeps a visible focus', async ({ page }) => {
  await seed(page, { [SLOT_KEY(1)]: profileRecord({}) });
  await openGame(page);
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('link', { name: 'Soap Tank home' }).focus();
  const focused = (selectorText: string) =>
    page.evaluate((s) => document.activeElement?.matches(s) ?? false, selectorText);
  // Tab reaches the slots.
  for (let press = 0; press < 12 && !(await focused('[role="radio"]')); press++)
    await page.keyboard.press('Tab');
  await expect(radio(page, 1)).toBeFocused();
  const outline = await page.evaluate(
    () => getComputedStyle(document.querySelector('.slot-row')!).outlineStyle,
  );
  expect(outline).toBe('solid');
  // Arrow keys move between the slots without selecting; Enter and Space select.
  await page.keyboard.press('ArrowDown');
  await expect(radio(page, 2)).toBeFocused();
  await expect(radio(page, 2)).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Enter');
  await expect(radio(page, 2)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(radio(page, 4)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(radio(page, 4)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(radio(page, 3)).toBeFocused();
  await page.keyboard.press('End');
  await expect(radio(page, 6)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(radio(page, 1)).toBeFocused();
  await page.keyboard.press('Space');
  // Tab goes on through the actions to Play, which has a visible focus too.
  for (let press = 0; press < 30 && !(await focused('.play-button')); press++)
    await page.keyboard.press('Tab');
  await expect(playButton(page)).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe(
    'solid',
  );
  await page.keyboard.press('Enter');
  await waitForMainMenu(page);
});
