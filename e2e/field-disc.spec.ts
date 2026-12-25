import { expect, test } from '@playwright/test';

// Old look only: goes with step 14, the drop look's field disc (field-disc.ts).
test('the field disc worked out per pixel matches its picture', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('http://127.0.0.1:3102');
  await page.getByLabel('Fixture').selectOption('field-disc');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const results = JSON.parse((await status.getAttribute('data-field-disc'))!);
  expect(results).toHaveLength(5);
  // Colour levels of 255. Inside, gradient and rim differ by rounding only. On the one-pixel soft
  // edge the shader's coverage and the 2D canvas's own antialiasing differ a little more.
  for (const item of results) {
    expect(item.inside, JSON.stringify(item)).toBeLessThanOrEqual(2);
    expect(item.edge, JSON.stringify(item)).toBeLessThanOrEqual(32);
    expect(item.mean, JSON.stringify(item)).toBeLessThan(0.6);
    // With `inside` above: the soft band is no wider than the pixels the radius runs through.
    expect(item.outside, JSON.stringify(item)).toBeLessThanOrEqual(1);
    // A render texture changes nothing but rounding, on the edge too.
    expect(item.throughFilter, JSON.stringify(item)).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});
