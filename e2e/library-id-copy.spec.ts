import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { builtInTanks } from './helpers/built-in-tanks';
import { leaveEditor, openMyTanks, renameTank } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureTank } from './helpers/tank-code';

// A tank copied to the library from a code gets a fresh library id of its own (decision 218; the
// plan, "Enter tank code"). What was named by the id of the code follows the new id: the work done
// in the editor on the pasted tank, and the arena's address. (The own tank that carries the code's
// id: `e2e/editor-code-link.spec.ts`.)
test.describe.configure({ mode: 'parallel' });

const starter: TankDesign = builtInTanks.avatar_defaults[0];
const mine: TankDesign = { ...starter, id: 'L10000001', name: 'Foam Fortress', author: 'Me' };
delete mine.sourceCode;
// Another player's tank, with the id the player's own tank has too (an old-format code keeps it).
const other: TankDesign & { sourceCode?: string } = {
  ...builtInTanks.avatar_defaults.find((tank: TankDesign) => tank.id === 'A10000057'),
  id: 'L10000001',
  name: 'Other Builder',
  author: 'Someone',
};
delete other.sourceCode;
const otherCode = encodeFixtureTank(other);

async function openMenu(page: Page, tanks: TankDesign[]) {
  await page.addInitScript((held) => {
    // Seeded once: a reload in the app must not put the first state back.
    if (localStorage.getItem('soaptank.profile.v1')) return;
    localStorage.setItem(
      'soaptank.profile.v1',
      JSON.stringify({
        version: 1,
        creatorHelpSeen: true,
        tanks: JSON.parse(held),
        achievements: [],
        progression: [],
        nextTankId: 10000100,
        settings: {},
      }),
    );
  }, JSON.stringify(tanks));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}
const stored = (page: Page): Promise<{ tanks: TankDesign[] }> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
const codeWindow = (page: Page) =>
  page.getByRole('dialog', { name: 'Enter tank code', exact: true });
async function pasteCode(page: Page) {
  await codeWindow(page).getByRole('textbox', { name: 'Tank code' }).fill(otherCode);
  await expect(codeWindow(page).locator('.code-tank')).toContainText('Other Builder');
}

test('work done in the editor on a pasted tank is the draft of the library tank it is copied to', async ({
  page,
}) => {
  await openMenu(page, [mine]);
  await openMyTanks(page);
  await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  await pasteCode(page);
  await codeWindow(page).getByRole('button', { name: 'OPEN IN EDITOR' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await renameTank(page, 'Edited Builder');
  await leaveEditor(page);
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();

  // The same code is copied to the library: a second tank, under a fresh id.
  await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  await pasteCode(page);
  await codeWindow(page).getByRole('button', { name: 'COPY TO LIBRARY' }).click();
  await expect(codeWindow(page)).toBeHidden();
  const { tanks } = await stored(page);
  expect(tanks.map((tank) => [tank.id, tank.name])).toEqual([
    ['L10000001', 'Foam Fortress'],
    ['L10000100', 'Other Builder'],
  ]);

  // Edit on the copy finds the work done on the pasted tank, not the build as it was pasted.
  await page
    .getByTestId('workshop-card')
    .filter({ hasText: 'Other Builder' })
    .getByRole('button', { name: 'Edit', exact: true })
    .first()
    .click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toHaveText(
    'Edited Builder',
  );
});

test('a pasted tank tried in the arena stays named by the address once copied to the library', async ({
  page,
}) => {
  await openMenu(page, []);
  await page.getByRole('button', { name: 'Test arena', exact: true }).click();
  const arena = page.getByRole('region', { name: 'Test arena' });
  await arena.getByRole('button', { name: 'Enter tank code' }).click({ timeout: 30000 });
  await pasteCode(page);
  await codeWindow(page).getByRole('button', { name: 'TRY IT' }).click();
  // Held as a draft, named by the id its code carried.
  await expect.poll(() => path(page)).toBe('/arena?tank=local:L10000001');

  await arena.getByRole('button', { name: 'Enter tank code' }).click();
  await pasteCode(page);
  await codeWindow(page).getByRole('button', { name: 'COPY TO LIBRARY' }).click();
  await expect(codeWindow(page)).toBeHidden();
  // The library tank has its own id; the address follows it, so a reload finds the tank.
  expect((await stored(page)).tanks.map((tank) => tank.id)).toEqual(['L10000100']);
  await expect.poll(() => path(page)).toBe('/arena?tank=local:L10000100');
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible({ timeout: 60000 });
  expect(path(page)).toBe('/arena?tank=local:L10000100');
});
