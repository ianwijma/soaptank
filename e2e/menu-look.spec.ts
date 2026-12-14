import { expect, test, type Page } from '@playwright/test';

async function openMenu(page: Page, look: 'new' | 'classic') {
  await page.goto(`http://127.0.0.1:3102/?fixture=main-menu&look=${look}`);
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

test(`the new look paints the menu orbs as bubbles, with a visible focus ring`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openMenu(page, 'new');
  expect(await page.evaluate(() => document.documentElement.dataset.look)).toBe('new');
  const play = page.locator('.menu-play');
  expect(await play.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain(
    'data:image/svg+xml',
  );
  await play.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const ring = await page.locator('.menu-orb:focus-visible').evaluate((node) => {
    const style = getComputedStyle(node);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(ring.style).toBe('solid');
  expect(ring.width).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});

test(`the classic look keeps the flat menu orbs`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openMenu(page, 'classic');
  expect(await page.evaluate(() => document.documentElement.dataset.look)).toBe('classic');
  expect(
    await page.locator('.menu-play').evaluate((node) => getComputedStyle(node).backgroundImage),
  ).not.toContain('svg');
  expect(errors).toEqual([]);
});
