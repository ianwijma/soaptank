import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';

// The "enter tank code" window (docs/v2-plan.md, "Enter tank code", step 9 row D4): the library,
// the editor and the arena each open it; it shows the tank drawn with its facts; a bad or
// oversized code says why and changes nothing; the tank is copied to the library from there.
test.describe.configure({ mode: 'parallel' });

const pasted: TankDesign & { sourceCode: string } = JSON.parse(
  readFileSync(resolve('src/game/data/tanks.json'), 'utf8'),
).avatar_defaults.find((tank: TankDesign) => tank.id === 'A10000057');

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
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}
const saved = (page: Page): Promise<TankDesign[]> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks);

/** Each place the window opens from: how to get there and how to open it. */
const entries: Record<string, (page: Page) => Promise<void>> = {
  library: async (page) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'My tanks', exact: true }).click();
    await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  },
  editor: async (page) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
    await page.getByRole('button', { name: 'Enter tank code', exact: true }).click();
  },
  arena: async (page) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'Test arena', exact: true }).click();
    const arena = page.getByRole('region', { name: 'Test arena' });
    await arena.getByRole('button', { name: 'Enter tank code' }).click({ timeout: 30000 });
  },
};

for (const [place, open] of Object.entries(entries))
  test(`the ${place} enters a tank code: the tank is shown and copied, a bad code changes nothing`, async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await open(page);
    const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true }),
      field = window.getByRole('textbox', { name: 'Tank code' }),
      alert = window.getByRole('alert'),
      copy = window.getByRole('button', { name: 'COPY TO LIBRARY' }),
      shown = window.locator('.code-tank');
    await expect(window).toBeVisible();
    await expect(shown).toHaveCount(0);

    // A bad code, and one over the size limit, say why and nothing is added.
    await field.fill('not a code');
    await expect(alert).toHaveText('Paste a complete tank code.');
    await copy.click();
    await expect(alert).toHaveText('Paste a complete tank code.');
    await field.fill('a'.repeat(200_001));
    await expect(alert).toHaveText('This tank code is too long.');
    await copy.click();
    await expect(alert).toHaveText('This tank code is too long.');
    await expect(shown).toHaveCount(0);
    expect(await saved(page)).toEqual([]);

    // A good code shows the tank, drawn, with its facts. Still nothing is in the library.
    await field.fill(pasted.sourceCode);
    await expect(alert).toHaveCount(0);
    await expect(shown).toContainText(pasted.name);
    await expect(shown.locator('.tank-preview')).toBeVisible();
    await expect
      .poll(() =>
        shown.locator('.tank-preview').evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(220);
    const facts = Object.fromEntries(
      (await shown.locator('dl > div').allInnerTexts()).map((row) => row.split('\n')),
    );
    expect(Object.keys(facts)).toEqual([
      'Role',
      'Tier',
      'Life',
      'Reward',
      'Weapon points',
      'Parts',
    ]);
    expect(facts.Role).toBe('Player');
    expect(facts.Parts).toBe(String(pasted.parts.length));
    expect(await saved(page)).toEqual([]);

    // Copy to library: the window closes and the tank is in the library.
    await copy.click();
    await expect(window).toHaveCount(0);
    await expect
      .poll(async () => (await saved(page)).map((tank) => tank.name))
      .toEqual([pasted.name]);
    expect(errors).toEqual([]);
  });
