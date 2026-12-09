import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { readEditorParts, waitForEditorView } from './helpers/journey/editor';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Open in editor" on a workshop tank's page (decision 179; plan workstream D, "Links and codes", and
// "Enter tank code": the tank opens as an unsaved draft held on the device, and joins the library
// only when the player saves it). The API is a stand-in (`helpers/workshop-fake.ts`); no test logs
// in: the action needs no account, like "Try it".
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
// A tank with three versions, whose first version is another tank's build: the page of version 1
// and the page of the latest show different tanks.
const other = CARDS.find((card) => card.usableByPlayer && card.version === 1)!;
const three = CARDS.find(
  (card) => card.version === 3 && card.usableByPlayer && card.code !== other.code,
)!;
const THREE = { ...three, versionCodes: { 1: other.code } };
const CARDS_WITH_VERSIONS = CARDS.map((card) => (card.id === three.id ? THREE : card));

const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
const action = (page: Page, id: string) => page.locator(`.wk-action[data-action="${id}"]`);
const storedProfile = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
/** How many places on the device hold editor drafts: the text goes away with the last draft. */
const drafts = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      Object.keys(localStorage).filter((name) => name.startsWith('soaptank.editor-drafts')).length,
  );

async function openTank(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('workshop-tank')).toBeVisible();
}
async function openInEditor(page: Page) {
  await action(page, 'edit').click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
}

test('the page offers Open in editor, with the same look as the other actions', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  await openTank(page, `/workshop/tank/${three.id}`);
  const edit = action(page, 'edit');
  await expect(edit).toBeVisible();
  await expect(edit).toContainText('Open in editor');
  // Same box as the action beside it: one class, one width.
  const copy = (await action(page, 'copy').boundingBox())!;
  const own = (await edit.boundingBox())!;
  expect(own.width).toBeCloseTo(copy.width, 0);
  expect(own.x).toBeCloseTo(copy.x, 0);
});

test('it opens the version the page shows, not always the newest', async ({ page }) => {
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  // Version 1 of the tank is `other`'s build: the editor holds `other`'s parts.
  await openTank(page, `/workshop/tank/${other.id}`);
  await openInEditor(page);
  const wanted = await readEditorParts(page);
  await page.goBack();
  await expect(page.getByTestId('workshop-tank')).toBeVisible();

  await page.goto(`/workshop/tank/${three.id}/version/1`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-tank')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.wk-tank-head .editor-version')).toHaveText('v1');
  await openInEditor(page);
  expect(await readEditorParts(page)).toEqual(wanted);
  await page.goBack();

  // The plain address is the newest version: another build.
  await expect(page.getByTestId('workshop-tank')).toBeVisible();
  await page.goto(`/workshop/tank/${three.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.wk-tank-head .editor-version')).toHaveText('v3 · latest', {
    timeout: 60000,
  });
  await openInEditor(page);
  expect(await readEditorParts(page)).not.toEqual(wanted);
});

test('the tank is not in the library until it is saved, and then it is the player’s own', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const fake = await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  await openTank(page, `/workshop/tank/${three.id}`);
  await openInEditor(page);
  await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toHaveText(three.name);

  // Open, and unsaved: no library tank, no subscription, held as a draft on the device.
  let profile = await storedProfile(page);
  expect(profile.tanks).toEqual([]);
  expect(profile.subscriptions ?? []).toEqual([]);
  await expect.poll(() => drafts(page)).toBe(1);

  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  profile = await storedProfile(page);
  expect(profile.tanks).toHaveLength(1);
  const [saved] = profile.tanks as TankDesign[];
  expect(saved.name).toBe(three.name);
  // The author is what Copy to library gives: the publisher's handle.
  expect(saved.author).toBe(three.publisher.handle ?? 'deleted user');
  expect(saved.id).toMatch(/^L\d+$/);
  // It is the player's own: no subscription came with it, and the saved draft is gone.
  expect(profile.subscriptions ?? []).toEqual([]);
  await expect.poll(() => drafts(page)).toBe(0);
  // No login was needed, and nothing was asked of the account.
  expect(fake.calls.filter((call) => call.startsWith('/me'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('a reload of the editor keeps the tank', async ({ page }) => {
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  await openTank(page, `/workshop/tank/${three.id}/version/1`);
  await openInEditor(page);
  const parts = await readEditorParts(page);
  const address = path(page);
  expect(address).toMatch(/^\/editor\?tank=local:W/);

  // A reload shows the start screen first; Play then opens the editor the address names.
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
  expect(path(page)).toBe(address);
  await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toHaveText(three.name);
  expect(await readEditorParts(page)).toEqual(parts);
  // Still not in the library.
  expect((await storedProfile(page)).tanks).toEqual([]);
});

test('another tank with the same build is another draft: a reload opens the one the address names', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  // Version 1 of `three` is `other`'s build, so the two drafts hold the same parts.
  await openTank(page, `/workshop/tank/${other.id}`);
  await openInEditor(page);
  const first = path(page);
  await page.goBack();
  await expect(page.getByTestId('workshop-tank')).toBeVisible();
  await page.goto(`/workshop/tank/${three.id}/version/1`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-tank')).toBeVisible({ timeout: 60000 });
  await openInEditor(page);
  expect(path(page)).not.toBe(first);

  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toHaveText(three.name);
});

test('after Save the address names the saved tank: one Back returns, and a reload opens it', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  const address = `/workshop/tank/${three.id}/version/2`;
  await openTank(page, address);
  await openInEditor(page);
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  const [saved] = (await storedProfile(page)).tanks as TankDesign[];
  await expect.poll(() => path(page)).toBe(`/editor?tank=local:${saved.id}`);

  // The saved tank, not a blank one, comes back after a reload.
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
  await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toHaveText(three.name);
  expect(path(page)).toBe(`/editor?tank=local:${saved.id}`);
});

// Replaces "after Save the browser’s Back first rewrites the editor’s old entry, then returns to
// the page". That test pinned a dead first Back (the Save pushed an entry for the saved tank and
// Back landed on the old one, with the editor staying). A Save is the same editing place, so it
// rewrites the entry (`FrameView.moved`): one Back is the tank page. The plan has no word for the
// dead step, and it would now follow every Save of a library tank and of a new tank.
test('after Save the browser’s Back returns to the page at once: the Save rewrote the editor’s entry', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  const address = `/workshop/tank/${three.id}/version/2`;
  await openTank(page, address);
  await openInEditor(page);
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  const [saved] = (await storedProfile(page)).tanks as TankDesign[];
  await expect.poll(() => path(page)).toBe(`/editor?tank=local:${saved.id}`);

  // The save made the draft a library tank and rewrote the editor's entry to it: the first Back
  // leaves the editor, for the tank page.
  await page.goBack();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByTestId('workshop-tank')).toBeVisible();
  expect(path(page)).toBe(address);
  // The saved tank stays in the library, once.
  expect((await storedProfile(page)).tanks).toHaveLength(1);
});

test('Back from the editor returns to the tank page: the editor’s button and the browser’s', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  const address = `/workshop/tank/${three.id}/version/2`;
  await openTank(page, address);

  // The editor's own Back is named for the place it returns to.
  await openInEditor(page);
  await page
    .getByLabel('Editor tools')
    .getByRole('button', { name: 'Workshop', exact: true })
    .click();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByTestId('workshop-tank')).toBeVisible();
  await expect(page.locator('.wk-tank-head .editor-version')).toHaveText('v2');
  expect(path(page)).toBe(address);
  expect((await storedProfile(page)).tanks).toEqual([]);

  // The browser's Back does the same, with no dialog and nothing pushed again.
  await openInEditor(page);
  await page.goBack();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByTestId('workshop-tank')).toBeVisible();
  await expect(page.locator('.wk-tank-head .editor-version')).toHaveText('v2');
  expect(path(page)).toBe(address);
});

test('an enemy tank opens too, and the library is still empty', async ({ page }) => {
  const enemy = CARDS.find((card) => !card.usableByPlayer && card.usableAsEnemy)!;
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  await openTank(page, `/workshop/tank/${enemy.id}`);
  await openInEditor(page);
  await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toHaveText(enemy.name);
  expect((await storedProfile(page)).tanks).toEqual([]);
});

test('on a phone the action row, Open in editor with it, fits the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeWorkshop(page, CARDS_WITH_VERSIONS);
  await openTank(page, `/workshop/tank/${three.id}`);
  const view = page.viewportSize()!;
  const buttons = page.locator('.wk-action');
  expect(await buttons.count()).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < (await buttons.count()); i++) {
    const button = buttons.nth(i);
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await action(page, 'edit').scrollIntoViewIfNeeded();
  await expect(action(page, 'edit')).toBeVisible();
});
