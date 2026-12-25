import { expect, test, type Locator, type Page } from '@playwright/test';
import { builtInTanks as tanks } from './helpers/built-in-tanks';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureBothRoles, encodeFixtureBuild } from './helpers/tank-code';
import { SHIELDED, touch } from './helpers/touch';
import { useRealRenderer } from './helpers/photoreal';
import { boxOf, waitForHud, withWorld } from './helpers/wide-window';

// The test arena (docs/v2-plan.md, workstream F): an area of the one game frame at `/arena`.
// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

const markPage = (page: Page) =>
  page.evaluate(() => void Object.assign(window, { frameMarker: 'same frame' }));
const marker = (page: Page) =>
  page.evaluate(() => (window as unknown as { frameMarker?: string }).frameMarker);
const path = (page: Page) => new URL(page.url()).pathname;
const panel = (page: Page) => page.getByRole('region', { name: 'Test arena' });
const readout = (page: Page, label: string) =>
  panel(page).locator('dl > div', { hasText: label }).locator('dd');
const button = (page: Page, name: string) => panel(page).getByRole('button', { name });
const frames = (page: Page) => withWorld(page, (world) => world.stats.frames as number);

async function arenaShown(page: Page) {
  await expect(panel(page)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
}
async function enter(page: Page) {
  await page.getByRole('button', { name: 'Test arena', exact: true }).click();
  await arenaShown(page);
}

/** The run save of slot 1, or null; looking never makes the game's database. */
const runSave = (page: Page) =>
  page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((database) => database.name === 'soaptank.runs'))
      return null;
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('soaptank.runs');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const text = await new Promise<string | undefined>((resolve, reject) => {
      const get = database.transaction('runs').objectStore('runs').get('1.current');
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    database.close();
    return text ?? null;
  });
/** What a run writes into the profile. */
const earned = (page: Page) =>
  page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('soaptank.profile.v1')!);
    return [profile.progression, profile.achievements, profile.highestLevel];
  });

/** Where a point of the field, given from the player, is on the screen. */
async function onScreen(page: Page, from: { x: number; y: number }) {
  const width = await withWorld(page, (world) => world.viewArea.width as number);
  const box = (await page.locator('.game-canvas canvas').boundingBox())!;
  const scale = box.width / width;
  return { x: box.x + box.width / 2 + from.x * scale, y: box.y + box.height / 2 + from.y * scale };
}

/** World steps taken in a second and a half. */
async function pace(page: Page) {
  const start = await frames(page);
  await page.waitForTimeout(1500);
  return (await frames(page)) - start;
}

test('the arena opens from the menu, drives, counts damage, slows down and saves nothing', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  const before = await earned(page);
  await markPage(page);
  await enter(page);
  expect(path(page)).toBe('/arena');
  expect(await marker(page)).toBe('same frame');
  expect(await withWorld(page, (world) => world.arena)).toBe(true);
  await expect(readout(page, 'Top speed')).toHaveText('6.00');
  await expect(readout(page, 'Acceleration')).toHaveText('0.60');
  await expect(readout(page, 'Braking')).toHaveText('0.09');
  await expect(readout(page, 'Speed').first()).toHaveText('0.00');

  // The damage target counts what the player's shots do to it. First, while the player is still
  // in the middle of the field, in range of where the target goes.
  await expect(readout(page, 'Total damage')).toHaveText('–');
  await expect(readout(page, 'Damage a second')).toHaveText('–');
  await button(page, 'Place target').click();
  await expect(readout(page, 'Total damage')).toHaveText('0');
  await expect(readout(page, 'Damage a second')).toHaveText('0');
  const aim = await withWorld(page, (world) => ({
    x: (world.practiceTarget.tank.x - world.player.x) as number,
    y: (world.practiceTarget.tank.y - world.player.y) as number,
  }));
  const point = await onScreen(page, aim);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect
    .poll(async () => Number(await readout(page, 'Total damage').textContent()), { timeout: 15000 })
    .toBeGreaterThan(0);
  // While shots land the second's figure is above zero; a second after the last one it is back.
  await expect
    .poll(async () => Number(await readout(page, 'Damage a second').textContent()))
    .toBeGreaterThan(0);
  await page.mouse.up();
  await expect(readout(page, 'Damage a second')).toHaveText('0', { timeout: 5000 });
  await expect(readout(page, 'Last hit')).not.toHaveText('0');
  await button(page, 'Remove target').click();
  await expect(readout(page, 'Total damage')).toHaveText('–');

  // Choosing an enemy hands the keyboard back to the game. A key pressed on a focused select is
  // ignored by it, so without that the tank would not drive.
  const enemy = panel(page).getByRole('combobox', { name: 'Enemy' });
  await enemy.focus();
  await enemy.selectOption({ index: 1 });
  await expect(page.locator('.game-canvas')).toBeFocused();
  await page.keyboard.down('KeyD');
  await expect
    .poll(async () => Number(await readout(page, 'Speed').first().textContent()))
    .toBeGreaterThan(3);
  await page.keyboard.up('KeyD');
  await expect(readout(page, 'Speed').first()).toHaveText('0.00', { timeout: 15000 });

  // Invulnerable: a hit does nothing, and the switch says which state it is in.
  const invulnerable = panel(page).getByRole('switch', { name: 'Invulnerable' });
  await expect(invulnerable).not.toBeChecked();
  await invulnerable.click();
  await expect(invulnerable).toBeChecked();
  await expect(page.locator('.game-canvas')).toBeFocused();
  expect(
    await withWorld(page, (world) => {
      world.damage(world.player, 10);
      return world.player.life === world.player.maxLife;
    }),
  ).toBe(true);

  // The chosen built-in enemy is spawned.
  const chosen = await enemy.inputValue();
  await button(page, 'Spawn enemy').click();
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { id: string } }) => tank.design.id),
      ),
    )
    .toEqual([chosen]);

  // Slow motion steps the world less often: off, half, quarter or tenth speed, one at a time.
  await expect(button(page, 'Slow motion off')).toHaveAttribute('aria-pressed', 'true');
  const normal = await pace(page);
  await button(page, 'Half speed').click();
  await expect(button(page, 'Half speed')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Slow motion off')).toHaveAttribute('aria-pressed', 'false');
  const half = await pace(page);
  await button(page, 'Tenth speed').click();
  const tenth = await pace(page);
  expect(half / normal).toBeGreaterThan(0.3);
  expect(half / normal).toBeLessThan(0.75);
  expect(tenth).toBeGreaterThan(0);
  expect(tenth / normal).toBeLessThan(0.2);

  // Left through the pause menu: the same frame, and nothing was written.
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(panel(page)).toHaveCount(0);
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
  expect(await runSave(page)).toBeNull();
  expect(await earned(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('Back leaves the arena; Forward and the address open a fresh one', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await markPage(page);
  await enter(page);
  await button(page, 'Place target').click();
  await button(page, 'Quarter speed').click();
  await page.goBack();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  await expect(page.locator('.game-canvas')).toHaveCount(0);
  await page.goForward();
  await arenaShown(page);
  expect(path(page)).toBe('/arena');
  expect(await marker(page)).toBe('same frame');
  await expect(readout(page, 'Total damage')).toHaveText('–');
  await expect(button(page, 'Slow motion off')).toHaveAttribute('aria-pressed', 'true');
  expect(await runSave(page)).toBeNull();
  // A page loaded on the address shows the arena once Play was pressed.
  await page.goto('/arena');
  await page.getByRole('button', { name: 'Play' }).click();
  await arenaShown(page);
  expect(path(page)).toBe('/arena');
  expect(errors).toEqual([]);
});

test('Back out of the pause settings leaves no settings panel behind', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  await page.keyboard.press('Escape');
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await paused.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(settings).toBeVisible();
  await page.goBack();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goForward();
  await arenaShown(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('"Try it" in the code window drives that tank and keeps it out of the library', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks);
  const before = await saved();
  await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  const code = page.getByRole('dialog', { name: 'Enter tank code' });
  const field = code.getByRole('textbox', { name: 'Tank code' });
  const tryIt = code.getByRole('button', { name: 'TRY IT' });

  // A bad code says why, and nothing opens. (An enemy tank's code is no longer refused: it stands
  // in the field as the opponent, in the test that follows this one.)
  await field.fill('not a code');
  await tryIt.click();
  await expect(code.getByRole('alert')).toHaveText('Paste a complete tank code.');

  const chosen = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  await field.fill(chosen.sourceCode);
  await tryIt.click();
  await arenaShown(page);
  expect(path(page)).toBe('/arena');
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(chosen.name);
  expect(await saved()).toEqual(before);

  // The choice is for that visit: from the menu the arena drives the last-used or basic tank.
  await page.goBack();
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await enter(page);
  expect(await withWorld(page, (world) => world.player.design.name)).not.toBe(chosen.name);
  expect(errors).toEqual([]);
});

// Replaces the refusal this file pinned before ("This is an enemy tank. Only a player tank can be
// driven."): the plan says "try it in the arena (driven if it is a player-role tank, as the opponent
// if it is an enemy-role tank)" (docs/v2-plan.md, "Enter tank code").
test('"Try it" with an enemy tank\'s code stands it in the field as the opponent, out of the library', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks);
  const before = await saved();
  await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  const code = page.getByRole('dialog', { name: 'Enter tank code' });
  const foe = tanks.enemy_tanks[0];
  await code.getByRole('textbox', { name: 'Tank code' }).fill(foe.sourceCode);
  await code.getByRole('button', { name: 'TRY IT' }).click();
  await arenaShown(page);
  expect(path(page)).toBe('/arena');
  // The opponent stands in the field against the last-used (here the basic) player tank.
  expect(await withWorld(page, (world) => world.player.design.avatar as boolean)).toBe(true);
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { name: string } }) => tank.design.name),
      ),
    )
    .toEqual([foe.name]);
  expect(await saved()).toEqual(before);

  // From the arena's own window too; the new opponent takes the place of the one before.
  const other = tanks.enemy_tanks[1];
  await button(page, 'Enter tank code').click();
  const again = page.getByRole('dialog', { name: 'Enter tank code' });
  await again.getByRole('textbox', { name: 'Tank code' }).fill(other.sourceCode);
  await again.getByRole('button', { name: 'TRY IT' }).click();
  await arenaShown(page);
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { name: string } }) => tank.design.name),
      ),
    )
    .toEqual([other.name]);
  expect(await saved()).toEqual(before);
  expect(errors).toEqual([]);
});

// Review findings on the enemy-code "try it": trying an enemy tank must not swap out the tank being
// driven, and trying a player tank must not remove the opponent standing in the field.
test('"Try it" in the arena keeps the driven tank when an enemy is tried, and the opponent when a player tank is', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const tryCode = async (sourceCode: string) => {
    await button(page, 'Enter tank code').click();
    const dialog = page.getByRole('dialog', { name: 'Enter tank code' });
    await dialog.getByRole('textbox', { name: 'Tank code' }).fill(sourceCode);
    await dialog.getByRole('button', { name: 'TRY IT' }).click();
    await arenaShown(page);
  };
  const foes = () =>
    withWorld(page, (world) =>
      world.field.enemies.map((tank: { design: { name: string } }) => tank.design.name),
    );
  const driven = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  const other = tanks.avatar_defaults.find((tank) => tank.id !== 'A10000057' && tank.sourceCode)!;
  const foe = tanks.enemy_tanks[0];

  await tryCode(driven.sourceCode);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(driven.name);
  // An enemy tried now stands in the field; the tank driven stays the one driven.
  await tryCode(foe.sourceCode);
  await expect.poll(foes).toEqual([foe.name]);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(driven.name);
  // A player tank tried now is driven; the opponent stays where it was.
  await tryCode(other.sourceCode);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(other.name);
  await expect.poll(foes).toEqual([foe.name]);
  expect(errors).toEqual([]);
});

// The plan, "Enter tank code": "Kept across a reload. A tank entered from a code is held on the
// device as a draft, so reloading the editor or the arena keeps it. It joins the library only when
// the player saves it."
async function reloadArena(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await arenaShown(page);
}
const libraryOf = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks);
const draftsOf = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('soaptank.editor-drafts.v1.')),
  );
async function tryCodeInArena(page: Page, sourceCode: string) {
  await button(page, 'Enter tank code').click();
  const dialog = page.getByRole('dialog', { name: 'Enter tank code' });
  await dialog.getByRole('textbox', { name: 'Tank code' }).fill(sourceCode);
  await dialog.getByRole('button', { name: 'TRY IT' }).click();
  await arenaShown(page);
}

test('a tank tried from a player code is kept by a reload of the arena, out of the library', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const before = await libraryOf(page);
  const chosen = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  await tryCodeInArena(page, chosen.sourceCode);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(chosen.name);
  // The device holds it as a draft: the address names it, and nothing joined the library.
  expect(await draftsOf(page)).toHaveLength(1);
  expect(new URL(page.url()).search).toBe(`?tank=local:${chosen.id}`);

  await reloadArena(page);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(chosen.name);
  expect(new URL(page.url()).search).toBe(`?tank=local:${chosen.id}`);
  expect(await libraryOf(page)).toEqual(before);
  expect(errors).toEqual([]);
});

// Review of the draft: a draft is unsaved work, so it ends when the tank is copied to the library.
// (The library's own "Try" on a subscribed tank is `tryInArena` alone and holds none.)
test('copying a tried tank to the library ends its draft', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const chosen = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  await tryCodeInArena(page, chosen.sourceCode);
  expect(await draftsOf(page)).toHaveLength(1);

  await button(page, 'Enter tank code').click();
  const dialog = page.getByRole('dialog', { name: 'Enter tank code' });
  await dialog.getByRole('textbox', { name: 'Tank code' }).fill(chosen.sourceCode);
  await dialog.getByRole('button', { name: 'COPY TO LIBRARY' }).click();
  await expect.poll(async () => (await libraryOf(page)).length).toBe(1);
  await expect.poll(() => draftsOf(page)).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('an enemy tank tried from its code stands in the field after a reload of the arena', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const before = await libraryOf(page);
  const foe = tanks.enemy_tanks[0];
  await tryCodeInArena(page, foe.sourceCode);
  const standing = () =>
    withWorld(page, (world) =>
      world.field.enemies.map((tank: { design: { name: string } }) => tank.design.name),
    );
  await expect.poll(standing).toEqual([foe.name]);
  expect(await draftsOf(page)).toHaveLength(1);

  await reloadArena(page);
  expect(new URL(page.url()).search).toBe(`?tank=local:${foe.id}`);
  await expect.poll(standing).toEqual([foe.name]);
  expect(await withWorld(page, (world) => world.player.design.avatar as boolean)).toBe(true);
  expect(await libraryOf(page)).toEqual(before);
  expect(errors).toEqual([]);
});

// The pasted opponent next to a driven tank (plan, "Enter tank code": "held on the device as a
// draft, so reloading ... the arena keeps it"). The address names one tank, so the opponent is
// restored from the draft the device holds; no code goes into the address.
const HELD_SUBSCRIPTION = {
  id: 'held',
  version: 2,
  code: encodeFixtureBuild(tanks.avatar_defaults[1]),
  name: 'Held tank',
  handle: 'ann',
  latestVersion: 2,
  seenVersion: 2,
  uses: 3,
};
/**
 * A profile that follows some workshop tanks; the workshop itself is out of reach (every call to
 * its server is refused, so a call a spec did not expect shows as a failed request).
 */
async function withSubscriptions(page: Page, subscriptions: Record<string, unknown>[]) {
  await page.route(/^https:\/\/api-soaptank\.wijma\.cloud\//, (route) =>
    route.abort('connectionrefused'),
  );
  await page.addInitScript((held) => {
    // Only the first load seeds it: a reload keeps what the player did.
    if (localStorage.getItem('soaptank.profile.v1') === null)
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 10,
          creatorHelpSeen: true,
          tanks: [],
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
          subscriptions: held,
        }),
      );
  }, subscriptions);
}
const withHeldTank = (page: Page) => withSubscriptions(page, [HELD_SUBSCRIPTION]);
const standingFoes = (page: Page) =>
  withWorld(page, (world) =>
    world.field.enemies.map((tank: { design: { name: string } }) => tank.design.name),
  );

test('a pasted opponent next to a tank driven from a tried code is kept by a reload', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const driven = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  const foe = tanks.enemy_tanks[0];
  await tryCodeInArena(page, driven.sourceCode);
  await tryCodeInArena(page, foe.sourceCode);
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(driven.name);

  await reloadArena(page);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(driven.name);
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);
  // The address names the driven tank only, and holds no code.
  expect(new URL(page.url()).search).toBe(`?tank=local:${driven.id}`);
  expect(errors).toEqual([]);
});

test('a pasted opponent next to the library\'s "Try" of a followed tank is kept by a reload', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withHeldTank(page);
  await openGame(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await page
    .locator('.subscribed-tank')
    .filter({ hasText: 'Held tank' })
    .getByRole('button', { name: 'Try', exact: true })
    .click();
  await arenaShown(page);
  const foe = tanks.enemy_tanks[0];
  await tryCodeInArena(page, foe.sourceCode);
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);

  await reloadArena(page);
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);
  expect(new URL(page.url()).search).not.toContain('enemy');
  expect(errors).toEqual([]);
});

test('a pasted opponent next to a workshop tank named in the address is kept by a reload', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withHeldTank(page);
  await page.goto('/arena?tank=held&version=2');
  await page.getByRole('button', { name: 'Play' }).click();
  await arenaShown(page);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe('Held tank');
  const foe = tanks.enemy_tanks[0];
  await tryCodeInArena(page, foe.sourceCode);
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);
  expect(new URL(page.url()).search).toBe('?tank=held&version=2');

  await reloadArena(page);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe('Held tank');
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);
  expect(new URL(page.url()).search).toBe('?tank=held&version=2');
  expect(errors).toEqual([]);
});

test('a pasted opponent the player copied to the library is still put back by a reload', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const driven = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  const foe = tanks.enemy_tanks[0];
  await tryCodeInArena(page, driven.sourceCode);
  await tryCodeInArena(page, foe.sourceCode);
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);
  // The same code, copied to the library: its draft ends (the library holds the tank as it is).
  await button(page, 'Enter tank code').click();
  const dialog = page.getByRole('dialog', { name: 'Enter tank code' });
  await dialog.getByRole('textbox', { name: 'Tank code' }).fill(foe.sourceCode);
  await dialog.getByRole('button', { name: 'COPY TO LIBRARY' }).click();
  await expect.poll(async () => (await libraryOf(page)).length).toBe(1);

  await reloadArena(page);
  expect(await withWorld(page, (world) => world.player.design.name)).toBe(driven.name);
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);
  expect(errors).toEqual([]);
});

test('a pasted opponent is not kept once the arena was left', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const driven = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  const foe = tanks.enemy_tanks[0];
  await tryCodeInArena(page, driven.sourceCode);
  await tryCodeInArena(page, foe.sourceCode);
  await expect.poll(() => standingFoes(page)).toEqual([foe.name]);
  // Out to the menu and into the arena again, then a reload: a fresh arena has no opponent.
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await waitForMainMenu(page);
  await enter(page);
  expect(await standingFoes(page)).toEqual([]);
  await reloadArena(page);
  expect(await standingFoes(page)).toEqual([]);
  expect(errors).toEqual([]);
});

// The spawn list also offers the subscribed tanks and the weekly pack's tanks that are marked usable
// as an enemy (plan, workstream F "Opponents"; role rule of workstream G; decision 160).
const follow = (id: string, name: string, code: string, over: Record<string, unknown> = {}) => ({
  id,
  version: 3,
  code,
  name,
  handle: 'ann',
  latestVersion: 3,
  seenVersion: 3,
  uses: 2,
  ...over,
});

test('the spawn list offers followed and weekly-pack tanks marked as an enemy, and spawns them', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const [foeOne, foeTwo] = tanks.enemy_tanks;
  const calls: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https://api-soaptank.wijma.cloud/')) calls.push(request.url());
  });
  await withSubscriptions(page, [
    follow('chosen', 'Followed foe', encodeFixtureBuild(foeOne)),
    follow('driver', 'Followed driver', encodeFixtureBuild(tanks.avatar_defaults[1])),
    follow('both', 'Followed both', encodeFixtureBothRoles(foeTwo)),
    follow('packed', 'Pack foe', encodeFixtureBuild(foeTwo), { pack: '2026-12-07' }),
  ]);
  await openGame(page);
  await enter(page);
  const select = panel(page).getByRole('combobox', { name: 'Enemy' });
  const options = (group: string) => select.locator(`optgroup[label="${group}"] option`);
  // A tank for the player alone is not an opponent; one for both roles is (decision 160).
  await expect(options('Subscribed tanks')).toHaveText(['Followed foe', 'Followed both']);
  await expect(options('Weekly pack')).toHaveText(['Pack foe']);
  await expect(select.locator('optgroup[label="My tanks"]')).toHaveCount(0);
  await expect(select.locator('option', { hasText: 'Followed driver' })).toHaveCount(0);

  for (const id of ['workshop:chosen', 'workshop:both', 'workshop:packed']) {
    await select.selectOption(id);
    await button(page, 'Spawn enemy').click();
  }
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { id: string; avatar: boolean } }) => [
          tank.design.id,
          tank.design.avatar,
        ]),
      ),
    )
    .toEqual([
      ['workshop:chosen', false],
      ['workshop:both', false],
      ['workshop:packed', false],
    ]);
  // The list is made from the profile alone: the only calls are the app's own checks of what the
  // player follows (the tanks still exist, the weekly packs), none is made for a tank to spawn.
  expect(calls.map((url) => new URL(url).pathname).sort()).toEqual(['/exists', '/packs']);
  expect(errors).toEqual([]);
});

test('a followed tank the workshop removed while the arena is open moves to the player’s own tanks in the spawn list', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const [foeOne, foeTwo] = tanks.enemy_tanks;
  let answer: () => void = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/^https:\/\/api-soaptank\.wijma\.cloud\//, async (route) => {
    const url = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname.startsWith('/tanks/'))
      return route.fulfill({ status: 404, headers: cors, body: '{}' });
    if (url.pathname !== '/exists') return route.abort('connectionrefused');
    // The start-up check of removed tanks answers only when the test lets it: after the arena began.
    await answered;
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ exist: ['kept'] }) });
  });
  await page.addInitScript(
    (held) =>
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 10,
          creatorHelpSeen: true,
          tanks: [],
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
          subscriptions: held,
        }),
      ),
    [
      follow('kept', 'Kept foe', encodeFixtureBuild(foeOne)),
      follow('gone', 'Gone foe', encodeFixtureBuild(foeTwo)),
    ],
  );
  await openGame(page);
  await enter(page);
  const select = panel(page).getByRole('combobox', { name: 'Enemy' });
  await expect(select.locator('optgroup[label="Subscribed tanks"] option')).toHaveText([
    'Kept foe',
    'Gone foe',
  ]);
  await select.selectOption('workshop:gone');
  answer();
  // Decision 199: it leaves the subscribed tanks and stays as the player's own tank, which still
  // fights. Decision 209 (2026-12-10): the player is told once, in the notice. (Replaces the
  // expectation of #370 that nothing is said, which pinned the missing message.)
  await expect(select.locator('optgroup[label="Subscribed tanks"] option')).toHaveText([
    'Kept foe',
  ]);
  await expect(page.locator('.address-notice')).toContainText(
    'Gone foe was removed from the workshop. It stays in your library as your own tank.',
  );
  // The arena in view keeps the list its World was made with; the next one lists the player's own
  // tank (a tank of the profile), and it fights.
  await page.goBack();
  await waitForMainMenu(page);
  await enter(page);
  const own = panel(page).getByRole('combobox', { name: 'Enemy' });
  await expect(own.locator('optgroup[label="My tanks"] option')).toHaveText(['Gone foe']);
  await expect(own.locator('optgroup[label="Subscribed tanks"] option')).toHaveText(['Kept foe']);
  await own.selectOption({ label: 'Gone foe' });
  await button(page, 'Spawn enemy').click();
  await expect.poll(() => standingFoes(page)).toContain('Gone foe');
  expect(errors).toEqual([]);
});

test('the spawn list holds nothing of the workshop for a player who follows nothing', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const calls: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https://api-soaptank.wijma.cloud/')) calls.push(request.url());
  });
  await openGame(page);
  await enter(page);
  const select = panel(page).getByRole('combobox', { name: 'Enemy' });
  await expect(select.locator('optgroup[label="Built in"]')).toHaveCount(1);
  await expect(select.locator('optgroup[label="Subscribed tanks"]')).toHaveCount(0);
  await expect(select.locator('optgroup[label="Weekly pack"]')).toHaveCount(0);
  expect(calls).toEqual([]);
  expect(errors).toEqual([]);
});

test('"Try it" with the code of a tank marked for both roles drives it', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const chosen = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  await button(page, 'Enter tank code').click();
  const code = page.getByRole('dialog', { name: 'Enter tank code' });
  await code.getByRole('textbox', { name: 'Tank code' }).fill(encodeFixtureBothRoles(chosen));
  await code.getByRole('button', { name: 'TRY IT' }).click();
  await arenaShown(page);
  // A tank for both roles can be named by either; "try it" drives it, as the arena's address does:
  // the player's tank is the pasted one (a tank from a code has an id made from its build).
  expect(await withWorld(page, (world) => world.player.design.id as string)).toMatch(/^C/);
  expect(await withWorld(page, (world) => world.player.design.avatar as boolean)).toBe(true);
  expect(await withWorld(page, (world) => world.field.enemies.length as number)).toBe(0);
  expect(errors).toEqual([]);
});

test("the arena's code window and its code survive a switch to another app", async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  await button(page, 'Enter tank code').click();
  const code = page.getByRole('dialog', { name: 'Enter tank code' });
  const field = code.getByRole('textbox', { name: 'Tank code' });
  const chosen = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  await field.fill(chosen.sourceCode);

  // Leaving the window pauses the game; the panel goes, the code window stays as it was.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect.poll(() => withWorld(page, (world) => world.mode)).toBe('paused');
  await expect(panel(page)).toHaveCount(0);
  await expect(code).toBeVisible();
  await expect(field).toHaveValue(chosen.sourceCode);
  await expect(code.getByRole('button', { name: 'TRY IT' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('a code window closed while its code is read opens no arena', async ({ page }) => {
  await openGame(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  const code = page.getByRole('dialog', { name: 'Enter tank code' });
  await code.getByRole('textbox', { name: 'Tank code' }).fill(tanks.avatar_defaults[0].sourceCode);
  // The reading waits until the test lets it go on.
  await page.evaluate(() => {
    const real = crypto.subtle.importKey.bind(crypto.subtle) as (...a: unknown[]) => unknown;
    const held = new Promise<void>((release) => Object.assign(window, { releaseCode: release }));
    Object.assign(crypto.subtle, {
      importKey: async (...a: unknown[]) => (await held, real(...a)),
    });
  });
  await code.getByRole('button', { name: 'TRY IT' }).click();
  await code.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(code).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { releaseCode: () => void }).releaseCode());
  await page.waitForTimeout(1000);
  expect(path(page)).toBe('/library');
  await expect(panel(page)).toHaveCount(0);
});

test('an enemy tank of the library is an opponent, a player tank of it is not', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const mine = { ...tanks.enemy_tanks[0], id: 'L10000001', name: 'My opponent' };
  const driven = { ...tanks.avatar_defaults[0], id: 'L10000002', name: 'My driver' };
  await page.addInitScript(
    (designs) =>
      localStorage.setItem('soaptank.profile.v1', JSON.stringify({ version: 1, tanks: designs })),
    [mine, driven],
  );
  await openGame(page);
  await enter(page);
  const enemy = panel(page).getByRole('combobox', { name: 'Enemy' });
  // The built-in roster first, then the library's enemy tanks; no player tank among them.
  await expect(enemy.locator('optgroup')).toHaveCount(2);
  await expect(enemy.locator('optgroup[label="My tanks"] option')).toHaveText(['My opponent']);
  await enemy.selectOption({ label: 'My opponent' });
  await button(page, 'Spawn enemy').click();
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { id: string } }) => tank.design.id),
      ),
    )
    .toEqual([mine.id]);
  expect(errors).toEqual([]);
});

test('enemy fire can be switched off, and Restart clears the field but keeps the switches', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await enter(page);
  const fire = panel(page).getByRole('switch', { name: 'Enemy fire' });
  await expect(fire).toBeChecked();
  await expect(fire).toBeChecked();
  await fire.click();
  await expect(fire).not.toBeChecked();
  await expect(fire).not.toBeChecked();
  await expect(page.locator('.game-canvas')).toBeFocused();
  expect(await withWorld(page, (world) => world.enemyFire as boolean)).toBe(false);

  // A field with an enemy, a target and the player moved away from the middle.
  await button(page, 'Spawn enemy').click();
  await button(page, 'Place target').click();
  await panel(page).getByRole('switch', { name: 'Invulnerable' }).click();
  await expect(readout(page, 'Total damage')).toHaveText('0');
  await page.keyboard.down('d');
  await expect.poll(() => withWorld(page, (world) => world.player.x as number)).toBeGreaterThan(20);
  await page.keyboard.up('d');
  await withWorld(page, (world) => void world.damage(world.player, 5));
  const before = await frames(page);
  expect(before).toBeGreaterThan(0);

  await button(page, 'Restart').click();
  await expect(readout(page, 'Total damage')).toHaveText('–');
  await expect(panel(page).getByRole('switch', { name: 'Enemy fire' })).not.toBeChecked();
  await expect(panel(page).getByRole('switch', { name: 'Invulnerable' })).toBeChecked();
  const field = await withWorld(page, (world) => ({
    enemies: world.field.enemies.length as number,
    x: world.player.x as number,
    y: world.player.y as number,
    full: world.player.life === world.player.maxLife,
    fire: world.enemyFire as boolean,
    frames: world.stats.frames as number,
  }));
  expect(field).toMatchObject({ enemies: 0, x: 0, y: 0, full: true, fire: false });
  expect(field.frames).toBeLessThan(before);
  expect(path(page)).toBe('/arena');
  expect(errors).toEqual([]);
});

test('the panel starts under the weapon panel of a tank with many weapons', async ({ page }) => {
  // The Assassin: three kinds of weapon, a secondary one among them.
  const heavy = tanks.avatar_defaults.find((tank) => tank.id === 'A10000057')!;
  await page.addInitScript(
    (design) =>
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({ version: 1, progression: [design] }),
      ),
    heavy,
  );
  await useRealRenderer(page, { unpainted: true });
  await openGame(page);
  await enter(page);
  expect(await withWorld(page, (world) => world.player.design.id)).toBe(heavy.id);
  // The weapon panel slides in; where the renderer painted it is in stage pixels of the view.
  const painted = (await waitForHud(page)).weapons!;
  const box = (await page.locator('.game-canvas canvas').boundingBox())!;
  const scale = box.width / (await withWorld(page, (world) => world.viewArea.width as number));
  expect(painted.height).toBeGreaterThan(0);
  expect((await panel(page).boundingBox())!.y).toBeGreaterThanOrEqual(
    box.y + (painted.y + painted.height) * scale,
  );
});

for (const [held, width, height] of [
  ['sideways', 844, 390],
  ['upright', 390, 844],
] as const)
  test.describe(`on a phone held ${held}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test('the panel starts folded up top and opens with thumb-sized controls', async ({ page }) => {
      await openGame(page);
      await enter(page);
      // Folded: one button up on the right, out of the way of both thumbs.
      const folded = (await panel(page).boundingBox())!;
      expect(folded.height).toBeGreaterThanOrEqual(44);
      expect(folded.height).toBeLessThanOrEqual(52);
      expect(folded.width).toBeLessThanOrEqual(120);
      expect(folded.x).toBeGreaterThan(width / 2);
      expect(folded.y + folded.height).toBeLessThan(height / 2);
      await button(page, 'ARENA').tap();
      for (const control of await panel(page).locator('button, select').all())
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        await panel(page)
          .locator('dt')
          .first()
          .evaluate((node) => parseFloat(getComputedStyle(node).fontSize)),
      ).toBeGreaterThanOrEqual(14);
      // The tank in the middle stays clear, and the panel ends above the resting 2ND button.
      const open = (await panel(page).boundingBox())!;
      const clearOfTank = open.x >= width / 2 + 20 || open.y + open.height <= height / 2 - 20;
      expect(clearOfTank, JSON.stringify(open)).toBe(true);
      expect(open.y + open.height).toBeLessThanOrEqual(height - 198);
      // What does not fit scrolls under a finger, with the panel's own button staying on top.
      const hidden = () =>
        panel(page)
          .locator('.arena-body')
          .evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop);
      if ((await hidden()) > 1) {
        // Its centre: a pill grows and shrinks round it when it is pressed or hovered (`kit.css`).
        const headerY = async () => {
          const box = (await button(page, 'ARENA').boundingBox())!;
          return box.y + box.height / 2;
        };
        const header = await headerY();
        const session = await page.context().newCDPSession(page);
        // A finger dragged up inside the panel, again until the end is reached.
        const swipe = async () => {
          const finger = { x: open.x + open.width / 4, y: open.y + open.height - 24, id: 1 };
          await touch(session, 'touchStart', finger);
          for (let i = 1; i <= 6; i++) {
            await touch(session, 'touchMove', { ...finger, y: finger.y - 10 * i });
            await page.waitForTimeout(30);
          }
          await touch(session, 'touchEnd');
          return hidden();
        };
        await expect.poll(swipe, { timeout: 15000 }).toBeLessThanOrEqual(1);
        expect(await headerY()).toBeCloseTo(header, 0);
      } else expect(held).toBe('upright');
      await panel(page).getByRole('switch', { name: 'Invulnerable' }).tap();
      await expect(panel(page).getByRole('switch', { name: 'Invulnerable' })).toBeChecked();
      // The chosen pace stands out, also while the finger's last place still counts as hover.
      await button(page, 'Quarter speed').tap();
      // (Dark letters: its sun is painted on the kit's canvas behind them.)
      await expect(button(page, 'Quarter speed')).toHaveCSS('color', 'rgb(64, 43, 0)');
      await expect(button(page, 'Slow motion off')).toHaveCSS('color', 'rgb(239, 251, 251)');
    });

    test('the touch sticks work in the arena, and the panel takes its own touches', async ({
      page,
    }) => {
      await openGame(page);
      await enter(page);
      const session = await page.context().newCDPSession(page);
      const sticks = page.locator('.touch-sticks [data-stick][data-held]');
      const read = () =>
        withWorld(page, (world) => ({
          shots: world.stats.shots as number,
          x: world.player.velocity.x as number,
          y: world.player.velocity.y as number,
        }));
      const steps = async (count: number) => {
        const start = await frames(page);
        await expect.poll(() => frames(page)).toBeGreaterThan(start + count);
      };
      // One thumb in each half, below where the open panel ends when held upright.
      const left = { x: width * 0.24, y: height * 0.68, id: 1 },
        right = { x: width * 0.76, y: height * 0.68, id: 2 };
      await touch(session, 'touchStart', left);
      await touch(session, 'touchStart', left, right);
      await expect(sticks).toHaveCount(2);
      await touch(session, 'touchMove', { ...left, y: left.y + 50 }, { ...right, y: right.y - 50 });
      await expect.poll(async () => (await read()).y).not.toBe(0);
      await expect.poll(async () => (await read()).shots).toBeGreaterThan(0);
      await touch(session, 'touchEnd');
      await expect(sticks).toHaveCount(0);
      await expect.poll(async () => (await read()).y, { timeout: 15000 }).toBe(0);
      await steps(25);

      // A thumb that lands on the panel and drags: no stick, no shot, no movement. Touch is still
      // the device in control, so a stick would be drawn.
      const nothingUnder = async (target: Locator) => {
        await target.scrollIntoViewIfNeeded();
        const box = (await target.boundingBox())!;
        const at = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 3 };
        const before = await read();
        await touch(session, 'touchStart', at);
        await touch(session, 'touchMove', { ...at, y: at.y - 40 });
        await steps(5);
        await expect(sticks).toHaveCount(0);
        await expect(page.locator('.touch-sticks [data-pressed]')).toHaveCount(0);
        expect(await read()).toEqual(before);
        // Cancelled, so that holding is not also a click.
        await touch(session, 'touchCancel');
      };
      await nothingUnder(button(page, 'ARENA'));
      await button(page, 'ARENA').tap();
      for (const target of [
        button(page, 'ARENA'),
        panel(page).locator('dt').first(),
        panel(page).getByRole('combobox', { name: 'Enemy' }),
        button(page, 'Spawn enemy'),
        button(page, 'Tenth speed'),
      ])
        await nothingUnder(target);
      // Nothing was clicked, and the play area still makes a stick with the panel open.
      await expect(button(page, 'Slow motion off')).toHaveAttribute('aria-pressed', 'true');
      await touch(session, 'touchStart', { x: width * 0.24, y: height * 0.9, id: 1 });
      await expect(sticks).toHaveCount(1);
      await touch(session, 'touchEnd');
    });

    test('the resting 2ND button is in view and fires, with the panel folded and open', async ({
      page,
    }) => {
      await openGame(page);
      await enter(page);
      await withWorld(
        page,
        (world, design) => {
          world.secondaryHelpSeen = true;
          world.install(design);
        },
        SHIELDED,
      );
      const session = await page.context().newCDPSession(page);
      // A first thumb on the play area: touch takes over and the button shows.
      await touch(session, 'touchStart', { x: width * 0.2, y: height * 0.9, id: 1 });
      await touch(session, 'touchEnd');
      const circle = page.locator('.touch-sticks .touch-button');
      await expect(circle).toBeVisible();
      for (const state of ['folded', 'open']) {
        if (state === 'open') await button(page, 'ARENA').tap();
        const box = await boxOf(page, '.touch-sticks .touch-button');
        const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        expect(box.x + box.width, state).toBeLessThanOrEqual(width);
        expect(box.y + box.height, state).toBeLessThanOrEqual(height);
        // Nothing of the panel lies over the button, at its middle or toward its rim.
        const covered = await page.evaluate(
          ({ x, y, r }) =>
            [
              [0, 0],
              [-r, 0],
              [r, 0],
              [0, -r],
              [0, r],
            ].filter(([dx, dy]) =>
              document.elementFromPoint(x + dx, y + dy)?.closest('.arena-panel'),
            ).length,
          { ...centre, r: box.width / 2 - 2 },
        );
        expect(covered, state).toBe(0);
        await withWorld(page, (world) => void (world.secondaryCounter = -1));
        await touch(session, 'touchStart', { ...centre, id: 2 });
        await expect(page.locator('.touch-sticks [data-button]')).toHaveAttribute(
          'data-pressed',
          '',
        );
        await expect
          .poll(() => withWorld(page, (world) => world.secondaryCounter as number), {
            message: state,
          })
          .toBeGreaterThan(0);
        await touch(session, 'touchEnd');
      }
    });

    test('a held stick folds the open panel, clear of the button beside the thumb; letting go opens it again', async ({
      page,
    }) => {
      await openGame(page);
      await enter(page);
      await withWorld(
        page,
        (world, design) => {
          world.secondaryHelpSeen = true;
          world.install(design);
        },
        SHIELDED,
      );
      const session = await page.context().newCDPSession(page);
      const fold = button(page, 'ARENA');
      await fold.tap();
      // The mouse and the keyboard leave the panel as it is.
      await page.keyboard.down('KeyD');
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.up('KeyD');
      const open = (await panel(page).boundingBox())!;
      // An aim thumb under the open panel, high enough that its button would reach into it.
      const aim = {
        x: width * 0.77,
        y: open.y + open.height + (held === 'sideways' ? 60 : 40),
        id: 1,
      };
      await touch(session, 'touchStart', aim);
      await expect(page.locator('.touch-sticks [data-stick="aim"][data-held]')).toHaveCount(1);
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
      await expect(panel(page).locator('.arena-body')).toHaveCount(0);
      const box = await boxOf(page, '.touch-sticks .touch-button');
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      // It does reach where the open panel was, and nothing lies over it now.
      if (held === 'sideways') expect(box.y).toBeLessThan(open.y + open.height);
      const folded = (await panel(page).boundingBox())!;
      expect(
        box.x + box.width <= folded.x || box.y >= folded.y + folded.height,
        JSON.stringify({ box, folded }),
      ).toBe(true);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await withWorld(page, (world) => void (world.secondaryCounter = -1));
      await touch(session, 'touchStart', aim, { ...centre, id: 2 });
      await expect(page.locator('.touch-sticks [data-button]')).toHaveAttribute('data-pressed', '');
      await expect
        .poll(() => withWorld(page, (world) => world.secondaryCounter as number))
        .toBeGreaterThan(0);
      await touch(session, 'touchEnd', { ...centre, id: 2 });
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
      await touch(session, 'touchEnd');
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await expect(panel(page).locator('.arena-body')).toBeVisible();
      // The move stick folds it too; a panel the player folded stays folded.
      const move = { x: width * 0.24, y: height * 0.8, id: 3 };
      await touch(session, 'touchStart', move);
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
      await touch(session, 'touchEnd');
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await fold.tap();
      await touch(session, 'touchStart', move);
      await touch(session, 'touchEnd');
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
    });
  });
