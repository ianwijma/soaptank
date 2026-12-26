import { waitForMainMenu } from './helpers/main-menu';
import { chooseSetting, openSettings, openSettingsGroup } from './helpers/journey/settings';
import { passStartScreen } from './helpers/start-screen';
import { expect, test, type Page } from '@playwright/test';

test(`the menu's settings are in force at once, and refuse a key that is taken`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  const musicVolume = dialog.getByRole('slider', { name: 'Music volume' }),
    soundVolume = dialog.getByRole('slider', { name: 'Sound volume' });
  await expect(musicVolume).toHaveValue('100');
  await expect(soundVolume).toHaveValue('100');
  await musicVolume.fill('30');
  await soundVolume.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(musicVolume).toHaveAttribute('aria-valuetext', '30%');
  await expect(soundVolume).toHaveAttribute('aria-valuetext', '90%');
  await chooseSetting(page, 'Efficiency mode', true);
  await chooseSetting(page, 'Efficiency mode', false);
  await dialog.screenshot();
  await openSettingsGroup(page, 'Controls');
  // All nine actions have a row.
  await expect(dialog.getByRole('button', { name: /^Change .* key$/ })).toHaveCount(9);
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings);
  const up = dialog.getByRole('button', { name: 'Change move up key' });
  await up.click();
  await page.keyboard.press('ShiftRight');
  await expect(up).toHaveText('SHIFT');
  await expect(up).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Change move down key' }).click();
  // The refusal lies over the foot of the panel: nothing moves for it.
  const save = dialog.getByRole('button', { name: 'Restore defaults' });
  const place = await save.boundingBox();
  await page.keyboard.press('ShiftLeft');
  await expect(dialog.getByRole('alert')).toHaveText(
    'SHIFT stays with Move up. Pick another for Move down.',
  );
  expect(await save.boundingBox()).toEqual(place);
  // Escape stops the choosing; it is bound to nothing and the screen stays.
  const pause = dialog.getByRole('button', { name: 'Change pause key' });
  await pause.click();
  await page.keyboard.press('Escape');
  await expect(pause).toHaveAttribute('aria-pressed', 'false');
  await expect(pause).toContainText('P');
  await pause.click();
  await page.keyboard.press('Semicolon');
  await dialog.screenshot();
  // The other groups and back: there is nothing to save. (While a box waits, Escape is its own.)
  await openSettingsGroup(page, 'Sound');
  await openSettingsGroup(page, 'Controls');
  await expect(pause).toHaveAttribute('aria-pressed', 'false');
  await expect(up).toHaveText('SHIFT');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const value = await saved();
  expect([value.h1, value.h2, value.h5]).toEqual(['ShiftLeft', 'KeyS', 'Semicolon']);
  expect([value.musicVolume, value.soundVolume]).toEqual([0.3, 0.9]);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.locator('.game-canvas').focus();
  await page.keyboard.down('ShiftRight');
  await expect(page.locator('#map-description')).toContainText('Position (0, -1)', {
    timeout: 15000,
  });
  await page.keyboard.up('ShiftRight');
  await page.keyboard.press('Semicolon');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.reload();
  expect([...(await saved()).h1]).toEqual([...'ShiftLeft']);
  expect(errors).toEqual([]);
});
test('Back works while the menu still fades: home turns around, and is of use at once', async ({
  page,
}) => {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  // In one task, so well within the half second of the fade.
  for (let i = 0; i < 2; i++) {
    const parked = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('[data-menu-control="settings_btn"]')!.click();
      await new Promise(requestAnimationFrame);
      const back = document.querySelector<HTMLElement>('.settings-window [aria-label="DONE"]')!,
        before = document.querySelector<HTMLElement>('.foam-menu')!.dataset.menuParked;
      back.click();
      return before;
    });
    expect(parked).toBe('false');
    await expect(settings).toHaveCount(0);
    await expect(page.locator('.main-menu-controls')).toHaveCSS('opacity', '1');
    await expect(page.locator('.foam-menu')).toHaveAttribute('data-menu-parked', 'false');
  }
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
});
test('a box that waits for a key takes nothing that is typed in the Account window', async ({
  page,
}) => {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openSettings(page);
  await openSettingsGroup(page, 'Controls');
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true }),
    fire = dialog.getByRole('button', { name: 'Change fire key' });
  await fire.click();
  await expect(fire).toHaveAttribute('aria-pressed', 'true');
  await expect(fire).toHaveAccessibleDescription(/^LEFT CLICK Select a box/);
  await dialog.getByRole('button', { name: 'Account', exact: true }).click();
  const name = page.getByRole('textbox', { name: 'Your name' });
  await name.fill('');
  await name.pressSequentially('jk');
  await expect(name).toHaveValue('jk');
  await page.keyboard.press('Escape');
  await expect(name).toHaveCount(0);
  await expect(fire).toHaveText('LEFT CLICK');
  await expect(fire).toHaveAttribute('aria-pressed', 'false');
});
test('Restore defaults brings every binding and both switches back', async ({ page }) => {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openSettings(page);
  await openSettingsGroup(page, 'Controls');
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true }),
    up = dialog.getByRole('button', { name: 'Change move up key' }),
    swap = dialog.getByRole('switch', { name: 'Swap sticks' }),
    assist = dialog.getByRole('switch', { name: 'Aim assist' });
  await up.click();
  await page.keyboard.press('KeyI');
  await expect(up).toHaveText('I');
  await swap.click();
  await assist.click();
  await expect(swap).toBeChecked();
  await expect(assist).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Restore defaults' }).click();
  await expect(up).toHaveText('W');
  await expect(up).toHaveAttribute('aria-pressed', 'false');
  await expect(swap).not.toBeChecked();
  await expect(assist).toBeChecked();
});
test('on the pause screen, BACK or Escape from the hotkeys discards the unsaved bindings', async ({
  page,
}) => {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  const open = dialog.getByRole('button', { name: 'HotKey Options' });
  const up = dialog.getByRole('button', { name: 'Change move up key' });
  const savedUp = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings.h1 as string,
    );
  const change = async () => {
    await open.click();
    await expect(up).toContainText('W');
    await up.click();
    await page.keyboard.press('KeyI');
    await expect(up).toContainText('I');
  };
  const expectDiscarded = async () => {
    await expect(open).toBeVisible();
    expect(await savedUp()).toBe('KeyW');
    await open.click();
    await expect(up).toContainText('W');
    await expect(up).toHaveAttribute('aria-pressed', 'false');
    await dialog.getByRole('button', { name: 'Back without saving' }).click();
  };

  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await page.getByRole('button', { name: 'Pause game' }).click({ timeout: 30000 });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await change();
  await dialog.getByRole('button', { name: 'Back without saving' }).click();
  await expectDiscarded();
  await change();
  // The first Escape stops the choosing, the second leaves; neither resumes the run.
  await page.keyboard.press('Escape');
  await expect(up).toHaveAttribute('aria-pressed', 'false');
  await expect(up).toBeVisible();
  await page.keyboard.press('Escape');
  await expectDiscarded();
});
/** Loads the game with `record` as the first profile, unless the game has saved over it. */
async function seedProfile(page: Page, record: object) {
  await page.addInitScript((text) => {
    if (!localStorage.getItem('soaptank.profile.v1'))
      localStorage.setItem('soaptank.profile.v1', text);
  }, JSON.stringify(record));
}
async function startGame(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}
const pointer = (page: Page) => page.locator('.keys-notice');
const secondaryUnset = 'NO KEY SET FOR SECONDARY FIRE: SEE SETTINGS, CONTROLS';

test('the pointer to an unset action stays across reloads until it is dismissed', async ({
  page,
}) => {
  await seedProfile(page, { version: 2, settings: { h1: 'Space' } });
  const dismiss = pointer(page).getByRole('button', { name: 'DISMISS' });
  await startGame(page);
  await expect(pointer(page)).toContainText(secondaryUnset);
  // Looking at the settings does not dismiss it, and it is on the plain menu only.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(pointer(page)).toBeEmpty();
  await page
    .getByRole('dialog', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'DONE' })
    .click();
  await expect(pointer(page)).toContainText(secondaryUnset);
  await startGame(page);
  await expect(pointer(page)).toContainText(secondaryUnset);
  await dismiss.click();
  await expect(pointer(page)).toBeEmpty();
  await startGame(page);
  await expect(pointer(page)).toBeEmpty();
});

test('the pointer goes once every action has a key, and an import can bring it back', async ({
  page,
}) => {
  await seedProfile(page, { version: 2, settings: { h1: 'Space' } });
  await startGame(page);
  await expect(pointer(page)).toContainText(secondaryUnset);
  await openSettings(page);
  await openSettingsGroup(page, 'Controls');
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  const secondary = dialog.getByRole('button', { name: 'Change secondary fire key' });
  await expect(secondary).toContainText('NOT SET');
  await secondary.click();
  await page.keyboard.press('KeyJ');
  await dialog.getByRole('button', { name: 'DONE' }).click();
  await waitForMainMenu(page);
  await expect(pointer(page)).toBeEmpty();
  await startGame(page);
  await expect(pointer(page)).toBeEmpty();

  // The profile is replaced by an older one (as an import used to bring in; the profile selector
  // and its upload left with decision 170): Escape and a doubled key. (That a file's "dismissed"
  // flag is ignored is guarded by `tests/profile-upgrade.test.ts`, where the file is read.)
  await page.evaluate(
    (text) => localStorage.setItem('soaptank.profile.v1', text),
    JSON.stringify({ version: 3, settings: { h5: 'Escape', h7: 'KeyW' } }),
  );
  await startGame(page);
  await expect(pointer(page)).toContainText(
    'NO KEY SET FOR PAUSE AND FIRE: SEE SETTINGS, CONTROLS',
  );
});
/**
 * The player's tank stays in the middle of the view behind the pause settings: neither volume
 * slider may reach it, at the default draw size of a desktop (2) and of a phone (1).
 */
for (const device of [
  { name: 'desktop', drawSize: 2, use: { viewport: { width: 1200, height: 1000 } } },
  {
    name: 'phone',
    drawSize: 1,
    use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  },
])
  test(`the pause sliders are clear of the tank on a ${device.name}`, async ({ browser }) => {
    test.setTimeout(120000);
    const context = await browser.newContext(device.use);
    const page = await context.newPage();
    await startGame(page);
    await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Enemy sources' })
      .getByRole('button', { name: 'PLAY', exact: true })
      .click();
    await expect(page.locator('.game-canvas canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Pause game' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const sliders = ['Music volume', 'Sound volume'].map((name) =>
      page.getByRole('slider', { name }),
    );
    // The pieces slide in; wait until they stand still.
    let before = '';
    await expect
      .poll(
        async () => {
          const now = JSON.stringify(await Promise.all(sliders.map((s) => s.boundingBox())));
          const still = now === before;
          before = now;
          return still;
        },
        { intervals: [1000], timeout: 60000 },
      )
      .toBe(true);
    // A tank of the first tier is 36 game pixels across.
    const { width, height } = device.use.viewport,
      radius = 18 * device.drawSize;
    for (const slider of sliders) {
      const box = (await slider.locator('..').boundingBox())!;
      const apart =
        box.y + box.height <= height / 2 - radius ||
        box.y >= height / 2 + radius ||
        box.x + box.width <= width / 2 - radius ||
        box.x >= width / 2 + radius;
      expect(apart, `${JSON.stringify(box)} is clear of the tank`).toBe(true);
    }
    await context.close();
  });
test(`paused settings retain row identities and gate hotkeys on the shared stage`, async ({
  page,
}) => {
  // CI records 15–19s pointer/presentation waits across these Settings/Info visits.
  // Keep the complete shared-clock and focus proof within one time budget.
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('pause-flow');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const advance = (n: number) =>
    page.getByRole('button', { name: `Advance${n} frames`, exact: true }).dispatchEvent('click');
  const y = (selector: string) =>
    page.locator(selector).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).f);
  const title = '[data-settings-piece="settings:Title_mc"]',
    music = '[data-settings-piece="settings:Music_mc"]';
  await advance(100);
  const originalDialog = await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .elementHandle();
  const node = await page.locator(title).elementHandle();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await advance(1);
  expect(await y(title)).toBe(289.4);
  expect(await y(music)).toBe(340.45);
  await advance(100);
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  expect(await dialog.evaluate((node, old) => node === old, originalDialog)).toBe(true);
  for (const [selector, depth] of [
    ['[data-settings-page="settings"]', '7'],
    ['.tank-info-screen', '79'],
    ['[data-settings-page="hotkeys"]', '117'],
    ['[data-pause-piece="btnPlay_mc"]', '164'],
    ['[data-pause-piece="btnSettings_mc"]', '167'],
    ['[data-pause-piece="btn3_mc"]', '170'],
    ['[data-pause-piece="btn5_mc"]', '173'],
  ])
    expect(await page.locator(selector).evaluate((node) => getComputedStyle(node).zIndex)).toBe(
      depth,
    );
  await page.locator('#stage').screenshot();
  await dialog.getByRole('button', { name: 'HotKey Options' }).click();
  await advance(1);
  expect(await y('[data-settings-piece="hotkeys:Title_mc"]')).toBe(516.8);
  expect(await y(title)).toBeGreaterThan(-170.05);
  await advance(100);
  await dialog.getByRole('button', { name: 'Back to settings' }).click();
  await advance(100);
  await dialog.getByRole('button', { name: 'DONE' }).click();
  await advance(5);
  expect(await y(title)).toBeGreaterThan(-100);
  expect(await page.locator(title).evaluate((el, old) => el === old, node)).toBe(true);
  await advance(20);
  const settingsExitY = await y(title);
  await page.getByRole('button', { name: 'Tank info', exact: true }).click();
  await advance(20);
  expect(await y(title)).toBe(settingsExitY);
  await advance(100);
  await page.getByRole('button', { name: 'BACK', exact: true }).click();
  await advance(20);
  const infoTitle = '[data-info-piece="Title_mc"]',
    infoExitY = await y(infoTitle);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await advance(100);
  expect(await y(infoTitle)).toBe(infoExitY);
  await dialog.focus();
  await page.keyboard.press('KeyP');
  await advance(5);
  const layerAlpha = await page
    .locator('.pause-button-layer')
    .evaluate((node) => getComputedStyle(node).opacity);
  expect(Number(layerAlpha)).toBeGreaterThan(0);
  expect(Number(layerAlpha)).toBeLessThan(1);
  expect(
    await page
      .locator('.settings-layers')
      .evaluate((node) => node.parentElement?.classList.contains('pause-button-layer')),
  ).toBe(true);
  await advance(100);
  await expect(page.locator('#stage')).toHaveAttribute('data-world-mode', 'playing');
  expect(errors).toEqual([]);
});
