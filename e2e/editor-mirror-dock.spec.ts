import { expect, test, type Page } from '@playwright/test';
import { watchForPageErrors } from './helpers/journey/app';

/** Load the editor's own address, and press Play on the start screen. */
async function openNewEditor(page: Page) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-canvas')).toBeVisible();
}

const dock = (page: Page) => page.getByRole('group', { name: 'Mirror' });
const mode = (page: Page, name: string) => dock(page).getByRole('button', { name, exact: true });
const lines = (page: Page) => page.locator('.editor-canvas').getAttribute('data-mirror-lines');
const tip = (page: Page, name: string) => mode(page, name).locator('.editor-tip');

const MODES = [
  { name: 'No mirror', lines: '' },
  { name: 'Top-bottom mirror', lines: 'y' },
  { name: 'Left-right mirror', lines: 'x' },
  { name: 'Four-way mirror', lines: 'y x' },
];

test('the mirror dock has four icon buttons and the mirror lines follow the mode', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);

  // Four round buttons with a name for assistive technology and no words on them.
  await expect(dock(page).getByRole('button')).toHaveCount(4);
  for (const { name } of MODES) await expect(mode(page, name)).toBeVisible();
  for (const button of await dock(page).getByRole('button').all())
    await expect(button.locator('svg')).toHaveCount(1);
  expect(
    await dock(page).evaluate((node) =>
      [...node.querySelectorAll('button')].map(
        // The kit paints a button's bubble on a canvas behind what is in it.
        (b) => b.querySelector(':scope > :not(.kit-canvas)')?.tagName,
      ),
    ),
  ).toEqual(['svg', 'svg', 'svg', 'svg']);

  // The dock sits over the canvas, at its bottom, away from the zoom pill.
  const canvas = (await page.locator('.editor-canvas').boundingBox())!,
    box = (await dock(page).boundingBox())!,
    zoom = (await page.getByRole('group', { name: 'Zoom' }).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(canvas.x);
  expect(box.x + box.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  expect(box.y + box.height).toBeLessThanOrEqual(canvas.y + canvas.height);
  expect(box.y).toBeGreaterThan(zoom.y + zoom.height);
  expect(box.height).toBeGreaterThanOrEqual(44);

  // Today's top-bottom mode is the first; each button chooses its mode, one at a time.
  await expect(mode(page, 'Top-bottom mirror')).toHaveAttribute('aria-pressed', 'true');
  for (const { name, lines: axes } of [...MODES, MODES[1]]) {
    await mode(page, name).click();
    await expect(mode(page, name)).toHaveAttribute('aria-pressed', 'true');
    await expect(dock(page).locator('[aria-pressed="true"]')).toHaveCount(1);
    expect(await lines(page)).toBe(axes);
  }
  expect(errors).toEqual([]);
});

test('the name of a mode shows on hover and on keyboard focus, and Escape hides it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  await expect(tip(page, 'Left-right mirror')).toBeHidden();

  // Hover shows it, leaving hides it.
  await mode(page, 'Left-right mirror').hover();
  await expect(tip(page, 'Left-right mirror')).toBeVisible();
  await expect(tip(page, 'Left-right mirror')).toHaveText('Left-right mirror');
  await page.mouse.move(5, 5);
  await expect(tip(page, 'Left-right mirror')).toBeHidden();

  // The keyboard shows it too (a focus ring, not a click), and Enter chooses.
  await page.keyboard.press('Shift');
  await mode(page, 'Four-way mirror').focus();
  await expect(tip(page, 'Four-way mirror')).toBeVisible();
  await page.keyboard.press('Enter');
  expect(await lines(page)).toBe('y x');
  // Escape hides the name while the button keeps focus.
  await mode(page, 'Left-right mirror').focus();
  await expect(tip(page, 'Left-right mirror')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip(page, 'Left-right mirror')).toBeHidden();
  await mode(page, 'Top-bottom mirror').click();
  expect(await lines(page)).toBe('y');
  expect(errors).toEqual([]);
});

const centre = async (page: Page, name: string) => {
  const rect = (await mode(page, name).boundingBox())!;
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
};
const held = (page: Page) => page.locator('.editor-mirror [data-held]');

test('a press held for 600 ms shows the name and does not choose the mode', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  const four = await centre(page, 'Four-way mirror');
  await page.mouse.move(four.x, four.y);
  await page.mouse.down();
  await expect(held(page)).toHaveCount(1, { timeout: 3000 });
  await expect(tip(page, 'Four-way mirror')).toBeVisible();
  await page.mouse.up();
  expect(await lines(page)).toBe('y');
  await expect(mode(page, 'Top-bottom mirror')).toHaveAttribute('aria-pressed', 'true');

  // Moving away does not leave the name on the screen, and a short press still chooses.
  await page.mouse.move(5, 5);
  await expect(held(page)).toHaveCount(0, { timeout: 4000 });
  await expect(tip(page, 'Four-way mirror')).toBeHidden();
  await mode(page, 'Four-way mirror').click();
  expect(await lines(page)).toBe('y x');
  expect(errors).toEqual([]);
});

test('a press held and let go off the button neither chooses nor blocks the keyboard', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  const four = await centre(page, 'Four-way mirror');
  await page.mouse.move(four.x, four.y);
  await page.mouse.down();
  await expect(held(page)).toHaveCount(1, { timeout: 3000 });
  await page.mouse.move(5, 5);
  await page.mouse.up();
  expect(await lines(page)).toBe('y');

  // The next Enter on a button chooses at once, even inside the time the name stays.
  await page.keyboard.press('Shift');
  await mode(page, 'Left-right mirror').focus();
  await page.keyboard.press('Enter');
  expect(await lines(page)).toBe('x');
  await expect(held(page)).toHaveCount(0, { timeout: 4000 });
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a tap chooses the mode and leaves no name on the screen', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openNewEditor(page);
    const target = (await mode(page, 'Left-right mirror').boundingBox())!;
    expect(target.width).toBeGreaterThanOrEqual(44);
    await mode(page, 'Left-right mirror').tap();
    expect(await lines(page)).toBe('x');
    await expect(mode(page, 'Left-right mirror')).toHaveAttribute('aria-pressed', 'true');
    await expect(tip(page, 'Left-right mirror')).toBeHidden();
    expect(errors).toEqual([]);
  });
});
