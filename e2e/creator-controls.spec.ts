import { test, expect } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { readCreatorDesign, readDisplayedCreatorDesign, dropPreview } from './helpers/creator';
test(`creator shows its controls, merges centered twins and commits one undo per slider gesture`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  const creator = page.locator('.creator'),
    canvas = page.locator('.creator-workspace canvas');
  await expect(page.getByRole('button', { name: 'Align to Center', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  const stats = page.getByRole('complementary', { name: 'Tank statistics' });
  await expect(stats.locator('[data-creator-field="Speed_txt"] > .sr-only')).toHaveText('');
  await expect(stats.locator('[data-creator-field="primary_txt"] > .sr-only')).toHaveText('N/A');
  await expect(stats.locator('[data-creator-field="PrimarySecondary_txt"] > .sr-only')).toHaveText(
    'Primary Weapons:\n\n\nBehavior Weapons:',
  );
  await page.getByRole('button', { name: 'Actual size', exact: true }).click();
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(350);
  await dropPreview(page, -20, -25);
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + (155 * box.width) / 350, box.y + (150 * box.height) / 350);
  await expect(page.getByRole('status')).toContainText('Selected parts (2)');
  await expect(page.getByLabel('Part scale')).toBeVisible();
  await expect(page.getByLabel('Part rotation')).toBeVisible();
  const snapshot = () => readCreatorDesign(page);
  const before = await snapshot();
  const slider = page.locator('[data-creator-slider="Resize_mc"]'),
    r = await slider.evaluate((node) => {
      const r = node.getBoundingClientRect();
      return { x: r.x, y: r.y };
    });
  const factor = box.width / 350;
  // Scale1 maps to -19 on the -57..57 track; track clicks outside the handle do nothing.
  await page.mouse.click(r.x + 40 * factor, r.y + 2.25 * factor);
  expect((await snapshot()).parts.map((p) => p.scale)).toEqual(before.parts.map((p) => p.scale));
  await page.mouse.move(r.x - 19 * factor, r.y + 2.25 * factor);
  // Hover grows the handle's transparent hit circle from radius9 to11.9.
  await page.mouse.move(r.x - 29.5 * factor, r.y + 2.25 * factor);
  await page.mouse.down();
  await page.mouse.move(r.x + 30 * factor, r.y + 2.25 * factor, { steps: 8 });
  await page.mouse.up();
  const resized = await snapshot();
  expect(resized.parts.every((p) => p.scale > 1.6)).toBe(true);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await snapshot()).parts.map((p) => p.scale)).toEqual(before.parts.map((p) => p.scale));
  await page.mouse.click(box.x + (155 * box.width) / 350, box.y + (150 * box.height) / 350);
  await page.mouse.click(r.x - 19 * factor, r.y + 2.25 * factor);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await snapshot()).parts).toHaveLength(2); // The accepted no-op release is recorded.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await snapshot()).parts).toHaveLength(0);
  await dropPreview(page, -20, -25);
  await page.mouse.click(box.x + (155 * box.width) / 350, box.y + (150 * box.height) / 350);
  const right = page.getByRole('button', { name: 'Move selection right', exact: true });
  await right.press('Enter');
  expect((await snapshot()).parts.every((p) => p.x === -19)).toBe(true);
  const rb = (await right.boundingBox())!;
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.down();
  // Observe a completed creator-frame nudge without moving the held pointer.
  await expect.poll(async () => (await snapshot()).parts.every((p) => p.x > -19)).toBe(true);
  await page.mouse.up();
  expect((await snapshot()).parts.every((p) => p.x > -18)).toBe(true);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await snapshot()).parts.every((p) => p.x === -19)).toBe(true);
  await page.mouse.click(box.x + (156 * box.width) / 350, box.y + (150 * box.height) / 350);
  await page.getByRole('button', { name: 'Align to Center', exact: true }).click();
  const centered = await snapshot();
  expect(centered.parts).toHaveLength(1);
  expect(centered.parts[0]).toMatchObject({ x: -19, y: 0, twin: '' });
  await creator.screenshot();
  await page.getByRole('button', { name: 'Place Huge Base Bubble', exact: true }).click();
  await dropPreview(page, 0, 0);
  await page.mouse.click(box.x + (175 * box.width) / 350, box.y + (175 * box.height) / 350);
  const readClass = async () =>
    Number(
      (await creator.locator('.creator-meters > div').first().innerText()).match(
        /Class\s+(\d+)/,
      )![1],
    );
  const beforeClass = await readClass();
  const beforeBudget = await creator.locator('.creator-meters > div').nth(2).innerText();
  const beforeResize = await snapshot();
  await page.mouse.move(r.x - 19 * factor, r.y + 2.25 * factor);
  await page.mouse.down();
  await page.mouse.move(r.x + 57 * factor, r.y + 2.25 * factor, { steps: 8 });
  expect((await readDisplayedCreatorDesign(page)).parts.some((part) => part.scale === 2)).toBe(
    true,
  );
  expect((await snapshot()).parts).toEqual(beforeResize.parts);
  expect(await readClass()).toBe(beforeClass); // Dragging changes the art; the class updates on release.
  expect(await creator.locator('.creator-meters > div').nth(2).innerText()).toBe(beforeBudget);
  await page.mouse.up();
  await expect.poll(readClass).toBeGreaterThan(beforeClass);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await snapshot()).parts).toEqual(beforeResize.parts);
  expect(await readClass()).toBe(beforeClass);
  expect(errors).toEqual([]);
});

test(`a held nudge ends on the release of its own pointer, not of another one`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  const canvas = page.locator('.creator-workspace canvas');
  await page.getByRole('button', { name: 'Actual size', exact: true }).click();
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(350);
  await dropPreview(page, -20, -25);
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + (155 * box.width) / 350, box.y + (150 * box.height) / 350);
  await expect(page.getByRole('status')).toContainText('Selected parts (2)');
  const saved = async () => (await readCreatorDesign(page)).parts[0].x,
    shown = async () => (await readDisplayedCreatorDesign(page)).parts[0].x;
  const start = await saved();
  const button = (await page
    .getByRole('button', { name: 'Move selection right', exact: true })
    .boundingBox())!;
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down(); // the mouse is pointer 1
  await expect.poll(shown).toBeGreaterThan(start);
  // Another pointer (a second finger) is lifted elsewhere: the hold goes on.
  const lifted = async (pointerId: number, type: string) =>
    page.evaluate(
      ([id, kind]) =>
        window.dispatchEvent(new PointerEvent(kind as string, { pointerId: id as number })),
      [pointerId, type],
    );
  await lifted(7, 'pointerup');
  await lifted(7, 'pointercancel');
  const moved = await shown();
  await expect.poll(shown).toBeGreaterThan(moved);
  // The pointer that started it ends it: the selection stops moving.
  await page.mouse.up();
  const done = await shown();
  await page.waitForTimeout(150);
  expect(await shown()).toBe(done);
  expect(await saved()).toBeGreaterThan(start);
  expect(errors).toEqual([]);
});
