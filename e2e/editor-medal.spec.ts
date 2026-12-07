import { watchForPageErrors } from './helpers/journey/app';
import { openEditor, placePart, renameTank, saveTank } from './helpers/journey/editor';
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
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await renameTank(page, 'Edited copy');
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  await expect.poll(async () => (await read()).tanks.length).toBe(3);
  const profile = await read();
  expect(profile.tanks.map((tank: { id: string }) => tank.id)).toEqual([
    'imported-0',
    'imported-1',
    'L10000001',
  ]);
  expect(profile.tanks[2].sourceCode).toBeUndefined();
  expect(profile.tanks[2].name).toBe('Edited copy');
  // The copy keeps the author of the tank it was made from.
  expect(profile.tanks[2].author).toBe("Alice O'Brien");
  expect(profile.tanks[2].difficulty).not.toBe(-12345);
  expect(profile.tanks[0].difficulty).toBe(-12345);
  expect(profile.tanks[0].name).toBe('Imported 0');
  expect(profile.achievements).toContain('Tank Creator');
  expect(profile.nextTankId).toBe(10000002);
  // A reload would reopen the editor at /editor; the test starts the page again from the menu.
  await page.goto('/');
  expect((await read()).achievements).toContain('Tank Creator');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click({ timeout: 60000 });
  await expect(page.getByText('Edited copy', { exact: true })).toBeVisible();
  await expect(page.getByText('Imported 0', { exact: true })).toBeVisible();
  await expect(page.getByText('Imported 1', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

// Replaces the old creator's alert spec check of the default author (step 9, row E22). The old
// creator saved a new tank as "Soap Tank"; the new editor's blank tank carries the catalog's
// "Unknown author" (an unclear reading, reported), and a tank whose author is empty is saved
// under "Soap Tank".
test('a new tank is saved with an author', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await saveTank(page, 'Fresh One');
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks[0],
  );
  expect(saved).toMatchObject({ name: 'Fresh One', author: 'Unknown author', avatar: false });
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
