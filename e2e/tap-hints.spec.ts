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

/** A fixture of the visual QA server, started: a component alone, without the app around it. */
async function openFixture(page: Page, name: string) {
  await page.goto('http://127.0.0.1:3102');
  await page.getByLabel('Fixture').selectOption(name);
  await page.getByRole('button', { name: 'Start', exact: true }).tap();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
}
const widgets = (page: Page) => ({
  sort: page.getByRole('button', { name: 'Sort tanks', exact: true }),
  equipment: page.getByRole('button', { name: 'Tank equipment details', exact: true }),
  hint: page.getByLabel('Widget description'),
});
const SORT_HINT = 'Sort your list of tanks by...';
const EQUIPMENT_HINT = 'All the detailed information for the tank';

for (const focusOnTap of [true, false]) {
  test.describe(`phone, hint line, a tap ${focusOnTap ? 'focuses' : 'does not focus'}`, () => {
    test.use(PHONE);

    test('tapping one widget while another is open shows its own hint', async ({ page }) => {
      const errors = watchForPageErrors(page);
      if (!focusOnTap)
        await page.addInitScript(() =>
          document.addEventListener('mousedown', (event) => event.preventDefault(), true),
        );
      await openFixture(page, 'viewer-sort-statistics');
      const { sort, equipment, hint } = widgets(page);
      await sort.tap({ position: { x: 3, y: 3 } });
      await expect(hint).toHaveText(SORT_HINT);
      await equipment.tap();
      await expect(equipment).toHaveAttribute('aria-expanded', 'true');
      await expect(sort).toHaveAttribute('aria-expanded', 'false');
      await expect(hint).toHaveText(EQUIPMENT_HINT);
      await sort.tap({ position: { x: 3, y: 3 } });
      await expect(sort).toHaveAttribute('aria-expanded', 'true');
      await expect(equipment).toHaveAttribute('aria-expanded', 'false');
      await expect(hint).toHaveText(SORT_HINT);
      await tapElsewhere(page);
      await expect(sort).toHaveAttribute('aria-expanded', 'false');
      await expect(hint).toHaveText('');
      expect(errors).toEqual([]);
    });
  });
}

// A touch laptop: what a finger opened, a mouse press elsewhere closes too.
test.describe('touch laptop', () => {
  test.use({ viewport: { width: 1200, height: 1000 }, hasTouch: true });

  test('a mouse press elsewhere closes what a tap opened', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openFixture(page, 'viewer-sort-statistics');
    const { sort, equipment, hint } = widgets(page);
    await sort.tap({ position: { x: 3, y: 3 } });
    await expect(sort).toHaveAttribute('aria-expanded', 'true');
    // Without moving the mouse onto the widget first: it has no pointerleave to close it.
    await page.mouse.click(5, 900);
    await expect(sort).toHaveAttribute('aria-expanded', 'false');
    await expect(hint).toHaveText('');
    await equipment.tap();
    await expect(equipment).toHaveAttribute('aria-expanded', 'true');
    await page.mouse.click(5, 900);
    await expect(equipment).toHaveAttribute('aria-expanded', 'false');
    await openFixture(page, 'creator-selection-info');
    const popup = page.locator('.creator-weapon-info-popup');
    await page.getByRole('button', { name: 'Info for Seeker Carrier', exact: true }).tap();
    await expect(popup).toHaveCount(1);
    await page.mouse.click(5, 900);
    await expect(popup).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

/**
 * The drawn control and how far around its middle a point still lands on it, in CSS pixels. Asked
 * of the page, not by tapping: Chromium also snaps a tap that just misses onto a control.
 */
const targetOf = (target: Locator) =>
  target.evaluate((element) => {
    const box = element.getBoundingClientRect(),
      x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    const reach = (dx: number, dy: number) => {
      let d = 0;
      while (d < 60 && document.elementFromPoint(x + dx * (d + 1), y + dy * (d + 1)) === element)
        d++;
      return d;
    };
    return {
      drawn: { width: box.width, height: box.height },
      width: reach(-1, 0) + reach(1, 0) + 1,
      height: reach(0, -1) + reach(0, 1) + 1,
    };
  });

// Upright, the 550x450 screens are shrunk to the width: the drawn controls are a few millimetres,
// so a finger's target reaches past them, 24 CSS pixels at least (a pixel is lost to rounding).
test.describe('phone held upright', () => {
  test.use({
    ...PHONE,
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
  });

  test('the equipment bar takes a finger beyond its drawing', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openViewer(page, (target) => target.tap());
    await page
      .getByRole('button', { name: /^Details for / })
      .first()
      .tap();
    const { equipment } = widgets(page);
    // Its slide into the pane is over when the button stands still.
    await expect(equipment).toBeEnabled();
    await page.waitForTimeout(1500);
    // The bar is drawn about 21 CSS pixels high; the target is well past it.
    const { drawn, height } = await targetOf(equipment);
    expect(drawn.height).toBeLessThan(22);
    expect(height).toBeGreaterThanOrEqual(30);
    await equipment.tap();
    await expect(equipment).toHaveAttribute('aria-expanded', 'true');
    expect(errors).toEqual([]);
  });

  test('the weapon info icon takes a finger beyond its drawing', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openFixture(page, 'creator-selection-info');
    const icon = page.getByRole('button', { name: 'Info for Seeker Carrier', exact: true });
    // The fixture draws at one CSS pixel per stage pixel: the icon is 14 by 15.
    const { drawn, width, height } = await targetOf(icon);
    expect(drawn.width).toBeLessThan(16);
    expect(width).toBeGreaterThanOrEqual(23);
    expect(height).toBeGreaterThanOrEqual(23);
    await icon.tap();
    await expect(page.locator('.creator-weapon-info-popup')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});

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
