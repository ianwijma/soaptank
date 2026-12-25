import { waitForMainMenu } from './helpers/main-menu';
import { passStartScreen } from './helpers/start-screen';
import { openMyTanks } from './helpers/journey/editor';
import { expect, test } from './helpers/frame-paced-test';

test('right-click opens no browser menu, game text cannot be selected, inputs still can', async ({
  page,
}) => {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
  // Window listeners run after the document's, so this sees the final state of the event.
  await page.evaluate(() => {
    const w = window as unknown as { menuPrevented: boolean[] };
    w.menuPrevented = [];
    window.addEventListener('contextmenu', (e) => w.menuPrevented.push(e.defaultPrevented));
  });
  await page.getByRole('button', { name: 'Back to main menu' }).click({ button: 'right' });
  expect(
    await page.evaluate(() => (window as unknown as { menuPrevented: boolean[] }).menuPrevented),
  ).not.toContain(false);
  // Still on the library after the right-click: it must not have pressed the button.
  const title = page.getByRole('heading', { name: 'MY TANKS' });
  await expect(title).toBeVisible();
  const box = (await title.boundingBox())!;
  await page.mouse.move(box.x - 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 100, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('');
  await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  const field = page.getByRole('textbox', { name: 'Tank code' });
  await field.fill('sample tank code');
  await field.selectText();
  expect(
    await field.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
  ).toBe('sample tank code');
});
