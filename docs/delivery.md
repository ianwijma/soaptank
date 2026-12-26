# Delivery

## Small pull requests

Work is delivered as small pull requests, each merged into `develop` on its own. By default a pull request targets `develop`, not another pull request's branch.

- **One coherent change per pull request.** A reviewer can read it in 5 to 10 minutes. A change that takes longer to review is split.
- **Each pull request stands alone.** It passes CI and leaves `develop` working when merged, without waiting for a later one.
- **Work that depends on an open pull request** waits for it to merge, then starts from the new `develop`.
- **If `develop` moves** while a pull request is open, merge `develop` in only when the pull request has a merge conflict. A green pull request that is behind `develop` can be merged as is.

## Stacks, when they help

Stacking is allowed but is not the default. Use it only when one change is easier to review as a few dependent pull requests than as one.

```text
develop ← PR1 ← PR2 ← PR3
```

- Each later pull request targets the branch before it, so its review shows only its own change.
- Every pull request in a stack gets CI and the second review, like any other.
- Merge from the bottom up. When a pull request merges, point the next one at `develop`.
- Keep stacks short. A fix goes on the branch that owns it and is carried into the branches above.

## Review

Every pull request gets a second review from a GPT model, Sol or Astra, before it merges. The author of the change does not count as its reviewer.

When no GPT model can be reached, a Claude model does the second review instead: Sonnet for a small pull request (up to about 100 changed lines), Opus for a larger one. Say in the review which model did it. No extra permission is needed for this fallback.

- **Feedback is addressed when it makes sense.** A finding is either fixed or answered on the pull request with the reason it was not followed. None is left without a reply.
- **Uncertain, fundamental changes** that a review asks for go back to the maintainer. They are not decided in the pull request.

## Merge gate

A pull request merges when both hold:

- The `Rules, build and browser` job succeeds on its current head. Pending, missing or failed runs are not green.
- The second review is done and no finding still needs action.

Never remove assertions or test suites to get a green check. Check the fetched head and the resulting tree; do not assume an operation finished because it was queued.

## What CI runs

Each kind of test has its own job, so a failure names its kind.

| Job | Runs on | What it does | Time limit |
| --- | --- | --- | --- |
| Changed files | Every event | Decides whether any code changed | 5 minutes |
| Format and rule tests | Every event | `bun run format:check`, `bun run typecheck`, `bun run lint` and `bun run test` | 10 minutes |
| Recorded runs | Every event | `bun run test:recorded`: replays the stored runs in `recordings/` without a browser or a build | 10 minutes |
| Backend tests | Every event | `bun run test:server` (the backend's tests in `server/test`, each on a throwaway database), `bun run server:build` (the container's bundle), then the container: `docker build -f server/Dockerfile`, and three starts with a throwaway data folder (`tools/server-image-smoke.sh`): without a login and with made-up placeholder login settings, which must answer `GET /healthz` with `200 ok`, and with one login setting missing, which must refuse to start. The container's log is printed when one fails. It is part of this job, so the gate and the job count are unchanged | 10 minutes |
| Browser slice 1 to 18 | Every event | The test build (see "Two builds" below) and one slice of the browser suite, split by file (`--shard`) so the slices take about equally long. One worker per slice, as locally | 15 minutes each, for now (was 10; slice 3 runs at about 10 minutes, [#142](https://github.com/ianwijma/soaptank/issues/142)) |
| Bot playthrough | Every event | The build players get, then `e2e/playthrough.spec.ts`, `e2e/recorded-run.spec.ts` (one stored recording replayed in the browser), the specs in `e2e/shipped/` and one update test | 15 minutes |
| Rules, build and browser | Every event | The merge gate. It succeeds only when every job above succeeded or was skipped on purpose | 5 minutes |

Events are pull requests, pushes to `develop` and manual runs. All three run the same jobs, so a pull request gets the full browser suite.

**The target is a whole run under 5 minutes** (plan, section 5, phase 0). It is not met at the moment: the last run of pull request #86 took about 8 minutes (see below). Measured on 2026-12-01 over four full runs in a row, when the suite was smaller: 3 min 12 s to 3 min 44 s. Before, the full run took 35.5 minutes. The first run with the Recorded runs job, on 2026-12-02, took 3 min 38 s; that job took 2 minutes of it, alongside the browser slices.

On 2026-12-03 the browser slices of `develop` took 5 to 6 minutes (job time, run 47145271566: 1 min of setup and build plus up to 4.6 minutes of tests in the slowest slice), because the old cut had drifted. The wide-view pull request added 14 window-shape cases with a run each, and its first run took 6.5 to 8 minutes per slice, with four slices empty and one cancelled at its limit: the slices are cut at file boundaries, and three new files of 14 to 36 tests each were too big for the old weights. The fix is in the cut below, not in a longer limit: the files that were too big let Playwright cut inside them (`test.describe.configure({ mode: 'parallel' })`, one worker still), the wide HUD file runs one app start per window shape, and the weights follow the measured per-test times. Measured locally on 2026-12-04 (16 cores, software GL, one worker, the whole suite without the playthrough job: 340 tests in 32.9 minutes, which would be about 130 s of tests per slice when cut evenly). CI did not match that estimate. Measured on 2026-12-03 on the last run of pull request #86 (340 browser tests in 15 slices): the browser slices took 3.4 to 8.1 minutes, so the whole run takes about 8 minutes. The slowest slice holds the three `creator-point` drag tests (1.1 to 1.4 minutes each). This is under the then-current 10-minute limit per slice and over the 5 minute target.

On 2026-12-07, with the old creator retired (step 9, row E22: 516 browser tests, 3733 s of test time in all, per-test timings of run 47894473218, develop after the merge of #265), the old weights left one slice with 760 s of tests (slice 11) against about 250 s on an even cut. The weights were cut again (`35:24:18:54:27:30:28:53:42:40:21:28:15:30:71`); cutting the measured timings with them (tests in file order, a file kept whole unless it is cut inside, a group going to the slice that holds its first test) gives 190 to 295 s per slice. The first CI run after the change is the real measure.

On 2026-12-14 the suite had grown to 1003 browser tests and slice 4 (the editor specs) held 759 s of tests, about 14 minutes of job time. From #418 on it was cancelled at the 15-minute limit on most runs; no test hung. The weights were cut again (`69:53:43:62:43:61:55:132:61:59:60:47:29:121:108`) from the per-test timings of run 49204458665 (#420). With Playwright's real cut (checked with `--list --shard`), they give 353 to 511 s of tests per slice (slice 4 the longest, about 9.5 minutes of job time). The job limit was not changed.

On 2026-12-22 the suite held 1044 browser tests (about 8500 s of test time) and one slice per run was cancelled at the 15-minute limit in runs 51013235409, 51021300243, 51028135415 and 51041698992, mostly with all tests passing. A new cut into 15 slices was not enough: the same tests take 0.7 to 1.5 times as long from one runner to the next, and the slowest slice (721 s at the median) was cancelled twice more. The suite is now cut into 18 slices (`51:47:38:39:56:42:42:54:72:125:47:44:68:40:30:52:111:83`), from each test's median time over runs 50950368472, 51028135415, 51032845988 and 51041698992. The weights equal the test counts of the slices, without the three tests that are always skipped (Playwright does not count those), so that every cut falls between two groups Playwright keeps together; the cut was checked with `--list --shard` for each slice. It gives 390 to 504 s of tests per slice at the median, and 679 s in the slowest slice if every test takes its longest measured time. The job limit was not changed.

On 2026-12-23 pull request #461 (the photoreal cards and editor) added tests under those weights, and slice 11 was cancelled at the limit with one test left (run 51286372268): its tests that were already there took as long as before, and about 300 s of new ones came on top. The weights were cut again (`65:52:27:72:45:38:58:59:132:29:21:62:76:44:31:83:118:43`, 1058 tests) from the mean time of each test over runs 51193587304 and 51286372268, the two with the test build, and checked with `--list --shard` for each slice. It gives at most 495 s of tests per slice, and 604 s in the slowest slice if every test takes its longer measured time. The job limit was not changed.

On 2026-12-23 the photoreal repair, crash pop-up and inside-photoreal work added four spec files and one test (1066 tests, 3 always skipped). The weights were cut again (`66:49:30:65:54:32:60:54:139:37:20:56:62:43:43:34:127:92`) from the mean time of each test over runs 51399502167, 51193587304 and 51286372268. The new tests have no time on a runner yet: theirs are the times on the development computer times 1.61, the ratio over the 57 tests of the same run that runners have timed. Checked with `--list --shard` for each slice, it gives at most 511 s of tests per slice, and 635 s in the slowest slice if every test takes its longest measured time. The shipped-build specs did not change; they took 299 to 428 s in those three runs. The job limit was not changed. The first run with that cut (51457214043) had slices 7 and 8 at 11 min 36 s and 11 min 43 s of job time (582 and 605 s of tests), so on 2026-12-24 the weights were cut again (`71:57:24:72:49:36:28:35:45:138:43:25:58:79:53:32:139:92`, 1079 tests with the ones the review fixes and the re-check added) from each test's time in that run. The 18 tests that are new or failed there have the time on the development computer times 1.61 (the ratio over 274 tests timed in both). Checked with `--list --shard` for each slice, it gives at most 487 s of tests per slice, about 10 minutes of job time. One run is all it rests on. The job limit was not changed.

Later on 2026-12-24 slices 2 and 11 of run 51526652423 were cancelled at the 15-minute limit, with no failed test. The runners were not slow: 1031 tests without a crossing took as long in all as in the green run before it (51517298091). Those two slices were too full. The cut stood a few tests off the real count, and Playwright moves whole files then: `continue-run` had come into slice 2 and `photoreal-switch` (26 tests, 481 s) into slice 11, which held 806 and 904 s of tests at the median. The weights were cut again (`67:40:30:46:50:49:55:59:96:100:6:24:62:77:54:28:128:108`, 1079 tests that run) from each test's median time over runs 51457214043, 51497523438, 51517298091 and 51526652423; two new tests have their time on the development computer times 1.61. Checked with `--list --shard` for each slice, it gives at most 481 s of tests per slice, about 9.6 minutes of job time; 597 s in the slowest slice of those four runs, and 604 s if every test takes its longest time (about 11.7 minutes). The job limit was not changed. Cut again when tests are added near a big file: a few tests more are enough to move it.

On 2026-12-25 the specs of the real game moved to the light renderer (step 11 of `docs/photoreal-only-spec.md`). Only the counts were set right (`67:40:30:46:50:49:55:59:96:100:6:26:62:79:54:28:128:108`, 1083 tests that run), so that every cut stays where it was; checked with `--list --shard`. The times are not measured on a runner yet: cut again after the first run.

That first run (51752717077) had slice 17 at 14 min 35 s and slice 12 at 12 min 47 s of job time, and two tests failed in slice 8 on a wait that was too short for the real renderer. `photoreal-switch` had grown to 670 s as one group, so it is now cut inside like the other big files. The weights were cut again (`69:55:23:77:46:49:60:89:124:21:23:50:72:50:31:19:85:140`, 1083 tests that run) from each test's time in that run; the six tests changed afterwards have their time on the development computer times 1.39 (the ratio over 61 tests timed in both). Checked with `--list --shard` for each slice, it gives at most 455 s of tests per slice, about 9 minutes of job time. One run is all it rests on. The job limit was not changed.

On 2026-12-25 the fixture specs moved to photoreal (step 12 of `docs/photoreal-only-spec.md`) and three tests were added: two in `beam-look` (slice 2) and one in `hud-glass` (slice 8). Only the counts were set right (`69:57:23:77:46:49:60:90:124:21:23:50:72:50:31:19:85:140`, 1086 tests that run), so that every cut stays where it was; checked with `--list --shard`. The fixture specs now draw photoreal in software, which takes longer, and that is not measured on a runner yet: cut again after the first run.

On 2026-12-26 slice 8 of run 51864020739 was cancelled at the 15-minute limit. The fixture specs on photoreal take far longer: `hud-layout` went from about 27 s to 124 to 196 s, because every picture it asks for builds a new renderer (3.6 to 4.5 s each), and one test reached its 60 s limit with 15 of 17 done. Its two tests that read places and sizes only now run unpainted, and the file has a 180 s limit. The weights were cut again (`79:51:41:55:45:50:53:36:144:49:22:55:85:56:27:24:125:89`, 1086 tests that run) from each test's median time over runs 51861745213, 51858491703 and 51864020739; the two unpainted tests have their time on the development computer times 0.89. Checked with `--list --shard` for each slice, it gives at most 529 s of tests per slice at the median, about 10 minutes of job time, and 708 s (about 13 minutes) if every test takes its longest time. The job limit was not changed.

Later on 2026-12-26 the old looks were deleted (steps 13 and 14 of `docs/photoreal-only-spec.md`): 25 tests went and 5 came under new or changed names; the home menu had added 5 (slice 7) and its settings 5 (slices 2 and 13). Only the counts were set right (`79:48:41:54:44:50:57:35:140:47:21:55:84:56:27:24:125:89`, 1076 tests that run, 1 always skipped), so that every cut stays where it was; checked with `--list --shard` for each slice. The times are not measured on a runner yet: cut again after the first run. The same day one test was added to `editor-picture` (a gun that cannot be had), and only slice 5's count was raised by one (`79:48:41:54:45:50:57:35:140:47:21:55:84:56:27:24:125:89`, 1077 tests that run).

Also on 2026-12-26 `tank:render` began to draw photoreal, and `tank-tool.spec.ts` added 1 test (slice 13). Only that count was set right (`79:48:41:54:45:50:57:35:140:47:21:55:86:56:27:24:125:89`, 1080 tests listed), so that every other test stays in its slice; checked with `--list --shard` for each slice, before and after. The test takes about 10 s on the development computer.

**The default window** stays 1200x1000 CSS pixels. Measured locally on 2026-12-04 over `journey-play`, `edit-flow`, `pause-backdrop`, `upgrade-backdrop`, `game`, `feedback`, `app-frame` and `profile-selector`: 1100x900 (the stage at exactly scale 2) was within 10% of 1200x1000 on each, and not faster in total, so the window's pixels are not what the slices spend their time on.

Runner speed varies. One earlier run took 6 minutes, because the two slowest pause tests shared a slice and both ran twice as slow as usual. They are now in separate slices. If a run is slower than the last measurement above, look at the slowest tests in its summary first.

On 2026-12-23 the first run of pull request #460 (51166137744) had three slices cancelled at the limit and most others 1 to 6 minutes slower: every test opens a fresh page, and the start screen now loads everything before Play. Measured locally on 4 cores held to 2 processors, 30 tests (`workshop-packs`, `editor-address`, `workshop-publisher`): 94 s on `develop`, 177 s on the pull request, 92 s with the test build below. The biggest parts of a start were drawing the full-window reef and loading and storing the 14.5 MB; the hash check was small. The weights were cut again for the tests that are left in the slices (`43:37:47:24:65:43:41:56:61:134:54:46:69:40:28:49:111:88`), from each test's median time over runs 50950368472, 51028135415, 51032845988, 51041698992, 51075321307 and 51083651383: 430 to 512 s of tests per slice at the median. The job limit was not changed.

### Two builds

| Command | Build | Runs | Where in CI |
| --- | --- | --- | --- |
| `bun run test:e2e` | the test build: `.next-test`, port 3101 | every spec but the ones below | the slices |
| `bun run test:e2e:shipped` | the build players get: `.next`, port 3103 | `e2e/shipped/`, `playthrough`, `recorded-run`, one test of `update-notice` | `Bot playthrough` |

- The test build (`SOAPTANK_TEST_LOOK=1`) has a light start: no device check, no photoreal file before Play, no reef and icon. Its tank pictures are plain blue circles (`useRealPictures` gives a spec the real ones). The game is drawn as blue circles too, without shots, effects, walls and the HUD parts on the canvas; a spec about those calls `useRealRenderer` (`e2e/helpers/photoreal.ts`), in a small window, or with `{ unpainted: true }` when it reads no pixel. The rest is the same code; a photoreal file loads when it is first needed (`docs/photoreal-only-spec.md`, section 7).
- A spec about the loading screen's states or pictures, or about playing offline, goes in `e2e/shipped/`. Keep that group under 8 minutes on a runner.
- Players cannot get the test build: `next.config.ts` refuses the flag for an image, a release, a preview or Vercel (`tests/test-look.test.ts`), and `e2e/shipped/test-look-absent.spec.ts` searches the shipped build for its marker.

The slices and the playthrough job together run every browser test (one update test runs in both). The `Recorded runs` job uses no browser; the `Bot playthrough` job replays one of the recordings in a browser. `playwright.config.ts` divides the files. The quick check (`bun run test:e2e:smoke`) is one test of the suite; it has no job of its own and stays for local use.

**The player journeys run in the slices.** The three journeys (`e2e/journey-*.spec.ts`, see `docs/safety-net.md`) are ordinary browser tests, so every pull request that changes code runs them.

**One worker per slice.** Two workers per slice were tried on 2026-12-01 over five full runs. Three of the five failed on timing, in seven tests across six files, so the trial was dropped.

### How the slices are cut

- **One setting.** `SHARD_WEIGHTS` in the `Changed files` job holds one number per slice: about how many tests that slice should get. Playwright keeps a file whole, so a slice can get a few more or fewer. The number of weights is the slice count.
- **Why weights.** Playwright cuts the tests, in file order, into one run of consecutive tests per slice. Equal test counts gave very unequal times; one slice took 4.5 minutes. The weights are meant to make the slowest slice shortest; the measured slice times are above.
- **A big file is made cuttable.** A file of many tests that each take seconds (the window-shape matrices, `edit-flow`, `art-buckets`, `app-frame`) sets `test.describe.configure({ mode: 'parallel' })`, so every test is its own unit and a slice boundary can fall inside it. The run still has one worker. A new matrix file does the same, and runs one app start per case.
- **At most 18 slices.** GitHub's free plan runs 20 jobs at once. The slices, the playthrough, the rule tests, the recorded runs and the backend tests are 18 + 4 = 22 jobs, so a few wait in a queue until the short ones are done (recorded runs 14 s, backend tests 47 s). Waiting does not count towards a job's time limit. More slices would wait longer and slow the run.
- **When tests are added or removed,** Playwright scales the weights. Every test still runs once, but the balance drifts. Re-measure from the `browser-timings-slice-*` artifacts when a slice gets slow.
- **`PWTEST_SHARD_WEIGHTS` is an internal Playwright setting,** not a documented option. `@playwright/test` is pinned to an exact version. If an upgrade drops the setting, the slices fall back to equal test counts: slower, but still every test once. Check the slice times after an upgrade.

The browser jobs use the runner's own Chrome when it has one, as `playwright.config.ts` does, and install Playwright's Chromium only as a fallback.

A change that touches only documents (`docs/**`, `*.md`, `LICENSE`) skips the browser jobs. Format and rule tests still run, and the gate still reports. Manual runs never skip.

The playthrough job sets `SOAPTANK_PLAYTHROUGH_LONG_RUN=1`, which gives the bot playthrough a 10-minute budget instead of the local 5 minutes. Its inputs, simulation cap and assertions stay the same.

Every browser job writes its 15 slowest tests to the run summary and uploads the per-test timings (a Playwright JSON report) as an artifact. Failed runs, and slices cancelled at their time limit, also upload their traces. The playthrough job uploads its evidence (`playthrough-evidence.json` and the replay's `recorded-run-evidence.json`) whenever the run got far enough to write it, so runs can be compared. Artifacts are kept for 7 days.

After merging, inspect the `develop` run and repair any concrete regression it finds. A change is not finished while that run is pending or failed.

## Recorded runs

A recorded run is a stored play of the game: its start, every input and the checkpoints along the way. The files are in `recordings/`, one `<name>.run.txt` per run. The sources are listed in `tools/recorded-runs/sources.ts`.

- **What they check.** The test replays each run without a browser and compares a fingerprint of the world every 50 frames. A failing replay names the first frame that differs and the last frame that matched.
- **Where they run.** The `Recorded runs` job in CI. `bun run check` also replays them locally, and `bun run test:recorded` runs only them. One replay takes about 30 to 40 seconds, measured locally on 2026-12-02.
- **The bot runs.** `bot-seed-<n>`: the bot plays a whole game from an empty start, on three seeds.
- **The targeted runs.** Short runs, each for one thing. They start from their configuration alone and end soon after they have seen what they are for (`tools/recorded-runs/targeted.ts`). The replay checks that too: the same facts are kept while a run is replayed, and a replay that does not reach them fails.
  - `tier-1` to `tier-6`: the bot fights for 1,500 frames as the built-in tank of that tier. The replay counts the frames and needs that tank on every one of them.
  - `weapon-<family>`: one run for each weapon family, where the player's tank fires a weapon of that family. Weapons that only enemies carry get a custom enemy tank in the roster instead (`tools/recorded-runs/weapon-runs.ts`). A family is a group of parts that run the same code and no other; they are listed with the code that sets each apart in `tools/recorded-runs/weapon-families.ts`. Each run ends on a fact that only that weapon's own rule can cause (a hit, a status, a projectile that turns, a spawned tank), not on a cooldown or on another gun of the tank. For an enemy weapon the fact must come from the custom tank that was seen in the field: its own projectile (owner), its own mount (counter), its own beam or child. Damage that a weapon claims must not be an enemy thrown out by the wall of the field, which the game also counts as life lost. A test checks that every part of the catalog is in a family, that every family has a run, and that the only parts left out are the radar and the health readout, which no rule code reads.
  - `boss`: from level 6 with an empty growth bar, until the boss is triggered (at the first crossing into a field not visited before, at level 6 with at least 1,000 growth) and defeated. It is the longest run, about 15,000 frames.
  - `downgrade`: a level 2 avatar takes lethal damage and drops a level; the earlier tank has full health and an empty growth bar.
  - `escape-level-0`: the starter takes a lethal hit and is thrown into another field, and arrives there at level 0 with full health and a half-full growth bar.
  - `field-crossing`: out of the start field into a new field, damage there, back into the start field from the cache, into a second new field, damage there. The replay follows these steps in order.
  - `custom-enemies`: two custom enemy tanks are in the roster and are both hurt, and the bot picks a custom avatar at its first upgrade.
  - `sources-mixed`: the enemy sources are Mixed with the player's library, and a custom enemy and a built-in enemy are both hurt, and at the end a roster entry holds a custom tank and a built-in one together.
  - `sources-community-only`: the enemy sources are Community only. Both custom enemies are hurt, and at the end the roster entries the custom tanks fit hold only custom tanks, and no entry holds a built-in tank (decision 68: a rule no custom tank fits takes the one that fits best). These two runs state their mix in the `config` line of the recording; older recordings have no `enemySources` there and are read as the mix they had before sources existed.
- **One replay in a real browser.** The `Bot playthrough` job also replays `recordings/bot-seed-17.run.txt` on the fixtures page (`e2e/recorded-run.spec.ts`) and compares every fingerprint with the stored ones. The page gets the committed file itself from the fixture server. The test reads the expected frame count, checkpoint count and first and last fingerprint from the same file, so a re-record needs no edit to it. Why: the Bun test runs on JavaScriptCore and Chrome runs V8, and the rules use their own exact math so both give the same bits; this check makes a difference between the two engines fail CI. A second test replays a copy with one fingerprint changed in memory and must fail at that frame, so the check cannot pass for nothing. The replay yields to the page every 50 frames (`replayRunAsync`, which shares its code with `replayRun`). Measured locally on 2026-12-02, in Chromium 156 (headless): 21.8 s and 24.0 s for the 68,800 frames; the test takes about 25 s with its page load. The CI time is not measured yet.
- **Re-recording.** `bun run record` is the one command that re-records. `bun run record <name>` re-records only the named runs. It prints for each run whether the file changed. A full re-record also deletes files that no source owns.
- **A change that re-records must say why in its pull request description.** A rule change that moves a recording is allowed, but the reviewer has to see that it was meant.
- **The limit.** They guard the rules only. They do not check drawing or sound.

## Deployments

The game runs on own infrastructure: the game and its API (the community backend), two containers in the homelab k3s cluster, behind Cloudflare. How releases work is in [releasing.md](releasing.md); the container, the images and the previews are in [deployment.md](deployment.md).

| Event | Deployment |
| --- | --- |
| Pull request | None, unless it has the `preview` label: then `https://soaptank-pr-<n>.wijma.cloud`, with its own API `https://api-soaptank-pr-<n>.wijma.cloud` and database, and no login |
| Merge to `develop` | None. The `sha-<short sha>` and `develop` images of both the game and the server are pushed |
| Release candidate | None. The `X.Y.Z-rc.N` images are pushed |
| Full release | Production: the game `https://soaptank.wijma.cloud` and the API `https://api-soaptank.wijma.cloud` |

A preview runs the pull request's code under `wijma.cloud`. Review a pull request before you label it; every later push deploys too.
