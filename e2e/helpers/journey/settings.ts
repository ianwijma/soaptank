import { expect, type Page } from '@playwright/test';
import { waitForMainMenu } from '../main-menu';

/** The settings of the main menu. (In a run they are the pause screen's own, with other controls.) */
export type Setting = 'Screen shake' | 'Efficiency mode';
export type Volume = 'Music' | 'Sound';

const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true });

/** The three groups; only one is on the screen at a time. */
export async function openSettingsGroup(page: Page, group: 'Sound' | 'Picture' | 'Controls') {
  const button = settingsDialog(page)
    .getByRole('navigation', { name: 'Groups of settings' })
    .getByRole('button', { name: group, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

const toggle = (page: Page, setting: Setting) =>
  settingsDialog(page).getByRole('switch', { name: setting, exact: true });

export async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(settingsDialog(page)).toBeVisible();
}

export async function chooseSetting(page: Page, setting: Setting, on: boolean) {
  await openSettingsGroup(page, 'Picture');
  await toggle(page, setting).setChecked(on);
}

export async function expectSetting(page: Page, setting: Setting, on: boolean) {
  await openSettingsGroup(page, 'Picture');
  await expect(toggle(page, setting)).toBeChecked({ checked: on });
}

const volumeSlider = (page: Page, volume: Volume) =>
  settingsDialog(page).getByRole('slider', { name: `${volume} volume` });

/** The volume in percent; 0 is off. */
export async function chooseVolume(page: Page, volume: Volume, percent: number) {
  await openSettingsGroup(page, 'Sound');
  await volumeSlider(page, volume).fill(String(percent));
  await expectVolume(page, volume, percent);
}

export async function expectVolume(page: Page, volume: Volume, percent: number) {
  await openSettingsGroup(page, 'Sound');
  await expect(volumeSlider(page, volume)).toHaveValue(String(percent));
}

/** Back to the menu. */
export async function closeSettings(page: Page) {
  await settingsDialog(page).getByRole('button', { name: 'DONE' }).click();
  await expect(settingsDialog(page)).toHaveCount(0);
  await waitForMainMenu(page);
}

export async function openKeyBindings(page: Page) {
  await openSettingsGroup(page, 'Controls');
  await expect(keyButton(page, 'move up')).toBeVisible();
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
  const fields = await settingsDialog(page).locator('.settings-code').allTextContents();
  return fields.map((text) => text.trim()).filter(Boolean);
}
