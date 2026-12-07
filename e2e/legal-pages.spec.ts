import { expect, test } from '@playwright/test';

// `/terms` and `/privacy` are plain document pages outside the game frame. Their text is a
// placeholder until the real terms exist, and each says so.
test.describe.configure({ mode: 'parallel' });

for (const [path, title, other] of [
  ['/terms', 'Terms', 'Privacy'],
  ['/privacy', 'Privacy', 'Terms'],
] as const) {
  test(`${path} loads and shows the placeholder mark`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByTestId('placeholder-mark')).toHaveText('Placeholder, not final');
    // A document page: the game frame is not mounted.
    await expect(page.locator('.site-shell')).toHaveCount(0);
    await page.getByRole('link', { name: other, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: other })).toBeVisible();
  });
}

test('the terms page says that publishing is permanent', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.getByText('Publishing cannot be undone.', { exact: false })).toBeVisible();
});

test('the start screen links to both pages and the pages lead back to the game', async ({
  page,
}) => {
  await page.goto('/');
  const links = page.getByRole('navigation', { name: 'Terms and privacy' });
  await expect(links.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  await expect(links.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  await links.getByRole('link', { name: 'Terms' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await page.getByRole('link', { name: 'BACK TO THE GAME' }).click();
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
});
