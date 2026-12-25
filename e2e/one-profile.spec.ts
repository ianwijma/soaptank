import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign } from '../src/game/core/types';
import { waitForMainMenu } from './helpers/main-menu';
import { expectHeld, holdStart, releaseStart } from './helpers/start-screen';
import {
  chooseVolume,
  closeSettings,
  expectVolume,
  openSettings,
} from './helpers/journey/settings';
import { expectTankInLibrary, openMyTanks } from './helpers/journey/editor';

// One profile per browser (decision 170): there is no profile selector, the menu has no Profiles
// button, and the first start after the change keeps the active profile and deletes the others from
// the device, once. These specs replace `profile-selector.spec.ts` (see the plan's "Tests retired or
// rewritten"): what is still true of the start (the profile that was started is the one that opens, the
// stamp the browser will not write, a dialog that keeps Tab) moved here; the selector's own
// behaviour left with the selector. The storage rules of slots are in `tests/profile-slots.test.ts`
// and the migration's in `tests/one-profile.test.ts`.
const SLOT_KEY = (slot: number) =>
  slot === 1 ? 'soaptank.profile.v1' : `soaptank.profile.v1.${slot}`;
const SELECTED = 'soaptank.profile.v1.selected';
const MARKER = 'soaptank.profile.v1.one';
// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

const localTank = {
  ...(builtInTanks.enemy_tanks[0] as TankDesign),
  id: 'L10000099',
  name: 'AAA Local Tank',
};

const stored = (page: Page, slot: number) =>
  page.evaluate((key) => localStorage.getItem(key), SLOT_KEY(slot));
const item = (page: Page, key: string) => page.evaluate((name) => localStorage.getItem(name), key);

/** Put text in a storage key before the page loads, unless the page already stored something. */
const seed = (page: Page, items: Record<string, string>) =>
  page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries))
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }, items);
const profile = (extra: object) =>
  JSON.stringify({
    version: 2,
    lastPlayed: null,
    tankViewerHelpSeen: true,
    creatorHelpSeen: true,
    secondaryHelpSeen: true,
    tanks: [],
    achievements: [],
    progression: [],
    nextTankId: 10000100,
    settings: {},
    ...extra,
  });

/** Everything is loaded, and the profile not read yet: that is when the player gets to the page. */
async function openGame(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await holdStart(page);
  await page.goto('/');
  await expectHeld(page);
  return errors;
}
async function play(page: Page) {
  await releaseStart(page);
  await waitForMainMenu(page);
}

test('a fresh browser has nothing to choose: the game opens and makes the one profile', async ({
  page,
}) => {
  const errors = await openGame(page);
  await expect(page.getByRole('radiogroup')).toHaveCount(0);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /Upload|Download|Rename|Duplicate|Delete/ }),
  ).toHaveCount(0);
  // A tab nobody has looked at yet reads and writes no profile.
  await page.waitForTimeout(500);
  await expect(page.locator('.asset-gate')).toBeVisible();
  expect(await stored(page, 1)).toBeNull();
  // Nothing of the loading screen's foot sticks out of it (it covers the window).
  const fit = await page.evaluate(() => {
    const gate = document.querySelector<HTMLElement>('.asset-gate')!.getBoundingClientRect();
    const foot = document.querySelector<HTMLElement>('.loading-foot')!.getBoundingClientRect();
    return {
      gate: [gate.left, gate.top, gate.right, gate.bottom],
      foot: [foot.left, foot.top, foot.right, foot.bottom],
    };
  });
  expect(fit.foot[0]).toBeGreaterThanOrEqual(fit.gate[0]! - 0.5);
  expect(fit.foot[1]).toBeGreaterThanOrEqual(fit.gate[1]! - 0.5);
  expect(fit.foot[2]).toBeLessThanOrEqual(fit.gate[2]! + 0.5);
  expect(fit.foot[3]).toBeLessThanOrEqual(fit.gate[3]! + 0.5);
  await play(page);
  expect(JSON.parse((await stored(page, 1))!)).toMatchObject({ version: 13, name: 'Player' });
  expect(await item(page, SELECTED)).toBe('1');
  expect(errors).toEqual([]);
});

test('the menu has no Profiles button, and the Workshop button stands where it mirrors Settings', async ({
  page,
}) => {
  const errors = await openGame(page);
  await play(page);
  await expect(page.getByRole('button', { name: 'Profiles', exact: true })).toHaveCount(0);
  await expect(page.locator('.main-stage [data-menu-control="profiles_btn"]')).toHaveCount(0);
  await expect(page.locator('.main-stage [data-menu-control="workshop_btn"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('two profiles on the device: the game keeps the selected one, whole, and deletes the other from the device', async ({
  page,
}) => {
  await seed(page, {
    [SLOT_KEY(1)]: profile({ id: 'ann', name: 'Ann' }),
    [SLOT_KEY(2)]: profile({
      // Version 8 or later: an older record's upgrade gives it an empty favorites list (step 7 to 8).
      version: 10,
      id: 'bea',
      name: 'Bea',
      tanks: [localTank],
      favoriteTanks: ['L10000099'],
      highestLevel: 3,
      progression: [builtInTanks.avatar_defaults[0]],
      settings: { musicVolume: 0 },
    }),
    [SLOT_KEY(3)]: profile({ id: 'cy', name: 'Cy' }),
    [SELECTED]: '2',
    'soaptank.editor-drafts.v1.1': 'drafts of a profile that goes',
  });
  const errors = await openGame(page);
  await play(page);
  // Only the selected profile is left: the others and their drafts are gone, the marker is set.
  expect(await stored(page, 1)).toBeNull();
  expect(await stored(page, 3)).toBeNull();
  expect(await item(page, 'soaptank.editor-drafts.v1.1')).toBeNull();
  expect(await item(page, MARKER)).toBe('1');
  expect(await item(page, SELECTED)).toBe('2');
  // Bea's tanks, favorites, progress and settings are all there.
  const kept = JSON.parse((await stored(page, 2))!);
  expect(kept).toMatchObject({ id: 'bea', name: 'Bea', highestLevel: 3 });
  expect(kept.favoriteTanks).toEqual(['L10000099']);
  await openSettings(page);
  await expectVolume(page, 'Music', 0);
  await closeSettings(page);
  await openMyTanks(page);
  await expectTankInLibrary(page, 'AAA Local Tank');
  expect(errors).toEqual([]);
});

test('the migration runs once: a profile that turns up later is left alone', async ({ page }) => {
  await seed(page, { [SLOT_KEY(1)]: profile({ id: 'ann', name: 'Ann' }), [SELECTED]: '1' });
  const errors = await openGame(page);
  await play(page);
  expect(await item(page, MARKER)).toBe('1');
  // An older tab of the game writes another profile into slot 4; the next start does not touch it.
  const late = profile({ id: 'dee', name: 'Dee' });
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [SLOT_KEY(4), late]);
  await page.reload();
  await expectHeld(page);
  await play(page);
  expect(await stored(page, 4)).toBe(late);
  expect(JSON.parse((await stored(page, 1))!).id).toBe('ann');
  expect(errors).toEqual([]);
});

test('anything unexpected in the stored data: nothing is deleted, and the profile still plays', async ({
  page,
}) => {
  const bob = profile({ id: 'bob', name: 'Bob' });
  await seed(page, {
    [SLOT_KEY(1)]: profile({ id: 'ann', name: 'Ann', tanks: [localTank] }),
    [SLOT_KEY(2)]: bob,
    // A slot that cannot be loaded (a newer game wrote it, say) makes the migration do nothing.
    [SLOT_KEY(3)]: '{not json',
    [SELECTED]: '1',
  });
  const errors = await openGame(page);
  await play(page);
  expect(await stored(page, 2)).toBe(bob);
  expect(await stored(page, 3)).toBe('{not json');
  expect(await item(page, MARKER)).toBeNull();
  // The profile the game would have played is the one that opens.
  await openMyTanks(page);
  await expectTankInLibrary(page, 'AAA Local Tank');
  expect(errors).toEqual([]);
});

test('the game keeps the profile it started, whatever the shared selection says later', async ({
  page,
}) => {
  // Two profiles and a slot that cannot be loaded: the migration does nothing, so both stay and
  // the game opens on the selected one (slot 1) without writing the selection.
  await seed(page, {
    [SLOT_KEY(1)]: profile({ id: 'ann', name: 'Ann', tanks: [localTank] }),
    [SLOT_KEY(2)]: profile({ id: 'bob', name: 'Bob' }),
    [SLOT_KEY(3)]: '{not json',
    [SELECTED]: '1',
  });
  const errors = await openGame(page);
  // Another tab selects slot 2 right after this one started.
  await releaseStart(page);
  await expect(page.locator('.asset-gate')).toHaveCount(0);
  await page.evaluate(([key]) => localStorage.setItem(key, '2'), [SELECTED]);
  await waitForMainMenu(page);
  expect(await item(page, SELECTED)).toBe('2'); // the other tab's selection stands
  // The menu is Ann's: her tank is there, and what is saved goes into her slot only.
  const bob = await stored(page, 2);
  await openMyTanks(page);
  await expectTankInLibrary(page, 'AAA Local Tank');
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await openSettings(page);
  await chooseVolume(page, 'Music', 0);
  await closeSettings(page);
  expect(JSON.parse((await stored(page, 1))!)).toMatchObject({ id: 'ann' });
  expect(JSON.parse((await stored(page, 1))!).settings.musicVolume).toBe(0);
  expect(await stored(page, 2)).toBe(bob);
  expect(errors).toEqual([]);
});

test('the game never opens a profile that replaced the one it started', async ({ page }) => {
  await seed(page, { [SLOT_KEY(1)]: profile({ id: 'ann', name: 'Ann', tanks: [localTank] }) });
  const bob = profile({ id: 'bob', name: 'Bob' });
  // In the middle of the start, another tab deletes Ann and imports Bob into the same slot.
  await page.addInitScript(
    ([selected, key, replacement]) => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name: string, value: string) {
        write.call(this, name, value);
        if (name === selected && (window as any).otherTab) write.call(this, key, replacement);
      };
    },
    [SELECTED, SLOT_KEY(1), bob],
  );
  const errors = await openGame(page);
  await page.evaluate(() => ((window as any).otherTab = true));
  await releaseStart(page);
  // One line and Try again, and nothing of Bob was opened, stamped or saved.
  await expect(page.locator('.asset-gate .loading-foot').getByRole('alert')).toHaveText(
    'The profile changed in another tab.',
  );
  const tryAgain = page.getByRole('button', { name: 'Try again', exact: true });
  await expect(tryAgain).toBeVisible();
  await expect(page.locator('.save-notice')).not.toContainText('CHANGES MAY NOT BE SAVED');
  expect(await stored(page, 1)).toBe(bob);
  // The player's own press opens what is there now.
  await page.evaluate(() => ((window as any).otherTab = false));
  await tryAgain.click();
  await waitForMainMenu(page);
  expect(JSON.parse((await stored(page, 1))!)).toMatchObject({ id: 'bob' });
  expect(errors).toEqual([]);
});

test('the game starts a profile that loads even when the browser will not write the stamp', async ({
  page,
}) => {
  await seed(page, { [SLOT_KEY(1)]: profile({ id: 'ann', name: 'Ann', tanks: [localTank] }) });
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name: string, value: string) {
      if ((window as any).quota && name.startsWith('soaptank.profile')) throw new Error('quota');
      write.call(this, name, value);
    };
  });
  const errors = await openGame(page);
  const before = await stored(page, 1);
  await page.evaluate(() => ((window as any).quota = true));
  await play(page); // it starts
  await expect(page.locator('.save-notice')).toContainText('CHANGES MAY NOT BE SAVED');
  await openMyTanks(page);
  await expectTankInLibrary(page, 'AAA Local Tank'); // Ann's profile, not another one
  expect(await stored(page, 1)).toBe(before);
  // Once the browser takes a write again the notice goes away.
  await page.evaluate(() => ((window as any).quota = false));
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await openSettings(page);
  await chooseVolume(page, 'Music', 0);
  await closeSettings(page);
  await expect(page.locator('.save-notice')).not.toContainText('CHANGES MAY NOT BE SAVED');
  expect(errors).toEqual([]);
});

test('a new profile that cannot be written starts in memory with the same notice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name: string, value: string) {
      if ((window as any).quota && name.startsWith('soaptank.profile')) throw new Error('quota');
      write.call(this, name, value);
    };
  });
  const errors = await openGame(page);
  await page.evaluate(() => ((window as any).quota = true));
  await play(page);
  await expect(page.locator('.save-notice')).toContainText('CHANGES MAY NOT BE SAVED');
  expect(await stored(page, 1)).toBeNull(); // nothing was written
  await openSettings(page);
  await chooseVolume(page, 'Music', 0);
  await closeSettings(page);
  expect(await stored(page, 1)).toBeNull();
  // The session stays bound to its empty slot: once the browser takes a write, a save creates it.
  await page.evaluate(() => ((window as any).quota = false));
  await openSettings(page);
  await chooseVolume(page, 'Music', 0);
  await closeSettings(page);
  expect(JSON.parse((await stored(page, 1))!)).toMatchObject({ name: 'Player' });
  await expect(page.locator('.save-notice')).not.toContainText('CHANGES MAY NOT BE SAVED');
  expect(errors).toEqual([]);
});

test('Tab and Shift+Tab stay inside any dialog, also right after it opens', async ({ page }) => {
  await openGame(page);
  await play(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  const sources = page.getByRole('dialog', { name: 'Enemy sources' });
  await expect(sources).toBeVisible();
  const inside = () =>
    page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]')!;
      return dialog.contains(document.activeElement) && dialog !== document.activeElement;
    });
  // The menu locks its overlay while it fades (31 frames); the keys count once it is free again.
  await expect(page.locator('.main-menu-overlay')).not.toHaveAttribute('disabled', '');
  await expect(sources).toBeFocused(); // a dialog opens with focus on itself
  await page.keyboard.press('Shift+Tab');
  expect(await inside()).toBe(true);
  for (let press = 0; press < 8; press++) {
    await page.keyboard.press('Tab');
    expect(await inside()).toBe(true);
  }
  for (let press = 0; press < 8; press++) {
    await page.keyboard.press('Shift+Tab');
    expect(await inside()).toBe(true);
  }
});
