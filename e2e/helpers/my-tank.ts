import { expect, type Locator, type Page } from '@playwright/test';

/** "My tank" over the pause screen. */
export const myTank = (page: Page) => page.getByRole('dialog', { name: 'My tank', exact: true });

/**
 * "My tank" once it has faded in, as the browser lays it out: the header, the room of the tank and the
 * shelf lie in the window, one under the other (on a low window the header lies over the room).
 */
export async function expectMyTankLaidOut(page: Page, label: string) {
  const dialog = myTank(page),
    { width, height } = page.viewportSize()!;
  await expect(dialog.locator('.my-tank').locator('..'), label).toHaveCSS('opacity', '1');
  await expect(dialog.locator('.tank-portrait canvas'), label).toBeVisible();
  const boxOf = async (part: Locator, name: string) => {
    const box = (await part.boundingBox())!;
    expect(box.x, `${label}: ${name} left`).toBeGreaterThanOrEqual(-0.5);
    expect(box.y, `${label}: ${name} top`).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width, `${label}: ${name} right`).toBeLessThanOrEqual(width + 0.5);
    expect(box.y + box.height, `${label}: ${name} bottom`).toBeLessThanOrEqual(height + 0.5);
    return box;
  };
  const header = await boxOf(dialog.locator('.settings-top'), 'header'),
    room = await boxOf(dialog.locator('.tank-portrait canvas'), 'tank'),
    shelf = await boxOf(dialog.locator('.my-tank-shelf'), 'shelf');
  // Nothing of it is cut off at the side: it scrolls up and down only.
  expect(
    await dialog
      .locator('.my-tank-facts')
      .evaluate((facts) =>
        Math.max(...[...facts.children].map((part) => part.getBoundingClientRect().right)),
      ),
    `${label}: the shelf's text`,
  ).toBeLessThanOrEqual(shelf.x + shelf.width);
  if (height > 500)
    expect(room.y, `${label}: the tank under the header`).toBeGreaterThanOrEqual(
      header.y + header.height,
    );
  expect(room.y + room.height, `${label}: the tank above the shelf`).toBeLessThanOrEqual(shelf.y);
  expect(room.height, `${label}: room for the tank`).toBeGreaterThan(height * 0.3);
}
