import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { builtInTanks } from './helpers/built-in-tanks';
import { watchForPageErrors } from './helpers/journey/app';
import { leaveEditor, openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

// Remix a built-in (decisions 69 to 77, 85): the button in My tanks opens a picker of the built-in
// tanks; Remix opens an unsaved copy in the editor with a banner; the copy joins My tanks only when
// saved, and its card says "Remix of <name>". Bosses are locked.
const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const enemy = builtInTanks.enemy_tanks[0];

async function openLibrary(page: Page) {
  // The workshop is out of reach: nothing here asks it.
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await page.addInitScript(() => {
    if (!localStorage.getItem('soaptank.profile.v1'))
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 10,
          creatorHelpSeen: true,
          tanks: [],
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
          subscriptions: [],
          published: [],
          libraryChanged: {},
        }),
      );
  });
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
}

const picker = (page: Page) => page.getByTestId('remix-picker');
const group = (page: Page, name: RegExp) =>
  picker(page).getByRole('group', { name: 'Group' }).getByRole('button', { name });

async function openPicker(page: Page) {
  await page.getByTestId('remix-open').click();
  await expect(picker(page)).toBeVisible();
}

test('the picker has the three groups with their counts and a tier row', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openLibrary(page);
  await openPicker(page);
  await expect(picker(page)).toContainText(
    'Pick a tank to open a copy in the editor. It joins My tanks only when you save.',
  );
  await expect(group(page, /^Player/)).toHaveText(/39/);
  await expect(group(page, /^Enemy/)).toHaveText(/49/);
  await expect(group(page, /^Boss/)).toHaveText(/2/);
  // The tier row narrows the group.
  await group(page, /^Enemy/).click();
  const all = await picker(page).getByTestId('workshop-card').count();
  await picker(page).getByRole('button', { name: 'Tier 1', exact: true }).click();
  const tierOne = await picker(page).getByTestId('workshop-card').count();
  expect(tierOne).toBeGreaterThan(0);
  expect(tierOne).toBeLessThan(all);
  for (const chip of await picker(page).getByTestId('card-tier').allTextContents())
    expect(chip).toBe('Tier 1');
  expect(errors).toEqual([]);
});

test('a built-in card is by Soap Tank, marked Built-in, with one Remix button and no Try', async ({
  page,
}) => {
  await openLibrary(page);
  await openPicker(page);
  const card = picker(page).getByTestId('workshop-card').first();
  await expect(card).toContainText('by Soap Tank');
  await expect(card).toContainText('Built-in');
  await expect(card.getByRole('button')).toHaveCount(1);
  await expect(card.getByTestId('remix-button')).toBeEnabled();
  await expect(card.getByRole('button', { name: 'Try' })).toHaveCount(0);
});

test('bosses cannot be remixed yet', async ({ page }) => {
  await openLibrary(page);
  await openPicker(page);
  await group(page, /^Boss/).click();
  const remix = picker(page).getByTestId('remix-button');
  await expect(remix).toHaveCount(2);
  for (const button of await remix.all()) await expect(button).toBeDisabled();
  await expect(picker(page).getByText('Bosses cannot be edited yet.')).toHaveCount(2);
});

test('remixing an enemy opens the editor with a named copy and a banner; Save adds the tank', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openLibrary(page);
  await openPicker(page);
  await group(page, /^Enemy/).click();
  await picker(page)
    .getByTestId('workshop-card')
    .filter({ has: page.getByText(enemy.name, { exact: true }) })
    .first()
    .getByTestId('remix-button')
    .click();
  await expect(picker(page)).toHaveCount(0);
  await expect(page.locator('.editor-screen')).toBeVisible();
  // The name is prefilled, and the banner says what Save does.
  await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toContainText(
    `${enemy.name} Remix`,
  );
  const banner = page.getByTestId('editor-remix-banner');
  await expect(banner).toContainText(`Remix of ${enemy.name}.`);
  await expect(banner).toContainText(
    `Saving adds a new tank to My tanks. The built-in ${enemy.name} stays as it is.`,
  );
  // An enemy stays an enemy.
  await expect(
    page.getByTestId('editor-roles').getByRole('checkbox', { name: 'as an enemy' }),
  ).toBeChecked();
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  await expect(banner).toHaveCount(0);
  await leaveEditor(page);
  // The card of the new tank says where it came from, as plain text for a built-in.
  const card = page.getByTestId('workshop-card').filter({ hasText: `${enemy.name} Remix` });
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId('card-remix')).toHaveText(`Remix of ${enemy.name}`);
  await expect(card.getByTestId('card-remix').getByRole('button')).toHaveCount(0);
  // The built-in itself is as it was.
  await openPicker(page);
  await group(page, /^Enemy/).click();
  await expect(picker(page).getByText(enemy.name, { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('leaving the editor without saving leaves My tanks as it was', async ({ page }) => {
  await openLibrary(page);
  await openPicker(page);
  await picker(page).getByTestId('remix-button').first().click();
  await expect(page.getByTestId('editor-remix-banner')).toBeVisible();
  await leaveEditor(page);
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await expect(page.getByTestId('workshop-card')).toHaveCount(0);
});

test('on a phone the picker is one column with a full-width Remix button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  await openPicker(page);
  const cards = picker(page).getByTestId('workshop-card');
  const first = await cards.nth(0).boundingBox();
  const second = await cards.nth(1).boundingBox();
  const button = await cards.nth(0).getByTestId('remix-button').boundingBox();
  expect(first && second && first.x === second.x).toBe(true);
  expect(first && button && button.width > first.width - 40).toBe(true);
});
