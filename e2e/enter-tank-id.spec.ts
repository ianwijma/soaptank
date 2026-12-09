import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Enter tank code" also takes a bare workshop tank id (decision 191, maintainer, 2026-12-09): a
// pasted id opens that tank's workshop page exactly as a pasted link does (`enter-tank-reference
// .spec.ts`), in every place the window is offered. An id that names no tank gives the message a
// link to it gives; text that is neither a code, a link nor an id keeps "Paste a complete tank
// code."; a full tank code is never taken for an id. The workshop's API is a stand-in.
test.describe.configure({ mode: 'parallel' });

// A bare id has the form the server issues: 22 characters, the last one A, Q, g or w
// (`isIssuedId`). The stand-in's own ids are shorter, so one card is given one of that form.
const ISSUED = 'abcdefghijklmnopqrstuQ';
const CARDS = fakeCards(12).map((card, i) => (i === 3 ? { ...card, id: ISSUED } : card));
const tank = CARDS[3];
const pasted: TankDesign & { sourceCode: string } = builtInTanks.avatar_defaults.find(
  (t: TankDesign) => t.id === 'A10000057',
);

const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
const saved = (page: Page): Promise<{ tanks: unknown[]; subscriptions: unknown[] }> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
const window = (page: Page) => page.getByRole('dialog', { name: 'Enter tank code', exact: true });
const field = (page: Page) => window(page).getByRole('textbox', { name: 'Tank code' });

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
  workshop: async (page) => {
    await fakeWorkshop(page, CARDS);
    await page.goto('/workshop');
    await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
    await page
      .getByTestId('workshop-screen')
      .getByRole('button', { name: 'Enter tank code', exact: true })
      .click();
  },
};

for (const [place, open] of Object.entries(entries))
  test(`the ${place} opens a pasted bare tank id on the tank's page and adds nothing`, async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await open(page);
    await expect(window(page)).toBeVisible();

    // Read as it is pasted (blanks around it are cleaned up): no code, no error, a button for the
    // page, and none of the tank's own buttons.
    await field(page).fill(`  ${tank.id}\n`);
    await expect(window(page).getByRole('alert')).toHaveCount(0);
    await expect(window(page).locator('.code-tank')).toHaveCount(0);
    await expect(
      window(page).getByText('This looks like the id of a tank in the workshop.'),
    ).toBeVisible();
    for (const name of ['COPY TO LIBRARY', 'LOAD IN EDITOR', 'OPEN IN EDITOR', 'TRY IT'])
      await expect(window(page).getByRole('button', { name })).toHaveCount(0);

    // Opening goes to that tank's page, exactly as the link does, and nothing is added.
    await window(page).getByRole('button', { name: 'OPEN IN WORKSHOP' }).click();
    await expect(window(page)).toHaveCount(0);
    await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
    await expect(page.getByTestId('workshop-screen')).toHaveAttribute('data-place', 'tank');
    await expect(page.getByRole('heading', { name: tank.name })).toBeVisible();
    expect(path(page)).toBe(`/workshop/tank/${tank.id}`);
    expect(await saved(page)).toMatchObject({ tanks: [], subscriptions: [] });
    expect(errors).toEqual([]);
  });

test('an id that names no tank gives the message a link to it gives', async ({ page }) => {
  const errors = watchForPageErrors(page);
  const missing = 'NoSuchTank_0123456789Q';
  const shown = async (text: string) => {
    await entries.library(page);
    await field(page).fill(text);
    await window(page).getByRole('button', { name: 'OPEN IN WORKSHOP' }).click();
    const gone = page.getByTestId('workshop-gone');
    await expect(gone).toBeVisible({ timeout: 60000 });
    expect(path(page)).toBe(`/workshop/tank/${missing}`);
    return gone.innerText();
  };
  const byLink = await shown(`https://soaptank.net/workshop/tank/${missing}`);
  expect(byLink).toContain('This tank was removed');
  // The same screen again, from the start, with the bare id.
  await page.goto('/');
  const byId = await shown(missing);
  expect(byId).toBe(byLink);
  expect(errors).toEqual([]);
});

test('text that is no code, no link and no id keeps "Paste a complete tank code."; a full code is a code', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await entries.library(page);
  const alert = window(page).getByRole('alert');
  // Blanks inside, a character outside the id shape, and too long for an id: not ids.
  // (And a piece of a code, or an id of another length: `ST3`, a short word, 21 characters.)
  for (const text of [
    'not a code',
    'abc!',
    'abc.def',
    'a'.repeat(65),
    'ST3',
    'abc123',
    'a'.repeat(21),
  ]) {
    await field(page).fill(text);
    await expect(alert).toHaveText('Paste a complete tank code.');
    await expect(window(page).getByRole('button', { name: 'OPEN IN WORKSHOP' })).toHaveCount(0);
  }
  // A full tank code shows its tank; it is never offered as the id of a workshop tank.
  await field(page).fill(pasted.sourceCode);
  await expect(window(page).locator('.code-tank')).toContainText(pasted.name);
  await expect(alert).toHaveCount(0);
  await expect(window(page).getByRole('button', { name: 'OPEN IN WORKSHOP' })).toHaveCount(0);
  await expect(window(page).getByRole('button', { name: 'COPY TO LIBRARY' })).toBeEnabled();
  expect(errors).toEqual([]);
});
