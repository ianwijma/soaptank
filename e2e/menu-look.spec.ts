import { expect, test, type Page } from '@playwright/test';

async function openMenu(page: Page) {
  await page.goto('http://127.0.0.1:3102/?fixture=main-menu');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.main-menu')).toHaveAttribute('data-menu-age', '0', {
    timeout: 60000,
  });
  const advance = () =>
    page
      .getByRole('button', { name: 'Menu advance 100 frames', exact: true })
      .dispatchEvent('click');
  await advance();
  await advance();
}

/** Focuses an orb with the keyboard (Play, back, forward) and reads what the page paints on it. */
async function focusedOrb(page: Page) {
  await page.locator('.menu-play').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  return page.locator('.menu-orb:focus-visible').evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      outlineOffset: style.outlineOffset,
      backgroundImage: style.backgroundImage,
      boxShadow: style.boxShadow,
    };
  });
}

test(`the menu orbs are painted as bubbles, with a visible focus ring`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openMenu(page);
  const play = page.locator('.menu-play');
  expect(await play.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain(
    'data:image/svg+xml',
  );
  expect(await focusedOrb(page)).toMatchObject({
    // A white ring 2px off the bubble, over the baked highlight and its rim line.
    outlineStyle: 'solid',
    outlineWidth: '2px',
    outlineColor: 'rgb(255, 255, 255)',
    outlineOffset: '2px',
  });
  const orb = await focusedOrb(page);
  expect(orb.backgroundImage).toContain('data:image/svg+xml');
  // Focus also hovers the orb and buttons fade their shadow for 0.15s: wait for it to settle.
  await expect
    .poll(() =>
      page.locator('.menu-orb:focus-visible').evaluate((node) => getComputedStyle(node).boxShadow),
    )
    .toContain('rgba(0, 30, 45, 0.18) 0px 2px 8px');
  expect(errors).toEqual([]);
});
