import { builtInTanks } from './helpers/built-in-tanks';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { readEditorParts, waitForEditorView } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Open in editor" in the "Enter tank code" window of My tanks and the arena holds the tank on the
// device as a draft at once (docs/v2-plan.md, "Enter tank code", "Kept across a reload": "so
// reloading the editor or the arena keeps it. It joins the library only when the player saves
// it"), so a reload straight after opening finds it. (The window's other behaviour:
// `e2e/open-in-editor.spec.ts`. The workshop tank page's own action: `e2e/workshop-open-in-editor.spec.ts`.)
test.describe.configure({ mode: 'parallel' });

const pasted: TankDesign & { sourceCode: string } = builtInTanks.avatar_defaults.find(
  (tank: TankDesign) => tank.id === 'A10000057',
);

async function openMenu(page: Page) {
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
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}
const stored = (page: Page): Promise<{ tanks: TankDesign[] }> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
const rename = (page: Page) => page.getByLabel('Editor tools').locator('.editor-rename');

/** Each place the window is offered: how to open the window there. */
const places: Record<string, (page: Page) => Promise<void>> = {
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
  // The workshop header's window (plan :731, decision 172): the same window, the same draft.
  workshop: async (page) => {
    await fakeWorkshop(page, fakeCards(10));
    await openMenu(page);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page
      .getByTestId('workshop-screen')
      .getByRole('button', { name: 'Enter tank code', exact: true })
      .click();
  },
};

/** Paste `code` into the open window and open it in the editor. */
async function openCodeInEditor(page: Page, code: string) {
  const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(code);
  await expect(window.locator('.code-tank')).toBeVisible();
  await window.getByRole('button', { name: 'OPEN IN EDITOR' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
}
/** A real reload; the start screen's Play then opens the editor the address names. */
async function reload(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
}
const save = async (page: Page) => {
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
};

for (const [place, open] of Object.entries(places)) {
  test(`a reload straight after opening a pasted tank from the ${place} keeps it`, async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await open(page);
    await openCodeInEditor(page, pasted.sourceCode);
    await expect(rename(page)).toContainText(pasted.name);
    const parts = await readEditorParts(page);
    const address = path(page);
    expect(address).toMatch(/^\/editor\?tank=local:/);

    // Nothing was edited: the draft is held from the opening, not from the first change.
    await reload(page);
    expect(path(page)).toBe(address);
    await expect(rename(page)).toContainText(pasted.name);
    expect(await readEditorParts(page)).toEqual(parts);
    // Still only a draft: the library holds nothing until the player saves it.
    expect((await stored(page)).tanks).toEqual([]);
    expect(errors).toEqual([]);
  });

  test(`a reload after Save of a tank opened from the ${place} opens the saved tank, not a blank one`, async ({
    page,
  }) => {
    await open(page);
    await openCodeInEditor(page, pasted.sourceCode);
    const parts = await readEditorParts(page);
    await save(page);
    const [saved] = (await stored(page)).tanks;
    expect(saved.id).toMatch(/^L\d+$/);
    // The address names the saved tank now; the draft it came from is gone.
    await expect.poll(() => path(page)).toBe(`/editor?tank=local:${saved.id}`);

    await reload(page);
    expect(path(page)).toBe(`/editor?tank=local:${saved.id}`);
    await expect(rename(page)).toContainText(pasted.name);
    expect(await readEditorParts(page)).toEqual(parts);
    expect((await stored(page)).tanks).toHaveLength(1);
  });

  test(`a tank opened from the ${place}, reloaded and then saved, is the saved tank at the next reload`, async ({
    page,
  }) => {
    await open(page);
    await openCodeInEditor(page, pasted.sourceCode);
    // The editor was opened by the address after this reload, not from the window: still an unsaved
    // copy, whose save is the address's tank.
    await reload(page);
    const parts = await readEditorParts(page);
    await save(page);
    const [saved] = (await stored(page)).tanks;
    await expect.poll(() => path(page)).toBe(`/editor?tank=local:${saved.id}`);

    await reload(page);
    expect(path(page)).toBe(`/editor?tank=local:${saved.id}`);
    await expect(rename(page)).toContainText(pasted.name);
    expect(await readEditorParts(page)).toEqual(parts);
    expect((await stored(page)).tanks).toHaveLength(1);
  });
}

test('a pasted tank and a workshop tank with the same build are two drafts, each found again by its own address', async ({
  page,
}) => {
  const cards = fakeCards(40);
  const card = cards.find((c) => c.usableByPlayer)!;
  await fakeWorkshop(page, cards);
  // The workshop tank's page opens it as a draft of its own (decision 179) ...
  await page.goto(`/workshop/tank/${card.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-tank')).toBeVisible({ timeout: 60000 });
  await page.locator('.wk-action[data-action="edit"]').click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
  await expect(rename(page)).toHaveText(card.name);
  const workshopAddress = path(page);
  await page.goBack();
  await expect(page.getByTestId('workshop-tank')).toBeVisible();

  // ... and the same build pasted into My tanks' window is another draft, with another address.
  await page.getByRole('button', { name: 'Menu' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  await openCodeInEditor(page, card.code);
  const pastedAddress = path(page);
  expect(pastedAddress).not.toBe(workshopAddress);
  await expect(rename(page)).not.toHaveText(card.name);

  await reload(page);
  expect(path(page)).toBe(pastedAddress);
  await expect(rename(page)).not.toHaveText(card.name);

  // The workshop tank's draft is still held, under its own address.
  await page.goto(workshopAddress);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
  await expect(rename(page)).toHaveText(card.name);
  expect(path(page)).toBe(workshopAddress);
});
