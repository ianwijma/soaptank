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

/**
 * Whether the centred "update available" dialog shows: where the notice would, once per version.
 * After it is dismissed only the corner notice shows for that version.
 */
export function showsUpdateDialog(
  state: Shell & { updateReady: boolean },
  version: string,
  dismissed: string | null,
) {
  // Without a known version the corner notice stands alone: nothing could be remembered.
  return showsUpdateNotice(state) && version !== '' && dismissed !== version;
}

/** Whether the "update ready" notice shows. */
export function showsUpdateNotice(state: Shell & { updateReady: boolean }) {
  return state.updateReady && mayReloadForUpdate(state);
}
