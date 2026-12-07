// The browser specs that still run against the OLD tank creator (plan, workstream E, step 9, rows
// E21 and E22). The new editor is the editor everywhere; these specs run in their own Playwright
// project with the old creator's cookie (`soaptank-creator=old`, `core/editor-layout.ts`).
//
// E22 empties this list: each spec is retired (with the new-editor test that guards the same
// behaviour named in the pull request and in the plan's "Tests retired or rewritten" table) or moved
// to the new editor, and the old creator, this list and the cookie are deleted.

/** The spec files (names in `e2e/`) that run with the old creator. */
export const LEGACY_CREATOR_SPECS = [
  'app-frame.spec.ts',
  'body-motion.spec.ts',
  'creator-alert.spec.ts',
  'creator-control-components.spec.ts',
  'creator-controls.spec.ts',
  'creator-coordinate-state.spec.ts',
  'creator-details-art.spec.ts',
  'creator-drag.spec.ts',
  'creator-enemy-stat-rules.spec.ts',
  'creator-enemy-stats.spec.ts',
  'creator-guide.spec.ts',
  'creator-medal.spec.ts',
  'creator-palette-tabs.spec.ts',
  'creator-palette.spec.ts',
  'creator-part-details.spec.ts',
  'creator-part-motion.spec.ts',
  'creator-point.spec.ts',
  'creator-preview.spec.ts',
  'creator-release-adapters.spec.ts',
  'creator-release-order.spec.ts',
  'creator-save-dialog.spec.ts',
  'creator-save.spec.ts',
  'creator-selection-info.spec.ts',
  'creator-stats.spec.ts',
  'creator-text.spec.ts',
  'creator-transform.spec.ts',
  'creator-validation.spec.ts',
  'creator.spec.ts',
  'edit-flow.spec.ts',
  'editor-session.spec.ts',
  'enter-tank-code.spec.ts',
  'feedback.spec.ts',
  'game.spec.ts',
  'mobile-page.spec.ts',
  'music-lifecycle.spec.ts',
  'palette.spec.ts',
  'part-snapshots.spec.ts',
  'parts.spec.ts',
  'placement.spec.ts',
  'press-hold.spec.ts',
  'profile-class.spec.ts',
  'secondary-help.spec.ts',
  'share.spec.ts',
  'shield-turret-reachability.spec.ts',
  'tank-address.spec.ts',
  'tank-viewer.spec.ts',
  'tap-hints.spec.ts',
  'unlock-retention.spec.ts',
  'upgrade-backdrop.spec.ts',
  'upgrade-screen.spec.ts',
  'viewer-art-components.spec.ts',
  'viewer-guide.spec.ts',
  'viewer-save.spec.ts',
  'viewer-sort-statistics.spec.ts',
  'wide-panels.spec.ts',
  // New on develop while this row was open: it reaches the Tank viewer through the old creator.
  'workshop-offline.spec.ts',
];

/** Playwright's storage state with the old creator's cookie (a cookie has no port). */
export const LEGACY_CREATOR_STATE = {
  cookies: [
    {
      name: 'soaptank-creator',
      value: 'old',
      domain: 'localhost',
      path: '/',
      expires: -1,
      httpOnly: false,
      secure: false,
      sameSite: 'Lax' as const,
    },
  ],
  origins: [],
};
