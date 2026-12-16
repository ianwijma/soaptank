import { watchForPageErrors } from './helpers/journey/app';
import {
  openEditor,
  placePart,
  placePartAt,
  renameTank,
  saveTank,
  waitForEditorView,
} from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { expect, test } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
const STARTER = builtInTanks.avatar_defaults[0];

// The editor saves an edited library tank as a fresh copy (new id, no source code, a difficulty of
// its own) and leaves the original alone; the first save earns the "Tank Creator" medal, which
// stays after a reload. (Moved from the old creator's `creator-medal` spec, step 9 row E22.)
test(`the editor saves fresh edited copies and persists the Tank Creator medal`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click({ timeout: 60000 });
  for (const [index, avatar] of [true, false].entries())
    await page.getByLabel('Import tank design').setInputFiles({
      name: `import-${index}.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          ...STARTER,
          id: `imported-${index}`,
          name: `Imported ${index}`,
          author: "Alice O'Brien",
          difficulty: -12345,
          avatar,
        }),
      ),
    });
  const read = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem('soaptank.profile.v1') ?? '{"tanks":[],"achievements":[]}'),
    );
  await expect.poll(async () => (await read()).tanks.length).toBe(2);
  expect((await read()).achievements).not.toContain('Tank Creator');
  const beforeEdit = (await read()).tanks;
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await renameTank(page, 'Edited copy');
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  await expect.poll(async () => (await read()).tanks.length).toBe(3);
  const profile = await read();
  // Replaced by decision 218: the imported files get library ids of their own (they were kept as
  // `imported-0` and `imported-1`), and the saved copy takes the next one.
  expect(profile.tanks.map((tank: { id: string }) => tank.id)).toEqual([
    'L10000001',
    'L10000002',
    'L10000003',
  ]);
  expect(profile.tanks[2].sourceCode).toBeUndefined();
  expect(profile.tanks[2].name).toBe('Edited copy');
  // The copy keeps the author of the tank it was made from.
  expect(profile.tanks[2].author).toBe("Alice O'Brien");
  expect(profile.tanks[2].difficulty).not.toBe(-12345);
  expect(profile.tanks[0].difficulty).toBe(-12345);
  // The original of the edited copy is untouched.
  expect(profile.tanks[1]).toEqual(beforeEdit[1]);
  expect(profile.tanks[0]).toEqual(beforeEdit[0]);
  expect(profile.tanks[0].name).toBe('Imported 0');
  expect(profile.achievements).toContain('Tank Creator');
  expect(profile.nextTankId).toBe(10000004);
  // A reload would reopen the editor at /editor; the test starts the page again from the menu.
  await page.goto('/');
  expect((await read()).achievements).toContain('Tank Creator');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click({ timeout: 60000 });
  await expect(page.getByText('Edited copy', { exact: true })).toBeVisible();
  await expect(page.getByText('Imported 0', { exact: true })).toBeVisible();
  // Decision 179: the edited copy has the same shape and setup (and role) as the tank it was made
  // from, so the library shows it once and hides that identical original. The original stays
  // stored, unchanged.
  await expect(page.getByText('Imported 1', { exact: true })).toHaveCount(0);
  const stored = await read();
  expect(stored.tanks).toHaveLength(3);
  expect(stored.tanks[1]).toMatchObject({
    id: 'L10000002',
    name: 'Imported 1',
    avatar: false,
  });
  expect(stored.tanks[2].avatar).toBe(false);
  expect(stored.tanks[2].parts).toEqual(stored.tanks[1].parts);
  expect(errors).toEqual([]);
});

// Replaces the old creator's alert spec check of the default author (step 9, row E22). A new tank's
// author is the name of the profile slot the player is on (decision 157; the old creator said
// "Soap Tank"), and a tank whose author is empty is saved under "Soap Tank".
test('a new tank is saved with the name of the profile slot as its author', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  // The slot's own name: the one a new profile has, and then one the player gave it.
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await saveTank(page, 'Fresh One');
  const stored = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
  const first = await stored();
  expect(first.tanks[0]).toMatchObject({ name: 'Fresh One', avatar: false });
  expect(first.name).toBeTruthy();
  expect(first.tanks[0].author).toBe(first.name);

  await page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('soaptank.profile.v1')!);
    profile.name = 'Ada';
    localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await saveTank(page, 'Second One');
  const second = await stored();
  const added = second.tanks.find((tank: { name: string }) => tank.name === 'Second One');
  expect(added.author).toBe('Ada');
  // The tank saved before keeps the author it was saved with.
  expect(second.tanks.find((tank: { name: string }) => tank.name === 'Fresh One').author).toBe(
    first.name,
  );
  expect(errors).toEqual([]);
});

test('an editor address that starts the game gives the new tank the slot name as author too', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('soaptank.profile.v1')!);
    profile.name = 'Ada';
    localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
  });
  // The address opens the editor in the very step that loads the profile.
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await waitForEditorView(page);
  await placePartAt(page, 'Small Bubble', 5, -10);
  await saveTank(page, 'Deep Link');
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks.find(
      (tank: { name: string }) => tank.name === 'Deep Link',
    ),
  );
  expect(saved.author).toBe('Ada');
  expect(errors).toEqual([]);
});

test('a tank with no author is saved under the default author', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click({ timeout: 60000 });
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'nameless.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ ...STARTER, id: 'nameless', name: 'Nameless', author: '', avatar: false }),
    ),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await renameTank(page, 'Now Named');
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks.find(
      (tank: { name: string }) => tank.name === 'Now Named',
    ),
  );
  expect(saved.author).toBe('Soap Tank');
  expect(errors).toEqual([]);
});
