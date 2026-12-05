# Soap Tank: plan

**Status: plan. Steps 0 to 7 of section 8 are done. The rest is not implemented yet.** It records the maintainer's decisions. No game code was run for this plan. Counts come from reading the source and data files, except the numbers of tests run, which come from test runs; code references may drift.

## 1. What Soap Tank is

Soap Tank is a browser arena shooter in which every tank is built from bubbles. Part of its content is kept from an earlier game and is listed in `NOTICE.md`. Today it fills the browser window and is drawn at the screen's pixels, and it is still played with a desktop keyboard and mouse. Soap Tank changes whatever makes the game better to play.

Goals, in priority order:

1. The game fills the screen and stays sharp at any size.
2. It plays well on a phone.
3. A community forms around it: people build tanks, share them, and fight each other's designs.
4. Gameplay is improved wherever it is awkward. No rule is fixed.

Soap Tank uses its own artwork and sound and never reads another game's files. It does not have to stay compatible with today's saves and tank codes. It lives in its own repository, `soaptank`, and at its own address, `soaptank.net` (section 3).

Out of scope: payments of any kind. The workshop is a free gallery. Artwork the project does not own is never bundled, uploaded or hosted (see `NOTICE.md`).

## 2. Decisions

Each entry is marked **decided** (the maintainer confirmed it), **proposed** (recommended, not yet confirmed) or **open**.

### Project

| Topic                                      | Decision                                                                                                                                                                                                                                                                               | State   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Name                                       | **Soap Tank**, two words, wherever people read it. `soaptank`, one word, wherever a space is not allowed.                                                                                                                                                                              | Decided |
| Where Soap Tank lives                      | `soaptank.net`.                                                                                                                                                                                                                                                                        | Decided |
| Repository                                 | `soaptank` on the maintainer's personal GitHub account, open source.                                                                                                                                                                                                                   | Decided |
| License                                    | `AGPL-3.0-only` for the repository's code, game and backend alike. Chosen so that a hosted copy with changes must publish them. The license cannot cover content kept from the original game, so that content is named in `NOTICE.md` and `README.md` as excluded (section 3).         | Decided |
| Contributor agreement                      | None for now. A contributor license agreement, collected by CLA Assistant, was planned and dropped on 2026-12-01. It can be added back if it is ever needed.                                                                                                                           | Decided |
| itch.io                                    | A project called Soap Tank under the identifier `soaptank`, for a later desktop or embedded web release.                                                                                                                                                                               | Decided |
| npm                                        | No package name is reserved. It only matters if a library is published.                                                                                                                                                                                                                | Decided |
| Trademark                                  | None is registered, and the trademark registers are not searched. Soap Tank was named without a search.                                                                                                                                                                                | Decided |
| When Soap Tank work starts                 | After the repository meets the requirements in section 3, on a date the maintainer chooses.                                                                                                                                                                                            | Decided |
| Compatibility with today's saves and codes | None required. Today's saves do not carry over, and Soap Tank gets its own tank code (workstream D).                                                                                                                                                                                   | Decided |
| Test safety net                            | Before Soap Tank changes the game, tests pin what it does today, both in the rules and in the browser.                                                                                                                                                                                 | Decided |
| Fast CI first                              | Before any other work, the full CI run is brought under 5 minutes, or under 10 if 5 needs fragile workarounds (section 5, phase 0).                                                                                                                                                    | Decided |
| Delivery                                   | Small pull requests, each reviewable in 5 to 10 minutes and merged into `develop` on its own. Stacked pull requests are allowed when they make a change easier to review, but are not the default (`docs/delivery.md`).                                                                | Decided |
| Second review                              | Every pull request is reviewed by a GPT model, Sol or Astra, before it merges. Feedback is addressed when it makes sense. Changed on 2026-12-03 for step 7, see "Decided on 2026-12-03, for step 7".                                                                                   | Decided |
| Deployments                                | Merges to `develop` do not deploy. A full release deploys to production; a release candidate is not deployed. A pull request with the `preview` label gets its own preview deployment (`docs/releasing.md`, `docs/deployment.md`). Changed on 2026-12-05 with the move to own hosting. | Decided |
| Code modernization phase                   | After the safety net, the code is restructured so it can take the Soap Tank changes. Nothing the player can see changes in this phase, and the tests prove it.                                                                                                                         | Decided |
| Name and branding                          | Soap Tank has its own name, documents and branding images (section 3). The artwork overhaul comes before the public launch.                                                                                                                                                            | Decided |
| What is kept from the original             | The built-in tank designs, waves, part names, texts, and menu and editor layouts taken from the original game stay, and so do the rules rebuilt from its code (section 3). The maintainer accepts the risk of keeping this content.                                                    | Decided |
| Game data                                  | The JSON files in `src/game/data` are hand-maintained source, edited directly and guarded by the tests.                                                                                                                                                                                | Decided |
| Exact math in the rules                    | The rules use their own sin, cos, atan2 and hypot (`src/game/core/exact-math.ts`) so a run gives the same result in every engine (verified for Bun and V8 only). Chosen on 2026-12-02 after a benchmark of eight options; an npm dependency and WebAssembly were dropped.              | Decided |
| Frontend hosting                           | Own infrastructure: one container in the homelab k3s cluster behind Cloudflare, at `soaptank.wijma.cloud` (`docs/deployment.md`). Not Vercel. Changed on 2026-12-05.                                                                                                                   | Decided |
| Backend hosting                            | A small rented VPS, built so it can move to another host later. Not Vercel (cost).                                                                                                                                                                                                     | Decided |
| Phones                                     | Must run well on a mid-range phone. The maintainer's high-end iPhone is the main test device.                                                                                                                                                                                          | Decided |

### Artwork, screen and controls

| Topic                          | Decision                                                                                                                                                                                                         | State   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Artwork                        | Soap Tank uses its own artwork everywhere. The current stand-in artwork stays until the artwork overhaul, before the public launch.                                                                              | Decided |
| Files from other games         | Never read, for anything, music included.                                                                                                                                                                        | Decided |
| Music                          | Soap Tank gets its own music. Until it exists, the game plays the placeholder tones it already has.                                                                                                              | Decided |
| Artwork in tests               | Tests use Soap Tank's own artwork only.                                                                                                                                                                          | Decided |
| Screen                         | The game fills the window and shows more of the field. No letterboxed box. Changed on 2026-12-03, see "Decided on 2026-12-03, for step 7": a phone sees less, and some screens keep a centred 550×450 layout.    | Decided |
| Order                          | Widescreen before mobile, because phones are wide and need the same view and HUD anchoring.                                                                                                                      | Decided |
| Frame rate                     | The picture is drawn at the screen's refresh rate by default, with a setting to limit it higher or lower. Changed on 2026-12-03, see "Decided on 2026-12-03, for step 7".                                        | Decided |
| Game speed                     | The rules always advance at the same speed, whatever the frame rate. The speed options are removed: 35 and 65 in the settings, and the 90 that the "efficient" setting applies.                                  | Decided |
| Pause, upgrade and win screens | Panels over the live game view, dimmed behind them, in place of today's frozen 550×450 picture. Done in step 7: the picture behind the panels is held still (a reading, see "How the items were read (step 7)"). | Decided |
| Mobile controls                | Twin-stick: one side of the screen moves, the other aims.                                                                                                                                                        | Decided |
| Tank facing                    | Today's rule stays: small tanks face the aim, large tanks turn with their movement. The aim (mouse or aim stick) points the turrets. Turning the hull toward the aim was considered and dropped.                 | Decided |
| Diagonal speed                 | One top speed in every direction, for keys and sticks alike. Keyboard diagonals become slightly slower than today.                                                                                               | Decided |
| Key bindings                   | Every action can be rebound, including to mouse buttons. Secondary fire stays on Space by default.                                                                                                               | Decided |
| Aim assist                     | Touch and gamepad only, with an off switch.                                                                                                                                                                      | Decided |

### Gameplay

| Topic                         | Decision                                                                                                                                                                                                                                                                                                                                              | State   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| What "tier" means             | The tank's class, currently 1 to 6.                                                                                                                                                                                                                                                                                                                   | Decided |
| What sets the tier            | The tank's size alone. Size also limits how many weapon points a tank can carry.                                                                                                                                                                                                                                                                      | Decided |
| Tier is calculated            | A tank's tier is worked out from its build. No code or publisher can set it.                                                                                                                                                                                                                                                                          | Decided |
| Stats come from the build     | Health, speed, turn rate and reward are calculated from the parts: few small bubbles make a light, fast tank, and many large bubbles and weapons make a tough, slow one. Nobody types them in. The starting values are in "Decided on 2026-12-03" below: weapons do not slow a tank yet.                                                              | Decided |
| One stat system               | Player tanks and enemy tanks use the same system, including for health.                                                                                                                                                                                                                                                                               | Decided |
| Health and growth             | Two bars. The health bar comes from the tank and is what damage removes. The growth bar fills from collected bubbles and triggers the upgrade. Hits never reduce growth.                                                                                                                                                                              | Decided |
| After an upgrade or downgrade | The new tank starts with full health. A downgrade also empties the growth bar.                                                                                                                                                                                                                                                                        | Decided |
| How bubbles are shared        | Bubbles refill health first, and only fill the growth bar once health is full. This is the scheme to start with; others are listed in workstream K.                                                                                                                                                                                                   | Decided |
| Starting values for stats     | Fitted to the stats of today's built-in tanks, then tuned through play.                                                                                                                                                                                                                                                                               | Decided |
| Built-in tanks                | Recalculated with the same formulas as every other tank.                                                                                                                                                                                                                                                                                              | Decided |
| Boss stats                    | Hand-set, for the game's own bosses only. The piñata tank is the one other exception (see "2026-12-05: Piñata tank").                                                                                                                                                                                                                                 | Decided |
| Stats in the editor           | The editor shows the calculated stats live while building.                                                                                                                                                                                                                                                                                            | Decided |
| Unlocks in a run              | The run's level decides what is available: each level-up unlocks the next tier and more weapons. Tiers 1 to 6 open as they do today. Tiers 7 and 8 open only after the player has beaten the first boss; unlocking them by filling the tier 6 growth bar was considered instead. A small tank may carry a weapon unlocked at a high level.            | Decided |
| Run start                     | Every run starts as the basic tank and works up. Quick play is a one-click start of such a run.                                                                                                                                                                                                                                                       | Decided |
| Upgrade choices               | On an upgrade the player chooses from all tanks they can use at that level, including workshop tanks. The upgrade screen is rebuilt to show many tanks.                                                                                                                                                                                               | Decided |
| Upgrade protection            | The new tank starts with full health, which ends today's near-empty bar after an upgrade. A separate temporary buffer was considered and dropped. The intent is that a fresh tank survives several hits. Whether it does depends on the health formulas and the enemies' weapons, which are tuned later; no guarantee is designed now (workstream K). | Decided |
| More tiers                    | Two more, 7 and 8, for very large tanks with larger weapons. Balance is worked out during implementation.                                                                                                                                                                                                                                             | Decided |
| Endgame                       | Several bosses and several kinds of special field, such as a wave arena found far from the center. Details are designed later.                                                                                                                                                                                                                        | Decided |
| Save and resume               | Required. Quitting must not force a restart.                                                                                                                                                                                                                                                                                                          | Decided |
| Save method                   | Checkpoints, not an exact freeze-frame. Clearing a field always saves.                                                                                                                                                                                                                                                                                | Decided |
| Quick switching               | Jump between editor, test arena, workshop and game without reloading.                                                                                                                                                                                                                                                                                 | Decided |
| One game frame                | Every area lives inside one frame that is loaded once. Each area has its own address for links and the back button, but moving between areas never reloads the game.                                                                                                                                                                                  | Decided |
| Which tank is in the address  | The editor and the arena take the tank from the address, so a reload or a shared link opens the same tank. Three kinds: a tank in the player's library, a published tank, and one version of a published tank.                                                                                                                                        | Decided |
| No codes in links             | A link names a tank by its id and never carries a tank code, because the code of a large tank is too long for an address. A code is entered through an "enter tank code" window in the game.                                                                                                                                                          | Decided |
| Share button                  | On tank, publisher and pack pages, in the editor, the arena and the library. A phone opens its share window; a desktop shows a link to copy. A tank that is not published has no link, so it is shared as a code to copy.                                                                                                                             | Decided |
| Community enemies             | Supported, with the player choosing which sources appear.                                                                                                                                                                                                                                                                                             | Decided |

### Decided on 2026-12-03, for step 6

The maintainer settled these while step 6 of section 8 was being worked on.

| Topic                           | Decision                                                                                                                                                                                                                                                                                                                                                                                 | State   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Health from weapons             | Health comes mostly from the bubbles, plus a bounded bonus for weapon points. Bubbles alone was considered and dropped: it left today's heavily armed enemies far weaker (Loki 200 to 40).                                                                                                                                                                                               | Decided |
| Player health                   | The same formula as for enemy tanks, then one stated factor per tier for the player role, so that each tier starts near today's bar length.                                                                                                                                                                                                                                              | Decided |
| Lowest player health            | A player tank has at least 50 health, the length of today's first bar. This lifts the starting tank, a single bubble. Leaving it weak and redesigning the tank were considered.                                                                                                                                                                                                          | Decided |
| Speed at the start              | Starting speed comes from size (the tier) alone, so the built-in player tanks move exactly as today. Any slowdown from weapon load is tuned through play later. The turn rules stay as they are: the turn rate follows the speed.                                                                                                                                                        | Decided |
| Waves after the recalculation   | The bounds in `rules.json` are widened just enough that every rule still matches every built-in tank it matches today. A rule may gain tanks. A test checks those earlier matches, and fails when a rule matches no built-in tank.                                                                                                                                                       | Decided |
| Boss trigger                    | At level 6, the boss comes on the first crossing into a field the player has not visited before, with at least 1,000 of 2,000 growth. Crossing back into a visited field does not bring the boss. Today's check is the same number on the old bar, and the same new-field rule. Bringing the boss on any crossing was considered and dropped.                                            | Decided |
| Health zero at the lowest level | The tank is thrown into the field it came from, or into the nearest neighboring field if it has not left the start field. It stays at level 0, with full health and a half-full growth bar.                                                                                                                                                                                              | Decided |
| Editing the tank in a run       | The player may change their tank during a run, and an edit resets nothing. It keeps the growth bar as it is. It keeps health at its current number, not its percentage: the maximum becomes the new build's health, so a build with less total health leaves a higher percentage and one with more leaves a lower percentage. Upgrade, downgrade and the throw at level 0 are unchanged. | Decided |
| Confirming an edit              | There is no confirm dialog. Now that an edit costs nothing, the Edit action opens the edit menu (the offered tanks and "Edit Your Current Tank") straight away. Every other guard on when Edit is available stays.                                                                                                                                                                       | Decided |
| Back from the edit menu         | The edit menu that Edit opens has a visible Back button, and Escape does the same. It leaves nothing changed and the game resumes in the state it was in before Edit. The upgrade menu after a full growth bar has no Back button and Escape does not close it: an upgrade must be chosen.                                                                                               | Decided |
| Stats in today's creator        | Until the new editor (workstream E), the enemy stats panel shows the calculated life, reward and speed as numbers. The sliders and the "suggested" switch are removed.                                                                                                                                                                                                                   | Decided |
| Several profiles                | A browser holds 6 profile slots. A profile's name is a label: it can be changed and need not be unique.                                                                                                                                                                                                                                                                                  | Decided |
| Profile selector                | The start screen lists the slots. The profile used last is selected if it loads, so Play stays one click. If it is broken, it is marked and the player chooses another slot. A menu button returns to the selector without reloading.                                                                                                                                                    | Decided |
| A profile that cannot be loaded | It is marked broken and is never overwritten. This covers a profile written by a newer game and one whose upgrade step fails. The player picks another slot, and can try the broken one again later.                                                                                                                                                                                     | Decided |
| Profile file                    | A profile is downloaded and uploaded as a file ending in `.soapprofile`. Its content is readable JSON text, so people can edit it and build tools for it.                                                                                                                                                                                                                                | Decided |
| Selector actions                | Download, upload into an empty slot, rename, duplicate into an empty slot, and delete. With no empty slot, a profile must be deleted first. Delete asks first and offers the download. Each slot shows the highest level reached, the number of saved tanks and when it was last played.                                                                                                 | Decided |

**How the items were read (step 6).** These readings were made while doing the work. The maintainer has not confirmed them.

- **UNCONFIRMED: an upgrade with no offer.** The offers leave out a tank above the level's tier limit (`classLimitForLevel`). When a continued history holds only tanks above the level's tier limit (a valid imported profile whose history starts with a tier 4 tank, at level 1), nothing would be left and the run would sit in the upgrade screen with nothing to choose. The level's default tank is offered then: the default lookup a fresh profile uses, for the level's own tier limit. No new number or table is used. Level 0 has no default tank and no upgrade.

### Decided on 2026-12-03, for step 7

The maintainer settled these while step 7 of section 8 (workstream A) was being worked on. Where they differ from the text of workstream A, these hold.

| Topic                                      | Decision                                                                                                                                                                                                                                                                                                                                                                                             | State   |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Aim reach                                  | No limit for now. The rules do not limit the aim distance, so a larger view or a smaller draw size lets a teleport part reach farther. This replaces the earlier decision to limit it.                                                                                                                                                                                                               | Decided |
| How much of the field is shown             | The game is drawn at one size, and a player sees whatever fits on their screen. A large screen sees more of the field. A phone sees less, also less than the 550×450 box: the view does not shrink to fit the box.                                                                                                                                                                                   | Decided |
| Draw size                                  | 2× on a desktop and 1× on a phone by default (screen pixels per game pixel). A slider in the settings changes it from 0.5× to 3×, with steps in between. It is the only such slider: it replaces the zoom setting, and a saved zoom value is dropped.                                                                                                                                                | Decided |
| Quality setting                            | Removed. The game is always drawn at full sharpness.                                                                                                                                                                                                                                                                                                                                                 | Decided |
| Frame rate                                 | The picture is drawn at 60 frames a second at most, on every screen, and there is no setting for it. A setting can be added later. This replaces the earlier decision to follow the screen's refresh rate with a limit setting.                                                                                                                                                                      | Decided |
| Bars on a phone                            | The health and growth bars sit top centre, between the minimap and the weapon panel.                                                                                                                                                                                                                                                                                                                 | Decided |
| Dim behind the panels                      | Black at 50% over the live game view, for pause, upgrade and win. The old blur is gone.                                                                                                                                                                                                                                                                                                              | Decided |
| Placeholder on the pause screen            | The words "temporary text" behind the Play button were a leftover in the pause layout data and are removed.                                                                                                                                                                                                                                                                                          | Decided |
| Draw size steps                            | The slider moves in steps of 0.25: 0.5, 0.75, 1 and so on up to 3.                                                                                                                                                                                                                                                                                                                                   | Decided |
| What counts as a phone                     | A device whose main pointer is touch and whose shorter screen side is under 600 CSS pixels. Tablets and touch laptops count as desktop. A phone gets the 1× default and the bars at the top.                                                                                                                                                                                                         | Decided |
| Bars on a narrow view                      | When the view is narrower than the bars panel, the bars are drawn shorter to fit; the name and numbers keep their size. This holds on a desktop and on a phone.                                                                                                                                                                                                                                      | Decided |
| Phone bars on a narrow view                | The bars sit between the minimap and the weapon panel only when the full panel fits there, which needs a view at least 821 game pixels wide. On a narrower view they sit at the bottom of the screen, as on a desktop, because the bars are slim and the place under the minimap is taken by the edit button (changed on 2026-12-04; they were first placed below the minimap and the weapon panel). | Decided |
| Key hints and About                        | Removed with the page header and footer. The start field's tutorial text teaches the controls and the settings show the key bindings. The About text can return with the public launch pages.                                                                                                                                                                                                        | Decided |
| Layout of the screens that fill the window | On the start screen, the main menu and the settings the background and effects cover the whole window and the version label sits in the window's corner. The title and buttons keep their 550×450 layout, centred at the draw size (confirmed on 2026-12-04).                                                                                                                                        | Decided |
| Second review during step 7                | While the GPT reviewers are unavailable (usage limit reached on 2026-12-03), an independent Claude Opus reviewer does the second review.                                                                                                                                                                                                                                                             | Decided |
| Screens that fill the window               | Everything that is not rebuilt later fills the window in step 7: the start screen with the profile selector, the main menu, the settings, the game, the HUD, and the pause and win screens. The editor and the tank viewer (workstream E), the upgrade screen (workstream H) and My tanks keep their 550×450 layout, centred; the upgrade screen only gets the dimmed live view behind it.           | Decided |
| Page header                                | Removed. The game fills the whole window. The "Actual size" and "Fullscreen" buttons and the "Soap Tank home" link are gone.                                                                                                                                                                                                                                                                         | Decided |

**How the items were read (step 7).** These readings were made while doing the work. The maintainer has not confirmed them.

- **UNCONFIRMED: 60 frames.** A screen within 2% of 60 Hz draws every frame, so it can draw up to 2% more than 60 a second. A strict cap would drop frames on such screens.
- **UNCONFIRMED: what moves smoothly.** Tanks, projectiles, pickups, the camera and what follows them are blended between rule steps. Animation frames, radar arrows, the minimap, the bars panel, flashes and shake are not. A move of more than 100 px in one step (200 px for the camera) is shown at once instead of blended.
- **UNCONFIRMED: the picture behind a panel.** The picture behind pause, the upgrade and edit menu and the win panel is held still, as the frozen picture was. The rules' artwork frames still advance underneath. On pause, flashes on screen at that moment stay in the held picture; on upgrade and win they fade.
- **UNCONFIRMED: Efficiency Mode.** It draws the game pixelated at resolution 1, or lower where the normal resolution is lower, and the offscreen tank pictures at 2.
- **UNCONFIRMED: canvas resolution.** It is the draw size times the device pixel ratio, stepped up to the next 0.25, at least 0.25, up to a cap. So a draw size below 1 is drawn at the screen's pixels. The cap is the GPU's own limit, with an upper bound of 8192 on the longer side. A view too large for the cap is drawn below the screen's resolution.
- **UNCONFIRMED: artwork buckets.** Artwork is drawn at 2, 4 or 8, within a memory budget of 256 MB that nothing reaches today. The rule ignores a part's own scale, so a part scaled 2 gets 0.5 picture pixels per screen pixel when the resolution equals the bucket.
- **UNCONFIRMED: offscreen tank pictures.** The upgrade menu's tanks and the portrait are drawn in steps of 0.5, between 2 and 4.
- **UNCONFIRMED: radar ring.** The arrows' ring is the smaller half of the view minus 25 and minus 5, which is today's 200 to 220 at 550×450.
- **UNCONFIRMED: bars on a very narrow view.** The bars panel stops shrinking at 300 game pixels; on a view narrower than about 325 it runs off the right edge. A long name is cut with an ellipsis before the count. The pause button sits over the bars' right end, as it already did at 550 wide; since step 8 an upright phone differs and has it above the bars.
- **UNCONFIRMED: large minimap on a phone.** The open large minimap covers the phone's top-centre bars.
- **UNCONFIRMED: screens that fill the window.** The editor, the viewer, My tanks and the upgrade menu, which keep their 550×450 layout by decision, sit over the same window-filling background.
- **UNCONFIRMED: panels over a run.** Pause, upgrade and edit, win and the secondary-weapon help are shrunk to fit the window when the draw size would cut them off. The game behind them is not. Since step 8 an upright phone differs for pause: its title and buttons are not shrunk with the panel.
- **UNCONFIRMED: draw size slider.** It applies on release when dragged with the mouse, and at once with the keys. Before Play the start screen uses the device default; the chosen size applies once the profile is loaded. Closing the settings during a drag drops the dragged value.
- **UNCONFIRMED: tank information in pause.** It sits in the pause panel's own 550×450 box, as part of the panel, and is not centred on the view on its own.
- **UNCONFIRMED: background particles.** The background is one canvas with min(1, draw size) canvas pixels per game pixel. The particle count scales with the visible area (15 a layer at 550×450), up to 128 a layer. A particle's pixel can differ by 1 of 255 from before.
- **UNCONFIRMED: screen backgrounds.** The start screen is transparent over the particle background, My tanks lost its header bar's own background, and the editor's first-run guide veil covers the whole view.
- **UNCONFIRMED: weapon panel.** It stays hidden until its first reveal, so a tank with six or more weapon rows no longer shows part of it in a run's first frames.
- **UNCONFIRMED: field disc.** It is drawn by a shader. Its soft edge differs slightly from the old picture.

### Decided on 2026-12-04, for step 8

The maintainer settled these while step 8 of section 8 (workstreams B and C, and the basic test arena of workstream F) was being worked on. Where they differ from the text of those workstreams, these hold. The Topic column names the workstream line each one settles.

| Topic                                                                                                        | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | State   |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Movement (workstream B, "One top speed in every direction")                                                  | With one top speed, today's speed-up and coast values apply along the movement direction. Speed is capped by length.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Decided |
| Two devices (workstream B, "Input layer")                                                                    | The most recently used device takes over everything: move, aim and fire.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Decided |
| Stick aim (workstream B, "Touch")                                                                            | The aim point is at a fixed distance in the stick direction. How far the stick is pushed only sets the teleport distance.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Decided |
| Teleport on a stick (workstream B, "Touch")                                                                  | A full push is the edge of the visible view.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Decided |
| Handling values (workstream B, "Handling values")                                                            | They are not shown in today's creator. They wait for the new editor. The test arena readout shows them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decided |
| Map action (workstream B, "Key bindings")                                                                    | The default key is M.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Decided |
| Conflicting bindings (workstream B, "Key bindings")                                                          | The new binding is refused. This differs from "flagged".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Decided |
| Gamepad (workstream B, "Key bindings" and "Gamepad")                                                         | Every action is rebindable to a gamepad button on the same screen, in step 8.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Decided |
| Touch controls (workstream B, "Touch")                                                                       | They are shown to anyone whose last input was touch, not to phones only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Decided |
| Secondary-fire button (workstream B, "Touch")                                                                | It follows the aim stick.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Decided |
| Aim assist (workstream B, "Aim assist")                                                                      | The starting cone and pull values are chosen during the work, recorded as unconfirmed, and tuned in the arena.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Decided |
| Portrait (workstream B, "Mobile page behavior")                                                              | The game is playable in portrait, with its own layout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Decided |
| Volume (workstream B, "Audio")                                                                               | There are separate sliders for sound and music, in step 8.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decided |
| App icons (workstream B, "Installable and offline")                                                          | A simple stand-in made from Soap Tank's own artwork.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Decided |
| New version in an installed copy (workstream B, "Installable and offline")                                   | An "update ready" notice with a reload button, shown outside a run only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Decided |
| Run-save storage (workstream C, "Profile, same workstream")                                                  | IndexedDB.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decided |
| Run saves (workstream C, "Checkpoints")                                                                      | A save is a point to return to, not a replay. There is one run save per profile slot, plus the previous checkpoint as a backup. The run save is removed only by New game (this replaces the earlier decision of the same day that it is removed when the run ends). Death, winning and quitting do not remove it. Death does not end a run in this game. The row "A run save belongs to its profile" still holds: a save that belongs to another profile is removed. Deleting a profile also deletes its run save; that is how the store was built and is not a separate decision. There is no saved-runs overview. | Decided |
| Pickups in flight at a field clear (workstream C, "Pickups in flight")                                       | The save waits until they land.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Decided |
| Continue (workstream C, "Resume")                                                                            | When a save exists, Play becomes Continue, with New game beside it. The "Use saved avatars from previous game" checkbox stays.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Decided |
| A save that no longer matches (workstream C, "After a game update")                                          | Only a change of the save-format version counts. The stat-formula version stored in the save is used.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Decided |
| Arena mode (workstream F, "Test arena"; open in section 9)                                                   | A World option that switches off waves, upgrades and game over.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Decided |
| Basic arena in step 8 (section 8, step 8; workstream F, "Test arena")                                        | The player drives a tank with the live speed and handling readout, and can spawn a built-in enemy, use a damage target, and use the controls: invulnerable and slow motion.                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decided |
| Arena address (section 4, address table and "No address on purpose")                                         | `/arena`, opened from the menu. It drives the last-used or basic tank. There is no tank parameter yet: the tank in the address ("Which tank is in the address" above) still holds, but step 8 does not build it.                                                                                                                                                                                                                                                                                                                                                                                                    | Decided |
| Graphics context loss (workstream B, "Resilience")                                                           | The game pauses while the picture is lost and goes on by itself when it is back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Decided |
| Audio waking up after a tab switch (workstream B, "Audio")                                                   | Effect sounds triggered in that moment are dropped.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decided |
| iPhone silent switch (workstream B, "Audio")                                                                 | The game follows it. Being muted on silent is accepted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decided |
| Continue position (workstream C, "Resume")                                                                   | The tank's position and facing at the save are restored.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Decided |
| Enemy tanks changed by an update (workstream C, "After a game update")                                       | The save loads and uses the tanks stored in it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Decided |
| Upgrade offers after Continue (workstream C, "Saved")                                                        | They use the avatar library stored in the save.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Decided |
| Installed app display mode (workstream B, "Installable and offline")                                         | Fullscreen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decided |
| New game when a save exists (workstream C, "Resume")                                                         | The game asks first, then replaces the save.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Decided |
| Page zoom (workstream B, "Mobile page behavior")                                                             | Off for the whole page, not only on the stage.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Decided |
| The player's own effects (workstream C, "Saved")                                                             | Status effects, cooldowns, forcefield and shields are not saved. After a Continue the player starts fresh.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decided |
| The player's allies (workstream C, "Saved")                                                                  | They are saved.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Decided |
| Uncollected bubbles (workstream C, "Saved")                                                                  | Bubbles lying uncollected in a field that is not cleared are not saved. They are lost on Continue.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Decided |
| Save and profile (workstream C)                                                                              | A run save belongs to its profile. The save remembers its profile, Continue shows only when it matches, and a save from another profile is removed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decided |
| Duplicate and Download of a profile (workstream C)                                                           | They leave the run save out.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Decided |
| Second review during step 8 (`docs/delivery.md`)                                                             | It is done by Opus or Sonnet while no GPT model can be reached. The standing rule is in `docs/delivery.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decided |
| Two devices in the same instant (workstream B, "Input layer")                                                | The device in control keeps it. When no device is in control yet, the first in a fixed order gets it: keyboard and mouse, then gamepad, then touch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decided |
| Volume sliders (workstream B, "Audio")                                                                       | The sliders replace the Music and Sound on/off switches. Off is the slider at zero. The word is "Sound". The faint tutorial text is hidden while the settings are open on the pause screen. This changes the earlier decision of the same day, that each slider sits next to its own switch.                                                                                                                                                                                                                                                                                                                        | Decided |
| Escape while rebinding (workstream B, "Key bindings")                                                        | Escape cancels listening for a key. Escape cannot be bound to any action.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Decided |
| Leaving the hotkey menu (workstream B, "Key bindings")                                                       | There is a way back that discards unsaved changes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Decided |
| What the map key opens (workstream B, "Key bindings")                                                        | It opens the bigger version of the map.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decided |
| An older profile that already uses a key that a new action has as its default (workstream B, "Key bindings") | This replaces the earlier decision of the same day, that an older profile already using M gives M to Map. When an older profile already uses a key that a newly rebindable action has as its default, the player's old binding wins and the new action starts as "not set". This holds for every new default, M included.                                                                                                                                                                                                                                                                                           | Decided |
| Pushes and the speed cap (workstream B, "One top speed in every direction")                                  | Pushes ignore the speed cap. The cap limits only the player's own driving. A push from a ripple or an enemy spike still knocks a driving tank away at full force.                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decided |
| Coasting after a diagonal push (workstream B, "One top speed in every direction")                            | A coasting tank that is pushed diagonally slides longer than before, because the coast values apply along the movement direction. Accepted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decided |
| Right-click menu (workstream B, "Key bindings")                                                              | When the right mouse button is bound, the browser's right-click menu is blocked only on the game stage, not outside it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decided |
| Actions without a key (workstream B, "Key bindings")                                                         | A pointer on the menu names every action that has no key, whatever the cause. It stays until the player dismisses it or every action has a key.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Decided |
| Where the update notice shows (workstream B, "Installable and offline")                                      | The "update ready" notice shows on the main menu only, and also in a normal browser tab, not only in an installed copy.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decided |
| Efficiency Mode and volume (workstream B, "Audio")                                                           | Efficiency Mode mutes without changing the player's slider values. Turning it off restores the volumes the player had.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Decided |
| Sticks and speed (workstream B, "Touch" and "Gamepad")                                                       | For driving, a stick only gives a direction. However far the stick is moved, the tank drives at full speed; there is no analog driving speed. This is about driving only: teleport distance still follows how far the aim stick is moved, as the stick aim rows say.                                                                                                                                                                                                                                                                                                                                                | Decided |
| Gamepad in menus (workstream B, "Gamepad")                                                                   | The pad's pause button opens and closes the pause menu. Nothing else in menus is driven by the pad in step 8.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Decided |
| Portrait pause button (workstream B, "Mobile page behavior")                                                 | In portrait it sits above the bars.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decided |
| Large map in portrait (workstream B, "Mobile page behavior")                                                 | It is narrowed to fit the screen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decided |
| Settings, tank info and the start screen in portrait (workstream B, "Mobile page behavior")                  | They are shown at draw size, like the menu.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decided |
| Arena field edge (workstream F, "Test arena")                                                                | The edge stays open in the arena. Shots and enemies misbehave outside the field, and the maintainer knows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decided |
| Zero health in the arena (workstream F, "Test arena")                                                        | The tank respawns in the middle of the field with full health.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Decided |
| The damage target (workstream F, "Test arena")                                                               | It stands still, cannot die and does not shoot. It counts the damage of each hit and the damage in total.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Decided |
| The pointer for actions without a key (workstream B, "Key bindings")                                         | It looks at keys and mouse buttons only. A missing gamepad button does not count. This narrows the earlier row of the same day that the pointer names every action without a key "whatever the cause": that still holds for keys and mouse buttons.                                                                                                                                                                                                                                                                                                                                                                 | Decided |
| Gamepad teleport with the aim stick at rest (workstream B, "Gamepad")                                        | The teleport goes to the normal aim point.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decided |
| Portrait settings and tank info (workstream B, "Mobile page behavior")                                       | In portrait the tank is hidden behind the pause settings and the tank info screen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Decided |
| New game button (workstream C, "Resume")                                                                     | Next to Continue, New game is a proper second button, smaller than Continue. This refines the earlier row of the same day that says New game sits beside Continue.                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Decided |
| A damaged saved run (workstream C, "Resume")                                                                 | A saved run that cannot be read is reported on the menu, and New game is offered with the usual confirm. It is never replaced silently, and Play does not overwrite it.                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decided |
| Arena panel (workstream F, "Test arena")                                                                     | The panel sits top right and is folded on phones.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decided |
| Arena slow motion (workstream F, "Test arena")                                                               | It is selectable: half, quarter and tenth speed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Decided |
| Arena menu button (workstream F, "Test arena")                                                               | Icon only, no label.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Decided |
| Hints on controls that act on tap (workstream B, "Mobile page behavior")                                     | On touch, press and hold shows the hint. A normal tap acts as before.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Decided |
| Touch secondary-fire button (workstream B, "Touch")                                                          | It is always there on the aim side. With no aim stick held it rests at a fixed spot. While aiming it moves beside the aim thumb. This refines the earlier row of the same day that the button follows the aim stick.                                                                                                                                                                                                                                                                                                                                                                                                | Decided |
| Swap sticks setting (workstream B, "Touch")                                                                  | It sits on the hotkeys/bindings screen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decided |
| Aim assist and the arena target (workstream B, "Aim assist")                                                 | The assist also pulls toward the arena's damage target.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Decided |
| Aim assist and teleport (workstream B, "Aim assist")                                                         | The assist never moves a teleport. A teleport goes to the plain aim point.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decided |
| Aim assist switch (workstream B, "Aim assist")                                                               | It sits on the hotkeys/bindings screen, with Swap sticks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Decided |
| Stick aim distance (workstream B, "Touch" and "Gamepad")                                                     | Touch and gamepad keep separate aim distances. Both are starting values, tuned later in the arena. This refines the earlier row of the same day that the aim point is at a fixed distance in the stick direction: that still holds for each device, with its own distance.                                                                                                                                                                                                                                                                                                                                          | Decided |
| Save after a game update (workstream C, "After a game update")                                               | When the save format has changed, the menu still shows Continue, with a notice that the game was updated and the run restarts at the player's level with their tanks. This builds on the earlier row of the same day that only a change of the save-format version counts as a save that no longer matches.                                                                                                                                                                                                                                                                                                         | Decided |
| The old save after an update (workstream C, "After a game update")                                           | Starting the restarted run replaces the old save without a confirm. This refines the earlier row of the same day that the run save is removed only by New game: a save that no longer matches is also replaced when the restarted run starts.                                                                                                                                                                                                                                                                                                                                                                       | Decided |
| Tanks in the restarted run (workstream C, "After a game update")                                             | The tank designs come from the profile, not from the old save. The earlier row of the same day that the save loads and uses the tanks stored in it holds for a save that matches.                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decided |
| Enemies in the restarted run (workstream C, "After a game update")                                           | The restarted run uses the same enemy choice as the interrupted run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Decided |
| A save from a newer game version (workstream C, "After a game update")                                       | It is never replaced without asking. The menu reports it, and New game replaces it after the usual confirm. If the backup can be read, Continue uses the backup. This is the exception to the row above: the restart with the profile's tanks applies only to a save from an older save format.                                                                                                                                                                                                                                                                                                                     | Decided |
| Arena panel and touch sticks (workstream F, "Test arena")                                                    | While a touch stick is held, the open panel folds away and comes back when the stick is let go. The small open panel in phone landscape, which scrolls inside, is accepted. This adds to the earlier row of the same day that the panel is folded on phones.                                                                                                                                                                                                                                                                                                                                                        | Decided |
| Hint wording on touch (workstream B, "Mobile page behavior")                                                 | The hints keep the word "Click" on touch too.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Decided |
| Creator hints on touch (workstream B, "Mobile page behavior")                                                | A held hint in the creator shows in a fixed strip at the top of the creator, at a readable size.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Decided |
| Hold time for hints (workstream B, "Mobile page behavior")                                                   | Half a second, as a starting value. This sets the time for the earlier row of the same day that press and hold shows the hint.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Decided |

**How the items were read (step 8).** These readings were made while doing the work. The maintainer has not confirmed them.

- **UNCONFIRMED: aim assist starting values.** The maintainer confirmed how they are set: chosen during the work and tuned in the arena. Only the starting cone and pull themselves are unconfirmed.
- **UNCONFIRMED: upright menu and pause size.** The main menu and the pause title and buttons keep their arrangement and are shown at the draw size, or at the scale where they fit the width: 300 game pixels for the menu, 360 for pause, whose one layer also holds its settings and tank information and so does not change size when they open.
- **UNCONFIRMED: upright pause button.** In a run it is a round button 48 game pixels across, 8 above the bars, at the right.
- **UNCONFIRMED: upright large map width.** It keeps the compact map's margin at each side. The weapon panel lies over its top right corner.
- **UNCONFIRMED: behind the upright pause screen.** So that nothing lies under the title and buttons, the picture held behind pause leaves out the field's hint text and the large map when it is open. The compact map stays, and the tank stays behind the Play button.
- **UNCONFIRMED: upright settings, tank information and start screen.** "At draw size" is read as the menu's: at the draw size, or at the scale where 360 game pixels fit the width. To fit, settings become one centred column, each binding's name sits above its field, tank information's columns and lists move together, and a slot's actions wrap below its name in a narrower start panel.
- **UNCONFIRMED: upright start screen with every slot in use.** Content taller than the 550×450 box stays centred on it, and a long profile name is cut short.
- **UNCONFIRMED: what goes with the tank.** Behind the upright pause settings and tank information, the bubble under the tank is left out with it. Other tanks, pickups, the compact map and the HUD stay, and the hint text is left out as behind the whole upright pause screen.

### 2026-12-05: Piñata tank

The maintainer confirmed these. Levelling is too slow today, and the piñata speeds it up.

| Topic       | Decision                                                                                                                    | State   |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- | ------- |
| Piñata tank | A new enemy with no weapon and very low health.                                                                             | Decided |
| Spawn       | Each wave has a 50% chance to include one piñata.                                                                           | Decided |
| Reward      | 3 times the reward of the strongest enemy in the same wave, capped at the reward cap of 500.                                | Decided |
| Stats       | Hand-set, like the bosses. This is an exception to "Stats come from the build" and "Boss stats" above.                      | Decided |
| Look        | A normal tank with a bubble-colour shimmer (the colours of the growth bubbles), drawn by the renderer.                      | Decided |
| Movement    | It moves like other enemies, at its own speed. The edge rule applies to it like any other enemy.                            | Decided |
| Death drop  | A burst of many small bubbles.                                                                                              | Decided |
| Late kill   | The bubbles of a piñata killed after the field is cleared are pulled to the player, like the cleared field's other bubbles. | Decided |

### Workshop

| Topic                  | Decision                                                                                                                                                                                                                                                                | State   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Location               | Subpages of the same site, not a separate domain.                                                                                                                                                                                                                       | Decided |
| Login                  | Discord.                                                                                                                                                                                                                                                                | Decided |
| Tank images            | None stored. The server holds tank data only, and every tank is drawn in the browser.                                                                                                                                                                                   | Decided |
| Link preview images    | A server address that returns a picture of a tank, drawn on request. Left for later, not part of the launch.                                                                                                                                                            | Decided |
| Tier filter            | Required.                                                                                                                                                                                                                                                               | Decided |
| Publisher pages        | Public page per publisher listing their tanks.                                                                                                                                                                                                                          | Decided |
| Popularity             | Measured by use, not by star ratings. Each tank shows an overall figure and a recent figure.                                                                                                                                                                            | Decided |
| Sorts                  | Newest, latest updated, most used overall and most used recently.                                                                                                                                                                                                       | Decided |
| Use count              | A workshop tank counts one use each time it is part of someone's run, as an enemy source or as a tank the player takes. Once per tank per run, the author's own runs included. Resuming a saved run does not count again. Arena sessions and library adds do not count. | Decided |
| Guest and account      | Without login the library lives on the device and is lost if the browser's storage is cleared. With login it is tied to the account.                                                                                                                                    | Decided |
| Publishing             | A tank is private until its maker publishes it.                                                                                                                                                                                                                         | Decided |
| Versions               | A published tank is one entry with versions. Each version never changes. The latest is shown by default. A new version does not reset the tank's use figures.                                                                                                           | Decided |
| Unpublishing           | Not possible. A published tank stays published. Its author can hide it from their own page, and it remains findable elsewhere.                                                                                                                                          | Decided |
| Removal                | Only by a moderator, after confirming a report. Nothing is ever erased: a removed tank is hidden from everyone and the owner can restore it. A removed tank also leaves every pack.                                                                                     | Decided |
| Moderators             | One owner account, the maintainer's, appoints and removes moderators and can undo anything a moderator did.                                                                                                                                                             | Decided |
| Account deletion       | Supported. The account's personal details are erased and its tanks stay, shown under "deleted user".                                                                                                                                                                    | Decided |
| Library                | Two kinds of entry. A subscribed workshop tank follows its latest version and cannot be edited. A copy is the player's own tank, editable, with no link back to the tank it was copied from.                                                                            | Decided |
| Copies                 | Copying someone's tank, changing it and publishing it as your own is allowed. Exact copies are not refused.                                                                                                                                                             | Decided |
| Tanks during a run     | A run keeps the versions it started with. Nothing changes mid-run.                                                                                                                                                                                                      | Decided |
| Tank code              | Deterministic: the same build always produces the same code. Two kinds: a full code holding the whole tank, and a workshop reference pointing to a published tank. A full code is text to copy and paste, never part of a link.                                         | Decided |
| Weekly pack            | The most used tanks of the past week, top 10 per tier, installable in one click. Other "top X" packs later. It ranks enemy-role tanks only (the role rule, workstream G).                                                                                               | Decided |
| Weekly pack version    | The pack takes each tank's latest version at the moment it is built and keeps that version.                                                                                                                                                                             | Decided |
| Weekly pack schedule   | Built automatically every Friday at 06:00 UTC. Past weeks stay playable, and the current week is advertised in the game.                                                                                                                                                | Decided |
| Packs and stat changes | Old packs play with the current stat formulas.                                                                                                                                                                                                                          | Decided |

## 3. Name, license and kept content

Soap Tank has its own name, repository and address.

### Name and places

All rows are decided.

| Thing                 | Value                                                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| Display name          | Soap Tank, two words                                                                               |
| Identifier            | `soaptank`, where a space is not allowed: the repository, the package name, the itch.io identifier |
| Environment variables | Prefix `SOAPTANK_`, for example `SOAPTANK_PLAYTHROUGH_LONG_RUN`                                    |
| Profile storage key   | `soaptank.profile.v1`                                                                              |
| Website               | `soaptank.net`                                                                                     |
| Discord server        | Soap Tank                                                                                          |
| Repository            | `soaptank` on the maintainer's personal GitHub account                                             |
| itch.io               | Project "Soap Tank", identifier `soaptank` (claimed)                                               |
| License               | `AGPL-3.0-only` for the code; `NOTICE.md` lists the content it does not cover                      |

In prose the name is always two words, never joined.

### Store text

For itch.io and the Discord server. itch.io allows 120 characters for the short description.

- **Tagline** (51 characters, liked by the maintainer): "Build a tank out of bubbles. Fight everyone else's."
- **Short description** (105 characters, proposed): "Build a tank out of bubbles and fight everyone else's. A free, open-source arena shooter in your browser."
- **Once phones are supported** (111 characters, proposed): "Build a tank out of bubbles and fight everyone else's. A free, open-source arena shooter for browser and phone."
- **Longer description** (proposed): "Soap Tank is a free, open-source arena shooter where every tank is built from bubbles. Pop enemies, collect what they drop, and grow into something bigger. Design your own tanks in the editor, share them in the workshop, and fight the community's creations. Plays in the browser, on desktop and phone." This describes the finished game. Until the workshop and phone support exist, cut those sentences or mark the game as in development.
- **Genre.** A top-down arena shooter: a twin-stick shooter with a tank builder. On itch.io: Shooter. Proposed tags: `twin-stick-shooter`, `top-down-shooter`, `arena-shooter`, `tanks`, `level-editor`, `open-source`. Not called a roguelite, because runs are saved and resumed.

### What was kept from the original

| Item                                               | Why it stays                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Built-in tank designs, waves, part names and texts | The game is not playable without them. The built-in tanks stay as they are, stored stats included, except that all 75 show "Unknown author" as their author; converting them to the new format (workstream D) and recalculating their stats (workstream K) come later. The boss keeps hand-set stats. |
| Display data in `src/game/data`                    | The stand-in artwork and the screens are drawn from it: timelines, layouts, geometry and effect clips.                                                                                                                                                                                                |
| Menu and editor layouts                            | Kept for now. They are replaced when those screens are rebuilt (workstreams A and E).                                                                                                                                                                                                                 |
| Rules rebuilt from the original's code             | They are the engine. The code modernization in section 5 restructures them.                                                                                                                                                                                                                           |

**A known risk.** The rows above are content and rules that come from the original game, not the project's own work. `NOTICE.md` credits them to that game's creators, without naming them, and lists them as excluded from the license; the game itself has no credits screen. The maintainer accepts this risk for now. No legal review has been done.

**License scope.** `AGPL-3.0-only` covers the code the maintainer and contributors wrote, including the code that implements the kept rules. It cannot grant rights to the original game's rules and content as such, or to third-party material. The `LICENSE` file is the unmodified license text, which may not be changed. `NOTICE.md` and `README.md` name the excluded content and the third-party licenses. The license does not protect the name.

### License and publication

All rows are decided.

| Item                  | Requirement                                                                                                                                                                                                                                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| License               | The unmodified AGPL-3.0 text as `LICENSE`, and `"license": "AGPL-3.0-only"` in `package.json`. Both are in.                                                                                                                                                                                                                 |
| Contributor agreement | None for now (section 2).                                                                                                                                                                                                                                                                                                   |
| Default branch        | `develop`, which matches the CI trigger in `.github/workflows/ci.yml`.                                                                                                                                                                                                                                                      |
| Public                | The repository is public and stays public. On 2026-12-01 the format check, `bun run check` and the full browser suite (`bun run test:e2e`, which includes the bot playthrough) passed in CI on `develop` at `f5e70d3`. The one commit after it, `6e07dcf`, changed only `AGENTS.md`, so CI skipped the browser jobs for it. |

### How the tests guard the engine

- **Browser tests.** Each browser test runs once, on Soap Tank's own stand-in artwork.
- **Rule tests.** They read the data in `src/game/data`; `tank-code.test.ts` and `roster-identity.test.ts` check the built-in tanks' codes against the designs stored beside them.
- **Music.** No test covers own music, which does not exist yet. `e2e/feedback.spec.ts` checks that the placeholder tones play.
- **The whole game.** The stand-in tests, the bot playthrough and the recorded runs (section 5, phase 3): 69 stored runs. A replay checks a fingerprint of the rule state every 50 frames and at the end.

## 4. Architecture and hosting

### One app frame

Today the game is a single screen-state machine inside `GameShell`. Soap Tank keeps everything inside one game frame that is loaded once and stays loaded. The frame holds the drawing surface, loaded art, audio, the profile and the tank being worked on. The game, the editor, the test arena and the workshop are areas shown inside that frame.

Switching between areas never reloads the game. Going from the editor to the arena and back, or from a workshop tank into a run, swaps what the frame shows and nothing else.

Each area still has its own address, so that it can be linked, bookmarked and reached with the browser's back button. The address changes as the player moves, but the frame does not restart. Only opening a link from outside, or pressing the browser's reload button, loads the game, and that happens once.

| Address                  | Area                                                |
| ------------------------ | --------------------------------------------------- |
| `/`                      | Menu and the game                                   |
| `/editor`                | Tank editor                                         |
| `/arena`                 | Test arena                                          |
| `/library`               | The player's own and subscribed tanks               |
| `/workshop`              | Browse community tanks                              |
| `/workshop/t/<id>`       | One tank, latest version                            |
| `/workshop/t/<id>/v/<n>` | One version of a tank                               |
| `/workshop/u/<handle>`   | One publisher                                       |
| `/workshop/packs`        | The weekly packs, this week's first                 |
| `/workshop/packs/<week>` | One pack                                            |
| `/moderation`            | The report queue, for moderators and the owner      |
| `/terms`, `/privacy`     | What a publisher agrees to, and what data is stored |

The spellings are a first proposal and can change in implementation. What is decided is that each of these has an address.

**No address on purpose.** Settings are a panel over the game. A run in progress has no address either: saves live on the device, so a link to one would mean nothing to anyone else.

**Which tank (editor and arena).** The editor and the arena take the tank from the address. A reload then returns to the same tank, and "can you try this tank?" can be sent as a link.

| In the address     | Meaning                                                                            | Who can open it            |
| ------------------ | ---------------------------------------------------------------------------------- | -------------------------- |
| Nothing            | Editor: a new tank. Arena: the tank used last, or the basic tank if there is none. | Anyone                     |
| `?tank=local:<id>` | A tank kept in the player's library: unpublished, or a copy                        | Only the player who has it |
| `?tank=<id>`       | A published tank, latest version                                                   | Anyone                     |
| `?tank=<id>&v=<n>` | One version of a published tank                                                    | Anyone                     |

What the editor does with each:

- **A tank in the library** opens for editing.
- **The player's own published tank** opens the working copy that becomes its next version. With a version number, the next version starts from that older version.
- **Someone else's published tank** opens for viewing only, with "copy to my library" to edit it. This keeps the rule that only your own tanks can be edited.

The arena drives the named tank. A second value, `enemy=`, names the opponent, which is how "fight it" on a tank page works. Under the role rule (workstream G), `tank=` names a player-role tank and `enemy=` an enemy-role tank.

**No tank codes in addresses.** A link names a tank by its id and never carries the code itself. The code of a large tank is too long for an address: among today's built-in tanks the median code is about 1,400 characters and the largest about 32,000, and browsers, servers and chat apps cut off or reject addresses far shorter than that. A tank therefore needs an id before it can be linked, and it gets one by being published.

**Enter tank code.** A code comes into the game through a window, not through an address.

- **Where.** The menu, the library, the editor and the arena each have an "enter tank code" button.
- **What it does.** The player pastes a code and sees the tank drawn with its stats. From there: copy to my library, open in editor, or try it in the arena (driven if it is a player-role tank, as the opponent if it is an enemy-role tank, under the role rule in workstream G).
- **Both kinds of code.** A full code shows the tank it holds. A workshop reference opens that tank's workshop page.
- **Kept across a reload.** A tank entered from a code is held on the device as a draft, so reloading the editor or the arena keeps it. It joins the library only when the player saves it.
- **A bad code** says what is wrong with it and changes nothing.

**Other rules for addresses.**

- **Filters in the address.** The workshop list keeps tier, type and sort in the address (for example `?tier=3&sort=most-used`). A filtered list can be shared, and the back button restores it.
- **Login return.** After logging in with Discord the player comes back to the area they left, not to the menu.
- **Removed or missing tanks.** A link to a removed tank, or to a library tank that is not on this device, shows a short message saying so and offers the workshop.
- **Opening a link changes nothing.** A tank from a link is never added to the library, subscribed to or published without the player choosing it. The same holds for a pasted code, which also passes the same size and part-count limits as any other tank.

**Share button.**

- **Where.** Tank page, publisher page, pack page, editor, arena and library entries.
- **On a phone** it opens the phone's own share window.
- **On a desktop** it shows the link with a copy button. The same panel is the fallback wherever the browser has no share window.
- **Published tank.** The link is the workshop address. It names a version only when the player is looking at a specific one.
- **Tank that is not published.** It exists only in the player's library and has no id, so there is no link to give. The share button offers the tank's code to copy instead, and says that anyone who enters the code gets a copy of the tank. This is not publishing: the tank does not appear in the workshop and gathers no uses. To share it as a link, the player publishes it.
- **From the arena** the link opens the arena with the same tank, and the same opponent if one was chosen. This works for published tanks. For a tank that is not published, the other player enters its code in the arena.

### Starting the game

Today the page opens on a short start screen with the Soap Tank wordmark and a Play button. Pressing Play draws the stand-in artwork, with a progress display, and then shows the menu. Nothing has to be picked or uploaded first, which matters most on phones.

### Frontend

A client-side app, served as one container (the Next.js standalone server) on own infrastructure: the homelab k3s cluster behind Cloudflare (`docs/deployment.md`). Workshop pages fetch from the backend in the browser, so the frontend only delivers the game's files. The game itself must be fully playable when the backend is unreachable.

### Backend

One container on a small VPS, at an `api.` subdomain of the game's domain.

- **Stack.** Bun, the Hono web framework, the Drizzle SQL layer and SQLite.
- **Stateless program, one data file.** The program keeps nothing in memory between requests. All data is in one SQLite file on a persistent disk.
- **Backups.** Nightly copies taken in a way that is safe while the database is in use, kept off the server, with a restore that is actually tried.
- **Scheduled jobs as plain commands.** Backups, count roll-ups and the weekly pack build. The pack build can be re-run safely and catches up after downtime.
- **Configuration by environment variables.**
- **Same repository as the game,** so the server runs the same validation and stat calculation as the browser.

**Moving later.** Database access goes through one layer, so the host can change. That is a bounded piece of work, not a switch: moving from SQLite to another database needs a data migration, and moving to Cloudflare Workers changes how scheduled jobs run. If the VPS is outgrown, Cloudflare Workers with D1 is the likely destination.

**Scaling while on the VPS.** Cloudflare's free tier in front caches public, anonymous read endpoints for a short time. Use counts are batched.

### Security

To be designed before the backend is built:

- **Login.** Discord sign-in with the standard protection against forged login responses.
- **Sessions.** A cookie the page's scripts cannot read, sent only over HTTPS, and revocable on the server. The site and the `api.` address count as different origins, so the server lists exactly which origin may call it with a login.
- **Forged requests.** Protection so another website cannot publish or report in a logged-in player's name.
- **Permissions.** Every change is checked against the account making it. Three roles exist: player, moderator and owner.
- **Caching.** Only anonymous responses are cached. Nothing tied to a login is. Cached pages are purged when moderation removes a tank.
- **Input limits.** Size, part-count and number-range limits on every route that accepts a tank, not only on drawing routes.
- **Secrets** stay in the server's environment, never in the repository.

### Operations

- **Monitoring.** Error reporting and an uptime check for the backend.
- **Cost.** A stated monthly ceiling for the VPS and CDN. Not set yet.
- **Moderation.** Reports are handled by moderators that the owner appoints (workstream G).

## 5. Safety net and code modernization

Five phases come before any Soap Tank feature. CI is first made fast (phase 0). Tests then pin what the game does today. The rules are then made independent of the browser, so that whole runs can be recorded and replayed. With those recordings in place, the code is restructured for Soap Tank while everything stays green.

### What exists today

Declarations are counted from the source on 2026-11-17. The numbers of tests run come from runs of the suites; pass rates over repeated runs and run times are not recorded.

- **Rule tests.** About 1,050 test declarations in 157 files under `tests/`, run by `bun run check`, which runs 1,215 tests; some declarations are repeated over several inputs. They exercise the engine without a browser, and none import a React component.
- **Browser tests.** 111 files under `e2e/`, run by `bun run test:e2e` one at a time against a production build. The full suite runs 150 tests, all on the stand-in artwork.
- **CI.** On pull requests, pushes to `develop` and manual runs: the format check, the TypeScript check, the lint for imports between layers (since phase 4), the rule tests, and the full browser suite (`bun run test:e2e`) split into slices, plus the bot playthrough in its own job. The whole run takes about 3.5 minutes (measured on 2026-12-01; see `docs/delivery.md`).
- **A full playthrough.** A bot plays a fresh game through to the boss and the win screen from a fixed random seed (`tools/playthrough/`, `e2e/playthrough.spec.ts`). It runs in a browser and checks broad outcomes such as "won" and "reached every level", not the exact course of the run.
- **Added since.** `docs/safety-net.md` records which rule code the tests reach (phase 1). CI checks the imports between layers with a linter (phase 4). There is no linter for anything else.
- **Dependencies.** No development dependency is set to `latest`: `@playwright/test` and the type packages are pinned to exact versions in `package.json`, and the others use version ranges that the committed `bun.lock` and CI's `--frozen-lockfile` fix.

### Gaps

This list describes the state before the phases below. Phase 1 closed gap 5, phase 2 removed the obstacles of gap 2, and phase 3 closed gap 1 with the recorded runs.

1. **Nothing pins a whole run exactly.** The tests check individual rules and layouts. A restructure of `World` (1,483 lines) could change the order of one random draw, alter every later encounter, and still pass them all.
2. **A run cannot be replayed exactly today.** Six things stand in the way. The last three were found on 2026-12-01. This is the state on 2026-12-01; phase 2 removed all six on 2026-12-02:
   - **Shared random numbers.** The background particles draw from the same random-number generator as the rules (`src/components/game-shell.tsx`), so a visual effect changes which enemies appear.
   - **Rules that read the artwork.** In the browser, hits, tank widths, shield sizes and shot outlines come from the loaded artwork through six hooks (`src/components/game-viewport.tsx`), and hit tests also take the zoom setting. Without a browser the engine falls back to rough approximations, so it plays a slightly different game.
   - **Real time and side commands.** Some timers advance on real elapsed time, and choices such as an upgrade pick are sent outside the per-step input record.
   - **Settings that change the rules.** Enemy Spike hits read the camera zoom and the screen-shake offset (`src/game/simulation/spikes.ts`). The "efficient" setting skips the background's random draws (`src/game/core/main-background.ts`), so with the shared generator it changes which enemies appear.
   - **Memory cleanup.** Effect, pickup and tank-artwork playback inside the simulation track objects through weak references (`effect-playback.ts`, `pickup-display.ts`, `actor-artwork.ts`), so what advances in a step depends on when the browser frees memory. The bot already works around this (`tools/playthrough/browser.ts`). Whether it can change a rule outcome is not verified.
   - **Animation pose.** Whether a part can be hit depends on the animation frame its artwork is in (`src/game/assets/asset-pack.ts`).
3. **Many tests pin the current presentation.** 27 of the 111 browser test files refer to the 550×450 stage or the actual-size switch (a text count), and Soap Tank replaces those screens on purpose. A failing test must say clearly whether something broke or something was meant to change.
4. **Nothing covers what Soap Tank adds:** other window shapes, touch, gamepad, save and restore, the new tank code, the backend.
5. **Coverage is unknown.** Nobody has measured which engine code no test reaches.

### Phase 0: fast CI

This comes before everything else, because every later change waits for CI.

**Measured on 2026-11-30 and 2026-12-01**, from one run of each kind:

| Run                             | Time         | What takes the time                                                              |
| ------------------------------- | ------------ | -------------------------------------------------------------------------------- |
| Pull request                    | 2.5 minutes  | The smoke test only                                                              |
| Full suite, after a merge       | 35.5 minutes | 149 browser tests in 28 minutes and the bot playthrough in 5.7 minutes           |
| Everything else in the full run | 2 minutes    | Install, format, rule tests, browser install and the build (about half a minute) |

The cause is in `playwright.config.ts`: one worker, on one machine. Times per test are not logged.

**Work.**

- **Slices.** The browser suite is split across several machines that run at the same time. Each slice runs its tests as today, so this adds no risk of flaky tests. More machines are fine: the repository is public, so the minutes cost nothing.
- **One job per kind of test.** Format and rule tests, the browser slices, and the bot playthrough each get their own job, so a failure names its kind.
- **The bot playthrough alone.** It is one test of 5.7 minutes, so slicing cannot shorten it. It runs in its own job, and making it faster is part of this phase.
- **Changes that touch no code.** A change to documents only skips the browser tests.
- **Several workers per machine.** Tried, and kept only if repeated runs stay green. The browser tests depend on frame timing.
- **Times per test are reported,** so the slowest tests are known.
- **No test is removed** to gain time. The restructure in phase 4 needs them.

**Target (decided).** The full run takes under 5 minutes. If that needs fragile workarounds, under 10 minutes is accepted.

**On pull requests (decided).** The full browser suite runs on every pull request only if it takes under 5 minutes. Otherwise pull requests keep the smoke test and the full suite runs after the merge, as today.

**Done when** the target is met on repeated runs, and `docs/delivery.md` and `README.md` describe the new jobs and time limits.

### Phase 1: safety net

**Done on 2026-12-01.** The record is `docs/safety-net.md`: the baseline, the coverage map, the three journeys and the test kinds. "What exists today" and "Gaps" describe the state before this phase: run times and coverage are now measured there, so gap 5 is closed.

- **Baseline.** Run every test once on the repository's first commit. Record what passes, what is flaky and how long it takes. Flaky tests are fixed or set aside with a note, so that a red result later means something. A flaky test of a screen that Soap Tank replaces (the editor, the tank viewer) is set aside, not fixed: 42 of the 111 browser test files cover those two screens.
- **Coverage map.** Measure which engine code the rule tests reach and add tests where Soap Tank will cut deepest: movement and facing, input, the profile, wave and roster selection.
- **Player journeys in the browser.** A small set of end-to-end tests written as what a player does, with the game's own artwork so they run in CI:
  - Start a game, play, pause, upgrade, clear a field, quit and continue. Today the menu's "Use saved avatars from previous game" checkbox restores progression only; a true resume journey arrives with workstream C.
  - Build a tank in the editor, save it and load it.
  - Change settings and key bindings, reload the page and find them kept.
  - Journeys reach the page through shared helpers. When Soap Tank replaces a screen, the helpers change and the journey stays.
- **Sort the tests.** Mark each test file as **engine** (rules that Soap Tank keeps) or **presentation** (exact layouts, pixel comparisons, the 550×450 stage). The mark decides what a failure means later. Sorting by file name is enough; no test is rewritten for it.
- **CI.** Add the journeys to the pull-request run.
- **The bot playthrough stays** as the only whole-run check until recorded runs exist. They exist since phase 3.

### Phase 2: self-contained rules

**Done on 2026-12-02**, in pull requests #15 to #35. The six obstacles under gap 2 are removed; that list describes the state before this phase. `docs/architecture.md` describes the code as it is now.

| Item                          | What is in place                                                                                                                                                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Separate random numbers       | The background has its own source. `World` has a second seeded generator for drawing-only rolls. A test shows the background cannot change what the rules draw.                                                                                                                      |
| Shapes from numbers           | Nothing in the game binds a hook any more; the four tank-shape queries stay replaceable for tests only. Hits, widths, shield sizes and shot outlines come from numeric shapes in `src/game/core/art`, the same in a browser and without one.                                         |
| Stepped time                  | The rocket volley counts steps (one shot every 5 steps while the world is running). The rules run at 50 steps a second; the speed options are removed from the settings.                                                                                                             |
| Commands in the record        | Gameplay choices enter through `World.command` and belong to a step. Frames behind the upgrade menu are artwork-only frames (`World.artworkFrame`). Each frame exposes its kind and its commands. At the end of phase 2, tests replayed scripted frames; phase 3 added the recorder. |
| Settings out of the rules     | Screen shake is simulation state, advanced in the step whatever the setting. No rule reads the zoom or a graphics setting.                                                                                                                                                           |
| No memory-cleanup timing      | Playback runs from ordered lists with explicit removal. The bot's memory workaround is gone.                                                                                                                                                                                         |
| Hits and animation pose       | The simulation creates every pose a rule reads at a rule event and advances it once per frame. Drawing only reads them. The editor keeps its own poses, outside the game.                                                                                                            |
| Artwork code out of the rules | The numeric playback and geometry code lives in `src/game/core/art`, and the input listeners in `src/game/services/game-input.ts`. A test fails when simulation or core imports artwork, rendering, services or components.                                                          |
| Size calculation              | `bodySize` in `src/game/simulation/body-size.ts`: a fixed grid, each cell counted once, the same on every JavaScript engine. It gives all 75 built-in tanks their stored tier. Nothing uses it yet (workstream K).                                                                   |

**Rule changes made on purpose.** Each is stated in its pull request.

- A seed brings other enemies than before, because the background, effect rotation and the collapse flash no longer draw from the rules' generator.
- The rocket volley holds while the world is stopped. It lasts 50 steps, which is one second unless the page draws fewer than 10 frames a second: the stage catches up at most 100 ms of steps per drawn frame.
- With screen shake switched off, a run uses the same random numbers and shake offsets as with it on. The shake holds while the world is stopped. Enemy Spike's range check and contact point no longer scale with the zoom.
- A mounted part that was hidden used to get its pose late; it now has one from the moment its tank exists.
- Without a browser the rules use the real shapes, not one circle per part.

**What the player sees change.**

- The speed setting is gone. The settings screens show a gap where its row was, and the paused settings rows slide in three steps earlier.
- Efficiency Mode no longer speeds the game up: it ran the rules at 90 steps a second and now runs them at 50, like every other setting.
- Pausing during a shake holds the picture where the shake stopped, and the shake picks up again on resume. Menus draw no shake. The shake setting now hides every shake, the collapse ring's included.
- Nothing else is meant to look different.

**Decided on 2026-12-02, after the work.** The maintainer settled three choices that came up: a paused picture shows the frozen shake offset, not a centred picture; the gap where the speed row was stays until the settings screens are rebuilt; a tank the game world did not create keeps the first-frame pose fallback, which only tests and fixtures reach.

**Found, not changed.** Two oddities of the current game came up and were left as they are:

- Closing the secondary-weapon help while an edit is being reversed sets the world to playing behind the closing menu. Cancelling the edit can then leave the world stopped with no dialog open.
- An upgrade that opens on the frame a field crossing arrives can leave the flow in its crossing state with no crossing.

**Manual play.** The maintainer played a short session on 2026-12-02. The game seemed playable. The maintainer stopped before reaching an upgrade and trusted the tests for the rest, for lack of time for a full playthrough. The rule tests, the full browser suite and the bot playthrough pass.

**Noted in that session, for later.** None of these was changed. Whether they predate this phase was not checked; the start screen and the hotkey screen were not changed in it.

- **Menu after loading.** The title shows for a moment without the menu, after a progress bar that is visible only briefly. If something needs to load, the bar should stay visible longer before the menu appears.
- **Hotkey screen buttons.** "Save Settings" and "Restore defaults" sit close together and look different. They should sit side by side and look alike.
- **No way back without saving.** The hotkey screen has no cancel button, so it cannot be left without saving the changes.

**The phase as it was planned.** The list below is kept as written before the work, so its "today" is 2026-12-01.

The rules must give the same result in a browser, in a test and on a server. This phase removes the obstacles listed under the gaps.

- **Separate random numbers** for the rules and for visual effects.
- **Shapes from numbers.** Hits, sizes and outlines come from each part's numeric data, not from drawn artwork or the zoom setting. All six hooks are listed and replaced. The stand-in artwork already describes bubbles as numeric circles (`src/game/data/part-leaves.json`), and 73 other parts have numeric layouts (`src/game/data/part-geometry.json`).
- **Stepped time.** Timers count simulation steps, not real time. Game speed becomes fixed.
- **Commands in the record.** Upgrade picks, closing a help panel and similar choices become recorded commands beside the per-step input.
- **Settings out of the rules.** No rule reads the zoom or a graphics setting. **Settled on 2026-12-02: screen shake stays part of Enemy Spike hits.** Enemy Spike hit tests use a shake offset that the simulation advances, whatever the player's shake setting. The setting only decides whether the shake is drawn.
- **No memory-cleanup timing.** Playback inside the simulation advances the same objects on every machine, whenever the browser frees memory.
- **Hits and animation pose.** **Settled on 2026-12-02: the pose is part of the recorded state.** The simulation advances each part's pose per step, and hit tests keep using that pose. Making hits independent of the pose was considered and dropped.
- **Artwork code out of the rules.** The simulation imports artwork code in 8 places today (for example `src/game/simulation/world.ts`), and `src/game/core/input.ts` listens on the window. That code moves to the layer it belongs to, which the linter in phase 4 needs.

These are small, deliberate rule changes: a hit decided by a numeric circle can differ by a pixel from one decided by drawn artwork, and enemies appear in a different order for a given seed. A player should notice nothing. They cannot be guarded by recordings, which did not exist in this phase. They are guarded by the rule tests, the bot playthrough and manual play. Tests that pin the old pixel behavior are updated in the same change, with the reason stated.

This phase also delivers the size calculation that workstream K needs.

### Phase 3: recorded runs

**Recording before phase 2 was proposed and has lapsed.** It was never confirmed, and phase 2 was done first, in the order of section 8 (2026-12-02). The test it depended on was run at the start of this phase: the bot wins a run without a browser, and two runs from the same seed give the same result.

**Exact math came first.** On 2026-12-02 Bun and V8 were found to differ in the last bits of `sin`, `cos`, `atan2`, `hypot` and `pow`, so a recording made in one engine could not match a replay in another. The rules now use their own exact math (`src/game/core/exact-math.ts`, one pull request before this phase). It is a deliberate, small rule change: results move in the last digit, and the rule tests and the bot playthrough guard it. Identical results are verified for Bun and V8 only.

**Done on 2026-12-02**, in pull requests #42 to #47. `docs/delivery.md` (Recorded runs) says how to use them.

| Item                   | What is in place                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The check at the start | Without a browser the bot won from seeds 17, 1, 2, 3, 5, 7 and 11, and two runs from seed 17 ended with the same frame count, random state and stats.                                                                                                                                                                                                                                                                                                  |
| What is recorded       | The start configuration (seed, custom tanks, starting progression, whether the secondary help was seen), and every frame's kind (step or artwork-only) and commands; a step frame also keeps its input. No setting is stored, because none changes a rule since phase 2. A recording is a text file in `recordings/`.                                                                                                                                  |
| What is compared       | A fingerprint of selected rule state every 50 frames and after the last one (`tools/recorded-runs/fingerprint.ts`). A failing replay names the first differing checkpoint and the last matching one.                                                                                                                                                                                                                                                   |
| Sources                | 69 runs: the bot's whole game from seeds 17, 1 and 2; one run for each tier 1 to 6; one run for each of the 55 weapon families (a family is one weapon rule; weapons only enemies carry come in on a custom enemy tank); the boss; a downgrade; the escape at level 0; a field crossing with a return; custom enemy tanks and a custom avatar.                                                                                                         |
| What a run must reach  | Each run states what only its subject can cause (a weapon's own effect, an arrival, a level drop), and the replay checks it too: a file that replays cleanly but stops short fails.                                                                                                                                                                                                                                                                    |
| Without a browser      | `bun run test:recorded`, also part of `bun run check`, and a CI job of its own. All 69 replay in about 2 minutes 15 seconds locally; one whole bot run takes 30 to 40 seconds, and the 66 short runs together about 25.                                                                                                                                                                                                                                |
| In a real browser      | The Bot playthrough job replays the stored seed-17 run in Chrome (Chromium when the runner has no Chrome) and compares all 1,376 fingerprints (`e2e/recorded-run.spec.ts`). A copy with one fingerprint changed must fail at that checkpoint. It takes about 22 seconds locally. Like the other browser jobs, it is skipped for a change to documents only. The three bot runs also replayed without a difference under Node 22, checked once by hand. |
| Re-recording           | `bun run record`. A change that re-records says why in its pull request description (`docs/delivery.md`).                                                                                                                                                                                                                                                                                                                                              |

**Changed on purpose in this phase.**

- The rules use exact math (above). A seed can play out differently in the last digit of an angle or a distance.
- The bot makes its upgrade pick and closes the help through `World.command`, and aims at whole pixels, so its runs can be stored and stay small. Its run from seed 17 takes 68,800 frames.

**Found, not changed.**

- Nothing applies the `weaken` status. Damage reads it, and the status tick counts it down.
- The player's infect shot is removed after one contact check. It infects an enemy it overlaps in that check and does nothing at range.
- Some short runs need a seed that brings their enemy early; the jam and sticky-shot recordings use seed 2. A change that moves the random draws may need a new seed for them.
- The fingerprint leaves out three things. Each mounted part's own animation frame: the pose reader can create a fallback pose. The World's next id: reading it advances it. The target locks: they are hooks, not data. It covers the tank's artwork phase.
- The editor's tier measurement uses the browser's own math, so two engines may give a hand-built tank a different tier until the numeric size calculation replaces it (workstream K).
- On the fixtures page, switching fixture during the bot playthrough lets the old run overwrite the status later. Only the test page is affected.

**The phase as it was planned.**

- **What is recorded.** The starting configuration (seed, the settings that affect rules, the enemy sources), the per-step input, and the commands.
- **What is compared.** A short fingerprint of the world state every few steps. A test replays each run and reports the first step that differs.
- **Sources.** The existing bot on several seeds, plus short targeted runs for each tier, each weapon family, the boss, death and downgrade, field crossing, and custom enemy tanks in the roster.
- **Without a browser.** Runs replay in a plain test process. One check replays the same recording in a real browser and confirms identical fingerprints. How long a replay takes is to be measured.
- **Re-recording is one explicit command.** A change that re-records must say why in its description.
- **Limit.** They guard the rules only, not drawing or sound.

### Phase 4: code modernization

The code is restructured so each workstream has a place to attach. Each item keeps the current behavior as its default.

| Change                                                                                                                                                                                                                                                                                      | Prepares |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **One source for the stage size.** The numbers 550, 450, 275 and 225 appear on about 65 lines across 25 source files outside `src/game/data` (a text count, so a few may be unrelated). Replace them with two named things: the simulation box and the visible area. Both start at 550×450. | A        |
| **One place that decides sharpness.** Canvas resolution and the size artwork is drawn at come from one service, set to today's values.                                                                                                                                                      | A        |
| **Split the asset loader.** `src/game/assets/asset-pack.ts` is separated into the stand-in artwork, drawing and caching.                                                                                                                                                                    | A, D, J  |
| **Input as actions.** Devices produce the same per-step input record the simulation already takes. Keyboard and mouse become the first device, with identical output.                                                                                                                       | B        |
| **Handling and tier tables as data.** Speed, armor and size tables stop assuming six tiers. Values stay the same.                                                                                                                                                                           | B, I, K  |
| **World state inventory.** List everything a run holds and separate plain data from the callbacks and timers attached to it. Saving and restoring is workstream C, not this phase.                                                                                                          | C        |
| **Tank code behind one interface** with a format version, so a second format can be added.                                                                                                                                                                                                  | D        |
| **Module boundaries enforced by a linter.** Rendering, browser services and simulation are separate by convention today. A lint rule makes a wrong import fail the build. It lands last, after phase 2 has moved the artwork code out of the rules; today it would fail.                    | All      |

**Rules for this phase.**

- **Every test stays green, including the presentation tests.** Nothing visible changes, so nothing should fail.
- **No recorded run is re-recorded.** A change that needs a re-record alters behavior. It is taken out and handled as a Soap Tank change later.
- **Bugs found are written down, not fixed in passing.** A fix changes behavior and gets its own change.
- **Code that Soap Tank replaces is left alone.** The current editor and tank viewer screens (`tank-creator.tsx`, `tank-viewer.tsx`, about 2,000 lines together) are replaced in workstream E. Their engine-side rules (placement, selection, validation) are kept and covered.
- **Scope is the table above.** Restructuring for its own sake is out. This phase shows the player nothing, so it must stay short.

**Done when** every item in the table is in place with unchanged defaults, CI is green, and a manual play session finds no difference.

**Done on 2026-12-02.** The items are in pull requests #49 to #60; #61 is this record. CI was green on each of them and on `develop` after the last item (`e45c920`). The maintainer played a session (below). `docs/architecture.md` describes the code as it is now.

| Item                                   | What is in place                                                                                                                                                                                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One source for the stage size          | `SIMULATION_BOX` and `VISIBLE_AREA` in `src/game/core/constants.ts`, both 550×450. The CSS takes the visible area from three custom properties. `tests/stage-size.test.ts` fails on a bare 550, 450, 275 or 225 outside its list of exceptions. |
| One place that decides sharpness       | `src/game/render/sharpness.ts`: the stage resolution per quality setting, the scale artwork is drawn at, and the resolution of the offscreen tank pictures. All are today's values.                                                             |
| Split the asset loader                 | `stand-in-art.ts` decides what is drawn, `part-art.ts`, `svg-compose.ts` and `raster.ts` draw it, `part-cache.ts` keeps it. `AssetPack` is still the one object the rest of the code holds.                                                     |
| Input as actions                       | `GameInput` builds the per-step input record from input devices. `KeyboardMouseDevice` is the only one. Tests written against the old code pin its frames and callbacks.                                                                        |
| Handling and tier tables as data       | `src/game/data/tiers.json`: one row per tier (speed, armor, ring, size limit, weapon points) and one per level (length of the growth bar). The counts come from the table (`src/game/core/tiers.ts`).                                           |
| World state inventory                  | `docs/world-state.md` lists every field of `World` by kind, and the callbacks and timers attached to rule state. `tests/world-state.test.ts` fails when a field is added or removed without it.                                                 |
| Tank code behind one interface         | `TankCodeFormat` and a registry in `src/game/services/tank-code.ts`. Today's format is version 1 and the only one.                                                                                                                              |
| Module boundaries enforced by a linter | `eslint.config.mjs`: a wrong import between layers fails `bun run lint`, which is part of `bun run check` and of CI.                                                                                                                            |

No recorded run was re-recorded.

**How the items were read.** These readings were made while doing the work. The maintainer has not confirmed them.

- **World state inventory.** A document and a test. `World` itself is unchanged: its callbacks are still plain fields.
- **Sharpness.** The plan says "one service". It is a module of the rendering layer, so that rendering does not import the browser services.
- **Tier tables.** The tables are data and no longer have six built in. Adding a row alone does not open a seventh tier.
  - **Follows the table:** which class a stored design may have (`TIER_COUNT`), the length of the saved history (`LEVEL_COUNT`), the level a run starts at from its history, and the level of the enemy weapon budget (`MAX_LEVEL`).
  - **Stays a number in the code:** the limits that decide who gets which tier. Following the table there would open a seventh tier before the first boss (section 2). These are the tier cap of the allowance, of tank eligibility and of the editor, the upgrade offers and their loading, the level-up check, and the editor's ring and class gates. Workstream I changes them when it builds the unlock.
  - **For workstream I to look at:** the rule formulas that contain a tier number, for example the spike and repulsor forces.
- **Input.** There is one device. Which aim counts when two devices give one in the same step is not decided (workstream B).
- **Stage size.** The editor and viewer screens keep their own numbers until workstream E replaces them. Numbers that are not the stage size stay numbers: the 550×550 artwork squares and one position in the pause layout.
- **Linter.** "Fail the build" is read as: fail `bun run check` and CI. `next build` does not lint. Two rules, taken from `docs/architecture.md`: simulation, core and data import nothing from rendering or the browser services; rendering imports nothing from the browser services. The browser services have no import rule, because the components hold the renderer.
- **Tank code.** The format of a code is told from the shape of its text. The second format is not designed. `profile.ts` still accepts only today's shape for a stored design.

**Manual play.** The maintainer played a session on 2026-12-02.

- **What was played.** `develop` with all the game code of this phase merged (`0db7f41`), run with `bun run dev`. The linter and this record change no game code.
- **Verdict.** No large change.
- **Two things stood out** (below). Both were compared in a browser with the build from before this phase (`0ba479b`), as a production build and with `bun run dev`. Both also appear there, so this phase did not cause them.

The two things:

- **Start screen after a load.** For a moment the start screen is drawn at 550×450 in the top-left corner of the larger stage frame, with a greyed Play button. Then it fills the frame.
- **After Play.** For a moment the title shows without the menu. This was already noted in the phase 2 session.

**Noted in that session, for later.** None of these was changed.

- **Both moments above.** Ideas for later: the start screen fills the frame from its first frame, and the menu fades in.
- **"temporary text" on the pause screen.** A dark line of text behind the Play button. The words are not in the repository, before or after this phase. Where they come from was not traced.
- **Bubbles lost outside the field.** A bubble a tank drops can land outside the playable area and is then removed. Proposed by the maintainer, not decided: the bubble bounces back in. That would be a rule change.
- **Fire cannot be rebound.** Primary and secondary fire have no row in the settings. The maintainer wants both bindable to a mouse button or a key, for example secondary fire on the right mouse button. Section 2 already decides that every action can be rebound, mouse buttons included (workstream B).

**Found, not changed.** Reported by the agents that did the work and by the second reviews. Not every one was checked again.

- **Armor does nothing in play.** The armor table is only shown in the tank info panel. No damage rule reads it.
- **Quality setting.** A game started on low quality is not pixelated until the setting is switched away and back to low. Antialiasing is fixed when the game starts. Glow filters run at 1× when the stage runs at 2×.
- **Tank codes.** A code typed in upper case passes the shape check, and can then fail as "invalid padding" when its first or last three characters changed. A part key with a comma or semicolon gives a code that cannot be decoded. Copying a built-in tank from the viewer makes a new code, so entering that code gives a tank with a different identity in the roster.
- **Input.** Space bound to up or down still fires the secondary weapon. Escape pauses whatever key pause is bound to. Releasing one Shift, Ctrl or Alt releases both. The lock key is stored in the profile but has no row in the settings.
- **Randomness in drawing.** Pickup artwork draws from `Math.random`, so it does not repeat from a seed. Whether a rule reads a pickup's animation frame was not traced. A `World` built without a seed is not repeatable; the recorded runs always pass one.
- **Layers.** `MainEffects` is drawing-only but lives in the simulation folder. `projectileWidth` is a fifth shape query that `tests/layer-imports.test.ts` does not guard.
- **Editor rules.** A stale comment in `editor-validation.ts` says only five ring radii exist; there are six. Build validation ignores the level for enemy designs.
- **Tests and tools** still write 550 and 450 as numbers in places. Some pin the size on purpose. Workstream A has to go through them.
- **CI.** On 2026-12-02 `bun install` failed on a CI machine several times: with a tarball integrity error, or by running into the job's time limit. A re-run passed each time.

### During the workstreams

- **Engine tests and recorded runs** must stay green unless the change is meant to alter the rules. Then the test or recording is updated in the same change, with the reason stated. Workstream K is the first such change.
- **Presentation tests** are retired when their screen is removed. Each retirement is named in the change that causes it, and the replacement gets a journey or its own tests.
- **The wide view should not need a re-record.** The simulation keeps its 550×450 box, so the same inputs must give the same run. This shows the wide view did not leak into the rules. It does not show that players have the same reach as before (workstream A).

**Tests each workstream adds.**

| Workstream                  | New tests                                                                                                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. Fill the screen          | Browser runs at several window shapes and pixel densities (16:9, ultrawide, phone both ways). Canvas size matches the window, the HUD stays inside the view, artwork is drawn at least as large as it is shown.                |
| B. Controls and mobile      | Each device produces the expected input record. Touch journeys with an emulated phone, plus checks on real phones. Bindings survive a reload.                                                                                  |
| C. Save and resume          | Save, reload the page, resume. Saving at awkward moments (crossing, upgrade screen, pickups in flight) neither loses nor duplicates progress. A damaged save is reported, not silently discarded.                              |
| D. Tank renderer and code   | The same build gives the same code every time. Encode then decode returns the same build. Stored code examples, so the format cannot drift unnoticed. Invalid and oversized codes are rejected cleanly.                        |
| G. Workshop and backend     | API tests against a throwaway database. Login and permission checks. The weekly pack build with a fixed clock, run twice to show it is repeatable.                                                                             |
| H. Community tanks in a run | Recorded runs with each source mix. Every wave can still be filled when sources are community-only or a tier is empty.                                                                                                         |
| K. Stats from the build     | The browser and the server return identical stats for the same build. Stored examples of build and stats, so a formula change is always deliberate. Deliberately abusive builds (stacked, tiny, scattered) get sensible stats. |

## 6. Workstreams

### A. Fill the screen, sharp

**Why it is blurry today.** Three layers each bake in a pixel size:

1. The stage is stretched by a CSS `transform: scale()` (`src/components/game-shell.tsx`, the `ResizeObserver` effect), so every canvas is enlarged as a bitmap.
2. The game canvas is 550×450 at 1× or 2× (`src/game/render/pixi-renderer.ts`, `init`). Fullscreen needs about 2.4× at 1080p and 4.8× at 4K, before device pixel ratio.
3. Every vector shape is turned into pixels once, at 2× (`rasterSvg` in `src/game/assets/raster.ts`, with the scale from `src/game/render/sharpness.ts`), and textures have no per-scale variants.

**Work.**

- **Render scale.** One service publishes the scale (stage scale × device pixel ratio, stepped and capped). The main renderer and the other Pixi apps resize to it.
- **Sharp textures.** Soap Tank's own artwork is made of shapes described by numbers, so it is drawn at whatever size the screen needs (workstream J). Textures are drawn on demand at the needed size, cached by scale, capped by GPU texture size and a memory budget, with smaller copies for zoom-out.
- **Filters.** Any filter that assumes one texture pixel per stage pixel must scale with resolution. Whether Pixi 8.22 runs filters at 1× by default was not checked.
- **Wide view.** The canvas takes the window's shape. The simulation keeps its 550×450 box centered inside it, because some rules compute in stage pixels around (275,225): Enemy Spike hits (`src/game/simulation/spikes.ts`), coordinate rounding (`src/game/simulation/actor-parents.ts`) and whip effects (`src/game/simulation/whip.ts`).
- **One coordinate module.** Four spaces exist: the field, the simulation box, the visible area and screen pixels. One module converts between them, for drawing and for input alike.
- **Narrow screens.** The simulation box is the minimum that must be visible. A phone held upright is narrower than the box at normal scale, so the view shrinks until the box fits. Wider and taller screens see more.
- **Aim reach (decided).** In a wide view the aim point can sit farther from the tank, which lets teleport parts reach farther. The rules limit aim distance to what the simulation box allows, so screen shape gives no advantage. The existing zoom setting has the same effect today.
- **Off-screen activity.** Check whether any rule treats "off-screen" as inactive. More of the field is now on screen.
- **HUD anchoring.** Minimap and edit slider top-left, health and growth bars bottom-left, weapon panel top-right, pause bottom-right. On phones the bars move out of the thumb zone.
- **Radar.** The off-screen test is the 550×450 box (`src/game/core/tactical-hud.ts`) and must use the real visible area.
- **Backgrounds and effects.** The particle background, flashes, ink and screen effects are built for 550×450 and must cover the full view.
- **Pause, upgrade and win screens.** Today each of these freezes a 550×450 picture of the game, blurs it and puts a fixed-size panel on top. Soap Tank keeps the live game view, dims it and centers a panel over it.
- **Frame rate and smooth motion.** Today the picture is drawn once per display frame with no smoothing between rule steps (`src/game/services/stage-runtime.ts`), which judders on 60, 120 and 144 Hz screens. Soap Tank draws at the screen's refresh rate, blends between rule steps, and offers a frame-rate limit in the settings.
- **Memory and load time.** Each texture keeps a canvas, a full pixel copy and its SVG text, and loading processes everything in sequence on the main thread. Drop eager pixel copies, draw editor art lazily, and report progress throughout.

The text above is the plan as it was written before the work, so its "today" is the state before step 7.

**Done on 2026-12-04**, in pull requests #72 to #89. `docs/architecture.md` describes the code as it is now. Where the outcome differs from a bullet above, the decisions in section 2 hold.

| Item                           | What is in place                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render scale                   | `src/game/services/render-scale.ts` publishes the scale, and `src/game/render/sharpness.ts` turns it into the canvas resolution: draw size times device pixel ratio, stepped up to 0.25, from 0.25 to the GPU's limit (at most 8192 on the longer side). The main canvas and the upgrade and portrait pictures follow it. The Quality setting is removed.                                                                                             |
| Sharp textures                 | `src/game/assets/art-buckets.ts` draws the leaf pictures at 2, 4 or 8 while the game keeps playing, within the GPU's texture limit and a memory budget. The field disc is a shader (`src/game/render/field-disc.ts`). Different from the bullet: there are no smaller copies for zoom-out; the smallest bucket is the 2× base, the textures have mipmaps, and with zoom gone nothing is drawn below resolution 0.25.                                  |
| Filters                        | The main game's colour, alpha and glow filters run at the canvas resolution, and a glow keeps its size in stage pixels (`src/game/render/glow-filter.ts`).                                                                                                                                                                                                                                                                                            |
| Wide view                      | The game, background and flash canvases cover the window, with the 550×450 simulation box centred. `src/game/services/window-view.ts` is the one source of the view. On the start screen, the main menu and the settings, filling the window means that the background and effects cover it and the version label sits in its corner, while the title and buttons keep their 550×450 layout, centred at the draw size (smaller when it does not fit). |
| One coordinate module          | `src/game/core/view-geometry.ts` converts between the field, the simulation box, the visible area and screen pixels. The editor and viewer keep their own conversions (workstream E).                                                                                                                                                                                                                                                                 |
| Narrow screens                 | Different from the bullet: the view does not shrink to fit the box, so a phone sees less. The draw size (`src/game/core/draw-size.ts`, 0.5 to 3, default 2 on a desktop and 1 on a phone) replaces zoom.                                                                                                                                                                                                                                              |
| Aim reach                      | Different from the bullet: there is no limit for now. The zoom setting is gone.                                                                                                                                                                                                                                                                                                                                                                       |
| Off-screen activity            | Checked: no rule treats off-screen as inactive. The only off-screen test is the radar's (`src/game/core/tactical-hud.ts`).                                                                                                                                                                                                                                                                                                                            |
| HUD anchoring                  | `src/game/core/hud-layout.ts` puts the minimap top-left, the weapon panel top-right, the bars bottom-left and the pause button bottom-right. On a phone at least 821 game pixels wide the bars sit top centre; otherwise they sit at the bottom, as on a desktop. A view narrower than the panel draws them shorter. The tank information shown in pause is placed in the pause panel's box instead.                                                  |
| Radar                          | Off screen means outside the real visible area, and the arrows' ring follows the view (`radarRing` in `view-geometry.ts`).                                                                                                                                                                                                                                                                                                                            |
| Backgrounds and effects        | The particle background (`src/game/render/main-background-view.ts`), flashes, ink, the white screen clip and the dim cover the view. The particle background is one opaque canvas with min(1, draw size) canvas pixels per game pixel and at most 128 particles a layer. The menu's background effect covers the window and its version label sits in the window's corner, as the maintainer asked.                                                   |
| Pause, upgrade and win screens | Panels over the live view under a black 50% dim (`src/components/dim-layer.tsx`). Panels over a run are scaled to fit the window. The panel box (`.stage-dialog`) clips without being a scroll container. The frozen-picture and blur code is deleted.                                                                                                                                                                                                |
| Frame rate and smooth motion   | At most 60 draws a second (`src/game/services/draw-limiter.ts`) and no setting, which differs from the bullet. Placement is blended between rule steps (`src/game/render/motion-history.ts`).                                                                                                                                                                                                                                                         |
| Memory and load time           | Pixel copies and PNG text are made on first use, and the load reports steady progress (`src/game/assets/load-steps.ts`). The load itself did not get faster.                                                                                                                                                                                                                                                                                          |

The page header and footer are removed: the game frame is the whole window.

**What the player sees change.**

- The game fills the window and is sharp on large and dense screens. A larger window shows more of the field.
- Motion is blended between rule steps. A screen faster than 60 Hz draws about 60 times a second.
- The HUD sits in the window's corners.
- Pause, upgrade and win are panels over the dimmed game, not a blurred picture. The words "temporary text" are gone.
- The Quality and Camera zoom settings are gone. A Draw size slider is new.
- The page header and footer are gone, with the "Actual size" and "Fullscreen" buttons, the "Soap Tank home" link, the key hints and "About Soap Tank".

**Changed on purpose.**

- Nothing in the rules changed, and no recorded run was re-recorded. The World gained one drawing-only property, `viewArea`, which no rule reads.
- The picture is up to one rule step (20 ms) behind the rules, because of blending.
- With no aim limit, a larger view or a smaller draw size lets a teleport part reach farther.
- The seeded input digest in `tests/input-characterization.test.ts` was replaced when zoom was removed. The new digest was verified to pass on the old code.
- At a canvas resolution below 1 a glow was twice too wide. This is fixed. Such resolutions exist only since this step.
- A repainted background pixel could come out 1 of 255 off the whole-picture paint. It failed `e2e/main-menu.spec.ts` in CI. Changed pixels are now restored from a kept gradient picture, and both background canvases stay on the CPU.

**Tests retired or rewritten.**

| Pull request  | Tests                                                                                                                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #73           | Tests that used the Quality row now use Music.                                                                                                                                                                                             |
| #77           | `e2e/pause-bitmap.spec.ts` retired; `e2e/pause-layout.spec.ts` and `tests/pause-motion.test.ts` rewritten.                                                                                                                                 |
| #79           | `tests/stage-capture.test.ts` and `tests/bitmap-blur.test.ts` retired; `tests/upgrade-motion.test.ts` rewritten, with one test about the bitmap seam retired; the win, upgrade and main-effects tests that read the frozen picture edited. |
| #83           | The three header-link tests and the fullscreen parts of two specs retired; "Home and Back before Play" rewritten; specs that used "Actual size" or sized the stage adapted.                                                                |
| #85           | `tests/hud-layout.test.ts` edited for the bottom placement of the bars.                                                                                                                                                                    |
| #87           | The zoom tests of input, profile and settings rewritten for the draw size; the seeded input digest replaced; browser specs and fixtures that used zoom adapted.                                                                            |
| #81, #88, #89 | Flaky browser tests fixed (load progress, upgrade backdrop, palette tabs). No product code changed.                                                                                                                                        |

New browser specs: `render-scale`, `pause-backdrop`, `upgrade-backdrop`, `win-backdrop`, `art-buckets`, `field-disc`, `window-shell`, `load-progress`, `offscreen-sharpness`, `hud-layout`, `wide-view`, `wide-hud` and `wide-panels`.

Row A of "Tests each workstream adds" (section 5) is covered: "Canvas size matches the window, the HUD stays inside the view, artwork is drawn at least as large as it is shown", at 16:9, ultrawide and a phone both ways, at pixel ratios 1 and 2. `e2e/wide-view.spec.ts` checks the view over several window shapes, `e2e/wide-hud.spec.ts` checks the canvas, the HUD and the artwork's size at both pixel ratios, and `e2e/wide-panels.spec.ts` checks the panels over a run. `e2e/render-scale.spec.ts` also checks the canvas's backing size.

The "fractional exports" test in `e2e/creator-point.spec.ts` got the 180 s limit of its sibling tests. No assertion changed.

The browser suite grew from 226 to 340 tests in the slices. Nine large spec files are cut per test (`mode: 'parallel'`, still one worker a slice), and `SHARD_WEIGHTS` was re-cut, because the old cut left four slices empty and one over its 10 minute limit. `e2e/wide-hud.spec.ts` starts the app once per window shape. `docs/delivery.md` has the details.

**Found, not changed.** Reported by the agents that did the work and by the second reviews. Not every one was checked again.

- **CI.** From the lead's own CI observations on 2026-12-03 and 2026-12-04: `bun install` hung on a CI runner about ten times over the two days of this step (a job is then cancelled at its time limit; a re-run passed each time).
- **A slow rule test.** From the same observations: the rule test "the scanline gives exactly the sizes of the cell-by-cell loop" ran into its 5 s limit once on a slow runner (the `develop` run for commit 8181b03).
- **Creator filter.** The creator's grey `ColorMatrixFilter` still runs at resolution 1 (#75).
- **Old comment.** A doc comment in `src/game/core/upgrade-loading.ts` still says "bitmap history" (#79).
- **Fractional pixel ratio.** The stage is positioned on whole CSS pixels, which at a device pixel ratio such as 1.25 need not be whole device pixels (#83).
- **Soft pictures.** The tank library's previews and the creator and viewer canvases are still fixed-scale pictures, soft on a dense screen.
- **History.** The app-history sequencer's `navigate` event is no longer sent by anything.
- **Held picture.** An ink splash or collapse flash on screen when a menu opens stays in it.
- **Secondary help.** The view behind the secondary-weapon help (no menu open) still animates.
- **Ally rings** trail their tank by one step, as before.
- **Loading.** Pressing Play while a load runs can let a stale load call `onReady`.
- **Upgrade screen.** `UPGRADE_SCREEN.shade` is data that nothing draws. Its card canvases are 550×550 but show about 176×230.
- **Very short views.** HUD groups can meet.
- **Heal beam.** A stun that delays its re-anchor past 3 steps still blends that one move.
- **Start of a run.** Under software rendering, Play to the first game frame takes longer at 1920×1080 (1.9 s to 3.3 s, measured locally), because the canvas is the whole window.
- **Editor under software rendering.** The "fractional exports" pointer test, at a 2600×2200 window, runs slower since the wide view. Locally it took 11 s on `develop` and 31 s on the branch of #86 (now merged) before the review fixes, and 23 s after them. A comment in the test gives 35 s on `develop` in CI. The cause is not fully explained.
- **Slower specs under software rendering.** The editor and My tanks specs run 1.5 to 2.2 times slower than before the wide view (for example `creator-point` 122 s against 71 s in CI), mostly from the animated window-sized background. A smaller default test window (1100×900) was measured and changed nothing. Existing tests overall are 1.07 times slower.
- **CI time.** With 340 browser tests the full run takes about 8 minutes (measured on the last run of #86: the slices took 3.4 to 8.1 minutes; the slowest holds the three `creator-point` drag tests at 1.1 to 1.4 minutes each). That is under the 10 minute limit and over the 5 minute target of `docs/delivery.md`.
- **Safe-area insets.** The page sets `viewport-fit=cover`, so they are active: the HUD follows them wherever the device reports them, and the menus and panels fit inside them on a phone only.
- **Browser zoom.** A browser zoomed out below 100% still gets one background pixel per CSS pixel.

**Second review.** The GPT reviewers hit their usage limit on 2026-12-03, so by the maintainer's decision an independent Claude Opus reviewer reviewed every pull request of this step. Each pull request carries the record as a comment.

**Manual play.** The maintainer has seen before and after pictures of each visible change during the work and has not yet played a session on the result. Smoothness of motion was not judged by eye.

### B. Controls and mobile

**How movement and aiming work today.**

- **Large tanks face where they move.** Tiers 1 to 3 face the cursor. Tiers 4 to 6 turn the hull toward their velocity (`controlPlayerDirection` in `src/game/simulation/player-direction.ts`). Their turret weapons track the cursor on their own (`weaponAimFlags` in `src/game/core/weapon-aim.ts`); weapons fixed to the hull fire along it.
- **The turn is slow.** The hull turns at most the length of the current velocity ÷ 4 degrees per step, so a diagonal turns faster (`docs/safety-net.md`). Moving straight at full speed, at the default 50 steps per second, that is at most about 34° per second for tier 4 and 22° for tier 6, and zero when stationary.
- **Tanks are floaty.** In `movePlayer` (`src/game/simulation/world.ts`), each axis accelerates by 0.6 × tier speed per step up to 6 × tier speed, and coasts down by only 0.09 per step. A tier 1 tank takes about 1.2 seconds to stop.
- **Diagonals are faster.** Axes are independent, so diagonal movement is about 40% faster than straight movement.

**Work.**

- **Input layer.** Keyboard, mouse, touch and gamepad become sources feeding one movement vector, one aim point and the fire states. Today `src/game/services/game-input.ts` reads browser events directly; touch can aim and fire but cannot move, and there is no gamepad support.
- **Facing.** Unchanged.
- **Handling values.** Acceleration, braking, top speed and the hull's turn rate are calculated from the tank's build (workstream K) and shown in the editor. The starting values reproduce today's handling, and tuning happens through play in the test arena.
- **One top speed in every direction.** Required for analog sticks, and applied to the keyboard too so all devices play alike.
- **Key bindings.** Today six keys can be rebound (four directions, pause and lock). Secondary fire is fixed to Space and primary fire to the left mouse button. Soap Tank makes every action rebindable to a key or a mouse button: movement, primary fire, secondary fire, pause, lock and map. Defaults stay as they are. Binding the right mouse button requires suppressing the browser's context menu over the game. Gamepad buttons are rebound on the same screen, and conflicting bindings are flagged.
- **Touch.** Floating twin sticks: each appears where the thumb lands in its half of the screen. Left moves, right aims, with a swap option. Primaries fire while the aim stick is held. A button beside the aim thumb fires the secondary. Teleport distance follows how far the aim stick is pushed.
- **Gamepad.** Left stick moves, right stick aims, triggers fire primary and secondary.
- **Aim assist.** Touch and gamepad only. Pulls the aim gently toward the nearest enemy in a narrow cone. Can be switched off.
- **Mobile page behavior.** Viewport settings, safe-area insets, no scroll or zoom gestures on the stage, landscape and portrait layouts, and tap equivalents for hover-only interface elements.
- **Audio.** Move from `HTMLAudio` elements (`src/game/services/audio.ts`) to WebAudio. iOS ignores element volume and handles many simultaneous elements poorly. This also enables volume sliders.
- **Installable and offline.** Manifest, icons and a service worker. An installed copy must cope with a newer game version arriving and with the browser clearing its storage.
- **Resilience.** Recover from a lost graphics context, which phones cause when backgrounding a tab. Whether this is handled today was not checked.
- **Full screen on iPhone.** The element fullscreen API has historically been unavailable in iPhone Safari, which is why installation matters. Check against current iOS.

### C. Save and resume

Today the menu has no Continue button. Its "Use saved avatars from previous game" checkbox restores design progression only. Soap Tank must resume the run.

**Checkpoints.**

- **Saved.** The tank, its health and growth, the run's level, unlocked parts, the map, every field's surviving enemies with health, positions, cooldowns and status effects, the boss's state, run statistics, the random-number state, the stat-formula version, and the enemy sources in use with the data of every tank chosen for the run, so a resume works offline and nothing changes mid-run.
- **Not saved.** Shots in flight and running effects.
- **When.** On entering or clearing a field, on pause, and when the tab is hidden or closed.
- **Resume.** "Continue" returns the player to the field they were in.
- **After a game update.** A save that no longer matches falls back to restoring progression only.

**Moments that need a rule.** A save taken at the wrong instant can lose or duplicate progress:

- **Pickups in flight.** Clearing a field marks it cleared and pulls its remaining pickups toward the player in the same step (`src/game/simulation/world.ts`). The save either waits until they land or credits them at once. It must not do both.
- **Crossing, upgrade screen, death.** A save is postponed until the game is back in ordinary play.

**Why this is real work.** A running world holds links between objects, registered callbacks, target references and pending timers (`src/game/simulation/world.ts`, `src/game/simulation/step-timers.ts`), none of which can be written to storage as they are. The first tasks are a defined save format and a restore routine that rebuilds those links. An exact freeze-frame was not chosen because it would need every timer and effect to be storable.

**Profile, same workstream.** Soap Tank stores its profile under its own key (`soaptank.profile.v1`) and upgrades it step by step between versions. Today a version mismatch silently resets everything (`loadProfile` in `src/game/services/profile.ts`). Add whole-profile export and import. Since 2026-12-03 this is decided in more detail (section 2): six profile slots with a selector on the start screen, a `.soapprofile` file to download and upload, and a profile that cannot be loaded is marked broken instead of being overwritten. Run saves, subscribed tanks and installed packs need larger storage than `localStorage`.

### D. Tank renderer, codes and links

**Renderer.**

- **Shared renderer.** One off-screen renderer draws any tank from its data and hands the picture to a card. Browsers limit the number of graphics contexts, so one per card would fail. Parts of this exist in today's tank viewer.
- **Lazy and cached.** Cards draw as they scroll into view and are cached by version and size.
- **Still, then animated.** A still pose first; animation on hover or tap.
- **Art.** The game's own artwork, so a tank looks the same to everyone.
- **Runs outside the browser.** The part that turns tank data into shapes has no browser dependency, so a server can use the same code later.

**Today's code, for reference.** `src/game/services/tank-code.ts` holds author, name, player-or-enemy flag, class, life, reward, speed, difficulty, and for each part a name, type, twin link, position, rotation, scale and radius. Among the 75 built-in tanks the median code is about 1,400 characters and the largest, a 227-part boss, about 32,000. Each encoding of the same tank differs, because the code includes random characters used as its key. It is obfuscated, not secret: the key is derived from the code itself and a constant in the source.

**New tank code (the determinism is decided; the format is proposed).**

- **Full code.** Holds a whole tank. It is text to copy and paste. Entering one in the "enter tank code" window shows the tank, and the player can then copy it to the library, edit it or try it.
- **Workshop reference.** A short id pointing to a published tank, which is also what a link carries. Opening one shows the tank's workshop page, where the player can subscribe.
- **What goes in a full code.** The player-or-enemy flag, and each part in layer order with its type, position, rotation, scale and twin. Twins are referenced by position in the list.
- **What stays out.** Name, author and ids travel beside the code. Tier, health, speed, reward and difficulty are calculated from the build (workstream K). Each part's radius is looked up from its type and scale, not stored.
- **The flag stays.** Weapons are registered differently for player and enemy tanks (`src/game/simulation/tank.ts`), so a build is made for one role.
- **Exact rules for numbers.** One fixed precision, allowed ranges, rotations folded into one range, and a single form of zero. The same placement must always give the same characters.
- **Part order is kept.** It is the layer order, so it is part of the build.
- **Plain and compact.** No encryption. A packed, URL-safe encoding with a format version at the front. Compression may be added on top; a build's identity is taken before compression.
- **Identity.** A hash of the canonical data identifies a build. It tells whether a library entry is unchanged, and it is the key for drawn-picture caches.
- **Today's codes.** Soap Tank does not write them. The 75 built-in tanks are converted once from their current codes to the new format and stay built-in tanks. The stats stored in those codes are dropped and calculated from the build (workstream K), except for the boss, whose hand-set stats are kept as trusted game data outside the tank code. Imported and published tanks cannot carry such overrides. Reading a code in today's format that a player pastes is optional and low priority.

**Links and codes.** A link names a published tank by its id and opens it with "subscribe", "copy to library", "open in editor" and "try it". A full code is never put in a link, because large tanks make it too long. It is copied as text and pasted into the game's "enter tank code" window, which needs no server. The addresses, the ways a link names a tank, the code window and the share button are set out in section 4.

**Link preview images (later, not for launch).**

- **What it is.** A backend address that returns a PNG of a tank, so chat apps such as Discord show a picture when a link is pasted.
- **Nothing is stored.** The picture is drawn on request and cached by the CDN, keyed by the tank version and the artwork version.
- **A small page too.** A chat app reads the picture's address from the HTML of the pasted link. The workshop pages are assembled in the browser, so the backend must also serve a small page per tank link. How that is routed on the same site address was not worked out.
- **Unverified.** That the drawing code can run outside a browser, and which library turns the shapes into a PNG.

### E. Editor

A new editor at `/editor`, built on the existing editor rule modules (`src/game/simulation/editor-*.ts`, `designer.ts`).

- **The address names the tank being edited** (section 4): a library tank, the player's own published tank, or one of its versions. A reload returns to the same tank.
- **Enter tank code** loads a tank from a pasted code as a draft.
- **Share** gives a link to the tank when it is published, and its code to copy when it is not.
- Full-window workspace with zoom and pan.
- Touch-friendly palette and controls. Today's 20-pixel palette rows are too small for phones.
- Drafts save automatically.
- **Live stats.** A panel shows the calculated tier, size and distance to the next tier, health, speed, turn rate, weapon points used and allowed, the level from which the tank can be used, and difficulty, updating as parts are placed (workstream K). Today's sliders for an enemy's life, reward and speed are removed.
- **Test** opens the arena with the current tank and returns to the editor exactly as it was, undo history included. Under the role rule (workstream G), a player-role design is driven, and an enemy-role design becomes the opponent of the player's last-used tank (the basic tank if there is none). An unfinished design says what is missing instead of failing.
- **Only your own tanks can be edited.** A subscribed workshop tank must first be copied to the library.
- **Publish** sends the tank to the workshop. The button arrives with workstream G.

Possible later addition on wide screens: editor and live arena side by side.

### F. Test arena and quick play

**Test arena.** One field with no waves, upgrades or game over.

- **Opponents.** Spawn any enemy-role tank on demand (role rule, workstream G): built-in roster or library. Workshop tanks join when workstream G exists.
- **Damage.** A practice target that does not die and reports damage per hit, per second and in total.
- **Speed.** A live movement-speed readout with the tank's stats.
- **Controls.** Invulnerability, enemy fire on or off, restart, slow motion.
- **Linkable.** The address names the tank being driven and, if chosen, the opponent (section 4). The share button gives a link that opens the arena with the same published tank, so a player can ask someone to try it. A tank that is not published is tried by entering its code.

The engine already supports the core of this: a world can start with a chosen tank, and `spawnEnemy` in `src/game/simulation/world.ts` places a specific design at a point. A mode with waves and progression switched off is needed and has not been scoped.

**Quick play.** One click from the menu, the editor or a workshop tank starts a normal run with no setup. Every run begins as the basic tank and works up. Enemy sources are the ones used last time.

- **"Play now" on a workshop tank** subscribes to it and starts a run. The tank appears among the upgrade choices when the run reaches a level where it can be used. Driving a tank immediately is what the test arena is for.
- **Starting as another tank.** A run that begins as a chosen or random higher tank is not quick play. It could be a separate mode later. The rules agreed for it: upgrades work as in a normal run from there on, and death drops the player to the built-in default tank one tier below.

### G. Workshop

**Browse (`/workshop`).**

- **Sorts.** Newest (first published), latest updated, most used overall and most used recently.
- **Filters.** Tier and type (player tank or enemy tank). The tier filter is required.
- **Cards** show tier, the level from which the tank can be used, overall and recent use, and publisher.

**Tank page.** Live drawing, stats, the list of versions, and the actions: subscribe, copy to library, try it (arena), play now, fight it (arena, as an enemy), share and report. Each version has its own address.

**Publisher page (`/workshop/u/<handle>`).**

- The publisher's tanks, one entry each however many versions, with the same sorts and filters and a total of uses.
- The author name on every card links to it.
- An owner can hide a tank from this page. The tank stays in search and in packs, and filtering by author still finds it.
- Publishers pick a unique handle the first time they publish. Discord names are not unique and some people will not want theirs shown.
- Authorship comes from the account, never from free text in a tank.

**Popularity.**

- **Use is the rating.** There are no star ratings. A tank's standing is how much it is played.
- **Two figures.** Overall use since publication, and recent use. Recent means the past 30 days (decided).
- **Versions share the figures.** A new version does not reset anything. If an update makes the tank worse or better, the recent figure shows it.
- **Easy to inflate.** A counter like this can be pushed up by a script. That is accepted for now. Cheap protections only: request limits per device and per address, a unique id per run so a resend is not counted twice, and a time limit on late offline reports. There is no daily cap per device: each run counts once, as below.

**Use count.**

- **A use is a workshop tank being part of someone's run.** Once per tank per run.
- **As an enemy.** Counted when the run starts, for every tank in the enemy sources switched on for it. Whether it actually appears does not matter.
- **As the player's tank.** Counted when the player takes it on an upgrade screen.
- **Not counted.** Resuming a saved run, arena sessions, "try it", subscribing and copying.
- **The author's own runs count** like anyone else's.
- **Possible later refinement.** Count a run only after a minimum of play, such as two minutes or a few fields, so that starting and quitting does not add a use. Not planned for now: a run counts when it starts.
- **Subscribed tanks only.** A copy is the player's own tank and counts for nobody.
- **Recorded per version, shown per tank.**
- **Two kinds.** The server separates uses where the player chose the tank from uses where it came inside a pack.

**Library.**

- **Subscribed tank.** A reference to a workshop tank. It follows the latest version and cannot be edited.
- **Copy.** The player's own tank with no link to the tank it was copied from. It can be edited and published as a new tank under the player's name.
- **During a run** the versions in play are fixed. An update takes effect from the next run.
- **Guest.** Without login the library is kept on the device. Clearing the browser's storage clears it.
- **Account.** With login the library is tied to the account and follows the player to other devices. This arrives with the workshop backend; until then every library is a guest library.

**Publishing and versions.**

- **Publishing is explicit and permanent.** A tank built in the editor is a private draft. Nothing reaches the workshop until its maker presses Publish, and the publish step says clearly that it cannot be undone.
- **One tank, many versions.** Publishing again from a published tank adds a version (v1, v2, v3) to the same entry, so a page does not fill up with near-copies.
- **Versions never change.** Each published version is fixed for good. Older versions stay listed on the tank page.
- **Latest by default.** Cards, the tank page and subscriptions use the latest version.
- **Tier.** A new version can be a different size, so the tank is listed under its latest version's tier.
- **Limits.** A cap on new versions per tank per day.
- **Name and change log (decided).** The name belongs to the tank. Each version can carry a short note saying what changed, and the tank page shows these notes as a change log.

**Packs.**

- **Weekly top pack.** The most used tanks of the past seven days, 10 per tier with the number adjustable: up to 60 tanks across six tiers and 80 with tiers 7 and 8. One click installs it as an enemy source.
- **Role rule (decided).** The pack ranks enemy-role tanks only, because the role flag decides how weapons are registered and the enemy roster skips player tanks (`waves.ts`). The same restriction applies everywhere a role matters: enemy sources and arena opponents take enemy-role tanks; driving, "play now" and upgrade choices take player-role tanks. A tank page offers only the actions its role allows. Using a build in the other role would need its own design, because weapons are registered by side (`src/game/simulation/tank.ts`).
- **Ranking.** By uses in that week where players chose the tank themselves. Uses that came from a pack are left out, or pack tanks would keep their place indefinitely. Ties go to the tank with the higher overall use since publication (decided). If that is also equal, the tank published first gets the place.
- **Which version.** The latest version of each tank at the moment the pack is built. The pack keeps that version whatever is published later.
- **Schedule.** A job builds the pack every Friday at 06:00 UTC, so it is ready for the weekend. Nobody curates it by hand.
- **History.** Every week's pack is kept and stays installable. A pack stores its own copy of each tank, with the name and publisher credit as they were that week.
- **Stats.** Tanks in old packs are calculated with the current stat formulas, like every other tank.
- **Advertised.** The game and the workshop show when a new week's pack is available.
- **Offline.** Installing stores the tank data on the device.
- **Updates.** An installed pack stays as it is until updated. An auto-update option follows the current week.
- **Thin tiers.** A tier with few used tanks gets a shorter list.
- **Later.** All-time, curated and themed packs use the same mechanism.

**Stats.** Tier, health, speed, reward and difficulty are calculated on the server with the same code the browser runs (workstream K). The server never trusts a value sent by a browser. The tier it stores for filtering is a cached result, recalculated when the formulas change.

**Moderation and removal.**

- **Roles.** One owner account, the maintainer's. The owner appoints and removes moderators.
- **Reports.** A report button on every tank. A report alone removes nothing. A moderator confirms it first. How the report queue works in detail is not designed.
- **Removal hides, it never erases.** A removed tank disappears from listings, packs and link caches, and nobody but the owner can reach it. Its data stays on the server.
- **Everything can be undone.** Every moderator action is logged with who did it and when. The owner can restore one tank, or undo everything one moderator did in a period, in case an account is misused or taken over.
- **Limits of removal.** Copies already installed on a device cannot be recalled; the game drops them the next time it is online.
- **Account deletion.** Supported, because the server stores personal data (a Discord id and a handle) and European privacy law lets people have theirs erased. The personal details are erased for good. Published tanks stay, shown under "deleted user". This is the one case where something is truly erased.
- **Also needed.** A name filter, bans, an appeal route, and a statement of what a publisher agrees to, including that publishing is permanent.

**Data.**

- Stored: users (Discord id, handle), tank versions, reports, use counters, packs. Store as little Discord data as possible.
- Publishing and reporting need login. Browsing, subscribing and playing do not.

**Existing hook.** `CommunityTanks` in `src/game/services/extensions.ts` (search, publish, rate) is the stub the workshop client replaces.

### H. Community tanks in a run

**As enemies.** The engine already accepts custom enemy designs per run. A wave asks for an enemy by rule: tier, weapon and body points, difficulty, speed, reward, support role and health (`matchesRule` in `src/game/simulation/waves.ts`). Where a custom tank matches a rule, the game today picks it or a built-in one at even odds, behind one switch (`UnitRoster`). Soap Tank replaces the switch with an **enemy sources** screen:

- **Sources.** Toggle the built-in roster, the library, each installed pack and individual subscribed tanks.
- **Mix.** Built-in only, mixed or community only.
- **Per run.** Chosen when starting a run and fixed for that run.
- **Gaps.** A wave whose rule no enabled tank matches must fall back to a built-in tank. Today a missing match can cut a wave short.
- **Stat changes move tanks.** Because waves pick by stats, recalculating stats (workstream K) changes which tanks fit which waves, not only how tough they are. Step 6 widens the wave bounds so that every rule keeps its built-in tanks (section 2, decided on 2026-12-03); the new stats and bounds still decide which other tanks qualify.

**As the player's tank.** The upgrade screen is rebuilt.

- **Today** it offers at most three tanks: one default each for the tier below, the same tier and the tier above (`getOffers` in `src/game/simulation/world.ts`).
- **Soap Tank** shows every tank the player can use at the new level: built-in tanks, their own tanks and subscribed workshop tanks. There can be many, so the screen needs grouping by tier, scrolling and a search or favorites.
- **Usable** means the tank is a player-role tank (role rule, workstream G), its tier is unlocked, its weapons are unlocked and its weapon points fit the level's budget.

### I. Further gameplay

The direction is decided. The details are designed during implementation.

**Two more tiers (7 and 8).**

- **Very large tanks.** The wide view gives room for tanks far bigger than today's largest, with larger weapons to match.
- **Tier follows size**, like tiers 1 to 6, with a balance between tiers.
- **What it touches.** The size thresholds and the speed, armor and weapon-budget tables in `src/game/core/constants.ts` have six entries today. A run has levels 0 to 6 and must grow to level 8. Tiers 7 and 8 open only after the first boss is beaten (section 2), so the run continues past the boss instead of ending at the win screen. The editor's workspace, the camera zoom and the enemy waves (written for tiers 1 to 6) all need to reach tier 8. Larger weapons are new parts and need new artwork.
- **Fields.** A field has one fixed size today (`FIELD_RADIUS`). Tier 8 tanks may need larger fields. A wider screen shows more but does not make the field bigger.
- **Not checked.** How the game performs with tanks of that size on a phone.

**Upgrade protection.**

- **Before step 6.** A full health bar upgraded the tank. The new tank started with about 1% of its new bar: 2 of 100 at level 1 and 27 of 2,000 at level 6. One hit usually killed it. Death dropped the player a level with the bar one point short of full, so the next pickup upgraded again and the cycle repeated.
- **Change.** In Soap Tank an upgraded tank starts with full health and an empty growth bar (workstream K; `rebuildPlayer` and `checkProgression` in `src/game/simulation/world.ts` do this now). That ends the cycle. The intent is that a fresh tank survives several hits; whether it does depends on the health formulas and the enemies' weapons, which are tuned through play rather than guaranteed now.
- **No invulnerability.** The player can still be hit and can still lose the tank under heavy fire.
- **Dropped.** A temporary buffer of extra health after an upgrade was considered. With full health on upgrade it is not needed.

**Endgame.**

- **Several bosses.** The game has one today.
- **Several kinds of special field.** For example a wave arena: a field the player comes across far from the center bubble, where enemies arrive in waves.
- **New work.** The boss field is the same size as the starting field today, so larger fields and their camera behavior have to be built.
- **Community material.** Workshop tanks, packs and the higher tiers supply the enemies.

**Ideas for a future version, not committed.**

- **Community-made bosses.** A creative mode in the editor with no size, tier or stat limits, so players can build bosses as challenges for others.
- **Difficulty levels** that scale the stats of enemy tanks, the player's tank or both.
- **Arena and challenge modes** built from workshop tanks, and other new parts.

### J. Own artwork and sound

Soap Tank is built on its own artwork and sound. The current stand-in artwork is kept until the artwork overhaul before the public launch.

**What exists today.** The stand-in artwork, the only artwork the game has: translucent bubble bodies, yellow and orange weapons, drawn projectiles and synthesized sound effects, with quiet looping tones in place of music. It covers all 20 body parts and has numeric layouts for the other 73 parts.

**Work.**

- **Stop treating it as a fallback.** The stand-in artwork is what every player sees.
- **New parts.** Tiers 7 and 8 and any new weapons get artwork in the same style as they are added.
- **Shapes from numbers.** Artwork is described as shapes and colors in data, not as picture files. It then stays sharp at any size, draws identically in the browser and on a server, and costs nothing to store.
- **Sound.** Own sound effects, built on the synthesized ones.
- **Music.** Own music, in place of the placeholder tones. Until it exists the game plays those tones.

### K. Stats from the build

A tank's stats are calculated from its parts. Nobody types them in, and no tank code or workshop record can override them. The only exception is the game's own bosses, whose stats are set by hand.

**How it works today.**

- **Tier.** The editor calculates it: the area the body parts cover, counted in pixels of the drawn artwork against five thresholds (`measureClass` in `src/game/assets/class-measurement.ts`, `CLASS_PIXELS` in `src/game/core/constants.ts`). Imported codes and built-in tanks carry a stored tier that is trusted as it is. Weapons do not set the tier; the tier limits how many weapon points a tank may carry.
- **A player tank's speed and armor** come from its tier. Its turn rate follows its speed.
- **A player's health bar** comes from the tank's build (`playerHealth` in `src/game/simulation/play-stats.ts`), not from the run's level. The run's level sets only the length of the growth bar: 50, 100, 170, 250, 400, 800 and 2,000 for levels 0 to 6 (`GROWTH_LENGTH`; this was `MAX_LIFE` before step 6).
- **An enemy's life, reward and speed are typed in** by the creator, within 1 to 1000, 1 to 500 and 0 to 4.
- **The editor already suggests values.** Its formula uses body points, weapon points and tier (`creatorSuggestedStats` in `src/game/core/creator-enemy-stats.ts`).
- **Difficulty** is calculated from speed, weapon points, life and reward, and waves pick enemies by these numbers.

**How the built-in enemies compare with the editor's suggestion.** Measured on the 43 built-in enemy tanks, using the formula as the editor's panel shows it:

| Stat   | Follows the suggestion     | Detail                                                                                                                                       |
| ------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Life   | Closely (correlation 0.95) | 9 of 43 match exactly. The typical tank has about 80% of the suggested life, ranging from 40% to 190%.                                       |
| Reward | Closely (0.95)             | 13 of 43 match exactly.                                                                                                                      |
| Speed  | Loosely (0.60)             | 19 of 43 match exactly. In tiers 2 and 3 the built-in tanks are much slower than suggested: a typical 0.9 against 2.3, and 0.5 against 1.45. |

So the existing suggestion is a reasonable starting formula for life and reward, and speed needs a new fit. A close correlation does not show that the campaign's balance survives the change; that has to be played.

**Work.**

- **One stats function.** It takes a build and returns size, tier, health, speed, turn rate, reward, weapon points and difficulty. It uses numbers only, so the editor, the game, the server and the tests all get the same answer.
- **Size without artwork.** The area covered by the body parts is calculated from their outline numbers on a fixed grid, so every machine gets the same result. Overlapping bubbles count once. Delivered in phase 2 of section 5 as `bodySize` (`src/game/simulation/body-size.ts`), which nothing uses yet.
- **Tiers of existing tanks.** The new size calculation will not match the old pixel count exactly. Before it is adopted, measure all 75 built-in tanks and see which would change tier. Thresholds can be adjusted, but if the new sizes put tanks in a different order, some will change tier. That is acceptable, since built-in tanks are recalculated anyway. Measured in phase 2: with today's thresholds, `bodySize` gives all 75 their stored tier. The closest are within about 1% of a threshold.
- **Health** from the number and size of bubbles, for player and enemy tanks alike. Decided on 2026-12-03 (section 2): weapon points add a bounded bonus, player tanks get one stated factor per tier, and no player tank goes below 50.
- **Speed and turn rate** from size and weight: bubbles and weapons both slow a tank down. Decided on 2026-12-03 (section 2): the starting values use size alone, and weapon load slows nothing until it is tuned.
- **Reward** from how hard the tank is to beat.
- **One system, two roles.** The same build analysis serves player and enemy tanks. Where the roles differ today (weapon handling, player armor), the difference stays explicit until it has been worked through.
- **Abusive builds.** Calculated stats do not make every build fair. Stacking many bubbles on one spot would give health without size, and scattering tiny bubbles would give size without substance. The formulas are tested against such builds.
- **Starting values.** Fit the formulas to the built-in tanks first, then tune.
- **Built-in tanks follow the formulas.** 34 of the 43 built-in enemies have a life that differs from the editor's suggestion, so the campaign's balance changes at that point and the recorded runs are re-recorded with it.
- **Bosses.** The game's own bosses keep hand-set stats. Published tanks never can.

**Health and growth.** Before step 6 one bar did two jobs: it was the tank's health, and filling it upgraded the tank. Soap Tank splits them, and the code now has two bars.

- **Health bar.** Its length comes from the tank. Damage removes health and nothing else.
- **Growth bar.** It fills from collected bubbles. When it is full the tank upgrades. Hits never reduce it. Its length depends on the run's level; the starting values are today's bar lengths (50, 100, 170, 250, 400, 800 and 2,000).
- **Upgrade.** The new tank starts with full health and an empty growth bar.
- **Health reaches zero.** The tank is downgraded one level. The earlier tank starts with full health and an empty growth bar.
- **Editing in a run.** Decided on 2026-12-03: an edit keeps the growth bar as it is and keeps health at its current number, with the maximum becoming the new build's health. The code now does this (`editPlayer` in `src/game/simulation/world.ts`). Decided on 2026-12-03: there is no confirm dialog; the Edit action opens the edit menu straight away, and that menu has a Back button (and Escape) that returns to the game with nothing changed. The menu of a real upgrade has neither.
- **Boss trigger.** Before step 6 the boss appeared once the player's health reached 1,000 at level 5 or above. With health from the build, a small late-game tank might never reach it. K replaces every progression check that reads the old bar, including this one, with level and growth. Decided on 2026-12-03: at level 6, with at least 1,000 of 2,000 growth, the boss comes on the first crossing **into a field the player has not visited before**, as it did before step 6 (`develop` did the same with the old bar). Crossing back into a visited field does not bring the boss; the next crossing into a new field does. The code does this (`BOSS_TRIGGER_GROWTH`, and the level 6 as a number, in `src/game/simulation/world.ts`): the boss is rolled where a field is created. The bot playthrough must still reach the boss and the win screen.
- **At the lowest level** there is nothing to downgrade to. Before step 6 the game moved the player to a neighboring field with one point of health. Decided on 2026-12-03: the tank is thrown into the field it came from, or the nearest neighboring field if it has not left the start field, and stays at level 0 with full health and a half-full growth bar. The code now does this.

**How the health and growth items were read.** These readings were made while doing the work. The maintainer has not confirmed them.

- **A full growth bar loses the rest of a bubble.** Growth stops at the level's length, as health stops at its length. What a bubble has left over is gone.
- **The field it came from.** It is the field the player was in right before arriving in the current one. The throw falls back to the nearest exit when there is no such field, and also when no jump lands in it: the field was destroyed, or a death in the middle of a crossing would need a diagonal step or no step at all.
- **The throw is a deadhead jump.** It does not trigger the boss, as before.
- **Player speed is not rewired in this step.** It still reads the tier table by class, which gives the same numbers as the build's speed.
- **The HUD.** Both bars sit in one panel that slides in when either value changes. The growth bar is shown at level 6 too.
- **"Bubbles left" at level 6** counts to the full length of the bar (2,000), although the boss needs 1,000 growth.
- **An edit is ignored where it would be wrong.** One rule in `World` (`acceptsEdit`) decides, and three places read it: the Edit control (`canEdit`), the command that opens the edit menu (`open-edit-offers`) and the edit command itself (`edit-player`); the browser also asks it, with the saved tank, in the one in-run save (`saveCreatedTankInRun`) before anything is stored, so a refused edit is neither stored nor reported as saved. Given a design, the same function also refuses a calculated class above the level's limit (`classLimitForLevel`); the controls and the open command ask it without a design. The edit menu's offers leave out a tank above that limit and fall back to the level's default tank, as an upgrade's do. It refuses during a crossing, in the upgrade menu, in the secondary help of an upgrade or a downgrade, on the win screen, while a field collapses, and while health is at or below 0 with its downgrade pending (a lethal tick can land after Edit was pressed or while the menu is open, so the browser alone did not keep Edit closed there; now the World does). It accepts the secondary help that a saved edit opened while the edit flow is paused, because the creator's save dialog can still say "Return to editing" behind it and the next save is a legitimate edit. The dying state and that help state are the readings.
- **Back puts back what opening the menu did.** Opening the edit menu unlocks the parts of the level and draws the offers from the random generator, as the old YES did (the creator behind "Edit Your Current Tank" shows those parts). Back gives the unlocked parts and the generator state back, so a run that pressed Edit and Back is the same as one that did not (the next waves included). Choosing an edit keeps both, as the old YES did.
- **An edit to a build with less total health than the tank's current health.** Health never goes over its maximum, so it becomes the new maximum (a tank at 150 health edited into a build of 93 has 93 of 93). The decision says only that health keeps its number.

**How bubbles are shared.** Enemies drop bubbles worth their reward. Before step 6 each bubble healed by its value; now it refills health first and the rest fills growth. With two bars there are several ways to use them:

| Scheme                | How it works                                                                                      | Effect                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Health first (chosen) | Bubbles refill health. Once health is full they fill growth.                                      | Simple and closest to today's game. Taking damage slows progress, because bubbles go to repairs first.   |
| Both at once          | Every bubble adds to health and to growth.                                                        | Progress never stalls. Getting hit costs less, and runs go faster unless the growth bars are lengthened. |
| Two kinds of bubble   | Healing bubbles and growth bubbles, in different colors.                                          | The player chooses what to go for. Needs new pickup artwork and rules for what enemies drop.             |
| Self-repair           | Health slowly returns when the tank has not been hit for a few seconds. All bubbles go to growth. | Retreating becomes a tactic. Changes the feel of combat the most.                                        |

The first scheme is the starting point. The others can be tried in the test arena if progress feels too slow or too punishing.

**Versions.** Three things change independently and each carries a version number: the tank code format, the stat formulas and the artwork. A published version fixes the build. Its stats follow the current formulas, which is why a retune can change how an old pack plays. Saved runs record the formula version they started with.

**Tier, level and weapons.** Tier is size alone. What a player may use in a run depends on the run's level, and the game already works this way:

- **Levels.** A run has levels 0 to 6.
- **Sizes offered.** On an upgrade the player is offered tanks one tier smaller, the same tier and one tier larger (`upgradeClasses` in `src/game/core/upgrade-offers.ts`). Larger tiers open as the level rises: tier 3 from level 2, tier 4 from level 3, tier 5 from level 4 and tier 6 from level 5.
- **Weapon points.** The budget depends on both tier and level (`GUN_BUDGET` in `src/game/core/constants.ts`). At level 6 a tier 1 tank carries 13 points and a tier 6 tank 25.
- **Weapon unlocks.** 40 of the 93 parts unlock at a level, and 40 need a minimum or maximum tank size (`tier` and `classCost` in `src/game/data/parts.json`).

So a small tank with late-game weapons is already possible, within its smaller budget. Soap Tank keeps this model and extends it to level 8 and tier 8.

### L. Feedback from the game

Players report problems and ideas from inside the game, as issues in the private repository `ianwijma/soaptank-feedback`. The plan, phases and decisions are in `docs/feedback-plan.md` and `docs/decisions.md`.

## 7. Requirements across workstreams

- **Phones.** The target is a mid-range phone. The maintainer's high-end iPhone is the main test device, so iPhone Safari and an installed copy are tested throughout. Frame-time, memory and download-size limits are set once the wide view runs on a phone, and large tanks and large enemy sources are part of that test. Browser emulation is not enough: sound, graphics-context loss and the editor's touch controls are checked on real devices.
- **Accessibility.** Menus, the editor and the workshop are usable by keyboard with a visible focus. Text has enough contrast. A setting reduces flashes and screen shake.
- **Works without the backend.** The game, the editor and installed packs keep working when the server is down or the device is offline.
- **Name and rights.** Soap Tank lives at `soaptank.net` (section 3). The name and the documents are Soap Tank's own. The stand-in artwork still uses part names, texts, layouts and colors taken from the original game (`NOTICE.md`), and those stay for now by decision. Before the public launch come the artwork overhaul and the terms under which players publish tanks.

## 8. Order and dependencies

0. **Fast CI** (section 5, phase 0). Nothing else starts before it, and nothing runs alongside it.
1. **Name, license and repository** (section 3). Done on 2026-12-01. Soap Tank has its own name, the `LICENSE` file and the license field. The itch.io name is claimed and the repository is public. There is no contributor agreement for now (section 2).
2. **Safety net** (section 5, phase 1). Done on 2026-12-01. The baseline found no flaky test. Rule tests now pin input, profile storage, movement and roster selection. Three player journeys run on every pull request that changes code, and every test file is marked engine or presentation (`docs/safety-net.md`).
3. **Self-contained rules** (phase 2). Done on 2026-12-02. The rules no longer depend on the browser, the artwork, real time, settings or memory cleanup, and every choice enters through a recorded channel. The size calculation exists and is not yet used. The maintainer played a short session, in which the game seemed playable (section 5, phase 2).
4. **Recorded runs** (phase 3). Done on 2026-12-02. 69 stored runs replay without a browser on every pull request, and one replays in a real browser. The rules got exact math first; the seed-17 recording matched every checkpoint in Bun and in Chromium (section 5, phase 3).
5. **Code modernization** (phase 4). Nothing visible changes. Done on 2026-12-02 (pull requests #49 to #61). Every item is in place, and the maintainer played a session and saw no large change (section 5, phase 4).
6. **Foundations:** the app frame, the new profile, and **K. Stats from the build** with the health and growth bars. Done on 2026-12-03 (pull requests #62 to #71). The app frame and the six profile slots with their selector and the `.soapprofile` file are in place. One stats function gives a tank's tier, health, speed and reward from its build; enemy tanks and today's creator use it, and a tank from a code, a profile file or an old save is recalculated when it enters the game. The player has a health bar from the build and a growth bar from bubbles. The recorded runs were re-recorded with the new stats and the bots still win on all three seeds. The maintainer has not yet played a session on it, and the readings listed in section 2 and in workstream K are unconfirmed.
7. **A. Fill the screen, sharp.** Done on 2026-12-04 (pull requests #72 to #89). The game fills the window at the screen's pixels, with the HUD in the corners, panels over the live dimmed view, smooth motion at no more than 60 draws a second, and a draw size slider in place of zoom and Quality. No recorded run was re-recorded. The maintainer has not yet played a session on it, and the readings listed in section 2 are unconfirmed (section 6, workstream A).
8. **B. Controls and mobile**, together with **C. Save and resume** and a basic test arena for tuning handling. Done on 2026-12-05 (pull requests #91 to #131). The maintainer's decisions are recorded in section 2 ("Decided on 2026-12-04, for step 8"). Recorded runs were re-recorded once, for the one-top-speed rule (pull request #106); five enemy-weapon runs took new seeds, with the reason in that pull request. The readings listed in section 2 under "How the items were read (step 8)" and the starting values the work chose are unconfirmed, to be tuned in the test arena. By the maintainer's decision the step is recorded as done with the fullscreen check on a current iPhone open (section 10). Five tests failed now and then on slow CI runners without a code cause (`creator-alert`, `journey-play`, `creator-guide`, `tactical-hud`, `body-size`); they are known flaky tests left for a separate fix, and browser slice 3 of 15 (the creator tests) runs close to its 10-minute job limit, took 9 to 10 minutes on recent runs and was once cancelled at that limit.
9. **Community track**, which needs no server until its last step and can run in a separate thread alongside steps 7 and 8:
   1. D. Tank renderer, codes and links
   2. E. Editor
   3. F. Full test arena and quick play
   4. H. Enemy sources and the new upgrade screen, with library tanks
   5. Backend, then G. Workshop and packs, which also brings Publish, subscriptions and workshop tanks into E, F and H
10. **I. Further gameplay:** tiers 7 and 8, then the endgame.
11. **Public launch** at `soaptank.net`: the artwork overhaul, the publishing terms, and feedback from the game (L1 and L2) covered by the privacy page.
12. **Later:** link preview images, community-made bosses, difficulty levels.

**J. Own artwork and sound** runs alongside from step 6: the stand-in artwork stops being a fallback, own sound effects and music replace the placeholders, and new parts get artwork as they are added.

**L. Feedback from the game** starts after step 9.5 (the backend) and is needed before step 11: a Feedback button in the menus and the pause panel sends the player's message, a picture of the game, the save and game details through a route on the backend to issues in the private repository `ianwijma/soaptank-feedback` (L1 text reports, L2 attachments). A triage agent, run by hand, groups new reports into issues in `soaptank` and links both ways (L3). An in-browser recording from the last checkpoint comes later, after L3 (L4). The plan is in `docs/feedback-plan.md`.

Delivery follows `docs/delivery.md`: small pull requests, each merged into `develop` on its own after a second review.

## 9. Open questions

**Undecided, needed later:**

- The monthly cost ceiling for the VPS and CDN (section 4).
- How tiers 7 and 8 open after the first boss: together, or tier 8 at a later level (section 2, workstream I).
- How link preview pages are routed on the same site address (workstream D).

**Proposed, not yet confirmed:**

- The store texts and tags (section 3).
- The address spellings (section 4).
- The new tank code format; its determinism is decided (workstream D).

**Left for implementation:**

- The piñata tank must not count toward or break the wave rules (see the wave-cut-short gap in workstream H). Its exact health and speed are left for implementation.

Decided on 2026-12-03 and recorded in section 2: what happens when health reaches zero at the lowest level, what editing the tank in a run keeps (health and growth), the boss trigger (level 6 with the growth bar half full, on the first crossing into a field not visited before), the Back button of the edit menu, health from weapons, the player health factors and the lowest player health, speed from size alone at the start, the widened wave bounds, the stats panel of today's creator, and the profiles (six slots, the selector, broken profiles and the `.soapprofile` file).

Also decided for step 7 and recorded in section 2: no aim limit for now, how much of the field is shown, the draw size and its steps, no Quality setting, at most 60 frames a second, what counts as a phone, the bars on a phone and on a narrow view, the dim behind the panels, the removed pause placeholder, key hints, About and page header, the second review during step 7, and which screens fill the window.

Also decided for step 8 and recorded in section 2: the movement rule, the most recently used device, stick aim and teleport distance, where handling values are shown, the map key, refused conflicting bindings, gamepad rebinding, who sees touch controls, the secondary-fire button, how aim assist values are set (the starting values themselves are unconfirmed), portrait, separate volume sliders, app icons, the update notice, IndexedDB for run saves, what a run save is, pickups at a field clear, Continue, what makes a save no longer match, the arena mode (a World option), the basic arena, the `/arena` address, graphics context loss, audio after a tab switch, the iPhone silent switch, the restored position, the tanks and avatar library stored in a save, the installed app display mode, asking before a new game replaces a save, page zoom, what a run save leaves out (the player's own effects, uncollected bubbles) and keeps (allies), a save belonging to its profile, Duplicate and Download leaving the run save out, who does the second review, two devices in the same instant, that the volume sliders replace the on/off switches and what they are called, Escape while rebinding, leaving the hotkey menu, what the map key opens, an older profile that already uses a key that a new action has as its default (the old binding wins), pushes ignoring the speed cap, longer coasting after a diagonal push, the right-click menu on the game stage, the pointer on the menu for actions without a key, where the update notice shows, Efficiency Mode and volume, sticks giving only a direction, the gamepad in menus, the portrait pause button, the large map in portrait, settings, tank info and the start screen in portrait, the arena field edge, zero health in the arena, the damage target, what the pointer for actions without a key looks at, the gamepad teleport with the aim stick at rest, the tank hidden behind settings and tank info in portrait, the New game button, a damaged saved run, the arena panel, arena slow motion, the arena menu button, hints on controls that act on tap, the touch secondary-fire button resting at a fixed spot, the Swap sticks setting, aim assist and the arena damage target, aim assist and teleport, where the aim assist switch sits, separate touch and gamepad aim distances, the save after a game update (Continue with a notice, replacing the old save without a confirm, tanks from the profile, the same enemy choice), a save from a newer game version, the arena panel while a touch stick is held, the word "Click" in hints on touch, creator hints on touch, and the hold time for hints.

Also decided, and recorded in the sections above: Soap Tank never reads another game's files, music included, and gets its own music; the data in `src/game/data` is hand-maintained source; a use counts once per run, with no daily cap per device; the role rule (workstream G); the license is `AGPL-3.0-only`; no contributor agreement for now; full health after an upgrade, with survival of several hits tuned later rather than guaranteed now; tiers 7 and 8 open only after the first boss; the built-in tanks are converted to the new format (workstreams D and K); no trademark search for the name.

The smaller proposals were all confirmed: the 30-day recent window, the aim-reach limit, names with a per-version change log, and weekly-pack ties going to the tank with the higher overall use. The aim-reach limit was replaced on 2026-12-03: there is no limit for now (section 2).

Left for the implementation phase, by decision: the balance between tiers, the size and weapons of tiers 7 and 8, the design of the bosses and special fields, and how the report queue works.

## 10. Not verified

- Pass rates of the existing tests over many runs. One baseline run and the CI history are recorded in `docs/safety-net.md`.
- The text counts of stage-size references and of presentation tests.
- Whether a run gives the same result in Safari, on an iPhone and on ARM devices. The seed-17 recording matched every checkpoint in Bun and in Chromium on x86 (section 5, phase 3).
- Graphics-context recovery, and fullscreen on current iPhones. The fullscreen check was left open at the end of step 8; only the maintainer can do it, on a real device.
- The shader field disc on a GPU with only medium-precision floats.
- The page shell's CSS, the draw size slider and the view in Firefox, Safari and on a real iPhone.
- Performance and memory of the wide view on a real mid-range phone and on a real GPU.
- The sharpness cap on screens beyond 8192 pixels.
- Whether the drawing code can run on a server.
- Performance of tier 8 tanks on a phone.
- The length of a new full code for large tanks. It no longer limits links, but a very long code may still be awkward to paste into some chat apps.
- Which browsers offer a share window. The copy panel is the fallback.
- Whether "Soap Tank" is free in the trademark registers (not searched, by decision).
- Whether the kept content may be published under these terms. No legal review has been done.
- itch.io's current tag list and Discord's length limit for a server description.

Verified in step 7: no rule treats off-screen enemies as inactive. Non-player tanks are deactivated by the field radius, projectiles by a radius and AI ranges are world distances; the only off-screen test is the radar's. Pixi 8.22 runs a filter at resolution 1 by default, and a filter stack at its lowest filter's resolution; fixed in #75.
