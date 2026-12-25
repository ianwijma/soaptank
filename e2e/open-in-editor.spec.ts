import { builtInTanks } from './helpers/built-in-tanks';
import { passStartScreen } from './helpers/start-screen';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';

// "Open in editor" in the "Enter tank code" window of My tanks and the arena (docs/v2-plan.md,
// section 4, "Enter tank code"; step 9, row D4): the pasted tank opens in the editor as an unsaved
// copy. It is not added to the library until it is saved there. (The editor's own window loads the
// tank as its work instead: `e2e/editor-code-share.spec.ts`.)
test.describe.configure({ mode: 'parallel' });

const pasted: TankDesign & { sourceCode: string } = builtInTanks.avatar_defaults.find(
  (tank: TankDesign) => tank.id === 'A10000057',
);

async function openMenu(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'soaptank.profile.v1',
      JSON.stringify({
        version: 1,
        creatorHelpSeen: true,
        tanks: [],
        achievements: [],
        progression: [],
        nextTankId: 10000100,
        settings: {},
      }),
    );
  });
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}
const saved = (page: Page): Promise<TankDesign[]> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks);

/** Each place the window opens from: how to get there and how to open it, and where Back leads. */
const entries: Record<
  string,
  { open: (page: Page) => Promise<void>; back: string; arrives: (page: Page) => Promise<void> }
> = {
  library: {
    open: async (page) => {
      await openMenu(page);
      await page.getByRole('button', { name: 'My tanks', exact: true }).click();
      await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
    },
    back: 'Library',
    arrives: (page) => expect(page.getByTestId('library-screen')).toBeVisible(),
  },
  arena: {
    open: async (page) => {
      await openMenu(page);
      await page.getByRole('button', { name: 'Test arena', exact: true }).click();
      const arena = page.getByRole('region', { name: 'Test arena' });
      await arena.getByRole('button', { name: 'Enter tank code' }).click({ timeout: 30000 });
    },
    back: 'Arena',
    arrives: (page) =>
      expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible({ timeout: 60000 }),
  },
};

for (const [place, { open, back, arrives }] of Object.entries(entries))
  test(`the ${place} opens a pasted tank in the editor as an unsaved copy`, async ({ page }) => {
    const errors = watchForPageErrors(page);
    await open(page);
    const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true }),
      field = window.getByRole('textbox', { name: 'Tank code' }),
      edit = window.getByRole('button', { name: 'OPEN IN EDITOR' });
    await expect(window).toBeVisible();

    // A bad code says why and opens nothing.
    await field.fill('not a code');
    await edit.click();
    await expect(window.getByRole('alert')).toHaveText('Paste a complete tank code.');
    await expect(page.locator('.editor-screen')).toHaveCount(0);

    // A good code opens the tank in the editor; the window is gone and the library is untouched.
    await field.fill(pasted.sourceCode);
    await expect(window.locator('.code-tank')).toContainText(pasted.name);
    // Every button stays inside the window (four do not fit in one row, so they wrap).
    const frame = (await window.boundingBox())!;
    for (const name of ['Back', 'TRY IT', 'COPY TO LIBRARY', 'OPEN IN EDITOR']) {
      const box = (await window.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(frame.x);
      expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
    }
    await edit.click();
    await expect(window).toHaveCount(0);
    const editor = page.locator('.editor-screen');
    await expect(editor).toBeVisible({ timeout: 60000 });
    await expect(editor).toContainText(pasted.name);
    expect(await saved(page)).toEqual([]);

    // Back leaves it as it was: nothing was saved, and the place it was opened from comes back.
    await editor.getByRole('button', { name: back, exact: true }).first().click();
    await arrives(page);
    expect(await saved(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

for (const [place, { open, arrives }] of Object.entries(entries))
  test(`the browser's Back leaves an editor opened from the ${place} for the ${place}`, async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await open(page);
    const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
    await window.getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
    await window.getByRole('button', { name: 'OPEN IN EDITOR' }).click();
    await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });

    // The history entry under the editor is the place it was opened from: one Back goes there, and
    // does not push the editor again.
    await page.goBack();
    await arrives(page);
    await expect(page.locator('.editor-screen')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

test('on a phone the four buttons of the window stay inside it', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await page.setViewportSize({ width: 390, height: 760 });
  await entries.library.open(page);
  const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
  await expect(window.locator('.code-tank')).toBeVisible();
  const view = page.viewportSize()!;
  for (const name of ['Back', 'TRY IT', 'COPY TO LIBRARY', 'OPEN IN EDITOR']) {
    const button = window.getByRole('button', { name, exact: true });
    // Scrolled to if the window scrolls, then inside the screen and inside the window.
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    const frame = (await window.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width);
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
  }
  expect(errors).toEqual([]);
});
