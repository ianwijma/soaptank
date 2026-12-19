import { expect, test } from '@playwright/test';
import { openGame } from './helpers/journey/app';
import { startNewGame } from './helpers/journey/play';
import { waitForMainMenu } from './helpers/main-menu';

// The preview developer tools (docs/preview-dev-tools-spec.md, section 2) exist only in preview
// builds and `next dev`. The e2e build is neither, so a run shows no Developer or FPS button.
test.describe.configure({ mode: 'parallel' });

test('a normal build shows no developer tools in a run', async ({ page }) => {
  await openGame(page);
  await waitForMainMenu(page);
  await startNewGame(page);
  await expect(page.getByRole('button', { name: 'Pause game' })).toBeVisible();
  await expect(page.getByTestId('soaptank-dev-tools')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Developer', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^FPS \d+$/ })).toHaveCount(0);
});
