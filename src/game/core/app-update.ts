/**
 * Whether the "update ready" notice shows. It never shows during a run (docs/v2-plan.md,
 * section 2), and outside one only on the main menu with nothing open over it: a reload loses
 * nothing there.
 */
export function showsUpdateNotice(state: {
  updateReady: boolean;
  runInProgress: boolean;
  onMainMenu: boolean;
}) {
  return state.updateReady && !state.runInProgress && state.onMainMenu;
}
