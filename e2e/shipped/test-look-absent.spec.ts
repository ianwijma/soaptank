import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TEST_LOOK_MARKER } from '../../tools/test-look';

// Players cannot reach the test build's start (decision 288): its code is not in the build they
// get. `e2e/test-look.spec.ts` is the control, it finds the same marker in the test build.
test('the shipped build does not hold the test look', async ({ page }) => {
  let scripts = 0;
  const holding: string[] = [];
  for (const folder of ['static', 'server', 'standalone/.next', 'standalone/src']) {
    const root = join('.next', folder);
    let entries;
    try {
      entries = readdirSync(root, { recursive: true, withFileTypes: true });
    } catch {
      // `standalone/src` holds only what the server reads itself.
      expect(folder).toBe('standalone/src');
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const file = join(entry.parentPath, entry.name);
      if (file.endsWith('.js')) scripts++;
      if (readFileSync(file).includes(TEST_LOOK_MARKER)) holding.push(file);
    }
  }
  expect(scripts).toBeGreaterThan(20);
  expect(holding).toEqual([]);

  // And the server under test is that build, not a test build left running on this port.
  await page.goto('/');
  await expect(page.locator('.loading-icon')).toBeVisible();
  expect(await page.evaluate(() => '__soaptankTestLook' in window)).toBe(false);
});
