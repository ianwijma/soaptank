import { waitForMainMenu } from './helpers/main-menu';
import { setStageScale } from './helpers/stage-scale';
import { expect, test } from './helpers/frame-paced-test';

test('Info exit keeps the immediate pause key on the returned dialog', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  const game = page.locator('.game-canvas');
  await expect(game.locator('canvas')).toBeVisible();
  await game.focus();
  await page.keyboard.press('KeyP');
  await page.getByRole('button', { name: 'Tank info', exact: true }).click();
  const info = page.getByRole('dialog', { name: 'Tank information', exact: true });
  await expect(info.locator('.tank-portrait canvas')).toBeVisible();
  await info.evaluate((element) => {
    // Deliver the next key in the first microtask after returning from Info,
    // including the retained dialog changing its title. No clock sleeps.
    const observer = new MutationObserver(() => {
      if (element.isConnected && element.getAttribute('aria-label') !== 'Paused') return;
      observer.disconnect();
      const target = document.activeElement!;
      document.body.dataset.infoReturnFocus = target.getAttribute('aria-label') ?? target.tagName;
      for (const type of ['keydown', 'keyup'])
        target.dispatchEvent(new KeyboardEvent(type, { key: 'p', code: 'KeyP', bubbles: true }));
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-label'],
    });
  });
  await page.keyboard.press('Escape');
  await expect(info).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('body')).toHaveAttribute('data-info-return-focus', 'Paused');
});

test(`tank information shows class attributes and returns to a frozen pause`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60000 });
  await setStageScale(page, 1);
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  const game = page.locator('.game-canvas');
  await expect(game.locator('canvas')).toBeVisible();
  await game.focus();
  await page.keyboard.press('KeyP');
  await page.getByRole('button', { name: 'Tank info', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tank information', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    'Class1Speed1Armor100%PrimaryWeaponsBasic CannonSecondaryWeaponsN/APassiveWeaponsN/A',
  );
  await expect(dialog.locator('.tank-portrait canvas')).toBeVisible();
  await expect
    .poll(
      async () =>
        dialog.locator('.tank-portrait').evaluate((node) => {
          const matrix = new DOMMatrix(getComputedStyle(node.parentElement!).transform);
          // The piece rests at 359.5 of the 550x450 layout, which the HUD layout centres in the
          // view: the window at the stage's scale of 1.
          return Math.abs(matrix.e - (359.5 + (window.innerWidth - 550) / 2));
        }),
      { timeout: 15000 },
    )
    .toBeLessThan(0.05);
  await page.screenshot();
  await dialog.getByRole('button', { name: 'BACK', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Tank info', exact: true }).click();
  await expect(dialog.locator('.tank-portrait canvas')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test(`win screen fades in its controls and omits the parts-pack promotion`, async ({ page }) => {
  // The fixture mounts the production component; no test hooks enter the game.
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:3102`);
  await page.getByLabel('Fixture').selectOption('win-screen');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Ready', { timeout: 60000 });
  const host = page.locator('#stage');
  await expect(host).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'Complete boss field', exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: "You've Proven Yourself The Greatest!",
    exact: true,
  });
  await expect(dialog.getByRole('button')).toHaveCount(2);
  await expect(dialog).not.toContainText('Parts Pack Manager');
  await expect(dialog).not.toContainText('FIELDS');
  await expect(dialog.locator('[data-win-age]')).toHaveAttribute('data-win-age', '0');
  for (let i = 0; i < 3; i++)
    await page.getByRole('button', { name: 'Win advance 20', exact: true }).click();
  await page.getByRole('button', { name: 'Win advance 5', exact: true }).click();
  await expect(dialog.locator('[data-win-age]')).toHaveAttribute('data-win-age', '63');
  await expect(dialog.locator('[data-dim-progress]')).toHaveAttribute('data-dim-progress', '39');
  const resume = dialog.getByRole('button', { name: 'Continue Your Game', exact: true });
  await expect(resume).toBeEnabled();
  await resume.hover();
  await page.screenshot();
  await resume.click();
  await expect(page.getByRole('status')).toHaveAttribute('data-win-action', 'continue');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Win new game', exact: true }).click();
  await expect(host).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'Complete boss field', exact: true }).click();
  for (let i = 0; i < 2; i++)
    await page.getByRole('button', { name: 'Win advance 20', exact: true }).click();
  await page.getByRole('button', { name: 'Main Menu', exact: true }).click();
  await expect(page.getByRole('status')).toHaveAttribute('data-win-action', 'menu');
  expect(errors).toEqual([]);
});
