import { expect, test } from '@playwright/test';

// Decision 307: an infected tank's bubbles turn green and a sticky one's amber.
test('an infected and a sticky tank differ from the healthy one, and recover', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('status-colours');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const waters = JSON.parse((await status.getAttribute('data-status-colours'))!);
  for (const water of ['light', 'dark'])
    // The player's tank, then the enemy's.
    for (const side of [0, 1]) {
      const { infected, sticky, recovered } = waters[water];
      const where = `${water} water, tank ${side}`;
      // The bubbles are a good part of the box; the colour lies on their outer parts.
      expect(infected[side].share, where).toBeGreaterThan(0.1);
      expect(sticky[side].share, where).toBeGreaterThan(0.1);
      // By their hue: most of what changed is green, or a good part amber and much less of it
      // green (thin amber over blue water is partly olive).
      expect(infected[side].green, where).toBeGreaterThan(0.5);
      expect(infected[side].amber, where).toBeLessThan(0.2);
      expect(sticky[side].amber, where).toBeGreaterThan(0.35);
      expect(sticky[side].green, where).toBeLessThan(0.35);
      // Gone again: the water behind may move a pixel or two, far less than any bubble.
      expect(recovered[side].share, where).toBeLessThan(0.005);
    }
  expect(errors).toEqual([]);
});
