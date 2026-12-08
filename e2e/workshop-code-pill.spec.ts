import { builtInTanks } from './helpers/built-in-tanks';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakePacks, fakeWorkshop, fridays } from './helpers/workshop-fake';

// An "Enter tank code" pill in the workshop's header (step 9, decision 172): on every page of the
// workshop, opening the same window My tanks and the arena open, and not in the main menu. The API
// is a stand-in (`helpers/workshop-fake.ts`). Each test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(20);
const pasted: TankDesign & { sourceCode: string } = builtInTanks.avatar_defaults.find(
  (tank: TankDesign) => tank.id === 'A10000057',
);
const pill = (page: Page) =>
  page.getByTestId('workshop-screen').getByRole('button', { name: 'Enter tank code', exact: true });
const window = (page: Page) => page.getByRole('dialog', { name: 'Enter tank code', exact: true });

async function openWorkshop(page: Page, address: string) {
  await fakeWorkshop(page, CARDS);
  await fakePacks(page, fridays('2026-12-04', 3), 4);
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}

const pages: Record<string, string> = {
  Browse: '/workshop',
  'a tank': `/workshop/tank/${CARDS[0].id}`,
  'the weekly packs': '/workshop/packs',
  'a publisher': `/workshop/user/${CARDS[0].publisher.id ?? 'pub-foam'}`,
};

for (const [name, address] of Object.entries(pages))
  test(`the header of ${name} has the Enter tank code pill, which opens the window`, async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openWorkshop(page, address);
    await expect(pill(page)).toBeVisible();
    await pill(page).click();
    await expect(window(page)).toBeVisible();
    // The window is the existing one: the tank is shown, and the library has no copy yet.
    await window(page).getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
    await expect(window(page).locator('.code-tank')).toContainText(pasted.name);
    // Back closes it and the page is as it was.
    await window(page).getByRole('button', { name: 'Back', exact: true }).click();
    await expect(window(page)).toHaveCount(0);
    await expect(page.getByTestId('workshop-screen')).toBeVisible();
    expect(errors).toEqual([]);
  });

test('a pasted tank is copied to the library from the workshop, and the pill is not in the menu', async ({
  page,
}) => {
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
  await openWorkshop(page, '/workshop');
  await pill(page).click();
  await window(page).getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
  await window(page).getByRole('button', { name: 'COPY TO LIBRARY' }).click();
  await expect(window(page)).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks.length as number,
      ),
    )
    .toBe(1);

  // The main menu has no such button (decision 172).
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await expect(page.getByRole('button', { name: /Enter tank code/i })).toHaveCount(0);
});

test.describe('on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the pill fits the header beside the login pill and opens the window', async ({ page }) => {
    await openWorkshop(page, '/workshop');
    await expect(pill(page)).toBeVisible();
    const header = (await page.locator('.wk-top').boundingBox())!;
    const rect = (await pill(page).boundingBox())!;
    expect(rect.x).toBeGreaterThanOrEqual(header.x);
    expect(rect.x + rect.width).toBeLessThanOrEqual(header.x + header.width + 1);
    expect(rect.width).toBeGreaterThanOrEqual(34);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= globalThis.innerWidth),
    ).toBe(true);
    await pill(page).tap();
    await expect(window(page)).toBeVisible();
  });
});
