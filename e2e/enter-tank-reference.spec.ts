import { expect, test, type Page } from '@playwright/test';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Enter tank code" takes a workshop link too (docs/v2-plan.md, section 4, "Both kinds of code";
// step 9, row D4): a pasted link or reference opens that tank's workshop page from the library,
// the arena and the editor. Nothing is subscribed to or added to the library by it. The workshop's
// API is a stand-in (`helpers/workshop-fake.ts`).
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(12);
const tank = CARDS.find((card) => card.version > 1)!;

const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
const saved = (page: Page): Promise<{ tanks: unknown[]; subscriptions: unknown[] }> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));

async function openMenu(page: Page) {
  await fakeWorkshop(page, CARDS);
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
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}

/** Each place the window opens from: how to get there and how to open it. */
const entries: Record<string, (page: Page) => Promise<void>> = {
  library: async (page) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'My tanks', exact: true }).click();
    await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  },
  arena: async (page) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'Test arena', exact: true }).click();
    const arena = page.getByRole('region', { name: 'Test arena' });
    await arena.getByRole('button', { name: 'Enter tank code' }).click({ timeout: 30000 });
  },
  editor: async (page) => {
    await fakeWorkshop(page, CARDS);
    await page.goto('/editor');
    await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.locator('.editor-screen')).toBeVisible();
    await page.getByRole('button', { name: 'Enter tank code', exact: true }).click();
  },
};

for (const [place, open] of Object.entries(entries))
  test(`the ${place} opens a pasted workshop link on the tank's page and adds nothing`, async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await open(page);
    const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true }),
      field = window.getByRole('textbox', { name: 'Tank code' });
    await expect(window).toBeVisible();

    // The text is read as it is pasted: no code, no error, and a button for the page. The tank's
    // own buttons are not offered, because there is no code to copy or try.
    await field.fill(`https://soaptank.net/workshop/tank/${tank.id}/version/1 `);
    await expect(window.getByRole('alert')).toHaveCount(0);
    await expect(window.locator('.code-tank')).toHaveCount(0);
    await expect(window.getByText('This is a link to a tank in the workshop.')).toBeVisible();
    for (const name of ['COPY TO LIBRARY', 'LOAD IN EDITOR', 'OPEN IN EDITOR', 'TRY IT'])
      await expect(window.getByRole('button', { name })).toHaveCount(0);
    expect(await saved(page)).toMatchObject({ tanks: [], subscriptions: [] });

    // Opening goes to that version's page; the window is gone and nothing was added.
    await window.getByRole('button', { name: 'OPEN IN WORKSHOP' }).click();
    await expect(window).toHaveCount(0);
    await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole('heading', { name: tank.name })).toBeVisible();
    expect(path(page)).toBe(`/workshop/tank/${tank.id}/version/1`);
    expect(await saved(page)).toMatchObject({ tanks: [], subscriptions: [] });
    // Back leads to where the window was opened: My tanks, else the menu.
    const back = page.getByTestId('workshop-screen').locator('.wk-top > button').first();
    await expect(back).toHaveText(place === 'library' ? 'My tanks' : 'Menu');
    expect(errors).toEqual([]);
  });

test('an address of the editor or the arena pasted into the window names the tank the same way', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await entries.library(page);
  const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
  await window
    .getByRole('textbox', { name: 'Tank code' })
    .fill(`https://soaptank.net/arena?tank=${tank.id}`);
  await window.getByRole('button', { name: 'OPEN IN WORKSHOP' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await expect(page.getByRole('heading', { name: tank.name })).toBeVisible();
  expect(path(page)).toBe(`/workshop/tank/${tank.id}`);
  // Back leads to My tanks, where the window was opened.
  await page.getByTestId('workshop-screen').getByRole('button', { name: 'My tanks' }).click();
  await expect(page.getByTestId('library-screen')).toBeVisible();
  expect(errors).toEqual([]);
});
