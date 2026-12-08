# TEMPORARY: step 9 hand-over (delete before the next pull request is committed)

Written 2026-12-08, before a machine restart. This file exists only so the remaining work of
step 9 (Community track, `docs/v2-plan.md` section 8) survives if the working thread is lost.
**Remove it before committing the first next pull request. It must never reach `develop`.**

## Where things stand

- `develop` at `74d038e` (merge of #327). Checks on develop were green at the last audit.
- Step 9 is **not** marked done. The close-out audit (docs PR #325) found gaps; they are listed below.
- Decisions 1 to 171 of this step are in `docs/v2-plan.md` section 2. Decisions 172 to 174 are only in this file.
- Working notes (decision record, lane reports, mockups, pictures, the audit) are outside the repo:
  `/home/ian/soaptank-step9-scratchpad-backup/` (start with `RESUME.md`, `step9-decisions.md`,
  `step9-closeout-audit.md`, `workshop-brief.md`, `lane-brief.md`).

## Decisions not yet in the plan

| # | Topic | Decision (maintainer, 2026-12-08) |
|---|---|---|
| 172 | "Enter tank code" | Not in the main menu. A pill in the workshop page header. |
| 173 | Pack as an enemy source | The Enemy sources screen gets an own "Weekly pack" tile, switched on and off apart from "Subscribed tanks". Tanks with the pack mark fight through this tile; a tank that became a normal subscription (keep tick, or the player picked a version) counts under "Subscribed tanks". |
| 174 | Per-tank version cap | UNCONFIRMED reading by the lead: "10 a day" per account is the only cap; no extra cap per tank. |

## Work left

| # | Gap (audit table 0) | State | Next step |
|---|---|---|---|
| 1 | Play button in the editor (F7) | Done, merged #327 | none |
| 2 | Pasted workshop link opens the tank page (D4) | PR #326 open, branch `t3/gapA1-paste-reference` (526ca9e), CI green, review fixes in | Merge `develop` in (it conflicts), `bun run check`, wait for CI, merge |
| 3 | "Open in editor" in the Enter tank code window of library and arena (D4) | Not started | After #326 is merged |
| 4 | Share gives the workshop link of a published tank; arena share link (D5, F5) | PR #328 open, branch `t3/gapA3-share-link` (c665cd1, WIP) | Rerun the e2e specs for the review fixes, post the review outcome, merge `develop`, CI, merge. Two review findings left open (roles-only change, run-mode wording) |
| 5 | `enemy=<id>` in the arena address (F5, decision 3) | Branch `t3/gapA4-enemy-address` (d2fc059, WIP), no PR | Merge `develop`, rewrite the "Fight it" e2e assertion, add an e2e spec, add `enemy=` to the arena share link after #328, picture, PR |
| 6 | "NEW" tag on the menu's Workshop button for a new pack week (G12) | Branch `t3/gapB-g12-menu-new-tag` (70fa963, WIP), no PR | Answer the question below first, then review, picture, PR |
| 7 | "Enter tank code" pill in the workshop header (decision 172) | Not started | Opens the existing window; do not change the window |
| 8 | "Weekly pack" tile on the Enemy sources screen (decision 173) | Not started | Replace the "Coming with the workshop" placeholder; the test that pins the placeholder gets a named replacement |

Two leftover checkouts on disk from the stopped lanes: `gapB-g12`, `gapB-before` (remove after their work is merged).

## Question waiting for the maintainer

Gap 6: as built, the game asks the server about a new pack only for a player who opened the packs page
before or holds a pack, so a brand-new player sees no "NEW" tag. Showing it to everyone means the game
calls the server for every player, and six specs that say "the game calls the server for nothing" change. Which?

## After the gaps

1. Run the close-out audit again: every plan row of step 9 against `develop`, the tests named around
   plan lines 773 to 776, checks on the newest `develop`.
2. One docs PR: decisions 172 to 174 into the plan; the step 9 line in section 8 becomes
   "Done on <date> (pull requests #a to #b)" only if the audit is clean.
3. Stays open at close-out and must be stated there, not fixed in this step:
   - recorded-run replays are switched off (issue #145);
   - original Bubble Tanks codes; tier 7 and 8 caps (step 12); real terms text;
   - a real Discord login was never tested; the real-phone check; whether the maintainer played a session;
   - going live is done by the maintainer's homelab agent (`docs/deployment.md`);
   - the common UI elements overhaul is step 13;
   - known flaky: "mixed mode picks uniformly" (5 s timeout), browser slice 11 near its time limit (issue #142).

## Rules for whoever continues

- Do only step 9; start nothing from a later step; invent no decision the plan does not record.
- Files are changed only with the file tools, never through the shell. Small pull requests, second review,
  merge only on a green "Rules, build and browser" check. Never weaken a test.
- Never put a Discord id, a secret, or the path of a secret file into the repo.
- The roadmap artifact is updated by the maintainer.
