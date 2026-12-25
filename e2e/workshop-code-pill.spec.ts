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
    // The window is the existing one: a pasted code shows the tank.
    await window(page).getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
    await expect(window(page).locator('.code-tank')).toContainText(pasted.name);
    // Back closes it and the page is as it was.
    await window(page).getByRole('button', { name: 'Back', exact: true }).click();
    await expect(window(page)).toHaveCount(0);
    await expect(page.getByTestId('workshop-screen')).toBeVisible();
    expect(errors).toEqual([]);
  });

test('a pasted workshop link opens that tank’s page in the workshop and adds nothing', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const other = CARDS[3];
  await openWorkshop(page, '/workshop');
  await pill(page).click();
  await window(page)
    .getByRole('textbox', { name: 'Tank code' })
    .fill(`https://soaptank.net/workshop/tank/${other.id}`);
  await window(page).getByRole('button', { name: 'OPEN IN WORKSHOP' }).click();
  await expect(window(page)).toHaveCount(0);
  await expect(page.getByTestId('workshop-screen')).toHaveAttribute('data-place', 'tank');
  await expect(page.getByRole('heading', { name: other.name })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/workshop/tank/${other.id}`);
  expect(errors).toEqual([]);
});

for (const [name, address] of [
  ['Browse', '/workshop'],
  ['a tank', `/workshop/tank/${CARDS[0].id}`],
] as const)
  test(`a pasted tank opens in the editor from the window on ${name}, adds nothing, and Back returns there`, async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await page.addInitScript(() => {
      if (localStorage.getItem('soaptank.profile.v1')) return;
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
    await openWorkshop(page, address);
    await pill(page).click();
    await window(page).getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
    await window(page).getByRole('button', { name: 'OPEN IN EDITOR' }).click();
    await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
    await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toContainText(
      pasted.name,
    );
    // An unsaved copy: the library holds nothing, and the editor's address names the draft.
    expect(new URL(page.url()).searchParams.get('tank')).toMatch(/^local:/);
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks),
    ).toEqual([]);

    // The editor's Back is named for the place it came from, and returns to it.
    await page
      .getByLabel('Editor tools')
      .getByRole('button', { name: 'Workshop', exact: true })
      .click();
    await expect(page.locator('.editor-screen')).toHaveCount(0);
    await expect(page.getByTestId('workshop-screen')).toBeVisible();
    await expect.poll(() => new URL(page.url()).pathname).toBe(address);
    // The window did not wait behind the editor: the page is as it was before the window opened.
    await expect(window(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

test('the browser’s Back from an editor opened from the window returns to the workshop page', async ({
  page,
}) => {
  await openWorkshop(page, `/workshop/tank/${CARDS[0].id}`);
  await pill(page).click();
  await window(page).getByRole('textbox', { name: 'Tank code' }).fill(pasted.sourceCode);
  await window(page).getByRole('button', { name: 'OPEN IN EDITOR' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await page.goBack();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  await expect.poll(() => new URL(page.url()).pathname).toBe(`/workshop/tank/${CARDS[0].id}`);
  await expect(window(page)).toHaveCount(0);
});

test('a pasted workshop link or a bad code offers no way to the editor', async ({ page }) => {
  await openWorkshop(page, '/workshop');
  await pill(page).click();
  const open = window(page).getByRole('button', { name: 'OPEN IN EDITOR' });
  // A link names a page, not a tank to edit: the window offers the page instead.
  await window(page)
    .getByRole('textbox', { name: 'Tank code' })
    .fill(`https://soaptank.net/workshop/tank/${CARDS[3].id}`);
  await expect(window(page).getByRole('button', { name: 'OPEN IN WORKSHOP' })).toBeVisible();
  await expect(open).toHaveCount(0);
  // Nothing readable: the window says so, and pressing the button opens no editor.
  await window(page).getByRole('textbox', { name: 'Tank code' }).fill('not a tank code');
  await expect(window(page).getByRole('alert')).toBeVisible();
  await open.click();
  await expect(window(page).getByRole('alert')).toBeVisible();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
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

// The header on phones: the pill adds no row to the header and takes nothing from the others. Back,
// the title and the login pill keep the row they had, every part stays inside the screen, and no
// part is cut off or over another. `rows` is what the header had without the pill (at 320 wide the
// login pill already had a row of its own).
const PHONES = [
  { name: 'upright 390 wide', width: 390, height: 844, rows: 2 },
  { name: 'upright 360 wide', width: 360, height: 740, rows: 2 },
  { name: 'upright 320 wide', width: 320, height: 568, rows: 3 },
  { name: 'on its side, 667 by 375', width: 667, height: 375, rows: 1 },
];
for (const phone of PHONES) {
  test.describe(`on a phone ${phone.name}`, () => {
    test.use({
      viewport: { width: phone.width, height: phone.height },
      hasTouch: true,
      isMobile: true,
    });

    test('the pill fits the header without crowding it, and opens the window', async ({ page }) => {
      await openWorkshop(page, '/workshop');
      await expect(pill(page)).toBeVisible();
      // A button's bubble is painted a little outside its box on purpose; what must not be cut off is
      // the words and icons in it.
      await page.addStyleTag({ content: '.kit-canvas { display: none }' });
      const parts = await page.evaluate(() =>
        [...document.querySelectorAll('.wk-top > *')]
          .filter((el) => (el as HTMLElement).offsetParent !== null)
          .map((el) => {
            const r = el.getBoundingClientRect();
            return {
              cls: el.className.toString(),
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
              cut: el.scrollWidth > el.clientWidth + 1,
            };
          }),
      );
      for (const part of parts) {
        expect(part.left).toBeGreaterThanOrEqual(0);
        expect(part.right).toBeLessThanOrEqual(phone.width + 1);
        expect(part.cut).toBe(false);
      }
      // No part is over another.
      for (const [i, a] of parts.entries())
        for (const b of parts.slice(i + 1))
          expect(
            a.right <= b.left + 1 ||
              b.right <= a.left + 1 ||
              a.bottom <= b.top + 1 ||
              b.bottom <= a.top + 1,
          ).toBe(true);
      // The header has the rows it had before the pill: the pill is not one more.
      const centers = parts.map((part) => (part.top + part.bottom) / 2).sort((a, b) => a - b);
      const rows = centers.filter((y, i) => i === 0 || y - centers[i - 1] > 24).length;
      expect(rows).toBeLessThanOrEqual(phone.rows);
      const rect = (await pill(page).boundingBox())!;
      expect(rect.width).toBeGreaterThanOrEqual(34);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= globalThis.innerWidth),
      ).toBe(true);
      await pill(page).tap();
      await expect(window(page)).toBeVisible();
    });
  });
}
