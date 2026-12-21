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
  // The lazy tools would load after the HUD, so a zero count right away proves nothing: wait for
  // the run to be fully up (the chunk requests settled, a few frames drawn) before asserting it.
  await page.waitForLoadState('networkidle');
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let frames = 0;
        const next = () => (++frames >= 10 ? done() : requestAnimationFrame(next));
        requestAnimationFrame(next);
      }),
  );
  await expect(page.getByTestId('soaptank-dev-tools')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Developer', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^FPS \d+$/ })).toHaveCount(0);
});
