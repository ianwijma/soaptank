# Soap Tank

Build a tank out of bubbles. Fight everyone else's.

Soap Tank is a free, open-source arena shooter that runs in the browser. Every tank is built from bubbles: pop enemies, collect what they drop, and grow into something bigger. It is written in TypeScript with Bun, Next.js, Tailwind CSS and PixiJS.

## Under construction

**[Soap Tank Roadmap](https://claude.ai/artifact/9A7gH4u7mQgGkzkathCC88)**: the steps from today to the first release, with what each one delivers.

**It is in development.** Today it fills the browser window and is played with keyboard and mouse. Phone controls, save and resume, a new editor and a community workshop are planned in [the Soap Tank plan](docs/v2-plan.md).

The game uses its own stand-in artwork, synthesized sound effects and placeholder music tones. It bundles no image, music or sound files from another game and never reads another game's files. Own music is still to be made.

## Run

Requires Bun 1.3.9 or newer and Node.js 20.9 or newer (for the Next.js tooling).

```sh
bun install
bun run dev
```

Open [localhost:3000](http://localhost:3000).

## Test and build

```sh
bun run check            # TypeScript, import boundaries, the rule tests in tests/ and the recorded runs
bun run lint             # Import boundaries between the layers (docs/architecture.md)
bun run test:recorded    # Replay the stored runs in recordings/ without a browser
bun run record           # Re-record the stored runs (say why in the pull request)
bun run format:check     # Formatting
bun run test:e2e         # Test build (light start), then the Playwright browser suite in e2e/, as CI runs it
bun run test:e2e:shipped # Production build, then the specs that need the real loading (e2e/shipped/)
bun run test:e2e:smoke   # Test build and one quick browser check, for local use
bun run build            # Production build
bun run start            # Serve the production build
bun run fixtures         # Gameplay, artwork and screen fixtures on localhost:3102
```

The browser tests use Chrome if it is installed, otherwise Playwright's Chromium (`bun x playwright install chromium`). Playwright writes its per-test output to `test-results/playwright`.

The full suite includes a bot that plays a fresh game through to the boss and the win screen from a fixed random seed. Locally it has a 5-minute budget. `SOAPTANK_PLAYTHROUGH_LONG_RUN=1` raises it to 10 minutes, as CI does.

### Environment variables for tests

- `SOAPTANK_PLAYTHROUGH_LONG_RUN`: see the playthrough bot above.
- `SOAPTANK_EFFECT_DIAGNOSTICS`: when set, `tests/effect-playback.test.ts` writes the frame differences of a failing comparison to `test-results/retained-effects/`.
- `SOAPTANK_E2E_FRAME_DELAY_MS`: milliseconds to delay each game animation frame in the browser tests, to stress slow rendering. The default is 0.

CI has one job per kind of test. The whole run takes about 3.5 minutes. Pull requests, pushes to `develop` and manual runs all run formatting, the import boundary lint, the rule tests, the recorded runs (their own job) and the full browser suite: 15 balanced slices that run at the same time, plus the bot playthrough in its own job, which also replays one stored recording in the browser. A browser slice has a 10-minute limit and the playthrough job 15 minutes. A change to documents only skips the browser jobs. See [delivery](docs/delivery.md).

## Play

- **W A S D:** move. The tank stays centered while the field slides.
- **Mouse:** aim. Hold the left button to fire primary weapons.
- **Space:** fire secondary weapons together, on their shared cooldown.
- **P or Escape:** pause and resume.
- **Q:** change the target lock.
- **M:** open and close the large map.
- **Settings → Controls:** every action above except aiming and Escape takes another key, mouse button or gamepad button. A key that another action holds is refused. A change is in force at once; **Restore defaults** takes them all back.
- Cross the edge of a field to travel to the next one. Enemies you leave behind keep their state, and cleared fields stay reachable. The map shows only the paths you have traveled.
- **Map button (top left):** cycle between a compact map, a large map and none.
- **Settings → Draw size:** 0.5× to 3×. A smaller size shows more of the field.
- Collect dropped bubbles. They heal first, then fill the growth bar, and a full growth bar upgrades the tank. Dying loses a tank level.

The menu also opens the tank creator and the local tank library. Designs can be saved, imported and exported as JSON, and shared as tank codes. Settings and progress are saved in the browser. Continuing restores your tank progression, not the run in progress.

## Repository layout

| Directory             | What it holds                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app`             | Next.js entry points, stage sizing and global styles                                                                                     |
| `src/components`      | React screens: menu, HUD, dialogs, settings, tank creator and tank library                                                               |
| `src/game/core`       | Types, input, per-frame constants, math and seeded random numbers, screen models                                                         |
| `src/game/data`       | Parts, built-in tanks, waves, rules and display layouts, as hand-maintained JSON                                                         |
| `src/game/simulation` | World state, combat, projectiles, enemy behavior, pickups, progression, editor rules                                                     |
| `src/game/assets`     | Stand-in artwork painting, raster assets, and artwork-backed tank and part hit testing                                                   |
| `src/game/core/art`   | Artwork data types, clip playback, and numeric projectile, contact and tank-bounds geometry                                              |
| `src/game/render`     | Pixi drawing; owns no game rules                                                                                                         |
| `src/game/services`   | Profile storage, tank codes, audio, the stage clock and stubs for online services                                                        |
| `tests`               | Rule and data tests, run by `bun run check`                                                                                              |
| `e2e`                 | Browser tests, run by Playwright                                                                                                         |
| `recordings`          | Stored recorded runs and the test that replays them                                                                                      |
| `tools`               | Test fixtures, the fixture server, the playthrough bot and the recorded-run harness                                                      |
| `assets/branding`     | Icon files                                                                                                                               |
| `docs`                | [Architecture](docs/architecture.md), [delivery](docs/delivery.md), [the safety net](docs/safety-net.md) and [the plan](docs/v2-plan.md) |

The simulation advances in fixed steps, 50 a second by default, and React stays out of the frame loop. See [the architecture](docs/architecture.md).

## License

The code is licensed under `AGPL-3.0-only`; the full text is in [LICENSE](LICENSE). Anyone who runs a changed copy as a network service must offer its users the source code of that version at no charge.

The license does not cover the content kept from an earlier game: the built-in tank designs, waves, part names and texts, menu and editor layouts and display data. Nor can it grant rights to that game's rules as such; the code in this repository that implements them is covered like all other code. [NOTICE.md](NOTICE.md) lists that content and the third-party licenses.
