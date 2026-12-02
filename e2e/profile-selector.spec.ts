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
  const rename = actions(page, 'Slot 1, Player').getByRole('button', { name: 'Rename' });
  await rename.click();
  const dialog = page.getByRole('dialog', { name: 'Rename Slot 1, Player' });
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

  await actions(page, 'Slot 1, Ian').getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied into slot 2.' })).toBeVisible();
  await expect(radio(page, 2)).toHaveText('Ian'); // names need not be unique
  // Two profiles named Ian are told apart by their slot, for a screen reader too.
  await expect(actions(page, 'Slot 1, Ian')).toHaveCount(1);
  await expect(actions(page, 'Slot 2, Ian')).toHaveCount(1);
  await expect(selector(page).getByRole('radio', { name: 'Slot 1, Ian' })).toHaveCount(1);
  await expect(selector(page).getByRole('radio', { name: 'Slot 2, Ian' })).toHaveCount(1);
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
    await actions(page, 'Slot 1, Player').getByRole('button', { name: 'Duplicate' }).click();
    await expect(radio(page, copy)).toHaveText('Player');
  }
  const notice = 'Every slot is in use. Delete a profile to make room.';
  await expect(selector(page).locator('..').getByText(notice)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload' })).toHaveCount(0);
  const duplicates = page.locator('.slot-actions').getByRole('button', { name: 'Duplicate' });
  await expect(duplicates).toHaveCount(6);
  for (const button of await duplicates.all()) await expect(button).toBeDisabled();
  await expect(duplicates.first()).toHaveAccessibleDescription(notice);
  await duplicates.first().click({ force: true });
  await expect(selector(page).getByText('Empty')).toHaveCount(0);
  await expectFitsStage(page);
  // Deleting one makes room again.
  await actions(page, 'Slot 6, Player').getByRole('button', { name: 'Delete' }).click();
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
    actions(page, 'Slot 1, Player').getByRole('button', { name: 'Download' }).click(),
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
  await actions(page, 'Slot 1, Player').getByRole('button', { name: 'Duplicate' }).click();
  await expect(radio(page, 2)).toHaveText('Player');
  await radio(page, 2).click();
  const remove = actions(page, 'Slot 2, Player').getByRole('button', { name: 'Delete' });
  const dialog = page.getByRole('dialog', { name: 'Delete Slot 2, Player?' });
  // Cancel keeps it.
  await remove.click();
  await expect(dialog).toContainText('“Slot 2, Player” will be removed from this browser.');
  await dialog.getByRole('button', { name: 'CANCEL' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(await stored(page, 2)).not.toBeNull();
  // Escape keeps it too, and Tab stays inside the dialog.
  await remove.click();
  // Shift+Tab right after it opens (focus is on the dialog itself) must not leave it.
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'DELETE' })).toBeFocused();
  await page.keyboard.press('Tab'); // past the last control: back to the first
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Shift+Tab'); // before the first control: to the last
  await expect(dialog.getByRole('button', { name: 'DELETE' })).toBeFocused();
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
  await expect(page.getByText('Choose a profile.')).toBeVisible();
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
  // Arrow keys move to the next slot and select it, as native radio buttons do: the previous one is
  // no longer checked, so exactly one is, and it is the one in focus. Enter and Space select too.
  const checked = selector(page).locator('[aria-checked="true"]');
  await page.keyboard.press('ArrowDown');
  await expect(radio(page, 2)).toBeFocused();
  await expect(radio(page, 2)).toHaveAttribute('aria-checked', 'true');
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'false');
  await expect(checked).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(radio(page, 4)).toBeFocused();
  await expect(radio(page, 4)).toHaveAttribute('aria-checked', 'true');
  await expect(checked).toHaveCount(1);
  await page.keyboard.press('ArrowUp');
  await expect(radio(page, 3)).toBeFocused();
  await expect(radio(page, 3)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('End');
  await expect(radio(page, 6)).toBeFocused();
  await expect(radio(page, 6)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown'); // past the last: around to the first, as native radios do
  await expect(radio(page, 1)).toBeFocused();
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('End');
  await page.keyboard.press('Home');
  await expect(radio(page, 1)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown'); // Play now starts the slot that was moved to
  await expect(radio(page, 2)).toHaveAttribute('aria-checked', 'true');
  // Tab goes on through the actions to Play, which has a visible focus too.
  for (let press = 0; press < 30 && !(await focused('.play-button')); press++)
    await page.keyboard.press('Tab');
  await expect(playButton(page)).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe(
    'solid',
  );
  await page.keyboard.press('Enter');
  await waitForMainMenu(page);
  // The slot that arrow keys moved to is the one that started, not the one that was checked first.
  expect(await page.evaluate(() => localStorage.getItem('soaptank.profile.v1.selected'))).toBe('2');
  expect(await stored(page, 2)).not.toBeNull();
});

// ---- Second review (2026-12-03) ----

/** A stored profile of version 2 (the records above are version 1 and upgrade on load). */
const profileV2 = (extra: object) => profileRecord({ version: 2, lastPlayed: null, ...extra });
const selectedKey = 'soaptank.profile.v1.selected';
const storedSelection = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), selectedKey);

test('the menu offers the profiles as a fifth round button in the stage, in the menu only', async ({
  page,
}) => {
  const errors = await openGame(page);
  expect(await profilesButton(page).count()).toBe(0); // not on the start screen itself
  await play(page);
  const button = profilesButton(page);
  await expect(button).toHaveCount(1);
  // It is one of the menu's round buttons, inside the stage, in the same style as the others.
  await expect(page.locator('[data-menu-control]')).toHaveCount(5);
  await expect(page.locator('.main-stage [data-menu-control="profiles_btn"]')).toHaveCount(1);
  await expect(button).toHaveClass(/menu-orb/);
  const [profiles, settings] = await Promise.all([
    button.boundingBox(),
    page.getByRole('button', { name: 'Settings', exact: true }).boundingBox(),
  ]);
  const stage = (await page.locator('.main-menu').boundingBox())!;
  expect(profiles!.width).toBeCloseTo(settings!.width, 0);
  expect(profiles!.y).toBeCloseTo(settings!.y, 0); // the same height as Settings
  expect(profiles!.x).toBeGreaterThan(stage.x + stage.width / 2); // on the right
  expect(settings!.x).toBeLessThan(stage.x + stage.width / 2); // where Settings is on the left
  // Hovering names it in the menu's caption like the other buttons.
  await button.hover();
  await expect(page.locator('.menu-rollover-caption')).toContainText('Profiles');
  expect(errors).toEqual([]);
});

test('the menu button reaches the selector by pointer and by keyboard, in the stage and fullscreen', async ({
  page,
}) => {
  const errors = await openGame(page);
  await play(page);
  await markPage(page);
  await profilesButton(page).click(); // the pointer
  await expect(selector(page)).toBeVisible();
  expect(await marker(page)).toBe('same frame');
  await play(page);
  await profilesButton(page).focus(); // the keyboard
  await page.keyboard.press('Enter');
  await expect(selector(page)).toBeVisible();
  await play(page);
  // Fullscreen shows only the stage, which holds the button.
  await page.getByRole('button', { name: 'Enter fullscreen' }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(profilesButton(page)).toBeVisible();
  await profilesButton(page).click();
  await expect(selector(page)).toBeVisible();
  await expect(selector(page)).toBeInViewport();
  await play(page);
  await page.evaluate(() => document.exitFullscreen());
  expect(await marker(page)).toBe('same frame');
  expect(errors).toEqual([]);
});

test('Play opens the slot that was chosen when it was pressed, whatever the shared selection says later', async ({
  page,
}) => {
  await seed(page, {
    [SLOT_KEY(1)]: profileV2({ id: 'ann', name: 'Ann', tanks: [localTank] }),
    [SLOT_KEY(2)]: profileV2({ id: 'bob', name: 'Bob' }),
  });
  // Another tab selects slot 2 right after this tab's Play selected slot 1, while the artwork loads.
  await page.addInitScript((key) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name: string, value: string) {
      write.call(this, name, value);
      if (name === key && value === '1' && (window as any).otherTab) write.call(this, key, '2');
    };
  }, selectedKey);
  const errors = await openGame(page);
  await expect(radio(page, 1)).toHaveAttribute('aria-checked', 'true');
  await page.evaluate(() => ((window as any).otherTab = true));
  await play(page);
  expect(await storedSelection(page)).toBe('2'); // the other tab's selection stands
  // The menu is Ann's: her tank is there, and what is saved goes into her slot only.
  const bob = await stored(page, 2);
  await openMyTanks(page);
  await expectTankInLibrary(page, 'AAA Local Tank');
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await openSettings(page);
  await chooseSetting(page, 'Music', 'Off');
  await closeSettings(page);
  expect(JSON.parse((await stored(page, 1))!)).toMatchObject({ id: 'ann' });
  expect(JSON.parse((await stored(page, 1))!).settings.music).toBe(false);
  expect(await stored(page, 2)).toBe(bob);
  expect(errors).toEqual([]);
});

test('a tank file that finishes loading after the player switched profile does not reach the new one', async ({
  page,
}) => {
  await seed(page, {
    [SLOT_KEY(1)]: profileV2({ id: 'ann', name: 'Ann' }),
    [SLOT_KEY(2)]: profileV2({ id: 'bob', name: 'Bob' }),
  });
  // A file read the page can hold back, as a slow disk would.
  await page.addInitScript(() => {
    const read = Blob.prototype.text;
    Blob.prototype.text = function () {
      const w = window as any;
      if (!w.holdFileRead) return read.call(this);
      return new Promise((resolve) => (w.finishFileRead = () => resolve(read.call(this))));
    };
  });
  const errors = await openGame(page);
  await play(page); // Ann
  await openMyTanks(page);
  await page.evaluate(() => ((window as any).holdFileRead = true));
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'tank.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(localTank)),
  });
  // While the file is being read the player leaves, switches to Bob and opens his tanks.
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await switchProfile(page);
  await radio(page, 2).click();
  await play(page);
  await openMyTanks(page);
  await expect(page.locator('.saved-tanks article')).toHaveCount(0);
  // The read finishes now: it belongs to Ann's session and changes nothing of Bob's.
  await page.evaluate(() => (window as any).finishFileRead());
  await page.evaluate(() => new Promise((done) => setTimeout(done, 400)));
  await expect(page.locator('.saved-tanks article')).toHaveCount(0);
  expect(JSON.parse((await stored(page, 2))!).tanks).toEqual([]);
  expect(JSON.parse((await stored(page, 1))!).tanks).toEqual([]); // and Ann's session is over
  expect(errors).toEqual([]);
});

test('Play never opens a profile that replaced the one it was pressed on', async ({ page }) => {
  await seed(page, { [SLOT_KEY(1)]: profileV2({ id: 'ann', name: 'Ann', tanks: [localTank] }) });
  const bob = profileV2({ id: 'bob', name: 'Bob' });
  // While the artwork loads, another tab deletes Ann and imports Bob into the same slot.
  await page.addInitScript(
    ([selected, key, replacement]) => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name: string, value: string) {
        write.call(this, name, value);
        if (name === selected && (window as any).otherTab) write.call(this, key, replacement);
      };
    },
    [selectedKey, SLOT_KEY(1), bob],
  );
  const errors = await openGame(page);
  await page.evaluate(() => ((window as any).otherTab = true));
  await playButton(page).click();
  // The player is back at the selector with one line and the list as it is now.
  await expect(page.locator('.asset-panel').getByRole('alert')).toHaveText(
    'That profile changed. Choose again.',
  );
  await expect(selector(page)).toBeVisible();
  await expect(radio(page, 1)).toHaveText('Bob');
  await expect(page.locator('.site-footer')).not.toContainText('CHANGES MAY NOT BE SAVED');
  expect(await stored(page, 1)).toBe(bob); // Bob was never opened, stamped or saved
  expect(errors).toEqual([]);
});

test('a delete only removes the profile the dialog named, not one that took its slot', async ({
  page,
}) => {
  await seed(page, {
    [SLOT_KEY(1)]: profileV2({ id: 'ann', name: 'Ann' }),
    [SLOT_KEY(2)]: profileV2({ id: 'first', name: 'Ian' }),
    [SLOT_KEY(3)]: FUTURE,
  });
  await openGame(page);
  await actions(page, 'Slot 2, Ian').getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Slot 2, Ian?' });
  await expect(dialog).toBeVisible();
  // Another tab deletes that profile and uploads a different one, with the same name, into slot 2.
  const replacement = profileV2({ id: 'second', name: 'Ian', tanks: [localTank] });
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [SLOT_KEY(2), replacement]);
  await dialog.getByRole('button', { name: 'DELETE' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.profile-selector').getByRole('alert')).toHaveText(
    'That slot changed, so nothing was deleted.',
  );
  expect(await stored(page, 2)).toBe(replacement); // the replacement is still there
  await expect(radio(page, 2)).toHaveText('Ian'); // and the list shows what is there now
  await expect(selector(page)).toContainText('1 saved tank');
  // A broken slot is named by its exact text: other text in its place is not deleted either.
  await actions(page, 'Broken profile in slot 3').getByRole('button', { name: 'Delete' }).click();
  const broken = page.getByRole('dialog', { name: 'Delete Broken profile in slot 3?' });
  const other = JSON.stringify({ version: 999, name: 'Another from the future' });
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [SLOT_KEY(3), other]);
  await broken.getByRole('button', { name: 'DELETE' }).click();
  expect(await stored(page, 3)).toBe(other);
  await expect(page.locator('.profile-selector').getByRole('alert')).toHaveText(
    'That slot changed, so nothing was deleted.',
  );
  // What the dialog named is deleted when nothing changed.
  await actions(page, 'Slot 2, Ian').getByRole('button', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete Slot 2, Ian?' })
    .getByRole('button', { name: 'DELETE' })
    .click();
  expect(await stored(page, 2)).toBeNull();
});

test('Play starts a profile that loads even when the browser will not write the stamp', async ({
  page,
}) => {
  await seed(page, { [SLOT_KEY(1)]: profileV2({ id: 'ann', name: 'Ann', tanks: [localTank] }) });
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name: string, value: string) {
      if ((window as any).quota && name.startsWith('soaptank.profile')) throw new Error('quota');
      write.call(this, name, value);
    };
  });
  const errors = await openGame(page);
  const before = await stored(page, 1);
  await page.evaluate(() => ((window as any).quota = true));
  await play(page); // it starts
  await expect(page.locator('.site-footer')).toContainText('CHANGES MAY NOT BE SAVED');
  await openMyTanks(page);
  await expectTankInLibrary(page, 'AAA Local Tank'); // Ann's profile, not another one
  expect(await stored(page, 1)).toBe(before);
  // Once the browser takes a write again the notice goes away.
  await page.evaluate(() => ((window as any).quota = false));
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await openSettings(page);
  await chooseSetting(page, 'Music', 'Off');
  await closeSettings(page);
  await expect(page.locator('.site-footer')).not.toContainText('CHANGES MAY NOT BE SAVED');
  expect(errors).toEqual([]);
});

test('a new profile that cannot be written starts in memory with the same notice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name: string, value: string) {
      if ((window as any).quota && name.startsWith('soaptank.profile')) throw new Error('quota');
      write.call(this, name, value);
    };
  });
  const errors = await openGame(page);
  await page.evaluate(() => ((window as any).quota = true));
  await play(page);
  await expect(page.locator('.site-footer')).toContainText('CHANGES MAY NOT BE SAVED');
  expect(await stored(page, 1)).toBeNull(); // nothing was written
  await openSettings(page);
  await chooseSetting(page, 'Music', 'Off');
  await closeSettings(page);
  expect(await stored(page, 1)).toBeNull();
  // The session stays bound to its empty slot: once the browser takes a write, a save creates it.
  await page.evaluate(() => ((window as any).quota = false));
  await openSettings(page);
  await chooseSetting(page, 'Music', 'Off');
  await closeSettings(page);
  expect(JSON.parse((await stored(page, 1))!)).toMatchObject({ name: 'Player' });
  await expect(page.locator('.site-footer')).not.toContainText('CHANGES MAY NOT BE SAVED');
  expect(errors).toEqual([]);
});

test('the summary shows the highest level reached, not the length of the stored run', async ({
  page,
}) => {
  await seed(page, {
    [SLOT_KEY(1)]: profileV2({ id: 'zed', name: 'Zed', highestLevel: 4, progression: [STARTER] }),
    // A record from before the field existed shows what its progression shows.
    [SLOT_KEY(2)]: profileV2({ id: 'old', name: 'Old', progression: [STARTER, STARTER, STARTER] }),
  });
  await openGame(page);
  await expect(selector(page)).toContainText('Level 4 · 0 saved tanks');
  await expect(selector(page)).toContainText('Level 2 · 0 saved tanks');
});

test('Tab and Shift+Tab stay inside any dialog, also right after it opens', async ({ page }) => {
  await openGame(page);
  await play(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const sources = page.getByRole('dialog', { name: 'Choose your tanks' });
  await expect(sources).toBeVisible();
  const inside = () =>
    page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]')!;
      return dialog.contains(document.activeElement) && dialog !== document.activeElement;
    });
  // The menu locks its overlay while it fades (31 frames); the keys count once it is free again.
  await expect(page.locator('.main-menu-overlay')).not.toHaveAttribute('disabled', '');
  await expect(sources).toBeFocused(); // a dialog opens with focus on itself
  await page.keyboard.press('Shift+Tab');
  expect(await inside()).toBe(true);
  for (let press = 0; press < 8; press++) {
    await page.keyboard.press('Tab');
    expect(await inside()).toBe(true);
  }
  for (let press = 0; press < 8; press++) {
    await page.keyboard.press('Shift+Tab');
    expect(await inside()).toBe(true);
  }
});
