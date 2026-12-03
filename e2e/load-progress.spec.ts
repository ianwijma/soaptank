import { expect, test } from './helpers/frame-paced-test';
import { waitForMainMenu } from './helpers/main-menu';

/** The start screen's bar moves while the artwork is drawn and is gone before the menu shows. */
test('the loading bar advances through several painted values before the menu appears', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __bar: number[]; __barGone: boolean };
    w.__bar = [];
    w.__barGone = false;
    const tick = () => {
      const bar = document.querySelector<HTMLProgressElement>(
        'progress[aria-label="Loading progress"]',
      );
      if (bar && bar.value !== w.__bar.at(-1)) w.__bar.push(bar.value);
      else if (!bar && w.__bar.length) w.__barGone = true;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await waitForMainMenu(page);
  const { bar, gone } = await page.evaluate(() => {
    const w = window as unknown as { __bar: number[]; __barGone: boolean };
    return { bar: w.__bar, gone: w.__barGone };
  });
  // The drawing measured 5 to 9 painted values in a production build; 3 leaves margin.
  expect(bar[0]).toBe(0);
  expect(bar.length).toBeGreaterThanOrEqual(3);
  for (const [i, value] of bar.entries()) {
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
    if (i) expect(value).toBeGreaterThan(bar[i - 1]);
  }
  expect(gone).toBe(true);
});
