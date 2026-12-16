export const KEY = 'soaptank.packs-seen';

/**
 * The newest weekly pack the player had in front of them when they last opened the packs page, on
 * this device (the menu's "NEW" tag follows it; the choice is not part of a profile). None when
 * the player never opened it, or where storage is not there.
 */
export function readPacksSeen(): string | null {
  try {
    const value = localStorage.getItem(KEY);
    return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** Remembers the week on this device; nothing breaks where storage fails (it is new again next time). */
export function rememberPacksSeen(week: string) {
  try {
    localStorage.setItem(KEY, week);
  } catch {
    // The tag then clears for this session only.
  }
}
