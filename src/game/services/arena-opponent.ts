/**
 * The arena's pasted opponent for a reload (`core/arena-opponent.ts`): one text in the tab's own
 * `sessionStorage`, so it survives a reload and goes with the tab. Nothing here throws: a store
 * that cannot be read or written keeps nothing, and the reload then shows no opponent.
 */
export const KEY = 'soaptank.arena-opponent.v1';

export function readArenaOpponent(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeArenaOpponent(text: string): void {
  try {
    sessionStorage.setItem(KEY, text);
  } catch {
    // No store: nothing to keep.
  }
}

export function clearArenaOpponent(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // No store: nothing kept.
  }
}
