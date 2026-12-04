import { expect, type Page } from '@playwright/test';
import { waitForMainMenu } from '../main-menu';

export type Setting = 'Screen Shake' | 'Efficiency Mode (Slow Computers)';
export type Volume = 'Music' | 'Sound';

const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true });

/** Each setting's radios sit in a group named by the setting. */
const option = (page: Page, setting: Setting, value: string) =>
  settingsDialog(page)
    .getByRole('group', { name: setting, exact: true })
    .getByRole('radio', { name: value, exact: true });

export async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(settingsDialog(page)).toBeVisible();
}

export async function chooseSetting(page: Page, setting: Setting, value: string) {
  await option(page, setting, value).check();
  await expect(option(page, setting, value)).toBeChecked();
}

export async function expectSetting(page: Page, setting: Setting, value: string) {
  await expect(option(page, setting, value)).toBeChecked();
}

const volumeSlider = (page: Page, volume: Volume) =>
  settingsDialog(page).getByRole('slider', { name: `${volume} volume` });

/** The volume in percent; 0 is off. */
export async function chooseVolume(page: Page, volume: Volume, percent: number) {
  await volumeSlider(page, volume).fill(String(percent));
  await expectVolume(page, volume, percent);
}

export async function expectVolume(page: Page, volume: Volume, percent: number) {
  await expect(volumeSlider(page, volume)).toHaveValue(String(percent));
}

/** DONE on the settings page; from the main menu this returns to the menu. */
export async function closeSettings(page: Page) {
  await settingsDialog(page).getByRole('button', { name: 'DONE' }).click();
  await expect(settingsDialog(page)).toHaveCount(0);
  await waitForMainMenu(page);
}

export async function openKeyBindings(page: Page) {
  await settingsDialog(page).getByRole('button', { name: 'HotKey Options' }).click();
  await expect(keyButton(page, 'move up')).toBeVisible();
}

export async function closeKeyBindings(page: Page) {
  await settingsDialog(page).getByRole('button', { name: 'Back to settings' }).click();
  await expect(settingsDialog(page).getByRole('button', { name: 'HotKey Options' })).toBeVisible();
}

export type Action = 'move up' | 'move down' | 'move left' | 'move right' | 'pause';
const keyButton = (page: Page, action: Action) =>
  settingsDialog(page).getByRole('button', { name: `Change ${action} key`, exact: true });

/** Click the action's key field, then press the new key (a KeyboardEvent code such as KeyL). */
export async function rebindKey(page: Page, action: Action, key: string) {
  await keyButton(page, action).click();
  await expect(keyButton(page, action)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press(key);
}

/** The key fields show each binding's label, such as "L" for KeyL. */
export async function keyBindingsShown(page: Page) {
  const fields = await settingsDialog(page).locator('.settings-field').allTextContents();
  return fields.map((text) => text.trim()).filter(Boolean);
}
