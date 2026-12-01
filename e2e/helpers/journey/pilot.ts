import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { DEFAULT_SETTINGS } from '../../../src/game/core/constants';
import type { World } from '../../../src/game/simulation/world';
import type { PilotKeys } from './pilot-browser';

type PilotWindow = Window & {
  __soapTankJourneyPilot?: {
    world(): World | undefined;
    played(): { run: number; frames: number } | undefined;
    crossing(): boolean;
    standsStill(): boolean;
    fieldClears(): { heldEnemies: boolean }[];
    start(keys: PilotKeys, speed: number, standStillAfterClears?: number): void;
    stop(): void;
  };
};

let bundle: string | undefined;
/** The playthrough bot's pilot, bundled for the page once per test run. */
function pilotBundle() {
  bundle ??= execFileSync(
    'bun',
    // Playwright runs from the repository root, like the other helpers that call Bun.
    ['build', resolve('e2e/helpers/journey/pilot-browser.ts'), '--target=browser', '--format=iife'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return bundle;
}

async function installPilot(page: Page) {
  const installed = await page.evaluate(() => !!(window as PilotWindow).__soapTankJourneyPilot);
  // Evaluated through the debugger, so the page's own script policy does not apply.
  if (!installed) await page.evaluate(pilotBundle());
}

/**
 * How many times faster than real time the game clock runs while the bot plays. Measured
 * locally with Efficiency Mode on: 48 s for the whole play journey at 1, 31 s at 2, 26 s at 3.
 * Kept at 2 to leave headroom on slower runners, where a busy page simply runs fewer frames:
 * below about 20 browser frames a second the stage's 100 ms catch-up cap limits it anyway.
 */
const PILOT_CLOCK_SPEED = 2;

/**
 * The bot plays with the default movement keys until `done` resolves, then lets go. Given
 * `standStillAfterClears`, it lets go as soon as that many field clears are seen (see
 * `fieldClears`), without waiting for `done`.
 */
export async function letPilotPlay(
  page: Page,
  done: () => Promise<unknown>,
  standStillAfterClears?: number,
) {
  await installPilot(page);
  const keys: PilotKeys = {
    up: DEFAULT_SETTINGS.h1,
    down: DEFAULT_SETTINGS.h2,
    left: DEFAULT_SETTINGS.h3,
    right: DEFAULT_SETTINGS.h4,
  };
  await page.evaluate(
    ([keys, speed, clears]) =>
      (window as PilotWindow).__soapTankJourneyPilot!.start(keys, speed, clears ?? undefined),
    [keys, PILOT_CLOCK_SPEED, standStillAfterClears ?? null] as const,
  );
  try {
    await done();
  } finally {
    await page.evaluate(() => (window as PilotWindow).__soapTankJourneyPilot?.stop());
  }
}

/**
 * Simulation frames the current run has played, as the run's own statistics count them, and
 * a number that names the run. Fails when the page holds no run: a pause is only shown by
 * the same run standing still.
 */
export async function playedFrames(page: Page) {
  await installPilot(page);
  const played = await page.evaluate(() =>
    (window as PilotWindow).__soapTankJourneyPilot!.played(),
  );
  if (!played) throw new Error('The page holds no running game to count frames of.');
  return played;
}

/** Whether the tank is between two fields. */
export async function isCrossing(page: Page) {
  await installPilot(page);
  return page.evaluate(() => (window as PilotWindow).__soapTankJourneyPilot!.crossing());
}

/** Whether the pilot has parked the tank in the middle of the cleared field (see `letPilotPlay`). */
export async function pilotStandsStill(page: Page) {
  await installPilot(page);
  return page.evaluate(() => (window as PilotWindow).__soapTankJourneyPilot!.standsStill());
}

/**
 * Field completions seen since the pilot was installed on this page, in order. Each tells
 * whether the completed field held living enemies before it was cleared.
 */
export async function fieldClears(page: Page) {
  await installPilot(page);
  return page.evaluate(() => (window as PilotWindow).__soapTankJourneyPilot!.fieldClears());
}

/**
 * Fix the seed of the next run. The world takes its seed from the first random number drawn
 * when the run starts, so the draw is fixed only for the click that starts the run.
 */
export async function fixNextRunSeed(page: Page, seed: number) {
  await page.evaluate((seed) => {
    const native = Math.random;
    const arm = () => {
      window.removeEventListener('click', arm, true);
      Math.random = () => {
        Math.random = native;
        return (seed + 0.5) / 0xffffffff;
      };
      // Anything left unused after the click hands Math.random back.
      setTimeout(() => (Math.random = native));
    };
    window.addEventListener('click', arm, true);
  }, seed);
}
