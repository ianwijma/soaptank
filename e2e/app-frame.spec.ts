import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers/journey/app';
import { readCreatorDesign } from './helpers/creator';
import { leaveEditor, openEditor, openMyTanks, placePart } from './helpers/journey/editor';
import { quitToMainMenu, startNewGame } from './helpers/journey/play';
import { dismissCreatorGuide, waitForMainMenu } from './helpers/main-menu';

// The game frame loads once; moving between areas only changes the address (docs/v2-plan.md,
// section 4, "One app frame"). A marker on `window` does not survive a page load.
const markPage = (page: Page) => page.evaluate(() => ((window as any).frameMarker = 'same frame'));
const marker = (page: Page) => page.evaluate(() => (window as any).frameMarker);
const path = (page: Page) => new URL(page.url()).pathname;

async function pressPlay(page: Page) {
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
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
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  await expect(page.locator('.creator')).toHaveCount(0);
  expect(await marker(page)).toBe('same frame');
  // Leaving the editor pushed "/", so the editor's own entry is one Back away: a new tank.
  await page.goBack();
  await expect(page.locator('.creator')).toBeVisible();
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

test('loading /editor shows the start screen, then a new tank in the editor', async ({ page }) => {
  await page.goto('/editor');
  await pressPlay(page);
  await expect(page.locator('.creator')).toBeVisible();
  expect(path(page)).toBe('/editor');
  // Leaving a directly loaded editor goes to the menu.
  await dismissCreatorGuide(page);
  await leaveEditor(page);
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('loading /library shows the start screen, then My tanks', async ({ page }) => {
  await page.goto('/library');
  await pressPlay(page);
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(path(page)).toBe('/library');
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('the header link moves to the menu without a reload', async ({ page }) => {
  await openGame(page);
  await markPage(page);
  await openMyTanks(page);
  await page.getByRole('link', { name: 'Soap Tank home' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
  await openEditor(page);
  await page.getByRole('link', { name: 'Soap Tank home' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
});

test('the header link keeps its address for a new tab', async ({ page }) => {
  await page.goto('/library');
  await expect(page.getByRole('link', { name: 'Soap Tank home' })).toHaveAttribute('href', '/');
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
const exitDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Exit tank creator?', exact: true });

/** The browser's Back from the editor: its dialog asks, and leaving is confirmed there. */
async function backFromEditor(page: Page) {
  await page.goBack();
  await exitDialog(page).getByRole('button', { name: 'Exit without saving', exact: true }).click();
  await waitForMainMenu(page);
  await expect.poll(() => path(page)).toBe('/');
}

test('Back from the editor asks like the exit button; the address stays /editor until it leaves', async ({
  page,
}) => {
  await openGame(page);
  await openEditor(page);
  await dismissCreatorGuide(page);
  await placePart(page, 'Small Bubble');
  const parts = (await readCreatorDesign(page)).parts.length;
  await page.goBack();
  await expect(exitDialog(page)).toBeVisible();
  // The frame is still in the editor, so its address was pushed again: /editor is the newest
  // entry and nothing is ahead of it any more.
  await expect.poll(() => path(page)).toBe('/editor');
  expect(await history(page)).toEqual({ paths: ['/', '/editor'], index: 1 });
  expect(await canGoForward(page)).toBe(false);
  await exitDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.creator')).toBeVisible();
  expect((await readCreatorDesign(page)).parts.length).toBe(parts);
  expect(path(page)).toBe('/editor');
  expect(await history(page)).toEqual({ paths: ['/', '/editor'], index: 1 });
  // Confirming leaves as the button does: an ordinary move to the menu, which pushes "/".
  await page.goBack();
  await exitDialog(page).getByRole('button', { name: 'Exit without saving', exact: true }).click();
  await waitForMainMenu(page);
  await expect.poll(() => path(page)).toBe('/');
  expect(await history(page)).toEqual({ paths: ['/', '/editor', '/'], index: 2 });
});

test('Back while the "load a tank" picker is open does what the picker back does', async ({
  page,
}) => {
  await openGame(page);
  await openEditor(page);
  await dismissCreatorGuide(page);
  await page.getByRole('button', { name: 'Load a Tank...', exact: true }).click();
  await expect(page.locator('.tank-viewer')).toBeVisible();
  expect(path(page)).toBe('/editor');
  await page.goBack();
  await expect(page.locator('.tank-viewer')).toHaveCount(0);
  await expect(page.locator('.creator')).toBeVisible();
  await expect.poll(() => path(page)).toBe('/editor');
  expect(await history(page)).toEqual({ paths: ['/', '/editor'], index: 1 });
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
  await expect(page.locator('.creator')).toBeVisible();
  expect(path(page)).toBe('/editor');
  expect(await history(page)).toEqual({ paths: ['/', '/editor', '/', '/library'], index: 1 });
  await dismissCreatorGuide(page);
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
  await backFromEditor(page); // entries: /, /editor, /
  await startNewGame(page);
  await page.goBack(); // /editor: a run in progress cannot enter it
  await expect.poll(async () => (await history(page)).paths.length).toBe(3);
  expect(await history(page)).toEqual({ paths: ['/', '/editor', '/'], index: 2 });
  expect(path(page)).toBe('/');
  expect(await canGoForward(page)).toBe(false);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await expect(page.locator('.creator')).toHaveCount(0);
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
  await expect(page.locator('.creator')).toHaveCount(0);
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

test('the header link closes an open menu dialog', async ({ page }) => {
  await openGame(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const sources = page.getByRole('dialog', { name: 'Choose your tanks' });
  await expect(sources).toBeVisible();
  await page.getByRole('link', { name: 'Soap Tank home' }).click();
  await expect(sources).toHaveCount(0);
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('a history jump to an entry the frame never wrote still asks the editor to exit', async ({
  page,
}) => {
  await openGame(page);
  // The user adds "#a" in the address bar: an entry without the frame's index, same area.
  await page.evaluate(() => (window.location.hash = 'a'));
  expect(new URL(page.url()).hash).toBe('#a');
  await openEditor(page);
  await dismissCreatorGuide(page);
  await placePart(page, 'Small Bubble');
  const parts = (await readCreatorDesign(page)).parts.length;
  expect((await history(page)).paths).toEqual(['/', '/', '/editor']);
  // The browser's history menu jumps back two entries, to the original "/".
  await page.evaluate(() => window.history.go(-2));
  await expect(exitDialog(page)).toBeVisible();
  // The editor stays, so its address goes on top; the entries that were ahead are dropped.
  await expect.poll(() => path(page)).toBe('/editor');
  expect((await history(page)).paths).toEqual(['/', '/editor']);
  await exitDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.creator')).toBeVisible();
  expect((await readCreatorDesign(page)).parts.length).toBe(parts);
  // Leaving by the button still ends on the menu at "/".
  await leaveEditor(page);
  await waitForMainMenu(page);
  await expect.poll(() => path(page)).toBe('/');
});

test('entering the site with an older entry in the stack never takes the page or the editor away', async ({
  page,
}) => {
  // The page's own entry is not the first one: an older entry (here another page) lies before it.
  await page.goto('about:blank');
  await page.goto('/');
  await page.evaluate(() => {
    location.hash = 'a';
  });
  await pressPlay(page);
  await waitForMainMenu(page);
  await markPage(page);
  await openEditor(page);
  await dismissCreatorGuide(page);
  await placePart(page, 'Small Bubble');
  const parts = (await readCreatorDesign(page)).parts.length;
  // The navigation list holds this site's entries only; the whole stack has about:blank before.
  expect((await history(page)).paths).toEqual(['/', '/', '/editor']);
  expect(await page.evaluate(() => window.history.length)).toBe(4);
  // Back to the entry before the hash: the editor stays and asks, on its own address.
  await page.evaluate(() => window.history.go(-2));
  await expect(exitDialog(page)).toBeVisible();
  await expect(page.locator('.creator')).toBeAttached();
  await expect.poll(() => path(page)).toBe('/editor');
  expect(await marker(page)).toBe('same frame');
  await exitDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.creator')).toBeVisible();
  expect((await readCreatorDesign(page)).parts.length).toBe(parts);
  expect(path(page)).toBe('/editor');
  expect(await marker(page)).toBe('same frame');
});

test('Home and Back before Play only move the address; Play shows the area it names then', async ({
  page,
}) => {
  await page.goto('/editor');
  const home = page.getByRole('link', { name: 'Soap Tank home' });
  await home.click();
  await expect.poll(() => path(page)).toBe('/');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/editor');
  await home.click();
  await expect.poll(() => path(page)).toBe('/');
  await pressPlay(page);
  await waitForMainMenu(page);
  // The stale Back must not open the editor after the menu has settled.
  await expect(page.locator('.creator')).toHaveCount(0);
  expect(path(page)).toBe('/');
  expect((await history(page)).paths.at(-1)).toBe('/');
});

test('Back while the editor guide is open keeps the editor and the address, with no dialog', async ({
  page,
}) => {
  // Not `openGame`: its helpers dismiss the guide on their own, and this test needs it open.
  await page.goto('/');
  await pressPlay(page);
  await waitForMainMenu(page, { creatorGuide: 'keep' });
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click(); // a fresh profile
  const guide = page.getByRole('dialog', { name: 'Tank creator guide' });
  await expect(guide).toBeVisible();
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/editor');
  expect(await history(page)).toEqual({ paths: ['/', '/editor'], index: 1 });
  await expect(exitDialog(page)).toHaveCount(0);
  await expect(guide).toBeVisible();
  await expect(page.locator('.creator')).toBeAttached();
  // Closing the guide leaves the editor as it was; the exit button still asks as before.
  await dismissCreatorGuide(page);
  await expect(guide).toHaveCount(0);
  await page.getByRole('button', { name: 'Exit tank creator', exact: true }).click();
  await expect(exitDialog(page)).toBeVisible();
});
