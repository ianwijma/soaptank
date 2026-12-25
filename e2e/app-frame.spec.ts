import { expect, test, type Page } from '@playwright/test';
import { expectHeld, holdStart, passStartScreen, releaseStart } from './helpers/start-screen';
import { openGame } from './helpers/journey/app';
import {
  leaveEditor,
  openEditor,
  openMyTanks,
  placePart,
  readEditorParts,
} from './helpers/journey/editor';
import { quitToMainMenu, startNewGame } from './helpers/journey/play';
import { waitForMainMenu } from './helpers/main-menu';

// The game frame loads once; moving between areas only changes the address (docs/v2-plan.md,
// section 4, "One app frame"). A marker on `window` does not survive a page load.
// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
//
// The editor here is the new one (step 9, row E21). It keeps a draft, so Back leaves it without a
// question. The tests of the old creator's "Exit tank creator?" dialog, of its "Load a Tank..."
// picker and of its guide were retired with it (row E21e): `e2e/editor-address.spec.ts` "Back with a
// window open keeps the new editor, its tank and its address" and "Back and Forward between the
// library and the new editor open the same tank each time" guard Back in the editor, and the test
// below "Back from the editor leaves for the menu with no question, and the work stays a draft"
// guards the history it writes.
test.describe.configure({ mode: 'parallel' });

const markPage = (page: Page) => page.evaluate(() => ((window as any).frameMarker = 'same frame'));
const marker = (page: Page) => page.evaluate(() => (window as any).frameMarker);
const path = (page: Page) => new URL(page.url()).pathname;

async function gameOpens(page: Page) {
  await passStartScreen(page);
}

/** The browser's Back from the editor: it leaves for the menu, as the Back button does. */
async function backFromEditor(page: Page) {
  await page.goBack();
  await waitForMainMenu(page);
  await expect.poll(() => path(page)).toBe('/');
}

test('the editor has its own address and Back returns to the menu without a reload', async ({
  page,
}) => {
  await openGame(page);
  expect(path(page)).toBe('/');
  await markPage(page);
  await openEditor(page);
  expect(path(page)).toBe('/editor');
  expect(await marker(page)).toBe('same frame');
  await backFromEditor(page);
  expect(path(page)).toBe('/');
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  expect(await marker(page)).toBe('same frame');
  // Back was a plain move to the entry before the editor's, so the editor is one Forward away.
  await page.goForward();
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(path(page)).toBe('/editor');
  expect(await marker(page)).toBe('same frame');
});

test('My tanks has its own address and Back returns to the menu without a reload', async ({
  page,
}) => {
  await openGame(page);
  await markPage(page);
  await openMyTanks(page);
  expect(path(page)).toBe('/library');
  expect(await marker(page)).toBe('same frame');
  await page.goBack();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(path(page)).toBe('/library');
  expect(await marker(page)).toBe('same frame');
});

test('the My tanks button leaves for the menu and the address follows', async ({ page }) => {
  await openGame(page);
  await openMyTanks(page);
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('loading /editor opens the editor with a new tank', async ({ page }) => {
  await page.goto('/editor');
  await gameOpens(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(path(page)).toBe('/editor');
  // Leaving a directly loaded editor goes to the menu.
  await leaveEditor(page);
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('loading /library opens My tanks', async ({ page }) => {
  await page.goto('/library');
  await gameOpens(page);
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(path(page)).toBe('/library');
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

// What the browser's history holds: every entry's path and the one the page is on.
const history = (page: Page) =>
  page.evaluate(() => {
    const navigation = (window as any).navigation;
    return {
      paths: navigation.entries().map((entry: any) => new URL(entry.url).pathname) as string[],
      index: navigation.currentEntry.index as number,
    };
  });
const canGoForward = (page: Page) =>
  page.evaluate(() => (window as any).navigation.canGoForward as boolean);

test('Back from the editor leaves for the menu with no question, and the work stays a draft', async ({
  page,
}) => {
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const parts = await readEditorParts(page);
  expect(parts.length).toBeGreaterThan(0);
  expect(path(page)).toBe('/editor');
  expect(await history(page)).toEqual({ paths: ['/', '/editor'], index: 1 });
  await page.goBack();
  await waitForMainMenu(page);
  await expect.poll(() => path(page)).toBe('/');
  // A plain move to the entry before: the editor's entry is one Forward away, and nothing is asked.
  expect(await history(page)).toEqual({ paths: ['/', '/editor'], index: 0 });
  // The work was kept as a draft: Forward opens the editor with exactly it again.
  await page.goForward();
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(await readEditorParts(page)).toEqual(parts);
});

test('/editor reached from My tanks opens a new tank and returns to My tanks', async ({ page }) => {
  await openGame(page);
  await openEditor(page);
  await leaveEditor(page); // pushes "/" after the editor entry
  await waitForMainMenu(page);
  await openMyTanks(page);
  expect((await history(page)).paths).toEqual(['/', '/editor', '/', '/library']);
  // Two steps back is the editor's entry, with the library on screen.
  await page.evaluate(() => window.history.go(-2));
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(path(page)).toBe('/editor');
  expect(await history(page)).toEqual({ paths: ['/', '/editor', '/', '/library'], index: 1 });
  await leaveEditor(page);
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(path(page)).toBe('/library');
});

test('Back then Forward in a row ends in My tanks with every entry kept', async ({ page }) => {
  await openGame(page);
  await openMyTanks(page);
  await page.goBack();
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(await history(page)).toEqual({ paths: ['/', '/library'], index: 1 });
});

test('a refused Back or Forward during a run puts the address back and drops the entries ahead', async ({
  page,
}) => {
  await openGame(page);
  await openEditor(page);
  await leaveEditor(page); // the button pushes "/": entries /, /editor, /
  await waitForMainMenu(page);
  await startNewGame(page);
  await page.goBack(); // /editor: a run in progress cannot enter it
  await expect.poll(async () => (await history(page)).paths.length).toBe(3);
  expect(await history(page)).toEqual({ paths: ['/', '/editor', '/'], index: 2 });
  expect(path(page)).toBe('/');
  expect(await canGoForward(page)).toBe(false);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  // The same for Forward: back to the first "/" (the run stays), then Forward to /editor.
  await page.evaluate(() => window.history.go(-2));
  await expect.poll(async () => (await history(page)).index).toBe(0);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.goForward();
  await expect.poll(async () => (await history(page)).index).toBe(2);
  expect(await history(page)).toEqual({ paths: ['/', '/editor', '/'], index: 2 });
  expect(path(page)).toBe('/');
  expect(await canGoForward(page)).toBe(false);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  // The run goes on as before and quitting it still ends on the menu.
  await quitToMainMenu(page);
  expect(path(page)).toBe('/');
});

test('an unknown address shows only the 404, not the game', async ({ page }) => {
  const response = await page.goto('/missing');
  expect(response?.status()).toBe(404);
  await expect(page.getByText('This page could not be found.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' })).toHaveCount(0);
  await expect(page.locator('.stage-frame')).toHaveCount(0);
});

test('the router follows the address the frame writes', async ({ page }) => {
  const routerPath = () => page.locator('main.site-shell').getAttribute('data-router-path');
  await openGame(page);
  expect(await routerPath()).toBe('/');
  await openEditor(page);
  await expect.poll(routerPath).toBe('/editor');
  await backFromEditor(page);
  await expect.poll(routerPath).toBe('/');
  await openMyTanks(page);
  await expect.poll(routerPath).toBe('/library');
  await page.goBack();
  await expect.poll(routerPath).toBe('/');
});

test('a history jump to an entry the frame never wrote leaves the editor for the menu', async ({
  page,
}) => {
  await openGame(page);
  // The user adds "#a" in the address bar: an entry without the frame's index, same area.
  await page.evaluate(() => (window.location.hash = 'a'));
  expect(new URL(page.url()).hash).toBe('#a');
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const parts = await readEditorParts(page);
  expect((await history(page)).paths).toEqual(['/', '/', '/editor']);
  // The browser's history menu jumps back two entries, to the original "/": the editor leaves as
  // its Back button does, and the work stays a draft.
  await page.evaluate(() => window.history.go(-2));
  await waitForMainMenu(page);
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect.poll(() => path(page)).toBe('/');
  // A plain move: nothing was pushed and the editor's entry is still ahead.
  expect(await history(page)).toEqual({ paths: ['/', '/', '/editor'], index: 0 });
  await page.evaluate(() => window.history.go(2));
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(await readEditorParts(page)).toEqual(parts);
});

test('entering the site with an older entry in the stack never takes the page away', async ({
  page,
}) => {
  // The page's own entry is not the first one: an older entry (here another page) lies before it.
  await page.goto('about:blank');
  await page.goto('/');
  await page.evaluate(() => {
    location.hash = 'a';
  });
  await gameOpens(page);
  await waitForMainMenu(page);
  await markPage(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const parts = await readEditorParts(page);
  // The navigation list holds this site's entries only; the whole stack has about:blank before.
  expect((await history(page)).paths).toEqual(['/', '/', '/editor']);
  expect(await page.evaluate(() => window.history.length)).toBe(4);
  // Back to the entry before the hash: the editor leaves, in the same frame.
  await page.evaluate(() => window.history.go(-2));
  await waitForMainMenu(page);
  await expect.poll(() => path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
  expect(await history(page)).toEqual({ paths: ['/', '/', '/editor'], index: 0 });
  await page.evaluate(() => window.history.go(2));
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(await readEditorParts(page)).toEqual(parts);
  expect(await marker(page)).toBe('same frame');
});

test('Back and Forward while loading only move the address; the game opens on what it names then', async ({
  page,
}) => {
  await holdStart(page);
  await page.goto('/editor');
  await expectHeld(page);
  // An entry for `/` after the editor's, made like any address change the frame did not write.
  await page.evaluate(() => window.history.pushState(null, '', '/'));
  await expect.poll(() => path(page)).toBe('/');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/editor');
  await page.goForward();
  await expect.poll(() => path(page)).toBe('/');
  await expect(page.locator('.asset-gate')).toBeVisible();
  await releaseStart(page);
  await gameOpens(page);
  await waitForMainMenu(page);
  // The stale Back must not open the editor after the menu has settled.
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  expect(path(page)).toBe('/');
  expect((await history(page)).paths.at(-1)).toBe('/');
});
