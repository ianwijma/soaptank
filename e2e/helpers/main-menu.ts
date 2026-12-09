import { expect, type Page } from '@playwright/test';

/**
 * Opens the enemy sources screen for a new run, over a saved run if there is one (without one it
 * is the menu's own "Enemy sources" button: Play starts a run at once).
 */
export async function openRunSetup(page: Page) {
  const main = page.getByRole('button', { name: /^(Play|Continue)$/ });
  // It takes a press once the saved run has been looked for.
  await expect(main).toBeEnabled({ timeout: 60000 });
  const fresh = page.getByRole('button', { name: 'New game', exact: true });
  if (!(await fresh.count()))
    return page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await fresh.click();
  await page
    .getByRole('dialog', { name: 'Start a new game?', exact: true })
    .getByRole('button', { name: 'NEW GAME', exact: true })
    .click();
}
/** Ordinary navigation waits for the intro; controlled fixtures test its intermediate frames. */
export async function dismissCreatorGuide(page: Page) {
  const guide = page.getByRole('dialog', { name: 'Tank creator guide' });
  for (let count = 0; count < 6 && (await guide.isVisible()); count++)
    await guide.getByRole('button', { name: 'Next creator guide page' }).click();
}
const registered = new WeakSet<Page>();
export async function waitForMainMenu(
  page: Page,
  options: { creatorGuide?: 'keep' | 'dismiss' } = {},
) {
  if (options.creatorGuide !== 'keep' && !registered.has(page)) {
    registered.add(page);
    // Ordinary control flows complete onboarding through its real controls.
    // The dedicated guide tests keep it visible and check every page explicitly.
    await page.addLocatorHandler(page.getByRole('dialog', { name: 'Tank creator guide' }), () =>
      dismissCreatorGuide(page),
    );
  }
  const menu = page.locator('.main-menu');
  await expect(menu).toHaveAttribute('data-menu-parked', 'false', { timeout: 60000 });
}
