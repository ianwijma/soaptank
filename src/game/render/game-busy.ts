/**
 * Whether the game is drawing a new picture every frame (a run is playing) right now. The tank
 * picture maker reads it: with a game loop behind it the maker spreads its work (one gun texture
 * a turn), with none (a library page, the upgrade menu's held picture) it does several. Render
 * only; no rule reads it.
 */
let lastDraw = -Infinity;

/** How long after a built picture the game still counts as busy, in ms. */
export const GAME_BUSY_MS = 250;

/** The renderer built a new picture for the game just now. */
export function markGameDraw(now = performance.now()): void {
  lastDraw = now;
}

export function gameBusy(now = performance.now()): boolean {
  return now - lastDraw < GAME_BUSY_MS;
}
