import { readFileSync } from 'node:fs';
import { expect, test } from './helpers/frame-paced-test';
import { waitForMainMenu } from './helpers/main-menu';
import { setStageScale } from './helpers/stage-scale';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { saveCreator } from './helpers/creator';
import { withWorld } from './helpers/wide-window';
import type { TankDesign } from '../src/game/core/types';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';

// The upgrade screen (plan, workstream H; mockup variant 3B): four suggested cards, the favorites,
// one Browse button and the list of every tank the player can use. The in-run Edit menu is that list.

const avatars: TankDesign[] = JSON.parse(
  readFileSync('src/game/data/tanks.json', 'utf8'),
).avatar_defaults;

async function startRun(page: import('@playwright/test').Page, profile: object) {
  await page.addInitScript(
    (stored) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(stored)),
    profile,
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await waitForMainMenu(page);
  await setStageScale(page, 1);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.locator('.game-canvas').focus();
}

const baseProfile = {
  version: 1,
  creatorHelpSeen: true,
  tankViewerHelpSeen: true,
  secondaryHelpSeen: true,
  settings: DEFAULT_SETTINGS,
  achievements: [],
};

test(`a full growth bar opens four suggested cards; Browse lists every tank; stars are kept`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const starter = avatars[0];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startRun(page, {
    ...baseProfile,
    nextTankId: 10000001,
    tanks: [],
    progression: [starter, avatars.find((t) => t.name === 'Sturdy')!, starter],
  });
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 30000 });
  const cards = menu.locator('.upgrade-card');
  await expect(cards).toHaveCount(4);
  // Every card names its three weapon lines in full, and its tier.
  for (const card of await cards.all()) {
    await expect(card).toContainText('Primary:');
    await expect(card).toContainText('Secondary:');
    await expect(card).toContainText('Passive:');
    await expect(card).toContainText(/Tier: \d/);
  }
  // An upgrade must be chosen: no Back, and Escape does not close it.
  await expect(menu.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
  const choose = menu.getByRole('button', { name: /^Choose / });
  await expect(choose.first()).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();

  // Browse: a panel with every usable tank in groups by tier; the screen behind it is inert.
  const browse = menu.getByRole('button', { name: /^Browse and search all \d+ tanks/ });
  const count = Number(/\d+/.exec((await browse.textContent())!)![0]);
  expect(count).toBeGreaterThanOrEqual(4);
  await browse.click();
  const panel = menu.getByRole('region', { name: 'All tanks' });
  await expect(panel).toBeVisible();
  await expect(panel).toBeFocused();
  await expect(menu.locator('.upgrade-main')).toHaveAttribute('inert', '');
  await expect(panel).toContainText(`${count} you can change into`);
  const groups = panel.locator('.upgrade-group-head');
  expect(await groups.count()).toBeGreaterThanOrEqual(1);
  await expect(panel.locator('.upgrade-tag')).toHaveText('Your tier');
  // The tank the player drives is not suggested (decisions row 61) but stays in the list, and the
  // rows only pick a tank: no row has an Edit button (decisions row 62).
  await expect(menu.locator(`.upgrade-card[data-tank="${starter.id}"]`)).toHaveCount(0);
  for (const head of await groups.all())
    if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
  await expect(panel.locator(`.upgrade-row[data-tank="${starter.id}"]`)).toHaveCount(1);
  await expect(panel.locator('.upgrade-row').first()).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Edit / })).toHaveCount(0);
  // Shift+Tab from the panel wraps round inside it (it must not reach the screen behind).
  await page.keyboard.press('Shift+Tab');
  expect(await panel.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  expect(await panel.evaluate((node) => node === document.activeElement)).toBe(false);
  // Escape closes the panel, not the menu, and the Browse button has the focus again.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(menu).toBeVisible();
  await expect(browse).toBeFocused();

  // A star marks a favorite and is kept in the profile of the slot.
  const card = cards.first();
  const id = (await card.getAttribute('data-tank'))!;
  const star = card.getByRole('button', { name: /^Favorite / });
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(menu.getByRole('group', { name: 'Your favorites' })).toBeVisible();
  const stored = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).favoriteTanks);
  await expect.poll(stored).toEqual([id]);
  // The same star is marked in the Browse list, and unmarking there unmarks it everywhere.
  await browse.click();
  const row = panel.locator(`.upgrade-row[data-tank="${id}"]`);
  await expect(async () => {
    // The group of the tank's tier may be closed: open each until the row shows.
    if (await row.count()) return;
    for (const head of await groups.all())
      if ((await head.getAttribute('aria-expanded')) === 'false') {
        await head.click();
        if (await row.count()) return;
      }
  }).toPass();
  const rowStar = row.getByRole('button', { name: /^Favorite / });
  await expect(rowStar).toHaveAttribute('aria-pressed', 'true');
  await rowStar.click();
  await expect.poll(stored).toEqual([]);

  // Search: every match shows, all tiers open; filters narrow it; Escape clears the text first.
  const rowName = (await row
    .getByRole('button', { name: /^Choose / })
    .getAttribute('aria-label'))!.replace(/^Choose /, '');
  const search = panel.getByRole('searchbox', { name: 'Search tanks' });
  await search.fill(rowName.toUpperCase());
  await expect(panel.locator(`.upgrade-row[data-tank="${id}"]`)).toBeVisible();
  await expect(panel.locator('.upgrade-group-head[aria-expanded="false"]')).toHaveCount(0);
  await expect(panel.locator('.upgrade-panel-head small')).toContainText(/^\d+ of \d+ tanks$/);
  await search.fill('zzzz no such tank');
  await expect(panel.getByRole('status')).toHaveText('No tank matches.');
  await expect(panel.locator('.upgrade-row')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.upgrade-panel-head small')).toContainText('you can change into');
  const show = panel.getByRole('group', { name: 'Show' });
  await show.getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('No tank matches.');
  await show.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('No tank matches.');
  await show.getByRole('button', { name: 'Built-in', exact: true }).click();
  await expect(show.getByRole('button', { name: 'Built-in', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(panel.locator(`.upgrade-row[data-tank="${id}"]`)).toBeVisible();
  // Escape clears the text first, also when the focus is on a chip and not in the box.
  await search.fill('zzzz');
  await show.getByRole('button', { name: 'All', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(panel).toBeVisible();
  await show.getByRole('button', { name: 'All', exact: true }).click();
  await expect(panel.locator('.upgrade-panel-head small')).toContainText('you can change into');
  // While a search or filter shows every match the tier headers do nothing.
  await search.fill(rowName);
  const header = panel.locator('.upgrade-group-head').first();
  await expect(header).toHaveAttribute('aria-disabled', 'true');
  await header.click({ force: true });
  await expect(header).toHaveAttribute('aria-expanded', 'true');
  await search.fill('');
  // Unmarking the last favorite under the Favorites filter drops its row, and the focus stays in
  // the panel: Escape still closes the list.
  await panel
    .locator(`.upgrade-row[data-tank="${id}"]`)
    .getByRole('button', { name: /^Favorite / })
    .click();
  await expect.poll(stored).toEqual([id]);
  await show.getByRole('button', { name: 'Favorites', exact: true }).click();
  const lastStar = panel
    .locator(`.upgrade-row[data-tank="${id}"]`)
    .getByRole('button', { name: /^Favorite / });
  await lastStar.focus();
  await page.keyboard.press('Space');
  await expect.poll(stored).toEqual([]);
  await expect(panel.getByRole('status')).toHaveText('No tank matches.');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('group', { name: 'Your favorites' })).toHaveCount(0);

  // Choosing a card ends the menu and the tank is the player's.
  const name = (await choose.first().getAttribute('aria-label'))!.replace(/^Choose /, '');
  await choose.first().click();
  // The menu fades out over its 39 frames: a slow machine takes longer than the default wait.
  await expect(menu).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByLabel('Tank health')).toContainText(`${name}:`);
  expect(errors).toEqual([]);
});

test(`the Edit menu is the full list: saved tanks are in it, a pick keeps health, Edit opens the current one`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const starter = avatars[0];
  const guard = {
    ...starter,
    id: 'fixture-guard',
    parts: [...starter.parts, { ...starter.parts[1], key: 'forcefield', type: 5005, x: 0, y: 0 }],
  };
  const first = {
    ...avatars.find((tank) => tank.name === 'Assassin')!,
    sourceCode: undefined,
    id: 'L10000001',
    name: 'Earlier saved avatar',
  };
  const newest = { ...first, id: 'L10000002', name: 'Latest saved avatar' };
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startRun(page, {
    ...baseProfile,
    nextTankId: 10000003,
    tanks: [first, newest],
    // Explicit restored-history setup, not evidence of earning six ordinary upgrades.
    progression: [starter, ...Array(6).fill(guard)],
  });
  await visitAdjacentFieldAndReturn(page);
  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  await expect(edit).toBeEnabled();
  // An edit keeps growth and the health number; the maximum becomes the new build's (capped).
  const readHealth = async () => {
    const text = (await page.getByLabel('Tank health').textContent()) ?? '';
    const match = /: (\d+) of (\d+) health\. Growth (\d+) of/.exec(text);
    if (!match) throw new Error(`unreadable health label: ${text}`);
    return { life: Number(match[1]), max: Number(match[2]), growth: Number(match[3]) };
  };
  const expectKept = async (before: Awaited<ReturnType<typeof readHealth>>) => {
    await expect
      .poll(async () => {
        const after = await readHealth();
        return [after.life, after.growth];
      })
      .toEqual([Math.min(before.life, (await readHealth()).max), before.growth]);
  };
  const start = await readHealth();
  await edit.click();
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  // The edit menu has no suggestions: the list is the whole screen, with a Back button.
  await expect(menu.locator('.upgrade-card')).toHaveCount(0);
  const list = menu.getByRole('region', { name: 'All tanks' });
  await expect(list).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
  // Both saved avatars are in the list, marked as the player's own, and so is a built-in tank.
  const open = async (tank: string) => {
    const row = list.locator('.upgrade-row', {
      has: menu.page().getByRole('button', { name: `Choose ${tank}`, exact: true }),
    });
    if (!(await row.count()))
      for (const head of await list.locator('.upgrade-group-head').all())
        if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
    return row;
  };
  const latest = await open('Latest saved avatar');
  await expect(latest).toContainText('My tank');
  await expect(await open('Earlier saved avatar')).toBeVisible();
  await expect(list.locator('.upgrade-row', { hasText: 'Built-in' }).first()).toBeVisible();
  await menu.screenshot();
  await latest.getByRole('button', { name: 'Choose Latest saved avatar', exact: true }).click();
  await expect(page.getByLabel('Tank health')).toContainText('Latest saved avatar:');
  await expectKept(start);
  const second = await readHealth();
  await edit.click();
  // The rows only pick a tank (decisions row 62): the one being driven is edited by the button
  // at the top of the screen.
  await expect(
    (await open('Latest saved avatar')).getByRole('button', { name: /^Edit / }),
  ).toHaveCount(0);
  await expect(list.getByRole('button', { name: /^Edit / })).toHaveCount(0);
  await menu.getByRole('button', { name: 'Edit Your Current Tank', exact: true }).click();
  await saveCreator(page, { name: 'Saved during this run' });
  await expect(page.getByLabel('Tank health')).toContainText('Saved during this run');
  await expectKept(second);
  const third = await readHealth();
  // The tank saved during the run is in the list now.
  await edit.click();
  await (
    await open('Saved during this run')
  )
    .getByRole('button', { name: 'Choose Saved during this run', exact: true })
    .click();
  await expect(page.getByLabel('Tank health')).toContainText('Saved during this run:');
  await expectKept(third);
  expect(errors).toEqual([]);
});

// Plan, "How the items were read (step 6)", an upgrade with no offer: the player must never be left
// in an upgrade with nothing to choose. The real screen is opened in two such states and left.
for (const nothing of [false, true]) {
  test(`an upgrade ${
    nothing
      ? 'with nothing to suggest shows the level default tank'
      : 'after a history above the tier limit still has four cards'
  }, and the player can leave it`, async ({ page }) => {
    test.setTimeout(120000);
    // Level 1 with a tier 4 tank: the level's tier limit is 2.
    const hellbug = avatars.find((tank) => tank.name === 'Hellbug')!;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startRun(page, {
      ...baseProfile,
      nextTankId: 10000001,
      tanks: [],
      progression: [hellbug, hellbug],
    });
    await withWorld(
      page,
      (world, empty) => {
        // No usable tank at all: only the level's offers are left to show.
        if (empty) world.usableOffers = () => [];
        world.growth = world.growthLength;
      },
      nothing,
    );
    const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
    await expect(menu).toBeVisible({ timeout: 30000 });
    const cards = menu.locator('.upgrade-card');
    if (nothing) {
      // The default tank of the level's own tier limit stands in; with no tanks listed there is no
      // Browse button.
      await expect(cards).toHaveCount(1);
      await expect(menu.getByRole('button', { name: /^Browse and search/ })).toHaveCount(0);
    } else {
      await expect(cards).toHaveCount(4);
      await expect(
        menu.getByRole('button', { name: /^Browse and search all \d+ tanks/ }),
      ).toBeVisible();
    }
    const choose = menu.getByRole('button', { name: /^Choose / }).first();
    await expect(choose).toBeEnabled();
    const name = (await choose.getAttribute('aria-label'))!.replace(/^Choose /, '');
    await choose.click();
    await expect(menu).toHaveCount(0, { timeout: 20000 });
    await expect(page.getByLabel('Tank health')).toContainText(`${name}:`);
    expect(errors).toEqual([]);
  });
}
