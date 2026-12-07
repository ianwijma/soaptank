# Safety net

The record of phase 1 of [the plan](v2-plan.md) (section 5): what the tests did before Soap Tank changed the game.

## Baseline

Every test was run once on the repository's first commit, `fdd3922`, on 2026-12-01. The machine was a 16-core Linux desktop with the system Chrome, one Playwright worker, as `playwright.config.ts` sets it.

| Suite         | Command            | Result                               | Time                                                          |
| ------------- | ------------------ | ------------------------------------ | ------------------------------------------------------------- |
| Rule tests    | `bun run check`    | 1,215 passed, 0 failed, in 157 files | 13 s, type check included                                     |
| Browser tests | `bun run test:e2e` | 150 passed, 0 failed, in 111 files   | 16.2 minutes: 940 s of tests, the rest the build and start-up |

The browser run set `SOAPTANK_PLAYTHROUGH_LONG_RUN=1`, as CI does. The bot playthrough took 204 s, so it would also have fitted the local 5-minute budget.

**Flaky tests: none found, none set aside.** Playwright retries nothing here, so a flaky test shows as a failure, and there was none. One run cannot prove a test stable, so the CI history counts as well:

- **One worker.** Every finished CI run of the full browser suite on `develop` and on pull requests up to `8481607` passed.
- **Two workers per slice,** a separate trial that is not part of the baseline. Three of five CI runs failed on timing, in seven tests across six files (`docs/delivery.md`). It shows that the browser tests fail on timing under that setup. It says nothing about one worker.

**Seen once since.** On 2026-12-02 `e2e/creator-palette-tabs.spec.ts` failed one CI run of pull request #31 on its tab paint comparison and passed when the same commit ran again. The change did not touch the editor.

This does not rule out a test that fails now and then on one worker. If a test turns flaky later, it is fixed, or set aside with a note here. A flaky test of the editor or the tank viewer is set aside, not fixed (plan, section 5).

**Slowest browser tests** in the baseline run. The other 135 tests took under 11 s each.

| Test file                      | Test                                        |       Seconds |
| ------------------------------ | ------------------------------------------- | ------------: |
| `playthrough.spec.ts`          | fresh game reaches the boss and win         |         204.0 |
| `secondary-help.spec.ts`       | secondary help pauses on avatar replacement |          23.2 |
| `upgrade-presentation.spec.ts`[^upgrade] | upgrade screen three-card geometry          |          17.9 |
| `game.spec.ts`                 | smoke path                                  |          17.5 |
| `edit-flow.spec.ts`            | edit slider                                 |          16.3 |
| `creator-point.spec.ts`[^creator] | public drag exports (two tests)          | 16.0 and 13.5 |
| `settings-session.spec.ts`     | live FPS and saved preference               |          15.0 |
| `pause-flow.spec.ts`           | pause and Info share transition frames      |          14.4 |
| `settings-screen.spec.ts`      | paused settings                             |          14.2 |
| `creator-enemy-stats.spec.ts`[^creator] | enemy info defaults and sliders    |          13.6 |
| `upgrade-defaults.spec.ts`[^upgrade] | exact upgrade defaults                      |          13.6 |
| `pause-bitmap.spec.ts`[^pause] | pause captures once                         |          12.4 |
| `creator-alert.spec.ts`[^creator] | empty-save alert                         |          12.3 |
| `upgrade-loading.spec.ts`[^upgrade] | missing default retains loading             |          11.9 |

[^pause]: `pause-bitmap.spec.ts` was retired in workstream A and replaced by `pause-backdrop.spec.ts`.

[^creator]: `creator-point.spec.ts` replayed recorded drags of the old creator, which rounded to twentieths. It was retired in E22f with the old creator; the new editor rounds to hundredths. `creator-enemy-stats.spec.ts` pinned the old Enemy Info panel and `creator-alert.spec.ts` its modal alert; both were retired in E22g. The replacements are named in the plan's table "Tests retired or rewritten" (`docs/v2-plan.md`, rows E22f and E22g).

[^upgrade]: The `upgrade-presentation`, `upgrade-defaults` and `upgrade-loading` specs pinned the three-card, artwork-based upgrade screen. They were retired in H6d (#197) with that screen, together with the upgrade-picture test of `offscreen-sharpness.spec.ts` (the portrait test stays). `upgrade-defaults` and `upgrade-loading` were engine tests. The replacements are named one by one in the plan's table "Tests retired or rewritten" (`docs/v2-plan.md`): `upgrade-screen.spec.ts` for the screen, its Tab order, its input while it opens and the sharpness of its pictures, `tests/upgrade-offers.test.ts` for the newest saved avatar rule, `tests/suggested.test.ts` for an upgrade with nothing to suggest.

CI is faster than this run because it splits the browser suite over many machines and runs the bot playthrough in a job of its own (`docs/delivery.md`). Since the first commit, phase 0 made the bot playthrough faster (commit `db214ea` records 1.6 minutes to 26 seconds locally); no other test changed.

## Coverage map

Measured on 2026-12-01 with `bun test tests --coverage`, before any test was added. Bun reports only the files a test loads, so the files no test loads are listed apart.

| Measure                       | Value |
| ----------------------------- | ----- |
| TypeScript files under `src`  | 222   |
| Loaded by a rule test         | 153   |
| Lines reached in loaded files | 97.1% |
| Functions reached in them     | 93.8% |

The two percentages are Bun's totals, which also count 16 loaded helper files under `tests` and `tools`.

**Loaded, but least reached** (lines):

| File                                    | Lines reached | What it is                  |
| --------------------------------------- | ------------: | --------------------------- |
| `src/game/assets/svg-mask.ts`           |            0% | Artwork masks               |
| `src/game/assets/part-art.ts`           |            9% | Stand-in artwork painting   |
| `src/game/assets/asset-pack.ts`         |           58% | Artwork loading and caching |
| `src/game/services/win-screen.ts`       |           69% | Win screen                  |
| `src/game/render/effect-projection.ts`  |           71% | Effect drawing              |
| `src/game/simulation/editor-palette.ts` |           72% | Editor palette rules        |
| `src/game/core/math.ts`                 |           74% | Random numbers and helpers  |

**Not loaded by any rule test: 69 files.**

- **64 are in `src/app`, `src/components` and `src/game/render`:** React components and Pixi drawing code. The rule tests import no React component; the browser tests run this code.
- **`src/game/core/input.ts`** (now `src/game/services/game-input.ts`; 134 lines): keyboard and pointer input. Now covered, see below.
- **`src/game/assets/class-measurement.ts`** (42 lines): the editor's tier measurement from drawn artwork. Left alone then; the numeric calculation replaced it and the file was deleted in the change that made today's creator take its tier and enemy stats from the build.
- **`src/game/services/menu-pointer.ts`** (79 lines) and **`src/game/services/extensions.ts`** (25 lines): menu pointer handling and the offline stub for online services.
- **`src/game/core/types.ts`**: types only.

High line coverage does not mean the behavior is pinned: a line can run in a test that asserts nothing about it. The tests below were added where Soap Tank cuts deepest (plan, section 5). They pin what the code does today and change nothing in `src`.

| Area    | Test file                       | What is pinned                                                                                                                                                                                            |
| ------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input   | `tests/input.test.ts`           | Which keys and buttons fill which field of the per-step input record, rebinding, pointer mapping to the stage and zoom, pause and lock presses, clearing on blur, ignored keys in form fields and dialogs |
| Profile | `tests/profile-storage.test.ts` | The exact record under `soaptank.profile.v1`, save then load, the reset on bad or mismatched data, load limits, failed saves, design import and export                                                    |

After these, `input.ts` and `profile.ts` have every line reached. The table is as of phase 1: the zoom setting it names was removed in workstream A, and `tests/input.test.ts` now checks that the draw size does not change the aim.

**Movement and facing, wave and roster selection.** These lines were already reached; the tests add exact numbers.

| Area                      | Test file                        | What is pinned                                                                                                                                                                                    |
| ------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Movement and facing       | `tests/player-movement.test.ts`  | Per tier: acceleration, top speed, coast-down and steps to stop. One top speed in every direction, turning, opposite keys, reversing, the sticky slow-down. Tiers 1 to 3 face the aim; tiers 4 to 6 turn with their movement |
| Wave and roster selection | `tests/roster-selection.test.ts` | For fixed seeds: the roster's batches by name, with and without a saved enemy tank, the rolled waves by distance, the distance band edges, the fallbacks, and the first field of a new world      |

**Found while pinning.** Today's behavior where the plan's description (workstream B) is short or differs. The tests pin the code; nothing was changed.

- **Turn rate of tiers 4 to 6.** It is the length of the current velocity ÷ 4 degrees per step, not the tier speed ÷ 4. A diagonal turned faster until step 8 gave every direction one top speed. The plan's 34° and 22° per second hold at full speed, at 50 steps per second.
- **Coast-down snap.** A coasting speed that drops below 0.5 stops at once. That is why a tier 1 tank stops in 62 steps from top speed.
- **Opposite keys.** Holding left and right together keeps the current speed, with no coast-down. The speed cap still applies.
- **Repeat batch.** The roster's repeating batch loads only on an exact multiple of 15 visited fields, at distance 30 or more.
- **"Local" enemy sources.** The roster and the wave roll decide that local tanks exist from the length of the list they are given, avatars included. The game removes avatars before it creates the world (`src/components/game-shell.tsx`), so players do not meet this. Not pinned.

## Player journeys

A journey is a browser test written as what a player does, against the shipped app and its own artwork. The files are `e2e/journey-*.spec.ts`. They run with the rest of the browser suite, so on every pull request that changes code. A change to documents only skips the browser jobs (`docs/delivery.md`).

| Journey  | File                       | What the player does                                                                                                                                                                                   | Local time |
| -------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------: |
| Editor   | `journey-editor.spec.ts`   | Builds a tank in the editor, saves it, finds it in My tanks, reloads the page, finds it again and loads it back into the editor                                                                        |       16 s |
| Play     | `journey-play.spec.ts`     | Starts a game, plays into the next field, pauses and resumes, plays until an upgrade is offered and takes it, clears a field, quits to the menu, reloads the page and continues with the saved avatars |       36 s |
| Settings | `journey-settings.spec.ts` | Changes four settings and rebinds "move right", reloads the page, finds them all kept, and drives the tank with the new key                                                                            |       11 s |

- **Helpers hold the screen.** A journey file has no selectors, coordinates or storage keys. Those live in `e2e/helpers/journey/`. When Soap Tank replaces a screen, the helpers change and the journey stays.
- **Marked engine** in `tests/test-kinds.json`: a failing journey means something broke for the player.

**How the play journey plays.** A player needs about a minute to reach an upgrade and clear a field, so the journey lets the bot's pilot (`tools/playthrough/pilot.ts`) hold the keys and the mouse. Everything else is done through the real buttons: pause, the upgrade choice, the help panel, quitting.

- **Same input as a player.** The pilot sends key and pointer events to the game surface. It reads the world to decide and never changes it.
- **One decision per frame of the rules.** The pilot listens on the stage's clock and decides before every simulation frame, not once per browser frame. A slow page runs up to 5 frames per browser frame; deciding once per browser frame made the bot take so many hits on CI that it never earned an upgrade.
- **No debug hook.** The shipped app has none, so the helper finds the world and the stage through React's internals on the game canvas. This is the most fragile part, and it sits in one function (`pilot-browser.ts`).
- **Fixed world.** The world takes its seed from the first random number of a run. The helper fixes that one draw, for the click that starts the run.
- **Faster.** The pilot runs the frame clock at 3.6 times real time, 180 simulation frames a second. The rules still advance one frame at a time. Below about 36 browser frames a second the stage's 100 ms catch-up cap limits the warp: at most 5 frames per browser frame. The journey also switches Efficiency Mode on, as a player can, to draw cheaply.
- **The background no longer changes the waves.** The background particles draw their own random numbers, so Efficiency Mode skipping them does not change which enemies a seed brings. The mode switches screen shake off, which now only hides it and does not change a run. The game speed is fixed, so Efficiency Mode does not change it either.
- **Timers keep pace with the warp.** The rocket volley counts simulation frames, so neither the warp nor a stalled page moves it relative to them.
- **Play has one budget.** All play goals share 120 s, counted from the start of the first. Locally they use 20-25 s. With the CPU throttled 20 times (slower than the CI runners usually are) they use about 104 s and the whole journey 130-145 s. The journey is marked slow, so its limit is 180 s, not 60 s. A slow run fails naming the goal, before the test limit.
- **Pause and clear are checked in the world.** The run's frame count stands still while paused and moves again after resuming, in the same run; a page without a run fails the check. The cleared field must have held living enemies. "The next field" means the crossing is over, not only that the map names the new field.
- **The bot stays in the field it cleared.** At the clear the pilot stops fighting and drives to the middle of the field, where it lets go. The journey goes on only once the tank is parked there. The test may notice the clear late on a slow page, and a tank let go near the wall coasts into the next field, which hides the edit control.
- **"Continue" is today's.** After quitting, the journey reloads the page, starts again with "Use saved avatars from previous game" and finds the upgraded tank back. So the progression comes from storage, not from memory. That restores progression only. A true resume journey arrives with save and resume (plan, workstream C).
- **These helpers change early.** The speed options and Efficiency Mode's speed are gone (plan, section 2). That was a helper change, not a journey change.

## Test kinds

Every test file has one mark in `tests/test-kinds.json`. The mark decides what a failure means once Soap Tank replaces screens (plan, section 5).

| Kind             | What the file pins                                                                                                    | A failure means                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **engine**       | Rules Soap Tank keeps: combat, movement, waves, progression, data, tank codes, the profile, the editor's rule modules | Something broke, unless the change was meant to alter that rule                                             |
| **presentation** | Exact layouts, pixel comparisons, the 550×450 stage, artwork drawing, and the current editor and tank viewer screens  | Something broke, until the screen it covers is replaced on purpose. Then the test is retired in that change |

| Directory             | Engine | Presentation |
| --------------------- | -----: | -----------: |
| `tests` (rule tests)  |     92 |           66 |
| `e2e` (browser tests) |     41 |           70 |

The counts are from the first sorting, on 2026-12-01.

- **Sorted by file, not by test.** No test was rewritten. A file that mixes both is marked engine when it pins a rule that must survive its screen, so a rule regression is never read as an expected layout change.
- **Sorted from test titles,** so a mark can be wrong. Change it in the JSON file when a failure shows it is.
- **Guarded.** `tests/test-kinds.test.ts` fails when a test file has no mark, so a new test file gets one in the same change. Files in subfolders are listed with their folder.
- **Both kinds stay green through the code modernization** (plan, section 5, phase 4): nothing visible changes there, so nothing may fail.
- **Retiring a presentation test** happens only when its screen is removed. The change that removes it names the test, and the replacement gets a journey or its own tests (plan, section 5, "During the workstreams").
