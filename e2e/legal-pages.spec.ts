import { expect, test } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { passStartScreen } from './helpers/start-screen';

// `/terms` and `/privacy` are plain document pages outside the game frame. Both are real text with
// no legal review (decision 91), and say so; only the terms carry a version.
test.describe.configure({ mode: 'parallel' });

for (const [path, title, other, version] of [
  ['/terms', 'Terms', 'Privacy', '(version 1)'],
  ['/privacy', 'Privacy', 'Terms', null],
] as const) {
  test(`${path} loads with no placeholder mark${version ? ', its version' : ''} and the no-review note`, async ({
    page,
  }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByTestId('placeholder-mark')).toHaveCount(0);
    if (version) await expect(page.getByTestId('terms-version')).toHaveText(version);
    else await expect(page.getByTestId('terms-version')).toHaveCount(0);
    await expect(page.getByTestId('legal-note')).toHaveText('This text has had no legal review.');
    // A document page: the game frame is not mounted.
    await expect(page.locator('.site-shell')).toHaveCount(0);
    await page.getByRole('link', { name: other, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: other })).toBeVisible();
  });
}

test('the terms page says that publishing is not permanent', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.getByText('Publishing is not permanent.', { exact: false })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'What you agree to when you publish' }),
  ).toBeVisible();
});

test('the privacy page states the deletion, erasure and IP address facts', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByText('A deletion is a soft delete', { exact: false })).toBeVisible();
  await expect(page.getByText('Your username is freed at once.', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Full erasure on request' })).toBeVisible();
  await expect(
    page.getByText('ask in the Soap Tank Discord server', { exact: false }),
  ).toBeVisible();
  await expect(page.getByText('A ban survives erasure.', { exact: false })).toBeVisible();
  await expect(
    page.getByText('your Discord id is kept as it is, so that the ban still holds', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByText('does not keep IP addresses', { exact: false })).toBeVisible();
  await expect(page.getByText('lost when the server restarts', { exact: false })).toBeVisible();
  await expect(
    page.getByText(
      'Erasure removes your Discord id, your kept old username and your private library.',
    ),
  ).toBeVisible();
  await expect(page.getByText('you get the account back', { exact: false })).toBeVisible();
});

test('the privacy page names the Discord server as its contact and the services used', async ({
  page,
}) => {
  await page.goto('/privacy');
  await expect(
    page.getByText(
      'Contact us through the Soap Tank Discord server: https://discord.gg/TVqJdFJNE9.',
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'https://discord.gg/TVqJdFJNE9' })).toHaveAttribute(
    'href',
    'https://discord.gg/TVqJdFJNE9',
  );
  await expect(page.getByRole('heading', { name: 'Feedback' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Services that handle your data' })).toBeVisible();
  await expect(
    page.getByText('GitHub stores feedback reports in a private repository.'),
  ).toBeVisible();
});

test('home links to both pages and the pages lead back to the game', async ({ page }) => {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  const links = page.getByRole('navigation', { name: 'Terms and privacy' });
  await expect(links.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  await expect(links.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  await links.getByRole('link', { name: 'Terms' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await page.getByRole('link', { name: 'BACK TO THE GAME' }).click();
  await waitForMainMenu(page);
});
