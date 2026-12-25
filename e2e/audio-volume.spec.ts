import { expect, test, type Page } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { watchAudio, audioState, loudness, resetLoudness } from './helpers/audio';
import { useDropLook } from './helpers/photoreal';

test.beforeEach(({ page }) => useDropLook(page));

/** Press an end of a slider's track, so that the pointer has to reach it. */
async function drag(page: Page, name: string, value: 0 | 100) {
  const slider = page.getByRole('slider', { name });
  const box = (await slider.boundingBox())!;
  await slider.click({ position: { x: value ? box.width - 1 : 1, y: box.height / 2 } });
  await expect(slider).toHaveValue(String(value));
}

const stored = (page: Page) =>
  page.evaluate(() => {
    const { musicVolume, soundVolume } = JSON.parse(
      localStorage.getItem('soaptank.profile.v1')!,
    ).settings;
    return { musicVolume, soundVolume };
  });

/**
 * From a running game: set both sliders in the pause menu's settings and go back to the game. The
 * fields' faint lettering is out of the picture for as long as those settings are open.
 */
async function setVolumes(page: Page, music: 0 | 100, sound: 0 | 100) {
  const picture = page.locator('.game-canvas');
  await expect(picture).toHaveAttribute('data-captions', 'shown');
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(picture).toHaveAttribute('data-captions', 'shown'); // the pause menu keeps it
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(picture).toHaveAttribute('data-captions', 'hidden');
  await drag(page, 'Music volume', music);
  await drag(page, 'Sound volume', sound);
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  await expect(picture).toHaveAttribute('data-captions', 'shown'); // back with the pause menu
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toHaveCount(0);
}

/**
 * Hold fire for a while, longer on a slow machine until each channel in `audible` has been heard,
 * and answer what reached the speakers meanwhile.
 */
async function fire(page: Page, audible: ('music' | 'sound')[]) {
  const bounds = (await page.locator('.game-canvas').boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * 0.8, bounds.y + bounds.height * 0.5);
  await resetLoudness(page);
  const before = (await audioState(page)).effects;
  await page.mouse.down();
  await page.waitForTimeout(1500);
  for (const channel of audible)
    await expect
      .poll(async () => (await loudness(page))[channel], { timeout: 20000 })
      .toBeGreaterThan(0);
  await page.mouse.up();
  // The shots start effect sounds, and at volume zero none is started at all.
  const started = (await audioState(page)).effects - before;
  if (audible.includes('sound')) expect(started).toBeGreaterThan(0);
  else expect(started).toBe(0);
  return loudness(page);
}

test('a volume at zero silences its own channel only; a pause change is stored by the next save', async ({
  page,
}) => {
  test.setTimeout(120000);
  await watchAudio(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  // The first test of its slice: the game's first start on a fresh machine can take over 5 s.
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });

  const full = await fire(page, ['music', 'sound']);
  expect(full.music).toBeGreaterThan(0);
  expect(full.sound).toBeGreaterThan(0);

  await setVolumes(page, 0, 100);
  const noMusic = await fire(page, ['sound']);
  expect(noMusic.music).toBe(0);
  expect(noMusic.sound).toBeGreaterThan(0);

  await setVolumes(page, 100, 0);
  const noSounds = await fire(page, ['music']);
  expect(noSounds.music).toBeGreaterThan(0);
  expect(noSounds.sound).toBe(0);

  // The pause menu's DONE does not write the profile, and neither does leaving for the menu: as
  // with the other settings, the change lives in the session until the next save of any kind.
  const untouched = { musicVolume: 1, soundVolume: 1 };
  expect(await stored(page)).toEqual(untouched);
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page.getByRole('button', { name: 'Main menu', exact: true }).click();
  await waitForMainMenu(page);
  expect(await stored(page)).toEqual(untouched);
  // Here the next save is the menu's own settings closing, with nothing changed in them.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Sound volume' })).toHaveValue('0');
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  expect(await stored(page)).toEqual({ ...untouched, soundVolume: 0 });
  // The stored volume applies to the next visit, before any slider is touched.
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Sound volume' })).toHaveValue('0');
  await expect(page.getByRole('slider', { name: 'Music volume' })).toHaveValue('100');
});
