import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const geometry: typeof import('../src/game/data/main-menu-geometry.json') = JSON.parse(
  readFileSync(new URL('../src/game/data/main-menu-geometry.json', import.meta.url), 'utf8'),
);

test(`menu picks shape contours, dispatches release actions once and retains keyboard access`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?look=classic');
  await page.getByLabel('Fixture').selectOption('main-menu');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const menu = page.locator('.main-menu'),
    stage = page.locator('#stage');
  await expect(menu).toHaveAttribute('data-menu-age', '0', { timeout: 60000 });
  const advance = async (count: number) =>
    page
      .getByRole('button', { name: `Menu advance ${count} frames`, exact: true })
      .evaluate((node) => (node as HTMLButtonElement).click());
  const point = async (x: number, y: number) => {
    const r = (await menu.boundingBox())!;
    return { x: r.x + (x * r.width) / 550, y: r.y + (y * r.height) / 450 };
  };
  const move = async (x: number, y: number) => {
    const p = await point(x, y);
    await page.mouse.move(p.x, p.y);
  };
  await advance(95);
  await advance(1);
  await advance(100);
  for (const p of geometry.controls) {
    await move(400, 410);
    await move(
      p.matrix.tx / 20 + (p.bounds.x + 0.2) * p.matrix.a,
      p.matrix.ty / 20 + (p.bounds.y + 0.2) * p.matrix.d,
    );
    await page.mouse.down();
    await page.mouse.up();
    await expect(stage).toHaveAttribute('data-menu-action-count', '0');
    await expect(page.locator(`[data-menu-control="${p.name}"]`)).toHaveAttribute(
      'data-menu-hovered',
      'false',
    );
  }
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  // Keyboard focus yields to real pointer motion; the old button's blur keeps that hover.
  await settings.press('Tab');
  await move(345.8, 299.4);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await move(203.9, 299.4);
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await expect(stage).toHaveAttribute('data-menu-action-count', '0');
  await expect(settings).toHaveAttribute('data-menu-hovered', 'true');
  await expect(page.locator('.menu-rollover-caption')).toContainText('Settings');
  await advance(5);
  await stage.screenshot();
  await page.mouse.down();
  await page.mouse.up();
  await expect(stage).toHaveAttribute('data-menu-action-count', '1');
  await expect(stage).toHaveAttribute('data-menu-action', 'settings_btn');
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
  await advance(20);
  await advance(5);
  await advance(5);
  await advance(1);
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  await advance(20);
  // Releasing completes the click even when the press began outside the control; scale the stage too.
  await stage.evaluate((node) => {
    node.style.transform = 'scale(.75)';
    node.style.transformOrigin = 'top left';
  });
  await move(400, 410);
  await page.mouse.down();
  await move(203.9, 299.4);
  await page.mouse.up();
  await expect(stage).toHaveAttribute('data-menu-action-count', '2');
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
  await advance(20);
  await advance(5);
  await advance(5);
  await advance(1);
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  await advance(20);
  await settings.press('Enter');
  await expect(stage).toHaveAttribute('data-menu-action-count', '3');
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

// The Profiles button this test was written for left with decision 170; the Workshop button now
// stands in the place it had (the mirror of Settings across Play), so it is the one checked here.
test(`the Workshop button is picked, hovered, pressed and focused like the other round buttons`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?look=classic');
  await page.getByLabel('Fixture').selectOption('main-menu');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const menu = page.locator('.main-menu'),
    stage = page.locator('#stage');
  await expect(menu).toHaveAttribute('data-menu-age', '0', { timeout: 60000 });
  const advance = async (count: number) =>
    page
      .getByRole('button', { name: `Menu advance ${count} frames`, exact: true })
      .evaluate((node) => (node as HTMLButtonElement).click());
  const move = async (x: number, y: number) => {
    const r = (await menu.boundingBox())!;
    await page.mouse.move(r.x + (x * r.width) / 550, r.y + (y * r.height) / 450);
  };
  await advance(95);
  await advance(1);
  await advance(100);
  const workshop = geometry.controls.find((c) => c.name === 'workshop_btn')!;
  expect(geometry.controls.some((c) => c.name === 'profiles_btn')).toBe(false);
  const centre = {
    x:
      workshop.matrix.tx / 20 + (workshop.bounds.x + workshop.bounds.width / 2) * workshop.matrix.a,
    y:
      workshop.matrix.ty / 20 +
      (workshop.bounds.y + workshop.bounds.height / 2) * workshop.matrix.d,
  };
  const button = page.getByRole('button', { name: 'Workshop', exact: true });
  await expect(button).toHaveAttribute('data-menu-control', 'workshop_btn');
  // Hover names it in the caption; the press and release on it is one action.
  await move(400, 410);
  await move(centre.x, centre.y);
  await expect(button).toHaveAttribute('data-menu-hovered', 'true');
  await expect(page.locator('.menu-rollover-caption')).toContainText('Workshop');
  await page.mouse.down();
  await page.mouse.up();
  await expect(stage).toHaveAttribute('data-menu-action-count', '1');
  await expect(stage).toHaveAttribute('data-menu-action', 'workshop_btn');
  // The other buttons still answer where they did: Settings sits at the same place.
  await move(400, 410);
  await move(203.9, 299.4);
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveAttribute(
    'data-menu-hovered',
    'true',
  );
  await expect(button).toHaveAttribute('data-menu-hovered', 'false');
  // The keyboard reaches it with Enter.
  await button.focus();
  await button.press('Enter');
  await expect(stage).toHaveAttribute('data-menu-action-count', '2');
  expect(errors).toEqual([]);
});
