type Shell = {
  runInProgress: boolean;
  onMainMenu: boolean;
  /** The profile could not be written, so progress may be held in memory only. */
  unsaved: boolean;
};

/**
 * Whether the page may be reloaded for a new version: never during a run, otherwise only on the
 * main menu with nothing open over it (the maintainer's decisions, 2026-12-04), and not while a
 * reload would lose progress that could not be saved.
 */
export function mayReloadForUpdate(shell: Shell) {
  return !shell.runInProgress && shell.onMainMenu && !shell.unsaved;
}

/** Whether the "update ready" notice shows. */
export function showsUpdateNotice(state: Shell & { updateReady: boolean }) {
  return state.updateReady && mayReloadForUpdate(state);
}
