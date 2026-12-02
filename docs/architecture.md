# Architecture

This describes the code as it stands: the engine, its stand-in artwork and its synthesized sound. The changes the plan makes to it are in [the plan](v2-plan.md), sections 4 to 6.

## Engine choice

[PixiJS](https://pixijs.com/8.x/guides/components/application) supplies the WebGL renderer and scene graph. The game needs no rigid-body physics engine, tile map or entity framework: tanks are built from parts, hits are tested point against shape, each velocity axis moves on its own, and timers count frames. Keeping those rules in plain TypeScript keeps them free of a framework's physics and variable-time integration.

Next.js supplies the application shell, the TypeScript build and static delivery. Tailwind is installed through its PostCSS integration. Stage styling sits in one stylesheet so stage coordinates stay explicit. Pixi is imported on demand by the screens that draw. The game has no server API or database.

## Three layers

| Layer | Where | Owns | Must not |
| --- | --- | --- | --- |
| Simulation | `src/game/simulation`, most of `src/game/core` | The rules: world state, combat, movement, enemy behavior, waves, pickups, progression, editor rules; the numeric artwork shapes, the animation poses and their playback (`src/game/core/art`, `World.poses`) | Touch the DOM, Pixi, storage or audio |
| Rendering | `src/game/render`, `src/game/assets` | Drawing the world, screens and HUD; painting the stand-in artwork. Rendering reads world-owned poses and owns editor playback and measurement | Change game state or create or advance world-owned poses |
| Browser services | `src/game/services`, `src/components` | Input, audio, profile storage, the stage clock, screen navigation, React UI | Run game rules |

Simulation and core import nothing from the other two layers; `tests/layer-imports.test.ts` checks this.

## Flow

1. The app builds the stand-in asset pack (`AssetPack` in `src/game/assets/asset-pack.ts`; the recipe is in `stand-in-art.ts`, the drawn parts are kept in `part-cache.ts`) before the menu appears.
2. `GameShell` (`src/components/game-shell.tsx`) owns the local profile, screen navigation, dialogs and a `World` instance.
3. `GameViewport` owns input listeners, the Pixi renderer and their cleanup. `MainStage` drives the shared fixed-step clock, `StageRuntime` (`src/game/services/stage-runtime.ts`). Input is cleared when the window loses focus, and play pauses when the tab is hidden.
4. `World.step` (`src/game/simulation/world.ts`) advances one game frame from one input record. The systems it calls live in their own files: `weapons.ts`, `projectiles.ts`, `actor-movement.ts`, `waves.ts`, `tank.ts`, `beams.ts`, `healing.ts`, `turrets.ts`, `status.ts`, `damage.ts`, `pickups.ts` and others in `src/game/simulation`.
5. `GameRenderer` (`src/game/render/pixi-renderer.ts`) centers the camera on the player, draws fields, tanks, projectiles, pickups and effects, and keeps one `TankView` per live tank.
6. React observes a revision counter, about ten updates a second. It does not render every frame.
7. Choices go the other way through `World.command` (see "Commands" below). `GameShell` and `GameViewport` do not call the World's mutating methods themselves; while a menu is open `GameViewport` runs `World.artworkFrame` instead of `World.step`.

## Simulation

- **Units.** Pixels per frame, degrees and frame counters. Constants are never multiplied by wall-clock time. The rules always run at 50 steps a second (`STEPS_PER_SECOND` in `src/game/core/constants.ts`), whatever the frame rate or settings. One exception: the stage catches up at most 100 ms of steps per drawn frame (`stage-runtime.ts`), so a page that draws fewer than 10 frames a second runs the rules slower than real time.
- **Stage.** 550 × 450, with the world origin at (275, 225). Drawing scales the stage to fit without changing world dimensions.
- **Health is progression.** One bar is both the tank's health and its progress: filling it upgrades the tank. The level health lengths are `[50, 100, 170, 250, 400, 800, 2000]` (`MAX_LIFE` in `src/game/core/constants.ts`). The plan splits this into a health bar and a growth bar (workstream K).
- **Weapons.** Each primary weapon has its own cooldown. Secondary weapons share the slowest mounted rate and fire together.
- **Fields.** A visited field keeps its living enemies and their exact state (`field-cache.ts`, `field-runtime.ts`). Fields the player is not in do not simulate: cached fields skip gameplay updates while their retained tank artwork advances (`tests/actor-artwork-lifetime.test.ts`). Map connections record the paths traveled, each pair of fields once, and cleared fields stay reachable.
- **Tanks.** Built-in designs in `src/game/data` are fixed templates. Health, timers, lost parts and hidden bubbles live on each `Tank` instance (`tank.ts`, `degradation.ts`).
- **Random numbers.** Seeded and deterministic (`src/game/core/math.ts`). Drawing-only things never draw from the rules' generator: the background particles have their own source, and `World` has a second seeded generator for the collapse flash timing and effect rotation. Screen shake draws from the rules' generator, because it is part of a rule.
- **Exact math.** The rules never call `Math.sin`, `cos`, `atan2`, `hypot`, `pow` or the other functions that engines compute differently in the last bits. They use `sin`, `cos`, `atan`, `atan2` and `hypot` from `src/game/core/exact-math.ts`, a TypeScript port of fdlibm built only from `+ - * /` and `Math.sqrt`, so that a run can give the same bits in every engine. `sin` and `cos` are accurate for every finite angle, including huge ones (the full fdlibm reduction). `hypot` is `Math.sqrt(x * x + y * y)`. A power is written as a multiplication: the rules use neither `Math.pow` nor `**`, because engines may approximate them. `tests/exact-math.test.ts` pins the results with hashes that must be the same in every engine, and `tests/exact-math-use.test.ts` fails if `simulation`, `core` or `data` use any other `Math` function than the exact ones, or the `**` operators. Drawing, services and components may keep the native functions as long as no rule reads their result. One input crosses that line: the editor's tier measurement (`classBodyBounds` in `src/game/assets/asset-pack.ts`, used by `src/components/tank-creator.tsx`) uses native trig to count pixels and sets a saved design's `classId`. A design carries that integer, so a run that uses the design is unaffected, but two engines may give a hand-built tank a different tier until the numeric size calculation replaces the measurement (workstream K). Identical results across engines are verified for Bun and V8 only: the functions' pinned hashes in Bun and Node, and one whole recorded run in Bun and Chromium (see "Recorded runs"). Safari and ARM devices are not verified.
- **Screen shake.** The offset is rule state (`screen-shake.ts`, `World.shake`): rule events start it, `World.step` advances it once (before the step timers), and it holds while a dialog stops the world. Enemy Spike hit tests read it, at zoom 1 whatever the zoom setting. The shake setting only decides whether the offset is drawn (`drawn-shake.ts`), and while the world is stopped the picture shows the held offset where the shake stopped (maintainer decision of 2026-12-02). A collapse ring keeps the offset it began with as a separate field, drawn only with the setting on, running or stopped. How long a dialog stays open changes neither the shake nor the step timers; paused steps still advance projectile poses. Screen flashes (`main-effects.ts`) are drawing only and age on the stage clock.
- **Commands.** A choice that changes state a rule reads (pause, map and lock cycling, releasing fire, upgrade and edit choices, closing the help, continuing after a win, the avatar library) is a `WorldCommand`, plain data defined in `src/game/core/commands.ts`. `World.command` copies it (designs and their parts included), applies it at once and files it under the next step. A command issued while a step runs waits for that step to end. After a step, `World.lastStepCommands` holds that step's commands; `World.step(input, commands)` applies recorded ones before the step's rules. `tests/command-channel.test.ts` keeps components and services on this path. The recorded runs keep each frame's input and commands (see "Recorded runs" below).
  - **Start options** are constructor arguments, including whether the secondary weapon help was seen.
  - **Plain properties**, set directly because they only affect drawing and the HUD: `viewZoom`, `mapHovered`, `editSlider.hovered` and the `on*` callbacks. The callbacks are the World telling the browser something, and they do more than draw: they also write the profile (progression, achievements, the help latch) and create the upgrade menu and win screen. The screen shake setting never reaches the World. The World supplies the four shape queries itself (see "Hit testing").
  - **Artwork-only frames.** While the upgrade menu or edit flow is open (read once, at frame entry), `GameViewport` calls `World.artworkFrame` instead of `World.step`. It advances the artwork pass once, which moves the poses that hit tests read, and nothing else: no input, shake, step timers or step tail. It takes the pending commands like a step, and after it `World.lastFrameKind` is `artwork` and `lastStepCommands` holds them, so the channel captures every viewport-driven artwork clock advance; a replay calls `artworkFrame(commands)` for those. A menu that finishes after such a frame is finished for the next frame. `World.advanceArtwork` stays public for tests only, and the guard keeps everything else in `src` from calling it.
    - **Not in the record.** Only the editor's own measurement poses in `AssetPack` (the tier snapshots it draws to measure a part, `classPoses`), which no rule reads. Every pose a rule reads is created by a rule event and advanced inside a frame, so a recorded run reproduces it whether or not anything draws.
- **Timers.** Rules count simulation steps and never read elapsed time. The rocket volley is a repeating step timer (`step-timers.ts`) that advances once per `World.step`, before the rules run, and holds while a dialog stops the world.
- **Hit testing.** Hits, sizes and outlines are numeric and the same in a browser, in a test and on a server. Shot contact and shot bounds come from `projectile-art.ts` and `projectile-geometry.ts` in `src/game/core/art`. Tank hits, part hits, shield sizes and tank widths come from `tank-shapes.ts` in the same folder: it reads each part's timeline numbers (`ArtLibrary`, built from `part-timelines.json` and `attachment-geometry.json`), the leaf circles in `part-leaves.json` and the tank's animation poses. `World` calls these functions itself (`hitTest`, `hitPart`, `displayWidth`, `protectionRadius`); nothing in `src/` binds them, and `tests/layer-imports.test.ts` fails if something does. They stay assignable fields only so an existing test can stand in a shape. Zoom is not an input.
- **Animation poses.** A part's hit shape depends on the frame of its animation, so the pose is part of the state. `World.poses` (`PoseStore`) holds the poses of every tank. Each world-owned pose is created by a rule event and advanced once per frame by the world's artwork pass, in `World.step` and in `World.artworkFrame`, with or without a renderer. Editor playback and measurement (the creator, the tier measurement) sit outside this gameplay record: they are not part of the recorded state and no rule reads them.
  - **Created.** The mounted poses and the forcefield's clone come with the tank (`ActorArtwork.construct`, called from `createTank`); the forcefield's clone is built again when the field is set up again (`refreshForcefield`), the status marks' clips when a decoration begins (`decorateStatus`) and the infection's clip when the infection begins (`applyProjectileStatus`). Seeds are the tank's identity plus inputs specific to the attachment (the part for a mounted pose, the field's generation for a forcefield clone, the start frame for an infection), so a pose is the same on every machine. Parts that share a key share one mounted pose, owned by the first such mount in design order.
  - **Advanced.** `ActorArtwork` decides when a frame begins; the mounted poses enter and exit through it, and the attachments' clips move to the art age once it has moved (`PoseStore.advanceAttachments`). The pose record keeps the frame it stands at. The number of live records follows the artwork clocks (`PoseStore.size`).
  - **Read.** `partClip`, `statusClip`, `infectionClip`, `forcefieldRadius` and `forcefieldPartClip` only look: a read of a world-owned pose creates and advances nothing. A tank the world never built (a test's own) has no animation: its parts, field, marks and infection show their first frame, remembered so that the answer cannot depend on when it is read. This fallback is kept on purpose instead of raising an error (decided 2026-12-02); only tests and fixtures build such tanks, and a test (`tests/world-poses.test.ts`) proves the game never reaches it.
  - **Released.** The world holds the poses until the tank's artwork is released (`ActorArtwork`). A released tank's poses stop advancing and stay at their last frame for any reader that still holds the tank, through a lookup that is never iterated.
  - **Drawing.** The renderer (`TankView`, the portrait) reads the world's poses and keeps none. Two things back that up. `World.poses` and the renderer's and components' parameters are a read-only `PoseReader` whose clips are an `ArtClipView`, so creating or advancing a pose does not type-check there; only the simulation holds the writable `World.poseStore`. And `tests/pose-reads.test.ts` is a syntax scan (no type information) that fails if anything under `src/game/render`, `src/game/assets`, `src/components` or `src/game/services` calls a method that creates, advances or drops a pose (also through a variable assigned from the store or a clip), uses `poseStore`, or builds a `PoseStore`; it does not follow a store through a return value or a parameter, and a cast defeats the types. `AssetPack` provides the creator's hit tests and holds only the editor's measurement poses.

## Stand-in artwork

The game draws all of its artwork from numbers in `src/game/data`; no picture files are loaded. `src/game/core/art` owns the numeric shapes and their playback (clip timelines, display lists, part and status playback, projectile, contact and tank-bounds geometry), so the rules can read them without a browser. `src/game/assets` owns painting them.

- **Bubbles.** `src/game/assets/part-art.ts` paints the 20 body parts from numeric circles in `part-leaves.json` and their animation from `part-timelines.json`.
- **Weapons and modules.** The other 73 parts are painted from numeric layouts in `part-geometry.json`.
- **Projectiles.** `src/game/core/art/projectile-art.ts` builds cached polygons for each shot from `projectile-geometry.json`, and `src/game/render/projectile-view.ts` paints them. Painting and hit testing use the same polygons.
- **Screens.** The menu, HUD, minimap, pause, upgrade and win screens, the creator and the tank library draw simple shapes and text placed by the layout data in `src/game/data` (for example `hud-geometry.json`, `creator-palette.json`, `upgrade-screen.json`).
- **Tier measurement.** The editor measures a tank's tier from the area its body parts cover in the drawn artwork (`src/game/assets/class-measurement.ts`). The plan replaces this with a numeric calculation (workstream K). That calculation now exists in `src/game/simulation/body-size.ts` and is not yet used by the editor.

`src/game/assets/stand-in-art.ts` decides what is drawn. `part-art.ts`, `svg-compose.ts` and `raster.ts` draw it, and `part-cache.ts` keeps the drawn parts. `AssetPack` is the one object the rest of the code holds: it passes the shared `ArtLibrary` through, holds the editor's measurement poses and provides the creator's hit tests, and holds no live tank poses. `GameRenderer` owns Pixi textures and display trees and releases them when a run ends or the viewport unmounts.

## Audio

`AudioManager` (`src/game/services/audio.ts`) plays sound through ten general slots and advances music on the shared stage clock, so fades continue in menus and while paused. Every sound is generated on the device as a short WAV by `src/game/services/synth-audio.ts`: synthesized effects and a quiet looping tone in place of music. Pointer and key presses retry music the browser suspended. Own music is still to be made (plan, workstream J).

## Editor and tank library

- **Rules.** Pure editor operations live in `src/game/simulation`: `editor-selection.ts` (selection, twins, transforms, ordering, delete), `editor-placement.ts` (previews, snapping, drop checks), `editor-drag.ts` (dragging and mirrored twins), `editor-validation.ts` (budget and class checks), `editor-history.ts` (undo) and `editor-palette.ts` (affordability and unlocks).
- **UI.** `TankCreator` (`src/components/tank-creator.tsx`) owns pointer capture, the keyboard alternative and the design. `TankViewer` (`src/components/tank-viewer.tsx`) lists built-in and saved designs, sorts them and enters tank codes. The plan replaces both screens (workstream E).
- **Coordinates.** `src/game/core/display-transform.ts` converts pointer positions through the stage's CSS transform and device pixel ratio, with no DOM access of its own.

## Services

- **Profile.** `src/game/services/profile.ts` validates versioned JSON in `localStorage` under `soaptank.profile.v1`. A version mismatch resets it today; the plan adds step-by-step upgrades (workstream C).
- **Tank codes.** `src/game/services/tank-code.ts` is the entry point. To decode, it picks a format from a registry (`TANK_CODE_FORMATS`) by the shape of the text, never by trial decoding. To encode, it always uses the default format. Today's encrypted format (`tank-code-encrypted.ts`, AES-128-ECB with PKCS7 padding, built on Web Crypto) is version 1 and the only one. It is a compatibility format, not a security measure. The plan adds a new deterministic format (workstream D).
- **Online services.** `src/game/services/extensions.ts` holds a typed interface for community tanks, with an offline stub. The workshop client replaces the community-tanks stub (workstream G). Gameplay code never calls an endpoint.

## Data

The JSON files in `src/game/data` are hand-maintained source: parts, built-in tanks, waves, the enemy roster, rules, and the layout and geometry data the artwork and screens are drawn from. `catalog.ts` and `weapons.ts` expose them to the code. Edit the files directly and cover changes that affect rules with tests. Keep part IDs stable, because tank codes refer to them. Much of this content comes from the original game; see `NOTICE.md`.

## Extending

- **A new part.** Add it to `parts.json`, implement it in the relevant combat or behavior system, and give it stand-in artwork data. Use a new, stable ID.
- **A headless run.** A test or replay harness can construct a `World` and call `World.step` with seeded input, without a DOM. It plays by the same hit shapes, sizes and poses as the browser; there is nothing to bind first.
- **A different renderer** can read the same `World`.

## Test infrastructure

- `tests/` holds the rule and data tests, run by `bun test` through `bun run check`.
- `e2e/` holds the Playwright browser tests, run against a production build.
- `tools/visual-fixtures.ts` serves a development page on port 3102 with deterministic world snapshots, built from the production asset pack, simulation and renderer. Most browser tests load it, so the shipped app needs no debug routes. `tools/fixtures/` holds the scenarios.
- `tools/playthrough/` holds the bot that plays a fresh game to the boss and the win screen from a fixed seed (`e2e/playthrough.spec.ts`).
- `tools/recorded-runs/` and `recordings/` hold the recorded runs.
- `docs/world-state.md` lists everything a `World` holds, by kind; `tests/world-state.test.ts` fails when the list and the code differ.

## Recorded runs

A recorded run pins a whole run of the rules: the same start and the same input must give the same fingerprints. The replay checks selected rule state every 50 frames and at the end; a mismatch reports that checkpoint and the previous matching one. They guard the rules only, not drawing or sound. `docs/delivery.md` says how to run and re-record them.

- **A recording** (`recording.ts`) is plain data: the start configuration (seed, custom tanks, starting progression, whether the secondary help was seen), every frame with its kind (`World.step` or `World.artworkFrame`) and its commands, a step frame's input, and fingerprints. `createWorld` is the one place a recording builds a `World`.
- **The fingerprint** (`fingerprint.ts`) is a hash of the rule state, taken every 50 frames and after the last one. It reads the World and changes nothing a rule reads. It covers the rules' random state, mode, stats, progression, every field with its live and cached enemies, each tank's position, life, timers, guns and lost parts, shots, pickups and the shake. It leaves out everything drawing-only, `visualRng` included.
- **Recording** (`recordRun` in `run.ts`) lets a driver look at the world before each frame. The driver's choices go through `World.command`, and commands are accepted only from the driver, before a frame. **Replay** (`replayRun`, `replayRunAsync`) feeds the frames back and stops at the first fingerprint that differs.
- **The text format** (`codec.ts`, files `recordings/<name>.run.txt`) is line-based and has one form per recording: decoding refuses text that would not encode back to the same bytes.
- **Sources** (`sources.ts`, `targeted.ts`, `weapon-runs.ts`) list the runs. Each source supplies a driver and an end condition. Targeted runs also supply an observer that keeps the facts the run is for; it runs during recording and in the replay test.
- **Across engines.** This depends on the exact math above. `recordings/replay.test.ts` replays every run in Bun, and `e2e/recorded-run.spec.ts` replays the seed-17 bot run in Chrome. That recording matched every checkpoint in Bun and in Chromium. Safari, iPhone and ARM are not verified.
