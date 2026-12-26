import { expect, type Page } from '@playwright/test';
import { waitForMainMenu } from '../main-menu';
import {
  fieldClears,
  fixNextRunSeed,
  isCrossing,
  letPilotPlay,
  pilotStandsStill,
  playedFrames,
} from './pilot';

/** A fixed world. Tried seeds all reach the goals; this one reaches them early for the bot. */
const RUN_SEED = 185;
/**
 * Time all play goals of one page share, counted from the start of the first goal (so the
 * dialogs between goals count too). Locally the first to the last goal takes 20-25 s and the
 * whole journey 33-38 s. With the CPU throttled 20 times (slower than the CI runners usually
 * are) they take about 104 s and 130-145 s. The play journey is therefore marked slow, which
 * gives it 180 s. What the budget leaves of that covers the rest, so a slow run
 * fails here, naming the goal, before the test timeout cuts it off.
 */
const PLAY_BUDGET = 120000;
const playDeadlines = new WeakMap<Page, number>();
/** How long a paused game is watched to show that it stands still. */
const PAUSE_OBSERVATION = 500;

const tankHealth = (page: Page) => page.getByLabel('Tank health');
const mapDescription = (page: Page) => page.locator('#map-description');
const pausedDialog = (page: Page) => page.getByRole('dialog', { name: 'Paused', exact: true });
const upgradeDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });

/**
 * Main menu Enemy sources (New game when there is a saved run), then the sources dialog: Play
 * itself starts a run at once now (quick play), so the dialog is reached through its own button.
 */
async function startRun(page: Page, savedAvatars: boolean, replaces = false) {
  if (replaces) {
    await page.getByRole('button', { name: 'New game', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Start a new game?', exact: true })
      .getByRole('button', { name: 'NEW GAME', exact: true })
      .click();
  } else await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  const sources = page.getByRole('dialog', { name: 'Enemy sources' });
  const saved = sources.getByRole('checkbox', { name: 'Use saved avatars from previous game' });
  if (savedAvatars) await saved.check();
  else if (await saved.isChecked()) await saved.uncheck();
  await fixNextRunSeed(page, RUN_SEED);
  await sources.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expectRunStarted(page);
}

async function expectRunStarted(page: Page) {
  // The canvas of a run is as large as the window now, and a shared or busy machine is slow to
  // start its renderer: it gets a longer wait than the default.
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await expect(tankHealth(page)).toBeAttached();
}

/** Main menu Continue: the saved run goes on. */
export async function continueSavedRun(page: Page) {
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expectRunStarted(page);
}

/** New game over a saved run, with the saved progression (the avatars). */
export const replaceRunKeepingAvatars = (page: Page) => startRun(page, true, true);

/** Where the map says the tank is. */
export async function playerFieldPosition(page: Page) {
  return (await mapDescription(page).textContent())!.match(/Position \(-?\d+, -?\d+\)/)![0];
}

export const startNewGame = (page: Page) => startRun(page, false);
/** Today this restores the saved progression (the avatars), not the world. */
export const continueWithSavedAvatars = (page: Page) => startRun(page, true);

/** The first time a tank has a secondary weapon the game explains it; the player closes it. */
async function closeSecondaryHelpIfOpen(page: Page) {
  const help = page.getByRole('dialog', { name: 'Secondary weapon help', exact: true });
  if (await help.isVisible())
    await help.getByRole('button', { name: 'Close secondary weapon help' }).click();
}

/** Let the bot play until `reached` holds, within what is left of the page's play budget. */
async function playUntil(
  page: Page,
  goal: string,
  reached: () => Promise<boolean>,
  standStillAfterClears?: number,
) {
  let deadline = playDeadlines.get(page);
  if (deadline === undefined) playDeadlines.set(page, (deadline = Date.now() + PLAY_BUDGET));
  const left = deadline - Date.now();
  const budget = `${PLAY_BUDGET / 1000} s play budget`;
  if (left <= 0) throw new Error(`No play time left to reach "${goal}": the ${budget} is spent.`);
  await letPilotPlay(
    page,
    () =>
      expect
        .poll(
          async () => {
            await closeSecondaryHelpIfOpen(page);
            return reached();
          },
          {
            message: `The bot did not reach "${goal}" in the ${(left / 1000).toFixed(1)} s left of its ${budget}`,
            timeout: left,
            intervals: [250],
          },
        )
        .toBe(true),
    standStillAfterClears,
  );
}

/**
 * Play until the tank has arrived in a neighbouring field. The map names the new field as
 * soon as the crossing starts, so the crossing must be over as well.
 */
export async function playUntilNextField(page: Page) {
  const before = await mapDescription(page).textContent();
  const position = before!.match(/Position \(-?\d+, -?\d+\)/)![0];
  await playUntil(
    page,
    'the next field',
    async () =>
      !(await mapDescription(page).textContent())!.includes(position) && !(await isCrossing(page)),
  );
}

const STEPS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;
/** Hold one key (a KeyboardEvent code) and expect the tank to drive into the next field that way. */
export async function expectKeyDrivesTank(page: Page, key: string, direction: keyof typeof STEPS) {
  const [, col, row] = (await mapDescription(page).textContent())!
    .match(/Position \((-?\d+), (-?\d+)\)/)!
    .map(Number);
  const [dx, dy] = STEPS[direction];
  await page.locator('.game-canvas').focus();
  await page.keyboard.down(key);
  try {
    await expect(mapDescription(page)).toContainText(`Position (${col + dx}, ${row + dy})`, {
      timeout: 20000,
    });
  } finally {
    await page.keyboard.up(key);
  }
}

export async function playUntilUpgradeOffered(page: Page) {
  await playUntil(page, 'an upgrade offer', () => upgradeDialog(page).isVisible());
}

/** Choose the first tank the upgrade offers and return its name. */
export async function chooseUpgrade(page: Page) {
  const choice = upgradeDialog(page)
    .getByRole('button', { name: /^Choose / })
    .first();
  const name = (await choice.getAttribute('aria-label'))!.replace(/^Choose /, '');
  await choice.click();
  await expect(upgradeDialog(page)).toHaveCount(0);
  return name;
}

/**
 * Play until the run completes a field, then stand still in it. The completed field must have
 * held living enemies, so an empty field that completes on entry does not count as a clear.
 */
export async function playUntilFieldCleared(page: Page) {
  const before = (await fieldClears(page)).length;
  // The pilot stops fighting at the clear itself: a slow page may notice it only after the
  // tank left. It keeps the keys until the tank is parked, since a tank let go near the wall
  // coasts into the next field.
  await playUntil(
    page,
    'a cleared field with the tank parked in it',
    async () => (await fieldClears(page)).length > before && (await pilotStandsStill(page)),
    before + 1,
  );
  const [clear] = (await fieldClears(page)).slice(before);
  expect(clear.heldEnemies, 'the cleared field held enemies before it was cleared').toBe(true);
}

/** From level one on, clearing a field slides in the edit control. */
export async function expectTankCanBeEdited(page: Page) {
  await expect(page.getByRole('button', { name: 'Edit your tank', exact: true })).toBeEnabled();
}

export async function expectPlayerTank(page: Page, name: string) {
  await expect(tankHealth(page)).toContainText(`${name}:`);
}

export async function playerTankName(page: Page) {
  const text = (await tankHealth(page).textContent())!;
  return text.slice(0, text.lastIndexOf(':'));
}

async function openPauseMenu(page: Page) {
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(pausedDialog(page)).toBeVisible();
}

/** Pause, and expect the game to stand still while the pause menu is open. */
export async function pauseGame(page: Page) {
  await openPauseMenu(page);
  const frames = await playedFrames(page);
  // Proving that nothing happens needs a short watch; at 50 frames a second it spans ~25 frames.
  await page.waitForTimeout(PAUSE_OBSERVATION);
  expect(await playedFrames(page), 'the game stands still while paused').toEqual(frames);
}

/** Resume, and expect the same run to go on. */
export async function resumeGame(page: Page) {
  const paused = await playedFrames(page);
  await pausedDialog(page).getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(pausedDialog(page)).toHaveCount(0);
  await expect
    .poll(async () => (await playedFrames(page)).frames, {
      message: 'the game runs again after resuming',
    })
    .toBeGreaterThan(paused.frames);
  expect((await playedFrames(page)).run, 'resuming goes on with the paused run').toBe(paused.run);
}

export async function quitToMainMenu(page: Page) {
  await openPauseMenu(page);
  await pausedDialog(page).getByRole('button', { name: 'Main menu', exact: true }).click();
  await waitForMainMenu(page);
}
