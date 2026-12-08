import { builtInTanks } from './helpers/built-in-tanks';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { encodeFixtureTank } from './helpers/tank-code';

// The new editor's Enter tank code and Share buttons (docs/v2-plan.md, section 8 step 9, row E18):
// the code window loads the pasted tank as the work (one undo step), the share panel gives the
// code of the tank as it is now.
test.describe.configure({ mode: 'parallel' });

const pasted: TankDesign & { sourceCode: string } = builtInTanks.avatar_defaults.find(
  (tank: TankDesign) => tank.id === 'A10000057',
);

/** Load the editor's own address, and press Play on the start screen. */
async function openNewEditor(page: Page) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
}

const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true });
const placed = (page: Page) => page.locator('.editor-count');
const codeButton = (page: Page) =>
  page.getByRole('button', { name: 'Enter tank code', exact: true });
const shareButton = (page: Page) => page.getByRole('button', { name: 'Share', exact: true });
const codeWindow = (page: Page) => page.getByRole('dialog', { name: 'Enter tank code' });
const shareWindow = (page: Page) => page.getByRole('dialog', { name: 'Share tank' });

test('a pasted code is shown, then loaded as one undo step; a bad one changes nothing', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openNewEditor(page);
  await expect(placed(page)).toHaveText('0');
  await expect(undo(page)).toBeDisabled();

  await codeButton(page).click();
  const window = codeWindow(page),
    field = window.getByRole('textbox', { name: 'Tank code' }),
    load = window.getByRole('button', { name: 'LOAD IN EDITOR' });
  await expect(window).toBeVisible();
  // The window sits over the editor, inside the screen, and offers no library copy.
  const box = await window.boundingBox();
  const screen = await page.locator('.editor-screen').boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(screen!.x);
  expect(box!.x + box!.width).toBeLessThanOrEqual(screen!.x + screen!.width);
  await expect(window.getByRole('button', { name: 'COPY TO LIBRARY' })).toHaveCount(0);

  // A bad code says why and nothing is loaded; the window stays open.
  await field.fill('not a code');
  await expect(window.getByRole('alert')).toHaveText('Paste a complete tank code.');
  await load.click();
  await expect(window.getByRole('alert')).toHaveText('Paste a complete tank code.');
  await expect(window).toBeVisible();
  await expect(placed(page)).toHaveText('0');

  // A good code shows the tank before anything is loaded.
  await field.fill(pasted.sourceCode);
  await expect(window.locator('.code-tank')).toContainText(pasted.name);
  await expect(placed(page)).toHaveText('0');

  // Load: the window closes, the tank is the work, and the stats follow it.
  await load.click();
  await expect(window).toHaveCount(0);
  await expect(placed(page)).toHaveText(String(pasted.parts.length));
  await expect(page.getByRole('meter', { name: 'Complexity' })).not.toHaveAttribute(
    'aria-valuenow',
    '0',
  );
  await expect(codeButton(page)).toBeFocused();
  await expect(page.locator('.editor-draft')).toHaveText('Draft saved');

  // One undo returns the empty tank; redo brings the loaded one back.
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect(placed(page)).toHaveText('0');
  await expect(undo(page)).toBeDisabled();
  await redo(page).click();
  await expect(placed(page)).toHaveText(String(pasted.parts.length));
  expect(errors).toEqual([]);
});

test('a code that gives two parts one key is refused in the window', async ({ page }) => {
  const twice: TankDesign = structuredClone(pasted);
  delete twice.sourceCode;
  twice.parts[1].key = twice.parts[0].key;
  await openNewEditor(page);
  await codeButton(page).click();
  const window = codeWindow(page);
  await window.getByRole('textbox', { name: 'Tank code' }).fill(encodeFixtureTank(twice));
  await window.getByRole('button', { name: 'LOAD IN EDITOR' }).click();
  // An old code is converted first; the build's own message says what is wrong.
  await expect(window.getByRole('alert')).toContainText('Two parts have the same key');
  await expect(window).toBeVisible();
  await expect(placed(page)).toHaveText('0');
  await expect(undo(page)).toBeDisabled();
});

test('Close and Escape leave the editor as it was', async ({ page }) => {
  await openNewEditor(page);
  await codeButton(page).click();
  await codeWindow(page).getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
  await codeWindow(page).getByRole('button', { name: 'Back', exact: true }).click();
  await expect(codeWindow(page)).toHaveCount(0);
  await expect(placed(page)).toHaveText('0');
  await codeButton(page).click();
  await page.keyboard.press('Escape');
  await expect(codeWindow(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
});

test('Share says what is missing, then gives the code of the tank as it is', async ({ page }) => {
  const errors = watchForPageErrors(page);
  // Nothing is published, so sharing a code asks no other server (the old creator's save spec
  // watched the same).
  const outside: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol.startsWith('http'))
      outside.push(request.url());
  });
  await openNewEditor(page);

  // A tank with nothing on it cannot be shared; the message goes away with the next press.
  await shareButton(page).click();
  await expect(shareWindow(page)).toHaveCount(0);
  const notice = page.locator('.editor-notice');
  // A new tank has both role boxes ticked (decision 169): it is the player's, so it asks for a
  // weapon first. With "by the player" unticked it is an enemy and asks for a bubble.
  await expect(notice).toHaveText('You must have at least 1 weapon to share an Avatar tank');
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await page.getByTestId('editor-roles').getByRole('checkbox', { name: 'by the player' }).uncheck();
  await shareButton(page).click();
  await expect(notice).toHaveText('You must have at least 1 bubble to share a tank');
  await expect(notice).toHaveAttribute('role', 'alert');
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(notice).toHaveCount(0);

  await codeButton(page).click();
  await codeWindow(page).getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
  await codeWindow(page).getByRole('button', { name: 'LOAD IN EDITOR' }).click();
  await expect(placed(page)).toHaveText(String(pasted.parts.length));

  await shareButton(page).click();
  const window = shareWindow(page),
    field = window.getByRole('textbox', { name: 'Tank code' });
  await expect(window).toBeVisible();
  await expect(window.getByText('This tank is not published, so it has no link.')).toBeVisible();
  await expect.poll(async () => (await field.inputValue()).length).toBeGreaterThan(100);
  const shared = await field.inputValue();

  // The shared code is a code the code window reads back: the same parts.
  await window.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(window).toHaveCount(0);
  await expect(shareButton(page)).toBeFocused();
  await undo(page).click();
  await expect(placed(page)).toHaveText('0');
  await codeButton(page).click();
  await codeWindow(page).getByRole('textbox', { name: 'Tank code' }).fill(shared);
  await expect(codeWindow(page).locator('.code-tank dl')).toContainText(
    `Parts${pasted.parts.length}`,
  );
  await codeWindow(page).getByRole('button', { name: 'LOAD IN EDITOR' }).click();
  await expect(placed(page)).toHaveText(String(pasted.parts.length));
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});
