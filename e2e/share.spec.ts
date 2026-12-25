import { builtInTanks } from './helpers/built-in-tanks';
import { passStartScreen } from './helpers/start-screen';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';

// The Share button (docs/v2-plan.md, "Share button"). The tanks here are not published, so every
// share is the tank's code: in the library and the arena. (A published tank gives its workshop
// link: `e2e/share-link.spec.ts`. The editor's own Share, with its empty-tank message and its
// focus, is `e2e/editor-code-share.spec.ts`.)
test.describe.configure({ mode: 'parallel' });

const starter: TankDesign = builtInTanks.avatar_defaults[0];
const tank: TankDesign = { ...starter, id: 'L10000001', name: 'Shared one', avatar: false };
delete tank.sourceCode;

type Shared = { title?: string; text?: string }[];
/** What the page does when asked to open its share window; `refuse` names the error it throws. */
async function stubShareWindow(page: Page, refuse?: string) {
  await page.addInitScript((name) => {
    const shared: Shared = [];
    Object.assign(window, { shared });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: Shared[number]) => {
        shared.push(data);
        if (name) throw new DOMException('refused', name);
      },
    });
  }, refuse);
}
const shared = (page: Page) =>
  page.evaluate(() => (window as unknown as { shared: Shared }).shared);

async function openMenu(page: Page) {
  await page.addInitScript((saved) => {
    localStorage.setItem(
      'soaptank.profile.v1',
      JSON.stringify({
        version: 1,
        creatorHelpSeen: true,
        tanks: [saved],
        achievements: [],
        progression: [],
        nextTankId: 10000100,
        settings: {},
      }),
    );
  }, tank);
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}
async function openLibrary(page: Page) {
  await openMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
}

const panel = (page: Page) => page.getByRole('dialog', { name: 'Share tank', exact: true });
const codeBox = (page: Page) => panel(page).getByRole('textbox', { name: 'Tank code' });
const copy = (page: Page) => panel(page).getByRole('button', { name: 'COPY CODE' });
const shareWindow = (page: Page) => panel(page).getByRole('button', { name: 'SHARE…' });

/** The panel explains the code, holds it and copies it. */
async function copiesCode(page: Page) {
  await expect(panel(page)).toContainText('not published');
  await expect(panel(page)).toContainText('anyone who enters the code gets a copy of the tank');
  await expect(codeBox(page)).toHaveValue(/^ST2\.[A-Za-z0-9_-]+$/);
  const code = await codeBox(page).inputValue();
  await copy(page).click();
  await expect(panel(page).getByRole('status')).toHaveText('Tank code copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  return code;
}

test.describe('desktop', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test('a library tank offers its code to copy, not the share window', async ({ page }) => {
    const errors = watchForPageErrors(page);
    // Desktop browsers may have a share window too; the panel is what a desktop gets.
    await stubShareWindow(page);
    await openLibrary(page);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const code = await copiesCode(page);
    await expect(shareWindow(page)).toHaveCount(0);
    await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
    await expect(panel(page)).toHaveCount(0);
    // The code is the tank: with the original deleted, entering it brings the tank back.
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.locator('.saved-tanks .wk-card-title')).toHaveCount(0);
    await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
    const entry = page.getByRole('dialog', { name: 'Enter tank code' });
    await entry.getByRole('textbox', { name: 'Tank code' }).fill(code);
    await entry.getByRole('button', { name: 'COPY TO LIBRARY' }).click();
    // A code holds the build and nothing beside it: the copy has a placeholder name.
    await expect(page.locator('.saved-tanks .wk-card-title')).toHaveText(['Imported tank']);
    expect(await shared(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  // Replaces the old creator's save-dialog checks of the code box (step 9, row E22): the box
  // selects its whole text when it takes the focus, and a refused clipboard says what to do.
  test('the code box selects itself, and a refused clipboard says to copy by hand', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException('no', 'NotAllowedError')) },
      }),
    );
    await openLibrary(page);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(codeBox(page)).toHaveValue(/^ST2\./);
    await codeBox(page).focus();
    expect(
      await codeBox(page).evaluate((box: HTMLTextAreaElement | HTMLInputElement) => [
        box.selectionStart,
        box.selectionEnd === box.value.length,
      ]),
    ).toEqual([0, true]);
    await copy(page).click();
    await expect(panel(page).getByRole('status')).toHaveText(
      'Select and copy the code from the box.',
    );
    expect(errors).toEqual([]);
  });

  test('the arena shares the driven tank', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openMenu(page);
    await page.getByRole('button', { name: 'Test arena', exact: true }).click();
    const arena = page.getByRole('region', { name: 'Test arena' });
    await arena.getByRole('button', { name: 'Share tank' }).click({ timeout: 30000 });
    await copiesCode(page);
    await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.locator('.game-canvas')).toBeFocused();
    expect(errors).toEqual([]);
  });
});

test.describe('phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test('SHARE opens the share window with the code', async ({ page }) => {
    await stubShareWindow(page);
    await openLibrary(page);
    await page.getByRole('button', { name: 'Share', exact: true }).tap();
    await expect(codeBox(page)).toHaveValue(/./);
    await shareWindow(page).tap();
    expect(await shared(page)).toEqual([
      { title: 'Shared one', text: await codeBox(page).inputValue() },
    ]);
    await expect(panel(page).getByRole('status')).toHaveText('');
  });

  for (const [refusal, message] of [
    ['AbortError', ''],
    ['NotAllowedError', 'The share window did not open. Copy the code instead.'],
  ])
    test(`a share window ending in ${refusal} leaves the code to copy`, async ({ page }) => {
      await stubShareWindow(page, refusal);
      await openLibrary(page);
      await page.getByRole('button', { name: 'Share', exact: true }).tap();
      await shareWindow(page).tap();
      await expect.poll(async () => (await shared(page)).length).toBe(1);
      await expect(panel(page).getByRole('status')).toHaveText(message);
      await expect(copy(page)).toBeEnabled();
    });

  test('without a share window the panel only copies', async ({ page }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }),
    );
    await openLibrary(page);
    await page.getByRole('button', { name: 'Share', exact: true }).tap();
    await expect(copy(page)).toBeEnabled();
    await expect(shareWindow(page)).toHaveCount(0);
  });
});
