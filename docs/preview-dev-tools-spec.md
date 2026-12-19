# Preview developer tools: cheat menu and performance panel

Status: proposed (branch `t3/preview-debug-performance-tools`). Open choices are marked **QUESTION** and built
behind the proposed answer only where that is cheap to change.

## 0. Decisions (user, 2026-12-19)

1. Teleport jumps to another bubble = another **field** (a field's edge is its "bubble wall",
   `core/field-radius.ts:9`). `dev-teleport {col,row}` puts the player in that field by the game's own
   crossing; the menu picks a distance (in fields) and a direction (N/E/S/W), or a visited field.
2. `performance` is a normal feedback category for players too: Bug / Idea / Other / Performance
   (changes decisions 107 and 113). The panel's Send opens the Feedback dialog prefilled with
   Performance and the recording attached.
3. Attachment as in section 5: gzipped JSON, 250 KB zipped / 2.5 MB unzipped, short generated summary.
4. Preview runs save normally but never count: preview builds send no use reports. Preview saves
   (run saves and profile, which live in the browser per origin) expire after 7 days without a
   write; the preview's server database already goes with the preview. No infra change.
5. Tools show in preview builds and `next dev` only.
6. Send behaves normally (existing error answer if the preview cannot reach GitHub); Download stays.
7. The Developer menu does not pause the game.

## 1. Goal

Two tools that exist only in preview builds (and `next dev`), shown as two buttons stacked under the
minimap: **Developer** on top, **FPS nn** below it.

1. **Developer menu**: cheats to reach a game state fast.
2. **Performance panel**: FPS, frame times, memory and entity counts, with a recording of up to 60 s
   that can be sent as player feedback of kind `performance`.

Reference: thread "Explore Photorealistic Bubble Gameplay" (branch `t3/photoreal-bubbles-weapon-concepts`,
worktree `/home/ian/.t3/worktrees/soaptank/t3-7d6b7b23-5e3d585638284e88`) has an FPS readout
(`src/game/render/photoreal/readout.ts`) and a depth jump (`src/game/simulation/test-run.ts`,
`placeAtDepth`). It has no cheat menu. Reuse its ideas; do not merge its branch.

## 2. The gate (nothing ships in production)

- Builds tell previews apart at build time: `next.config.ts` sets `NEXT_PUBLIC_BUILD_PREVIEW_PR`
  (non-empty only in preview images, `.github/workflows/preview.yml:90`). Release images set
  `NEXT_PUBLIC_BUILD_RELEASE=1`.
- New `src/components/dev-tools/enabled.ts`:
  `export const DEV_TOOLS_ENABLED = process.env.NEXT_PUBLIC_BUILD_PREVIEW_PR !== '' || process.env.NODE_ENV === 'development';`
  Each read stays a literal `process.env.NAME` so Next inlines it and the minifier folds it to a constant.
  Guard the bundler-less case like `build-info.ts` does (no `process`: false).
- The game shell renders `<DevTools …/>` only behind that constant, loaded with `next/dynamic`
  (read `node_modules/next/dist/docs/` on dynamic imports first), so a production bundle holds none of
  the tools' UI code. Simulation commands (section 3) are plain rules and may ship; the world refuses
  them unless `world.devTools` is true, set once by the shell from the same constant.
- Verify: a plain `bun run build` (preview PR empty) leaves no chunk with the marker string
  `soaptank-dev-tools` (put that string in the DevTools root `data-testid`). Search the `.next` output
  with grep; send output to the scratchpad.

## 3. Cheats (simulation side)

All cheats are new `WorldCommand`s (`src/game/core/commands.ts`), handled in `World.command`
(`src/game/simulation/world.ts:~845`), so recorded runs replay them. Each is refused (returns false)
when `!this.devTools`. Rule code for them goes in a new `src/game/simulation/dev-cheats.ts` where it
is more than a line or two. Units stay per frame. Tests in `tests/dev-cheats.test.ts`.

| Command                                        | Effect                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev-invisible {on}`                           | Enemies and enemy weapons do not see or target the player: `behavior-targets.ts:16`, `weapon-targets.ts:58`, the seeker aims in `weapons.ts:~570/600` treat the avatar as absent. Allies still follow the player.                                                                                                                                                                                  |
| `dev-invulnerable {on}`                        | Sets `world.invulnerable` outside the arena too (`damage.ts:17` already honours it). Arena commands keep working.                                                                                                                                                                                                                                                                                   |
| `dev-enemy-fire {on}`                          | Sets `world.enemyFire` outside the arena too.                                                                                                                                                                                                                                                                                                                                                       |
| `dev-heal`                                     | Player to full health (`healTank`, `tank.ts:168`).                                                                                                                                                                                                                                                                                                                                                  |
| `dev-growth {amount}`                          | Adds (positive) or removes (negative) growth (XP), clamped to 0..`growthLength`. A full bar triggers the normal level-up path on the next step. The menu sends +/- 25% of the bar.                                                                                                                                                                                                                  |
| `dev-rank-up`                                  | Fills the growth bar so the normal level-up (`world.ts:~1594`) runs next step; refused at `PLAYER_MAX_LEVEL`.                                                                                                                                                                                                                                                                                       |
| `dev-unlock-all {on}`                          | Every tank and part counts as unlocked and allowed for the player's level: upgrade offers and edit accept any design regardless of class limit and part unlocks (`tiers.ts` `classLimitForLevel`, `tank-eligibility.ts`, `usable-tanks.ts:51`, `part-unlocks.ts`). Implement as one predicate consulted by those checks, not by editing data.                                                       |
| `dev-kill-self`                                | Player health to 0 through the normal death path (`checkProgression`, `world.ts:~1572`), so downgrade / game over happen as in play.                                                                                                                                                                                                                                                                |
| `dev-teleport {depth}`                         | **QUESTION Q1** reading: moves the run to field (`depth`, 0) by the game's own crossing, like `placeAtDepth` in the reference thread. Menu: number input (0..max map depth) + Go. Built behind this reading.                                                                                                                                                                                         |
| `dev-pull-bubbles`                             | Pulls every bubble lying in the current field to the player (`releasePull`).                                                                                                                                                                                                                                                                                                                        |
| `dev-clear-field`                              | Kills every enemy in the current field through the normal kill path (drops and field-clear happen as in play).                                                                                                                                                                                                                                                                                     |
| `dev-spawn-enemy {count}`                      | Spawns `count` (1..20) enemies of the current field's own kinds near the player, inside the field (`spawnEnemy`, `world.ts:373`). For stress tests.                                                                                                                                                                                                                                                 |

Also: `world.cheatsUsed: Set<string>` records each accepted dev command type; the perf recording and
reports carry it. (QUESTION Q4.)

Browser-only extras in the menu (no rule change): slow motion toggle (existing
`src/game/services/slow-motion.ts`), and "copy state" (level, depth, cheats used) to clipboard.

## 4. Performance monitor (browser service, no rule reads it)

- `src/game/services/perf-monitor.ts`: called once per drawn frame from the RAF loop
  (`src/components/main-stage.tsx:76-90`) with `performance.now()`. Keeps a ring buffer of frame
  times for the last 20 s (fixed `Float32Array`, sized for 240 Hz). Gives: fps (last 1 s), avg and
  worst frame time (last 1 s and 5 s), simulation steps/s, and a per-second fps series for the graph.
- Memory, read 2x per second:
  - JS heap: `performance.memory.usedJSHeapSize` / `totalJSHeapSize` / `jsHeapSizeLimit` (Chromium only;
    shown as "n/a" elsewhere).
  - GPU / graphics: browsers expose no GPU memory. Show an **estimate**: sum of Pixi texture sizes
    (width x height x 4) from the renderer's texture system, labelled "textures (est.)". If not
    reachable cleanly, show "n/a" and say so in the report.
  - `performance.measureUserAgentSpecificMemory` needs cross-origin isolation, which the game does not
    have: not used.
- Entity census: new pure reader `src/game/simulation/entity-census.ts`
  `censusOf(world): Record<string, number>`: tanks (player, allies, enemies, by enemy design id top 5),
  bullets (by weapon kind), bubbles (pickups), other items, fx particles, fields loaded. Reads only.
  Test in `tests/entity-census.test.ts`.
- Recording: start/stop, auto-stops at 60 s. Stores frame times (Float32Array, at most 60 s x 240),
  and 4 Hz samples of {t, fps, avgMs, worstMs, heap, textures, census}. Plus header: build info
  (`buildInfo()`), userAgent, `navigator.hardwareConcurrency`, `deviceMemory`, devicePixelRatio,
  screen and canvas size, render scale, efficiency mode, WebGL renderer string
  (`WEBGL_debug_renderer_info` when available), cheats used, depth/level at start and end.
  Memory bounded by the fixed caps above.
- Export: `toPerformanceReport(recording)` → JSON (versioned `{"format":"soaptank-perf","version":1}`),
  gzipped with `CompressionStream('gzip')`. Pure parts unit tested in `tests/perf-monitor.test.ts`.

## 5. Sending a recording as feedback

Built behind QUESTION Q2/Q3 proposals:
- Backend (`server/src/routes/feedback.ts`): category list gains `performance`; label `performance`.
  The player's category picker (`src/game/core/feedback-form.ts`) stays Bug/Idea/Other.
- Attachments (`server/src/feedback-attachments.ts`): new field `performance`, gzip of JSON, cap
  250 KB zipped, 2.5 MB unzipped, checked by bytes like `run`; stored as
  `attachments/<n>/performance.json.gz`.
- Message: generated summary (<= 2,000 chars): duration, fps avg/min, worst frame, heap peak, peak
  entity counts, device line, cheats used, plus the player's optional note.
- Client: `src/game/services/feedback-client.ts` gains `sendPerformanceReport(...)` reusing the
  existing send path (Turnstile, details, rate limit answers). Server tests in `server/test`.
- Note: `docs/deployment.md:227` says previews cannot send feedback until the egress proxy exists.
  The panel must show the existing "cannot be sent right now" answer then, and offer **Download**
  of the `.json.gz` as fallback.

## 6. UI (`src/components/dev-tools/`)

- `dev-tools.tsx` (root, `data-testid="soaptank-dev-tools"`), `dev-menu.tsx`, `perf-panel.tsx`,
  `perf-graph.tsx` (canvas or SVG sparkline of fps per second, 20 s, with 30/60 lines).
- Placement: two small buttons stacked directly under the minimap stack (below the existing edit
  control), positions from `src/game/core/hud-layout.ts` (add a `devTools` offset there, desktop and
  phone). "Developer" on top, "FPS 60" below.
- Developer menu: non-modal popover next to the buttons; game keeps running; closes on its button or
  Escape. Sections: Player (invisible, invulnerable, heal, kill self), Progress (XP +/-, rank up,
  unlock all), World (teleport depth + Go, pull bubbles, clear field, spawn n enemies, enemy fire,
  slow motion). Toggles show their state.
- Perf panel sizes: 1 = button "FPS 60"; click → 2 = panel: header "Performance · 60 FPS", graph,
  heap line, top-level entity counts, Record/Stop/Send; click header → 3 = adds frame time avg/worst,
  per-type entity table, textures, steps/s, device line; click header → back to 1.
- Must leave the game visible and playable at every size: size 3 at most ~40% of viewport width and
  ~60% height on desktop, ~50%/45% on phone; scroll inside; only the panel catches pointer events.
  Buttons must not take keyboard focus away from game input after a click (blur after click).
- Visual style follows existing HUD panels (`globals.css` `.game-hud`, weapon panel).

## 7. Tests and checks

- Unit: `tests/dev-cheats.test.ts` (each command: refused without `devTools`, effect with it,
  replay determinism of a recorded command), `tests/entity-census.test.ts`, `tests/perf-monitor.test.ts`,
  server feedback tests for `performance` category and attachment.
- E2E: `e2e/` test that a normal build shows no Developer or FPS button (the e2e build is not a preview).
- `bun run check`, `bun run test:server`, `bun run format`. Do not run e2e locally.

## 8. Work split

- Part A (coder): section 3 (+ `devTools` flag on World).
- Part B (coder): sections 4 and 5 (monitor, census, recording, backend, client).
- Part C (designer, after A and B): sections 2 and 6, the e2e test, before/after images.
