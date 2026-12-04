import { expect, test, type Locator, type Page } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';

// The hot keys screen on a phone: every KEY and PAD box whole, readable and under the finger.

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

async function openBindings(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('button', { name: 'HotKey Options' }).click();
  // The screen slides in; a trial tap waits for it to stand still.
  await settings.getByRole('button', { name: 'Change map gamepad button' }).click({ trial: true });
  return settings;
}

/** What is wrong with each box of the list, in words; empty when all are whole and tappable. */
const faults = (settings: Locator) =>
  settings.evaluate((dialog) => {
    const found: string[] = [],
      shown = dialog.getBoundingClientRect(),
      within = (a: DOMRect, b: DOMRect) =>
        a.left >= b.left - 0.5 &&
        a.top >= b.top - 0.5 &&
        a.right <= b.right + 0.5 &&
        a.bottom <= b.bottom + 0.5,
      window_ = new DOMRect(0, 0, innerWidth, innerHeight);
    for (const row of dialog.querySelectorAll<HTMLElement>('.binding-row')) {
      const name = row.getAttribute('aria-label')!,
        field = row.querySelector<HTMLElement>('.settings-field')!,
        box = field.getBoundingClientRect();
      if (!within(box, row.getBoundingClientRect())) found.push(`${name}: box leaves its row`);
      if (!within(box, shown) || !within(box, window_)) found.push(`${name}: box off the screen`);
      if (field.scrollHeight > field.clientHeight) found.push(`${name}: text cut in height`);
      if (field.scrollWidth > field.clientWidth) found.push(`${name}: text cut in width`);
      const under = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      if (!under || !row.contains(under)) found.push(`${name}: box cannot be tapped`);
    }
    return found;
  });

for (const [name, width, height] of [
  ['landscape', 844, 390],
  ['portrait', 390, 844],
] as const)
  test.describe(`phone ${name}`, () => {
    const size = { width, height };
    test.use({ viewport: size, screen: size, isMobile: true, hasTouch: true });

    test('every key and pad box of the hot keys screen is whole and tappable', async ({ page }) => {
      const settings = await openBindings(page);
      // Nine actions, a key box and a pad box each, and the swap of the touch sticks.
      await expect(settings.locator('.binding-row')).toHaveCount(19);
      expect(await faults(settings)).toEqual([]);
      // A pad box stands level with its key box.
      const level = async (label: string) =>
        (await settings
          .getByRole('button', { name: label })
          .locator('.settings-field')
          .boundingBox())!.y;
      expect(await level('Change fire gamepad button')).toBeCloseTo(
        await level('Change fire key'),
        0,
      );
      // And with the longest names a key box and a pad box can show, in every box.
      await settings.evaluate((dialog) => {
        for (const row of dialog.querySelectorAll('.binding-row:not(.binding-swap)'))
          row.querySelector('.settings-field')!.textContent = row.matches('.binding-pad')
            ? 'D-RIGHT'
            : 'MIDDLE CLICK';
      });
      expect(await faults(settings)).toEqual([]);
    });

    // The screen takes another switch under "Swap sticks" without anything else having to move.
    test('an eleventh entry goes under Swap sticks, clear of the buttons below', async ({
      page,
    }) => {
      const settings = await openBindings(page);
      const places = () =>
        settings.evaluate((dialog) =>
          [...dialog.querySelectorAll('.binding-grid > *')]
            .slice(0, 10)
            .map((entry) => Math.round(entry.getBoundingClientRect().x)),
        );
      const before = await places();
      await settings.evaluate((dialog) => {
        const grid = dialog.querySelector('.binding-grid')!;
        grid.appendChild(grid.lastElementChild!.cloneNode(true));
        dialog.querySelector('.binding-refusal')!.textContent =
          'RIGHT CLICK stays with Secondary fire. Pick another for Move down.';
      });
      expect(await places()).toEqual(before);
      const rect = async (selector: string) =>
        (await settings.locator(selector).last().boundingBox())!;
      const swap = await rect('.binding-grid > :nth-child(10)'),
        added = await rect('.binding-grid > :nth-child(11)'),
        refusal = await rect('.binding-refusal'),
        save = (await settings.getByRole('button', { name: 'Back to settings' }).boundingBox())!;
      expect(added.x).toBeCloseTo(swap.x, 0);
      expect(added.y).toBeGreaterThanOrEqual(swap.y + swap.height);
      for (const [what, box] of Object.entries({ added, refusal }))
        expect(box.y + box.height, `${what} ends above Save Settings`).toBeLessThanOrEqual(
          save.y + 0.5,
        );
      expect(refusal.x + refusal.width).toBeLessThanOrEqual(added.x);
    });
  });
