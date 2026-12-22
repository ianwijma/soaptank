import { expect, test } from '../helpers/frame-paced-test';
import { waitForMainMenu } from '../helpers/main-menu';

interface BarLog {
  /** Every value the bar took in the DOM. */
  updated: number[];
  /** The values an animation frame saw. */
  painted: number[];
  /** Whether the bar was still there when the menu appeared; null until it does. */
  barAtMenu: boolean | null;
}

type LoggingWindow = Window & { __bar: BarLog };

/** The start screen's bar moves while the files and the artwork load and is gone before the menu shows. */
test('the loading bar advances during the load and is gone before the menu appears', async ({
  page,
}) => {
  test.setTimeout(150000);
  await page.addInitScript(() => {
    const log: BarLog = { updated: [], painted: [], barAtMenu: null };
    (window as unknown as LoggingWindow).__bar = log;
    const bar = () =>
      document.querySelector<HTMLProgressElement>('progress[aria-label="Loading progress"]');
    const record = (values: number[]) => {
      const value = bar()?.value;
      if (value !== undefined && value !== values.at(-1)) values.push(value);
    };
    // Sees every DOM update, however few of them the machine manages to paint.
    new MutationObserver(() => {
      record(log.updated);
      if (log.barAtMenu === null && document.querySelector('.main-menu')) log.barAtMenu = !!bar();
    }).observe(document, { subtree: true, childList: true, attributes: true });
    const tick = () => {
      record(log.painted);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // The load yields once per slice of work, so a fast machine updates the bar less often.
  // Slowing the CPU keeps the load many slices long.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // Loading starts when the game opens (decision 277): the bar runs before Play, which shows when
  // the files and the artwork are all in.
  await page.goto('/');
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeEnabled({ timeout: 90000 });
  await play.click();
  await waitForMainMenu(page);
  const { updated, painted, barAtMenu } = await page.evaluate(
    () => (window as unknown as LoggingWindow).__bar,
  );

  // The bar moved in many steps (about 20 here); it did not sit still and then vanish.
  expect(updated.length).toBeGreaterThanOrEqual(10);
  // How many of those get painted depends on the machine; 0 and a later one always should.
  expect(painted.length).toBeGreaterThanOrEqual(2);
  for (const values of [updated, painted]) {
    expect(values[0]).toBe(0);
    for (const [i, value] of values.entries()) {
      expect(value).toBeLessThanOrEqual(1);
      if (i) expect(value).toBeGreaterThan(values[i - 1]);
    }
  }
  expect(barAtMenu).toBe(false);
});
