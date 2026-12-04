import { expect, test, type Locator, type Page } from '@playwright/test';
import { watchForPageErrors } from './helpers/journey/app';
import { dismissCreatorGuide, waitForMainMenu } from './helpers/main-menu';

// Tap equivalents of hover-only interface elements (docs/v2-plan.md, section 6, workstream B,
// "Mobile page behavior"): a tap shows what a mouse shows by hovering, and a tap elsewhere hides
// it. A mouse's hover works as it did.

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

const PHONE = {
  viewport: { width: 844, height: 390 },
  screen: { width: 844, height: 390 },
  isMobile: true,
  hasTouch: true,
};

/** The tank viewer, opened from the creator, its first-run guide dismissed. */
async function openViewer(page: Page, press: (target: Locator) => Promise<void>) {
  await page.goto('/');
  await press(page.getByRole('button', { name: 'Play' }));
  await waitForMainMenu(page, { creatorGuide: 'keep' });
  await press(page.getByRole('button', { name: 'Enemy tank creator', exact: true }));
  await expect(page.getByRole('dialog', { name: 'Tank creator guide' })).toBeVisible();
  await dismissCreatorGuide(page);
  await press(page.getByRole('button', { name: 'Load a Tank...', exact: true }));
  const next = page.getByRole('button', { name: 'Next guide page' });
  await expect(next).toBeEnabled({ timeout: 30000 });
  await expect(async () => {
    if (await next.count()) await press(next);
    await expect(next).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await expect(page.getByRole('button', { name: 'Sort tanks', exact: true })).toBeEnabled();
}

const firstCard = (page: Page) => page.locator('.viewer-select-tank').first();
/** A place with nothing on it. */
const tapElsewhere = (page: Page) => page.touchscreen.tap(20, 370);

// Some browsers, iPhone Safari among them, do not focus a button that is tapped. The viewer must
// not lean on focus to keep what a tap shows.
for (const focusOnTap of [true, false]) {
  test.describe(`phone, a tapped button ${focusOnTap ? 'takes' : 'does not take'} focus`, () => {
    test.use(PHONE);

    test.beforeEach(async ({ page }) => {
      if (!focusOnTap)
        await page.addInitScript(() =>
          document.addEventListener(
            'mousedown',
            (event) => {
              if ((event.target as Element).closest('button')) event.preventDefault();
            },
            true,
          ),
        );
    });

    test('the viewer sort menu opens on a tap and its options can be tapped', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await openViewer(page, (target) => target.tap());
      const sort = page.getByRole('button', { name: 'Sort tanks', exact: true });
      await expect(firstCard(page)).toHaveAccessibleName('Load Loki');
      await sort.tap();
      await expect(sort).toHaveAttribute('aria-expanded', 'true');
      await page.getByRole('button', { name: 'Sort by name', exact: true }).tap();
      await expect(firstCard(page)).toHaveAccessibleName('Load Ajax');
      await sort.tap();
      await expect(sort).toHaveAttribute('aria-expanded', 'true');
      await tapElsewhere(page);
      await expect(sort).toHaveAttribute('aria-expanded', 'false');
      expect(errors).toEqual([]);
    });

    test('the viewer equipment details open on a tap and close on a tap elsewhere', async ({
      page,
    }) => {
      const errors = watchForPageErrors(page);
      await openViewer(page, (target) => target.tap());
      await page
        .getByRole('button', { name: /^Details for / })
        .first()
        .tap();
      const equipment = page.getByRole('button', { name: 'Tank equipment details', exact: true }),
        window = page.locator('.viewer-statistics-window');
      await expect(equipment).toHaveAttribute('aria-expanded', 'false');
      await equipment.tap();
      await expect(window).toHaveAttribute('data-statistics-frame', '10');
      // A second tap on it, now as large as the window, keeps it open.
      await equipment.tap();
      await expect(equipment).toHaveAttribute('aria-expanded', 'true');
      await tapElsewhere(page);
      await expect(equipment).toHaveAttribute('aria-expanded', 'false');
      expect(errors).toEqual([]);
    });
  });
}

test.describe('phone, creator', () => {
  test.use(PHONE);

  test('weapon selection info shows on a tap and hides on a tap elsewhere', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await page.goto('http://127.0.0.1:3102');
    await page.getByLabel('Fixture').selectOption('creator-selection-info');
    await page.getByRole('button', { name: 'Start', exact: true }).tap();
    await expect(page.getByRole('status')).toContainText('Ready', { timeout: 60000 });
    const popup = page.locator('.creator-weapon-info-popup');
    await page.getByRole('button', { name: 'Info for Seeker Carrier', exact: true }).tap();
    await expect(popup).toHaveAttribute('aria-label', 'Seeker Carrier selection info');
    await tapElsewhere(page);
    await expect(popup).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test('with a mouse the viewer still opens on hover and closes when the pointer leaves', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openViewer(page, (target) => target.click());
  const sort = page.getByRole('button', { name: 'Sort tanks', exact: true });
  await sort.hover({ position: { x: 3, y: 3 } });
  await expect(sort).toHaveAttribute('aria-expanded', 'true');
  await page.mouse.move(2, 2);
  await expect(sort).toHaveAttribute('aria-expanded', 'false');
  await page
    .getByRole('button', { name: /^Details for / })
    .first()
    .click();
  const equipment = page.getByRole('button', { name: 'Tank equipment details', exact: true });
  await equipment.hover();
  await expect(equipment).toHaveAttribute('aria-expanded', 'true');
  await page.mouse.move(2, 2);
  await expect(equipment).toHaveAttribute('aria-expanded', 'false');
  expect(errors).toEqual([]);
});
