import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';

/**
 * Reduced motion on the page: the player's choice, else the device's (`prefers-reduced-motion`).
 * The page shows the effective value as `html[data-reduced-motion='on' | 'off']`, and the CSS that
 * takes transitions and animations away follows that value.
 */

/** A profile holding only the setting under test (`null`: follow the device). */
async function seedReducedMotion(page: Page, reducedMotion: boolean | null) {
  await page.addInitScript(
    (profile) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
    },
    {
      version: 1,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: { reducedMotion },
      progression: [],
    },
  );
}

async function openMenu(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}

/** What the page's own stylesheet gives a fresh button with a transition and an animation. */
function motionOfProbe(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('button');
    probe.style.animation = 'reduced-motion-probe 1s infinite';
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const shown = { transition: style.transitionDuration, animation: style.animationName };
    probe.remove();
    return shown;
  });
}

test.describe('the device asks for reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the page follows the device, and nothing moves', async ({ page }) => {
    await seedReducedMotion(page, null);
    await openMenu(page);
    await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'on');
    expect(await motionOfProbe(page)).toEqual({ transition: '0s', animation: 'none' });
  });

  test('a player who chose motion off keeps it, whatever the device says', async ({ page }) => {
    await seedReducedMotion(page, false);
    await openMenu(page);
    await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'off');
    const shown = await motionOfProbe(page);
    expect(shown.transition).not.toBe('0s');
    expect(shown.animation).toBe('reduced-motion-probe');
  });
});

test.describe('the device has no preference', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('a player who chose reduced motion gets it, whatever the device says', async ({ page }) => {
    await seedReducedMotion(page, true);
    await openMenu(page);
    await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'on');
    expect(await motionOfProbe(page)).toEqual({ transition: '0s', animation: 'none' });
  });

  test('with no choice the page follows the device and keeps its motion', async ({ page }) => {
    await seedReducedMotion(page, null);
    await openMenu(page);
    await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'off');
    expect((await motionOfProbe(page)).animation).toBe('reduced-motion-probe');
  });
});
