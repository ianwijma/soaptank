import { expect, test, type Locator, type Page } from '@playwright/test';
import { openSettings, openSettingsGroup } from './helpers/journey/settings';
import { passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';

// The controls of the menu's settings on a phone: every key and gamepad box whole, readable and under
// the finger, wherever the list has to be scrolled to for it.

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

async function openBindings(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openSettings(page);
  await openSettingsGroup(page, 'Controls');
  return page.getByRole('dialog', { name: 'Settings', exact: true });
}

/** What is wrong with each box of the list, in words; empty when all are whole and tappable. */
const faults = (settings: Locator) =>
  settings.evaluate((dialog) => {
    const found: string[] = [],
      list = dialog.querySelector('.settings-lines')!,
      within = (a: DOMRect, b: DOMRect) =>
        a.left >= b.left - 0.5 &&
        a.top >= b.top - 0.5 &&
        a.right <= b.right + 0.5 &&
        a.bottom <= b.bottom + 0.5,
      window_ = new DOMRect(0, 0, innerWidth, innerHeight);
    for (const box of dialog.querySelectorAll<HTMLElement>('.settings-key, .kit-toggle')) {
      const name = box.getAttribute('aria-label') ?? box.textContent!;
      box.scrollIntoView({ block: 'nearest' });
      const place = box.getBoundingClientRect(),
        text = box.querySelector('.settings-code');
      if (!within(place, list.getBoundingClientRect())) found.push(`${name}: leaves the list`);
      if (!within(place, window_)) found.push(`${name}: off the screen`);
      if (place.height < 38) found.push(`${name}: too low for a finger`);
      if (text) {
        const range = document.createRange();
        range.selectNodeContents(text);
        if (!within(range.getBoundingClientRect(), place)) found.push(`${name}: text cut`);
      }
      const under = document.elementFromPoint(
        place.x + place.width / 2,
        place.y + place.height / 2,
      );
      if (!under || !box.contains(under)) found.push(`${name}: cannot be tapped`);
    }
    return found;
  });

for (const [name, width, height] of [
  ['landscape', 844, 390],
  ['portrait', 390, 844],
  ['small', 320, 568],
] as const)
  test.describe(`phone ${name}`, () => {
    const size = { width, height };
    test.use({ viewport: size, screen: size, isMobile: true, hasTouch: true });

    test('every key and gamepad box is whole and tappable', async ({ page }) => {
      const settings = await openBindings(page);
      // Nine actions, a key box and a gamepad box each.
      await expect(settings.locator('.settings-key')).toHaveCount(18);
      expect(await faults(settings)).toEqual([]);
      // The two boxes of an action stand level.
      const top = async (label: string) =>
        (await settings.getByRole('button', { name: label }).boundingBox())!.y;
      expect(await top('Change fire gamepad button')).toBeCloseTo(await top('Change fire key'), 0);
      // And with the longest names there are, in every box.
      await settings.evaluate((dialog) => {
        for (const box of dialog.querySelectorAll('.settings-key'))
          box.querySelector('.settings-code')!.textContent = box.matches('[data-binding]')
            ? 'MIDDLE CLICK'
            : 'D-RIGHT';
      });
      expect(await faults(settings)).toEqual([]);
    });

    test('the header, the groups and the panel lie in the window, clear of each other', async ({
      page,
    }) => {
      const settings = await openBindings(page);
      const boxes = await Promise.all(
        ['.settings-top', '.settings-groups', '.settings-sheet'].map(
          async (selector) => (await settings.locator(selector).boundingBox())!,
        ),
      );
      for (const [i, a] of boxes.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.x + a.width).toBeLessThanOrEqual(width);
        expect(a.y + a.height).toBeLessThanOrEqual(height);
        for (const b of boxes.slice(i + 1))
          expect(
            a.x + a.width <= b.x ||
              b.x + b.width <= a.x ||
              a.y + a.height <= b.y ||
              b.y + b.height <= a.y,
          ).toBe(true);
      }
      const account = (await settings.getByRole('button', { name: 'Account' }).boundingBox())!;
      expect(account.x + account.width).toBeLessThanOrEqual(width);
    });
  });
