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

/**
 * Whether the start screen takes a ready update by itself. Only when loading is stuck there: files
 * of this version that the server no longer has never come in, and the main menu, where the update is
 * offered, cannot be reached. No run goes in this window then (one in another window keeps its
 * version), and nothing is unsaved. Not over an open report, whose draft would be lost.
 */
export function takesUpdateAtStart(state: {
  updateReady: boolean;
  onStartScreen: boolean;
  stuck: boolean;
  dialogOpen: boolean;
}) {
  return state.updateReady && state.onStartScreen && state.stuck && !state.dialogOpen;
}

/** Whether the "update ready" notice shows. */
export function showsUpdateNotice(state: Shell & { updateReady: boolean }) {
  return state.updateReady && mayReloadForUpdate(state);
}
