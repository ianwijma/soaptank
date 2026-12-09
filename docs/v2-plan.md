# Soap Tank: plan

**Status: plan. Steps 0 to 8 of section 8 are done. Step 9 (the community track) is built except for the gaps listed in section 9 under "Step 9 close-out", so it is not yet recorded as done. Steps 10 to 13 are not implemented yet.** It records the maintainer's decisions. No game code was run for this plan. Counts come from reading the source and data files, except the numbers of tests run, which come from test runs; code references may drift.

## 1. What Soap Tank is

Soap Tank is a browser arena shooter in which every tank is built from bubbles. Part of its content is kept from an earlier game and is listed in `NOTICE.md`. Today it fills the browser window and is drawn at the screen's pixels, and it is still played with a desktop keyboard and mouse. Soap Tank changes whatever makes the game better to play.

Goals, in priority order:

1. The game fills the screen and stays sharp at any size.
2. It plays well on a phone.
3. A community forms around it: people build tanks, share them, and fight each other's designs.
4. Gameplay is improved wherever it is awkward. No rule is fixed.

Soap Tank uses its own artwork and sound and never reads another game's files. It does not have to stay compatible with today's saves and tank codes. It lives in its own repository, `soaptank`, and at its own address, `soaptank.wijma.cloud` (section 3; `soaptank.net` is not owned, decided on 2026-12-07).

Out of scope: payments of any kind. The workshop is a free gallery. Artwork the project does not own is never bundled, uploaded or hosted (see `NOTICE.md`).

## 2. Decisions

Each entry is marked **decided** (the maintainer confirmed it), **proposed** (recommended, not yet confirmed) or **open**.

### Project

| Topic                                      | Decision                                                                                                                                                                                                                                                                       | State   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| Name                                       | **Soap Tank**, two words, wherever people read it. `soaptank`, one word, wherever a space is not allowed.                                                                                                                                                                      | Decided |
| Where Soap Tank lives                      | `soaptank.wijma.cloud`, where it is hosted now and where it is released. The domain `soaptank.net` is not owned, and a later move to another domain is not planned. Changed on 2026-12-07, see "Decided on 2026-12-07, for step 9 (security)". | Decided |
| Repository                                 | `soaptank` on the maintainer's personal GitHub account, open source.                                                                                                                                                                                                           | Decided |
| License                                    | `AGPL-3.0-only` for the repository's code, game and backend alike. Chosen so that a hosted copy with changes must publish them. The license cannot cover content kept from the original game, so that content is named in `NOTICE.md` and `README.md` as excluded (section 3). | Decided |
| Contributor agreement                      | None for now. A contributor license agreement, collected by CLA Assistant, was planned and dropped on 2026-12-01. It can be added back if it is ever needed.                                                                                                                   | Decided |
| itch.io                                    | A project called Soap Tank under the identifier `soaptank`, for a later desktop or embedded web release.                                                                                                                                                                       | Decided |
| npm                                        | No package name is reserved. It only matters if a library is published.                                                                                                                                                                                                        | Decided |
| Trademark                                  | None is registered, and the trademark registers are not searched. Soap Tank was named without a search.                                                                                                                                                                        | Decided |
| When Soap Tank work starts                 | After the repository meets the requirements in section 3, on a date the maintainer chooses.                                                                                                                                                                                    | Decided |
| Compatibility with today's saves and codes | None required. Today's saves do not carry over, and Soap Tank gets its own tank code (workstream D). A pasted code in today's format is imported and converted to the new code (decided on 2026-12-06).                                                                                                                                                                           | Decided |
| Test safety net                            | Before Soap Tank changes the game, tests pin what it does today, both in the rules and in the browser.                                                                                                                                                                         | Decided |
| Fast CI first                              | Before any other work, the full CI run is brought under 5 minutes, or under 10 if 5 needs fragile workarounds (section 5, phase 0).                                                                                                                                            | Decided |
| Delivery                                   | Small pull requests, each reviewable in 5 to 10 minutes and merged into `develop` on its own. Stacked pull requests are allowed when they make a change easier to review, but are not the default (`docs/delivery.md`).                                                        | Decided |
| Second review                              | Every pull request is reviewed by a GPT model, Sol or Astra, before it merges. Feedback is addressed when it makes sense. Changed on 2026-12-03 for step 7, see "Decided on 2026-12-03, for step 7". | Decided |
| Deployments                                | Merges to `develop` do not deploy. A full release deploys to production; a release candidate is not deployed. A pull request with the `preview` label gets its own preview deployment (`docs/releasing.md`, `docs/deployment.md`). Changed on 2026-12-05 with the move to own hosting. | Decided |
| Code modernization phase                   | After the safety net, the code is restructured so it can take the Soap Tank changes. Nothing the player can see changes in this phase, and the tests prove it.                                                                                                                 | Decided |
| Name and branding                          | Soap Tank has its own name, documents and branding images (section 3). The artwork overhaul comes before the public launch.                                                                                                                                                    | Decided |
| What is kept from the original             | The built-in tank designs, waves, part names, texts, and menu and editor layouts taken from the original game stay, and so do the rules rebuilt from its code (section 3). The maintainer accepts the risk of keeping this content.                                            | Decided |
| Game data                                  | The JSON files in `src/game/data` are hand-maintained source, edited directly and guarded by the tests.                                                                                                                                                                        | Decided |
| Exact math in the rules                    | The rules use their own sin, cos, atan2 and hypot (`src/game/core/exact-math.ts`) so a run gives the same result in every engine (verified for Bun and V8 only). Chosen on 2026-12-02 after a benchmark of eight options; an npm dependency and WebAssembly were dropped.      | Decided |
| Frontend hosting                           | Own infrastructure: one container in the homelab k3s cluster behind Cloudflare, at `soaptank.wijma.cloud` (`docs/deployment.md`). Not Vercel. Changed on 2026-12-05.                                                                                                           | Decided |
| Backend hosting                            | Own infrastructure: a second container in the homelab k3s cluster behind Cloudflare, like the frontend, at `api-soaptank.wijma.cloud` (changed on 2026-12-07 from `soaptank-api.wijma.cloud` with `api.soaptank.net` at launch). Built so it can move to another host later. Not Vercel (cost). The rented VPS was dropped on 2026-12-06, see "Decided on 2026-12-06, for step 9". | Decided |
| Phones                                     | Must run well on a mid-range phone. The maintainer's high-end iPhone is the main test device.                                                                                                                                                                                  | Decided |

### Artwork, screen and controls

| Topic                          | Decision                                                                                                                                                                                         | State   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| Artwork                        | Soap Tank uses its own artwork everywhere. The current stand-in artwork stays until the artwork overhaul, before the public launch.                                                              | Decided |
| Files from other games         | Never read, for anything, music included.                                                                                                                                                        | Decided |
| Music                          | Soap Tank gets its own music. Until it exists, the game plays the placeholder tones it already has.                                                                                              | Decided |
| Artwork in tests               | Tests use Soap Tank's own artwork only.                                                                                                                                                          | Decided |
| Screen                         | The game fills the window and shows more of the field. No letterboxed box. Changed on 2026-12-03, see "Decided on 2026-12-03, for step 7": a phone sees less, and some screens keep a centred 550×450 layout. | Decided |
| Order                          | Widescreen before mobile, because phones are wide and need the same view and HUD anchoring.                                                                                                      | Decided |
| Frame rate                     | The picture is drawn at the screen's refresh rate by default, with a setting to limit it higher or lower. Changed on 2026-12-03, see "Decided on 2026-12-03, for step 7". | Decided |
| Game speed                     | The rules always advance at the same speed, whatever the frame rate. The speed options are removed: 35 and 65 in the settings, and the 90 that the "efficient" setting applies.                  | Decided |
| Pause, upgrade and win screens | Panels over the live game view, dimmed behind them, in place of today's frozen 550×450 picture. Done in step 7: the picture behind the panels is held still (a reading, see "How the items were read (step 7)").                                                                                                  | Decided |
| Mobile controls                | Twin-stick: one side of the screen moves, the other aims.                                                                                                                                        | Decided |
| Tank facing                    | Today's rule stays: small tanks face the aim, large tanks turn with their movement. The aim (mouse or aim stick) points the turrets. Turning the hull toward the aim was considered and dropped. | Decided |
| Diagonal speed                 | One top speed in every direction, for keys and sticks alike. Keyboard diagonals become slightly slower than today.                                                                               | Decided |
| Key bindings                   | Every action can be rebound, including to mouse buttons. Secondary fire stays on Space by default.                                                                                               | Decided |
| Aim assist                     | Touch and gamepad only, with an off switch.                                                                                                                                                      | Decided |

### Gameplay

| Topic                         | Decision                                                                                                                                                                                                                                                                                                                                              | State   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| What "tier" means             | The tank's class, currently 1 to 6.                                                                                                                                                                                                                                                                                                                   | Decided |
| What sets the tier            | The tank's size alone. Size also limits how many weapon points a tank can carry.                                                                                                                                                                                                                                                                      | Decided |
| Tier is calculated            | A tank's tier is worked out from its build. No code or publisher can set it.                                                                                                                                                                                                                                                                          | Decided |
| Stats come from the build     | Health, speed, turn rate and reward are calculated from the parts: few small bubbles make a light, fast tank, and many large bubbles and weapons make a tough, slow one. Nobody types them in. The starting values are in "Decided on 2026-12-03" below: weapons do not slow a tank yet.                                                                                                                                                       | Decided |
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

| Topic | Decision | State |
| --- | --- | --- |
| Health from weapons | Health comes mostly from the bubbles, plus a bounded bonus for weapon points. Bubbles alone was considered and dropped: it left today's heavily armed enemies far weaker (Loki 200 to 40). | Decided |
| Player health | The same formula as for enemy tanks, then one stated factor per tier for the player role, so that each tier starts near today's bar length. | Decided |
| Lowest player health | A player tank has at least 50 health, the length of today's first bar. This lifts the starting tank, a single bubble. Leaving it weak and redesigning the tank were considered. | Decided |
| Speed at the start | Starting speed comes from size (the tier) alone, so the built-in player tanks move exactly as today. Any slowdown from weapon load is tuned through play later. The turn rules stay as they are: the turn rate follows the speed. | Decided |
| Waves after the recalculation | The bounds in `rules.json` are widened just enough that every rule still matches every built-in tank it matches today. A rule may gain tanks. A test checks those earlier matches, and fails when a rule matches no built-in tank. | Decided |
| Boss trigger | At level 6, the boss comes on the first crossing into a field the player has not visited before, with at least 1,000 of 2,000 growth. Crossing back into a visited field does not bring the boss. Today's check is the same number on the old bar, and the same new-field rule. Bringing the boss on any crossing was considered and dropped. | Decided |
| Health zero at the lowest level | The tank is thrown into the field it came from, or into the nearest neighboring field if it has not left the start field. It stays at level 0, with full health and a half-full growth bar. | Decided |
| Editing the tank in a run | The player may change their tank during a run, and an edit resets nothing. It keeps the growth bar as it is. It keeps health at its current number, not its percentage: the maximum becomes the new build's health, so a build with less total health leaves a higher percentage and one with more leaves a lower percentage. Upgrade, downgrade and the throw at level 0 are unchanged. | Decided |
| Confirming an edit | There is no confirm dialog. Now that an edit costs nothing, the Edit action opens the edit menu (the offered tanks and "Edit Your Current Tank") straight away. Every other guard on when Edit is available stays. | Decided |
| Back from the edit menu | The edit menu that Edit opens has a visible Back button, and Escape does the same. It leaves nothing changed and the game resumes in the state it was in before Edit. The upgrade menu after a full growth bar has no Back button and Escape does not close it: an upgrade must be chosen. | Decided |
| Stats in today's creator | Until the new editor (workstream E), the enemy stats panel shows the calculated life, reward and speed as numbers. The sliders and the "suggested" switch are removed. | Decided |
| Several profiles | A browser holds 6 profile slots. A profile's name is a label: it can be changed and need not be unique. | Decided |
| Profile selector | **Replaced by decision 170 (2026-12-08): one profile per browser.** The start screen has no list of slots and the menu has no Profiles button; Play starts the one profile. The earlier rule (the start screen lists the slots, the one used last is selected, a menu button returns to the selector) is gone with it. | Replaced |
| One profile per browser (decision 170) | A browser holds one profile: the active slot (the selected one if it loads, else the first that loads, else the first empty one) becomes the profile, with its tanks, favorites, progress and settings as they are. The other slots are deleted once, by `migrateToOneProfile` (marker `soaptank.profile.v1.one`), which does nothing and deletes nothing if anything about the stored data is unexpected (an unreadable or broken slot, a slot that cannot be read, a failed write); it never touches the active slot. The storage still has the shape of six slots and the slot services (rename, duplicate, import, export, delete) stay in the code unused, so profiles can return later; keeping them costs nothing. Sync mirrors the one profile. | Decided |
| Profile name (decision 171) | The name is set in the account window, in a "Your name" field that works logged in or not (1 to 40 characters). It stays the author of the tanks built from then on (decision 157). It is not the public handle, which stays a separate name picked when publishing (decision 121). | Decided |
| A profile that cannot be loaded | It is never overwritten or deleted. This covers a profile written by a newer game and one whose upgrade step fails. **With one profile (decision 170) there is no slot to pick:** while a slot cannot be loaded, Play makes no new profile and writes no selection: it plays the profile that does load as it is, or, with none, plays in memory with the "changes may not be saved" notice, and the profile loads again by itself once the cause is fixed. The old rule (marked broken, the player picks another slot) went with the selector. | Decided |
| Profile file | A profile is downloaded and uploaded as a file ending in `.soapprofile`. Its content is readable JSON text, so people can edit it and build tools for it. | Decided |
| Selector actions | **Replaced by decision 170:** there is no selector, so no selector actions. The slot services behind them remain in the code, unused (see "One profile per browser"). | Replaced |

**How the items were read (step 6).** These readings were made while doing the work. The maintainer has not confirmed them.

- **UNCONFIRMED: an upgrade with no offer.** The offers leave out a tank above the level's tier limit (`classLimitForLevel`). When a continued history holds only tanks above the level's tier limit (a valid imported profile whose history starts with a tier 4 tank, at level 1), nothing would be left and the run would sit in the upgrade screen with nothing to choose. The level's default tank is offered then: the default lookup a fresh profile uses, for the level's own tier limit. No new number or table is used. Level 0 has no default tank and no upgrade.

### Decided on 2026-12-03, for step 7

The maintainer settled these while step 7 of section 8 (workstream A) was being worked on. Where they differ from the text of workstream A, these hold.

| Topic | Decision | State |
| --- | --- | --- |
| Aim reach | No limit for now. The rules do not limit the aim distance, so a larger view or a smaller draw size lets a teleport part reach farther. This replaces the earlier decision to limit it. | Decided |
| How much of the field is shown | The game is drawn at one size, and a player sees whatever fits on their screen. A large screen sees more of the field. A phone sees less, also less than the 550×450 box: the view does not shrink to fit the box. | Decided |
| Draw size | 2× on a desktop and 1× on a phone by default (screen pixels per game pixel). A slider in the settings changes it from 0.5× to 3×, with steps in between. It is the only such slider: it replaces the zoom setting, and a saved zoom value is dropped. | Decided |
| Quality setting | Removed. The game is always drawn at full sharpness. | Decided |
| Frame rate | The picture is drawn at 60 frames a second at most, on every screen, and there is no setting for it. A setting can be added later. This replaces the earlier decision to follow the screen's refresh rate with a limit setting. | Decided |
| Bars on a phone | The health and growth bars sit top centre, between the minimap and the weapon panel. | Decided |
| Dim behind the panels | Black at 50% over the live game view, for pause, upgrade and win. The old blur is gone. | Decided |
| Placeholder on the pause screen | The words "temporary text" behind the Play button were a leftover in the pause layout data and are removed. | Decided |
| Draw size steps | The slider moves in steps of 0.25: 0.5, 0.75, 1 and so on up to 3. | Decided |
| What counts as a phone | A device whose main pointer is touch and whose shorter screen side is under 600 CSS pixels. Tablets and touch laptops count as desktop. A phone gets the 1× default and the bars at the top. | Decided |
| Bars on a narrow view | When the view is narrower than the bars panel, the bars are drawn shorter to fit; the name and numbers keep their size. This holds on a desktop and on a phone. | Decided |
| Phone bars on a narrow view | The bars sit between the minimap and the weapon panel only when the full panel fits there, which needs a view at least 821 game pixels wide. On a narrower view they sit at the bottom of the screen, as on a desktop, because the bars are slim and the place under the minimap is taken by the edit button (changed on 2026-12-04; they were first placed below the minimap and the weapon panel). | Decided |
| Key hints and About | Removed with the page header and footer. The start field's tutorial text teaches the controls and the settings show the key bindings. The About text can return with the public launch pages. | Decided |
| Layout of the screens that fill the window | On the start screen, the main menu and the settings the background and effects cover the whole window and the version label sits in the window's corner. The title and buttons keep their 550×450 layout, centred at the draw size (confirmed on 2026-12-04). | Decided |
| Second review during step 7 | While the GPT reviewers are unavailable (usage limit reached on 2026-12-03), an independent Claude Opus reviewer does the second review. | Decided |
| Screens that fill the window | Everything that is not rebuilt later fills the window in step 7: the start screen, the main menu, the settings, the game, the HUD, and the pause and win screens. The editor and the tank viewer (workstream E), the upgrade screen (workstream H) and My tanks keep their 550×450 layout, centred; the upgrade screen only gets the dimmed live view behind it. | Decided |
| Page header | Removed. The game fills the whole window. The "Actual size" and "Fullscreen" buttons and the "Soap Tank home" link are gone. | Decided |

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

| Topic | Decision | State |
| --- | --- | --- |
| Movement (workstream B, "One top speed in every direction") | With one top speed, today's speed-up and coast values apply along the movement direction. Speed is capped by length. | Decided |
| Two devices (workstream B, "Input layer") | The most recently used device takes over everything: move, aim and fire. | Decided |
| Stick aim (workstream B, "Touch") | The aim point is at a fixed distance in the stick direction. How far the stick is pushed only sets the teleport distance. | Decided |
| Teleport on a stick (workstream B, "Touch") | A full push is the edge of the visible view. | Decided |
| Handling values (workstream B, "Handling values") | They are not shown in today's creator. They wait for the new editor. The test arena readout shows them. | Decided |
| Map action (workstream B, "Key bindings") | The default key is M. | Decided |
| Conflicting bindings (workstream B, "Key bindings") | The new binding is refused. This differs from "flagged". | Decided |
| Gamepad (workstream B, "Key bindings" and "Gamepad") | Every action is rebindable to a gamepad button on the same screen, in step 8. | Decided |
| Touch controls (workstream B, "Touch") | They are shown to anyone whose last input was touch, not to phones only. | Decided |
| Secondary-fire button (workstream B, "Touch") | It follows the aim stick. | Decided |
| Aim assist (workstream B, "Aim assist") | The starting cone and pull values are chosen during the work, recorded as unconfirmed, and tuned in the arena. | Decided |
| Portrait (workstream B, "Mobile page behavior") | The game is playable in portrait, with its own layout. | Decided |
| Volume (workstream B, "Audio") | There are separate sliders for sound and music, in step 8. | Decided |
| App icons (workstream B, "Installable and offline") | A simple stand-in made from Soap Tank's own artwork. | Decided |
| New version in an installed copy (workstream B, "Installable and offline") | An "update ready" notice with a reload button, shown outside a run only. | Decided |
| Run-save storage (workstream C, "Profile, same workstream") | IndexedDB. | Decided |
| Run saves (workstream C, "Checkpoints") | A save is a point to return to, not a replay. There is one run save per profile slot, plus the previous checkpoint as a backup. The run save is removed only by New game (this replaces the earlier decision of the same day that it is removed when the run ends). Death, winning and quitting do not remove it. Death does not end a run in this game. The row "A run save belongs to its profile" still holds: a save that belongs to another profile is removed. Deleting a profile also deletes its run save; that is how the store was built and is not a separate decision. There is no saved-runs overview. | Decided |
| Pickups in flight at a field clear (workstream C, "Pickups in flight") | The save waits until they land. | Decided |
| Continue (workstream C, "Resume") | When a save exists, Play becomes Continue, with New game beside it. The "Use saved avatars from previous game" checkbox stays. | Decided |
| A save that no longer matches (workstream C, "After a game update") | Only a change of the save-format version counts. The stat-formula version stored in the save is used. | Decided |
| Arena mode (workstream F, "Test arena"; open in section 9) | A World option that switches off waves, upgrades and game over. | Decided |
| Basic arena in step 8 (section 8, step 8; workstream F, "Test arena") | The player drives a tank with the live speed and handling readout, and can spawn a built-in enemy, use a damage target, and use the controls: invulnerable and slow motion. | Decided |
| Arena address (section 4, address table and "No address on purpose") | `/arena`, opened from the menu. It drives the last-used or basic tank. There is no tank parameter yet: the tank in the address ("Which tank is in the address" above) still holds, but step 8 does not build it. | Decided |
| Graphics context loss (workstream B, "Resilience") | The game pauses while the picture is lost and goes on by itself when it is back. | Decided |
| Audio waking up after a tab switch (workstream B, "Audio") | Effect sounds triggered in that moment are dropped. | Decided |
| iPhone silent switch (workstream B, "Audio") | The game follows it. Being muted on silent is accepted. | Decided |
| Continue position (workstream C, "Resume") | The tank's position and facing at the save are restored. | Decided |
| Enemy tanks changed by an update (workstream C, "After a game update") | The save loads and uses the tanks stored in it. | Decided |
| Upgrade offers after Continue (workstream C, "Saved") | They use the avatar library stored in the save. | Decided |
| Installed app display mode (workstream B, "Installable and offline") | Fullscreen. | Decided |
| New game when a save exists (workstream C, "Resume") | The game asks first, then replaces the save. | Decided |
| Page zoom (workstream B, "Mobile page behavior") | Off for the whole page, not only on the stage. | Decided |
| The player's own effects (workstream C, "Saved") | Status effects, cooldowns, forcefield and shields are not saved. After a Continue the player starts fresh. | Decided |
| The player's allies (workstream C, "Saved") | They are saved. | Decided |
| Uncollected bubbles (workstream C, "Saved") | Bubbles lying uncollected in a field that is not cleared are not saved. They are lost on Continue. | Decided |
| Save and profile (workstream C) | A run save belongs to its profile. The save remembers its profile, Continue shows only when it matches, and a save from another profile is removed. | Decided |
| Duplicate and Download of a profile (workstream C) | They leave the run save out. | Decided |
| Second review during step 8 (`docs/delivery.md`) | It is done by Opus or Sonnet while no GPT model can be reached. The standing rule is in `docs/delivery.md`. | Decided |
| Two devices in the same instant (workstream B, "Input layer") | The device in control keeps it. When no device is in control yet, the first in a fixed order gets it: keyboard and mouse, then gamepad, then touch. | Decided |
| Volume sliders (workstream B, "Audio") | The sliders replace the Music and Sound on/off switches. Off is the slider at zero. The word is "Sound". The faint tutorial text is hidden while the settings are open on the pause screen. This changes the earlier decision of the same day, that each slider sits next to its own switch. | Decided |
| Escape while rebinding (workstream B, "Key bindings") | Escape cancels listening for a key. Escape cannot be bound to any action. | Decided |
| Leaving the hotkey menu (workstream B, "Key bindings") | There is a way back that discards unsaved changes. | Decided |
| What the map key opens (workstream B, "Key bindings") | It opens the bigger version of the map. | Decided |
| An older profile that already uses a key that a new action has as its default (workstream B, "Key bindings") | This replaces the earlier decision of the same day, that an older profile already using M gives M to Map. When an older profile already uses a key that a newly rebindable action has as its default, the player's old binding wins and the new action starts as "not set". This holds for every new default, M included. | Decided |
| Pushes and the speed cap (workstream B, "One top speed in every direction") | Pushes ignore the speed cap. The cap limits only the player's own driving. A push from a ripple or an enemy spike still knocks a driving tank away at full force. | Decided |
| Coasting after a diagonal push (workstream B, "One top speed in every direction") | A coasting tank that is pushed diagonally slides longer than before, because the coast values apply along the movement direction. Accepted. | Decided |
| Right-click menu (workstream B, "Key bindings") | When the right mouse button is bound, the browser's right-click menu is blocked only on the game stage, not outside it. | Decided |
| Actions without a key (workstream B, "Key bindings") | A pointer on the menu names every action that has no key, whatever the cause. It stays until the player dismisses it or every action has a key. | Decided |
| Where the update notice shows (workstream B, "Installable and offline") | The "update ready" notice shows on the main menu only, and also in a normal browser tab, not only in an installed copy. | Decided |
| Efficiency Mode and volume (workstream B, "Audio") | Efficiency Mode mutes without changing the player's slider values. Turning it off restores the volumes the player had. | Decided |
| Sticks and speed (workstream B, "Touch" and "Gamepad") | For driving, a stick only gives a direction. However far the stick is moved, the tank drives at full speed; there is no analog driving speed. This is about driving only: teleport distance still follows how far the aim stick is moved, as the stick aim rows say. | Decided |
| Gamepad in menus (workstream B, "Gamepad") | The pad's pause button opens and closes the pause menu. Nothing else in menus is driven by the pad in step 8. | Decided |
| Portrait pause button (workstream B, "Mobile page behavior") | In portrait it sits above the bars. | Decided |
| Large map in portrait (workstream B, "Mobile page behavior") | It is narrowed to fit the screen. | Decided |
| Settings, tank info and the start screen in portrait (workstream B, "Mobile page behavior") | They are shown at draw size, like the menu. | Decided |
| Arena field edge (workstream F, "Test arena") | The edge stays open in the arena. Shots and enemies misbehave outside the field, and the maintainer knows. | Decided |
| Zero health in the arena (workstream F, "Test arena") | The tank respawns in the middle of the field with full health. | Decided |
| The damage target (workstream F, "Test arena") | It stands still, cannot die and does not shoot. It counts the damage of each hit and the damage in total. | Decided |
| The pointer for actions without a key (workstream B, "Key bindings") | It looks at keys and mouse buttons only. A missing gamepad button does not count. This narrows the earlier row of the same day that the pointer names every action without a key "whatever the cause": that still holds for keys and mouse buttons. | Decided |
| Gamepad teleport with the aim stick at rest (workstream B, "Gamepad") | The teleport goes to the normal aim point. | Decided |
| Portrait settings and tank info (workstream B, "Mobile page behavior") | In portrait the tank is hidden behind the pause settings and the tank info screen. | Decided |
| New game button (workstream C, "Resume") | Next to Continue, New game is a proper second button, smaller than Continue. This refines the earlier row of the same day that says New game sits beside Continue. | Decided |
| A damaged saved run (workstream C, "Resume") | A saved run that cannot be read is reported on the menu, and New game is offered with the usual confirm. It is never replaced silently, and Play does not overwrite it. | Decided |
| Arena panel (workstream F, "Test arena") | The panel sits top right and is folded on phones. | Decided |
| Arena slow motion (workstream F, "Test arena") | It is selectable: half, quarter and tenth speed. | Decided |
| Arena menu button (workstream F, "Test arena") | Icon only, no label. | Decided |
| Hints on controls that act on tap (workstream B, "Mobile page behavior") | On touch, press and hold shows the hint. A normal tap acts as before. | Decided |
| Touch secondary-fire button (workstream B, "Touch") | It is always there on the aim side. With no aim stick held it rests at a fixed spot. While aiming it moves beside the aim thumb. This refines the earlier row of the same day that the button follows the aim stick. | Decided |
| Swap sticks setting (workstream B, "Touch") | It sits on the hotkeys/bindings screen. | Decided |
| Aim assist and the arena target (workstream B, "Aim assist") | The assist also pulls toward the arena's damage target. | Decided |
| Aim assist and teleport (workstream B, "Aim assist") | The assist never moves a teleport. A teleport goes to the plain aim point. | Decided |
| Aim assist switch (workstream B, "Aim assist") | It sits on the hotkeys/bindings screen, with Swap sticks. | Decided |
| Stick aim distance (workstream B, "Touch" and "Gamepad") | Touch and gamepad keep separate aim distances. Both are starting values, tuned later in the arena. This refines the earlier row of the same day that the aim point is at a fixed distance in the stick direction: that still holds for each device, with its own distance. | Decided |
| Save after a game update (workstream C, "After a game update") | When the save format has changed, the menu still shows Continue, with a notice that the game was updated and the run restarts at the player's level with their tanks. This builds on the earlier row of the same day that only a change of the save-format version counts as a save that no longer matches. | Decided |
| The old save after an update (workstream C, "After a game update") | Starting the restarted run replaces the old save without a confirm. This refines the earlier row of the same day that the run save is removed only by New game: a save that no longer matches is also replaced when the restarted run starts. | Decided |
| Tanks in the restarted run (workstream C, "After a game update") | The tank designs come from the profile, not from the old save. The earlier row of the same day that the save loads and uses the tanks stored in it holds for a save that matches. | Decided |
| Enemies in the restarted run (workstream C, "After a game update") | The restarted run uses the same enemy choice as the interrupted run. | Decided |
| A save from a newer game version (workstream C, "After a game update") | It is never replaced without asking. The menu reports it, and New game replaces it after the usual confirm. If the backup can be read, Continue uses the backup. This is the exception to the row above: the restart with the profile's tanks applies only to a save from an older save format. | Decided |
| Arena panel and touch sticks (workstream F, "Test arena") | While a touch stick is held, the open panel folds away and comes back when the stick is let go. The small open panel in phone landscape, which scrolls inside, is accepted. This adds to the earlier row of the same day that the panel is folded on phones. | Decided |
| Hint wording on touch (workstream B, "Mobile page behavior") | The hints keep the word "Click" on touch too. | Decided |
| Creator hints on touch (workstream B, "Mobile page behavior") | A held hint in the creator shows in a fixed strip at the top of the creator, at a readable size. | Decided |
| Hold time for hints (workstream B, "Mobile page behavior") | Half a second, as a starting value. This sets the time for the earlier row of the same day that press and hold shows the hint. | Decided |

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

| Topic | Decision | State |
| --- | --- | --- |
| Piñata tank | A new enemy with no weapon and very low health. | Decided |
| Spawn | Each wave has a 50% chance to include one piñata. | Decided |
| Reward | 3 times the reward of the strongest enemy in the same wave, capped at the reward cap of 500. | Decided |
| Stats | Hand-set, like the bosses. This is an exception to "Stats come from the build" and "Boss stats" above. | Decided |
| Look | A normal tank with a bubble-colour shimmer (the colours of the growth bubbles), drawn by the renderer. | Decided |
| Movement | It moves like other enemies, at its own speed. The edge rule applies to it like any other enemy. | Decided |
| Death drop | A burst of many small bubbles. | Decided |
| Late kill | The bubbles of a piñata killed after the field is cleared are pulled to the player, like the cleared field's other bubbles. | Decided |
| XP pull waits | The field still clears, and the edit slider still shows, without the piñata. The XP pull (the cleared field's bubbles flying to the player) waits while any piñata is alive; once it dies, all bubbles, its burst included, are pulled together. Decided by the maintainer on 2026-12-06 from playtest feedback. | Decided |
| Leaving with a piñata alive | Crossing out of a cleared field before the piñata dies stays allowed. The piñata and the XP waiting for it are lost with the field. Decided by the maintainer on 2026-12-06 (review of the XP pull change). | Decided |

### Decided on 2026-12-06, for step 9

The maintainer settled these before step 9 of section 8 (the community track: workstreams D, E, F, H, the backend and G) started. Where they differ from the text of those workstreams or of section 4, these hold. The Topic column names the line each one settles.

| Topic | Decision | State |
| --- | --- | --- |
| Tank code format (workstream D, "New tank code") | Confirmed as proposed: a link names a tank by id and version, in the address forms of section 4, and never carries the code. The full code holds the whole build, as packed, URL-safe text with the format version at the front, and no compression at first. The version is there so that codes can be upgraded later. | Decided |
| Old codes (workstream D, "Today's codes") | Import only: a pasted code in today's format is read and converted to the new code. An old code from the original game that a player finds should be usable the same way. Whether such codes equal today's format is not checked yet (section 10). | Decided |
| Address spellings (section 4) | Full words everywhere, no short forms: `/workshop/tank/<id>`, `/workshop/tank/<id>/version/<n>`, `/workshop/user/<handle>`, `/workshop/packs/<week>`. In the editor and the arena: `?tank=local:<id>`, `?tank=<id>&version=<n>` and `enemy=<id>`. The publisher page and the pack week changed on 2026-12-07: the publisher's ID instead of the handle, and the pack's date instead of `<week>` (see "Decided on 2026-12-07, for step 9 (workshop)"). | Decided |
| Tank roles (workstream G, "Role rule") | Enemy tanks and player tanks follow the same pattern and the same stats. A tank can be marked usable as an enemy, usable by the player, or both: two checkboxes. How the marks enter the code and what "both" means where one role is picked are still open (section 9). | Decided |
| Mockups for new screens (section 7) | Every new screen gets mockups that the maintainer judges before it is built. The editor gets 4 variants, after in-depth research into editor layouts; other screens (enemy sources, upgrade screen, workshop pages) get 2 variants each. | Decided |
| Look of new screens (section 7) | New screens follow the style the game has today. Said on seeing the first mockups: the first mockups of the enemy sources screen and the upgrade screen were rejected because they looked completely apart from the bubbly feeling of the current game. | Decided |
| Editor layout (workstream E) | It must be able to hold future tier 7 and tier 8 tanks and bosses; building boss editing stays in step 12. Mobile editing is supported if possible: one responsive editor if it can be made good, or two editors, one for desktop and one for mobile, with 4 mockups for each. | Decided |
| Quick play (workstream F, "Quick play"; workstream H) | Play is quick play with the last-used enemy sources. A separate "Enemy sources" button opens the sources screen. | Decided |
| Mixed mode (workstream H, "Mix") | A wave picks uniformly from all matching tanks in the pool, community and built-in alike. This replaces today's even odds per pick. | Decided |
| Upgrade screen (workstream H) | It has both search and favorites. | Decided |
| In-run Edit menu (workstream H) | It shows the same full list as the new upgrade screen. | Decided |
| Hosting cost (section 4, "Operations") | No VPS. The backend is hosted in the homelab, so its hosting cost is ideally nothing. | Decided |
| Backend hosting (section 4, "Backend") | A second container in the homelab k3s cluster, behind Cloudflare, like the game. The rented VPS is dropped. | Decided |
| Backend domain (section 4, "Backend") | `soaptank-api.wijma.cloud` now, `api.soaptank.net` at launch, together with the frontend. Replaced on 2026-12-07: the API is at `api-soaptank.wijma.cloud` and no move to another domain is planned (see "Decided on 2026-12-07, for step 9 (security)"). | Replaced |
| Error reporting and uptime (section 4, "Operations") | Self-hosted in the homelab. | Decided |
| Off-server backups (section 4, "Backend") | The backup goes to the homelab itself. A separate system of the maintainer's, outside this project, copies it off the machine. The project does not build or plan an off-site copy. This replaces the earlier choice of "homelab over SSH". Decided in the second question round of 2026-12-06. | Decided |
| Publishing before the terms (workstream G; section 8, step 11) | Publishing opens with placeholder terms. | Decided |
| Guest library at first login (workstream G, "Library") | Account creation finds the local tanks in all six profile slots and asks whether to import them into the account. Each gets a placeholder name, `<username> tank 1` and so on, which the player can change. Import makes private, unpublished copies in the account; the local tanks stay in their profiles. | Decided |
| Bans and appeals (workstream G, "Moderation and removal") | An appeal goes through the Soap Tank Discord server. A ban stops publishing and reporting, not playing or browsing. | Decided |
| Limit numbers (workstream G, "Popularity" and "Publishing and versions") | The work picks starting values for the versions per tank per day, the request limits per device and per address, and the time limit on late offline reports, and records them as unconfirmed. | Decided |
| Order (section 8, step 9) | Pull requests of later sub-steps that depend on nothing earlier may run alongside D. Each still merges on its own. | Decided |

Readings that go beyond the maintainer's words, not confirmed:

- **UNCONFIRMED: old codes of the original game.** If codes of the original game differ from today's format, the work reports back before building that part. Not checked yet.
- **UNCONFIRMED: tank roles against the plan.** The two role marks replace the plan's "a tank has exactly one role" (workstream G, "Role rule"; workstream D, "The flag stays"). If that conflict turns out to be fundamental, it goes back to the maintainer as a question.

### Decided on 2026-12-07, for step 9 (mockups)

The maintainer judged the mockups of the enemy sources screen, the upgrade screen and the editor in three rounds (section 7, "Mockups for new screens"). Where a later round differs from an earlier one, the later round wins; the Topic column names the line each one settles. Where they differ from the text of workstreams E and H, these hold.

| Topic | Decision | State |
| --- | --- | --- |
| Style of the mockups (section 7) | The restyled mockups fit the game. | Decided |
| Enemy sources layout (workstream H, "Sources") | Variant 1B: two panes, the sources on the left and a live tier chart of the enemy pool on the right. | Decided |
| Editor on a phone (workstream E, "Layout") | Upright only. It has everything the desktop editor has. | Decided |
| Editor scale (workstream E) | No scale control: weapons come in one size. Rotation stays. Replaced later the same day: the scale control comes back (see "Decided on 2026-12-07, for step 9 (editor spec questions)"). | Replaced |
| Editor tools (workstream E) | Nudge in steps, with bigger steps while Ctrl or Shift is held. Horizontal, vertical and four-way mirror. Editable X and Y. A parts tray of the available parts. Live stats. The tank's name and version at the top left. A clear cost per part next to the complexity bar, in GP and BP. | Decided |
| Nudge steps (workstream E) | The arrow key moves 1 pixel, Shift 5, Ctrl 10, Shift and Ctrl together 50. There is no step chooser; the panel shows the step that applies while the keys are held. On a phone, tapping the centre of the nudge pad cycles the step through 1, 5, 10 and 50. Replaced later the same day, steps and phone cycle both (see "Decided on 2026-12-07, for step 9 (editor spec questions)"). | Replaced |
| Mirror modes (workstream E) | Three modes, shown as icons only, in a small dock. | Decided |
| Editor layout (workstream E, "Layout") | Variant E1, "Tidy E", three docks: the parts on the left, with pill tabs; a slim right dock of about 250 px for the selected part; the overview of the tank's stats at the bottom. Part menus are a normal right-click menu. This closes the layout choice that the mockup rounds left open. | Decided |
| Layers (workstream E) | No layers. The left dock has two tabs: the available parts, and an ordered list of the parts placed on the tank. The order of that list is the height a part is drawn at. The list allows selecting several parts. This replaces the layers wanted in the first round. | Decided |
| Mirror copies in the placed-parts list (workstream E) | A part and its mirror copies share one row, with a mirror mark. They move and reorder together. | Decided |
| Several parts selected (workstream E) | The right dock shows the count. Nudge and rotate apply to the whole selection. X and Y show only when they are equal. | Decided |
| Placed-parts menu (workstream E) | Five items: to top, to bottom, up one, down one, delete. Rows can also be dragged. | Decided |
| Tier 7 and 8 caps (workstream E, section 9) | The GP and BP caps for tier 7 and tier 8 are set in step 12. Step 9 keeps room for them in the layout and leaves today's cap of 100 BP as it is. | Decided |
| Upgrade screen cards (workstream H) | Neither of the first two variants. A card shows the primary, secondary and passive weapon by full name, as today's screen does. | Decided |
| Upgrade screen layout (workstream H, "As the player's tank") | Variant 3B: a Suggested section first, and the full list in a separate Browse panel. | Decided |
| Suggested tanks (workstream H) | A mix with no toggle: mostly the player's favorites, plus one or two random usable tanks. | Decided |
| Tier or Class (workstream H) | "Tier" everywhere; the cards say Tier, not Class. | Decided |

Readings that go beyond the maintainer's words, not confirmed:

- **UNCONFIRMED: hiding parts.** With the layers gone, showing and hiding per layer is gone too. Selecting and deleting a part that is covered by another stays possible from the placed-parts list (it has a delete item).
- **UNCONFIRMED: the touch form of the placed-parts menu.** On a phone there is no right-click and the menu needs a touch form. A press-and-hold menu or buttons were the lead's suggestion; the maintainer has not chosen.
- **UNCONFIRMED: scale in the code.** The maintainer's words were about the editor control, which has since come back (see "editor spec questions" below). Workstream D's list of what a full code holds still names a scale per part. That the code keeps storing it is the lead's reading; the maintainer has not decided it.
- **UNCONFIRMED: part order in the code.** Workstream D calls the stored order of parts the "layer order". With no layers, the order of the placed-parts list is the height a part is drawn at; reading both as the same order is the lead's reading, and the word "layer" in workstream D is left unchanged.

Left open by these decisions:

- How many tanks the Suggested section shows, and what it shows for a player without favorites. The record gives only the mix of favorites and one or two random usable tanks. Answered later the same day, see "Decided on 2026-12-07, for step 9 (upgrade screen)".
- Whether the in-run Edit menu gets the Suggested section as well as the full list.

### Decided on 2026-12-07, for step 9 (editor spec questions)

After the editor layout was chosen, the maintainer answered the questions of the editor's build spec the same day. Where a row here differs from an earlier row, this row wins; the Topic column names the line each one settles. Where they differ from the text of workstream E, these hold.

| Topic                                                                            | Decision                                                                                                                                                                                                                                                                                                                     | State   |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Draft to library (workstream E, "Top left")                                      | A Save button next to the tank's name.                                                                                                                                                                                                                                                                                       | Decided |
| Version label of a tank never published (workstream E, "Top left")               | It shows "Not published".                                                                                                                                                                                                                                                                                                    | Decided |
| Role checkboxes (workstream E; workstream G, "Role rule")                        | They are in the Save step. The stats show the player's values when "usable by player" is ticked. They are built together with the role rule of workstream G.                                                                                                                                                                 | Decided |
| Role checkboxes of a brand-new tank (decision 169)                               | A brand-new tank has both boxes ticked in the Save step, so its stats and parts are the player's from the start and it needs a weapon to save until the player unticks "by the player". An existing tank keeps the role it has. Publish starts from the roles the Save step shows.                                          | Decided |
| Rename (workstream E, "Top left")                                                | Tap the name at the top left to edit it.                                                                                                                                                                                                                                                                                     | Decided |
| Editing during a run (workstream E)                                              | A run uses the new editor in a run mode: no Enter code, Share or Publish, and Back returns to the upgrade screen.                                                                                                                                                                                                            | Decided |
| Scale control (workstream E, "Right dock"); replaces "Editor scale" above        | The scale control comes back, below rotation: a slider plus a typed percent, in the same form as rotation. The maintainer had not known that built-in parts come in other sizes. The range is 25 to 300 % on the slider and the typed field. (The rules allow anything above 0 up to 300 %; built-in parts use 37 to 252 %.) | Decided |
| Category names (workstream E, "Left dock")                                       | The game's own: Body, Primary, Secondary, Passive, Behavior.                                                                                                                                                                                                                                                                 | Decided |
| Align centre and Load tank (workstream E)                                        | Both are dropped.                                                                                                                                                                                                                                                                                                            | Decided |
| Mini-map on a phone (workstream E, "Layout")                                     | None. A Fit button instead.                                                                                                                                                                                                                                                                                                  | Decided |
| Mirror on placed parts (workstream E, "Mirror"); adds to "Mirror modes" above    | There is no per-part "Mirror copy" switch: the mirror mode buttons are the only mirror control. With nothing selected the mode counts for new parts only. With a part selected, clicking a mode changes that part: its copies are added or removed to match.                                                                  | Decided |
| X and Y fields (workstream E, "Right dock")                                      | Whole numbers in a wider field, in hundredths: 12.35 shows as 1235. The maintainer: "X and Y are just coordinates used to line things up and do not need to mean pixels."                                                                                                                                                    | Decided |
| Nudge steps (workstream E, "Nudge"); replaces "Nudge steps" and its phone cycle  | In the same counts as X and Y: the arrow key moves 1, Ctrl 10, Shift 50, Ctrl and Shift together 100. On a phone, tapping the centre of the nudge pad cycles the step through 1, 10, 50 and 100.                                                                                                                              | Decided |
| Past the edge (workstream E)                                                     | A part may be put past the edge. It is marked invalid, and the tank cannot be saved until it is fixed.                                                                                                                                                                                                                       | Decided |
| Shortcuts (workstream E)                                                         | Delete, Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, Ctrl+A and Esc.                                                                                                                                                                                                                                                                     | Decided |
| Snap to the mirror line (workstream E, "Mirror")                                 | Kept, for each active mirror line.                                                                                                                                                                                                                                                                                           | Decided |
| Rotation input (workstream E, "Right dock")                                      | A slider plus typed whole degrees.                                                                                                                                                                                                                                                                                           | Decided |

Found while writing the editor's build spec, not a decision: counting X and Y in hundredths needs no change to the stored format. The stored X and Y are free numbers; only the editor rounded them to twentieths.

Readings that go beyond the maintainer's words, not confirmed:

- **UNCONFIRMED: several parts selected, X and Y.** The decision above ("Several parts selected") says X and Y show only when they are equal. The lead's build spec shows the centre of the selection and lets typed X and Y move the selection by it. The recorded decision holds until the maintainer says otherwise.
- **UNCONFIRMED: counts and storage.** The lead's reading: a count is 0.01 of today's pixel, and the editor stores the same X and Y numbers as count / 100, rounded. A step of 1 is then finer than the twentieths the editor stored before, which the spec found to need no format change. The fixed position precision of the new tank code (workstream D) would be hundredths, and a part and its mirror copies would be linked as the next member of a cycle (up to four parts for the four-way mirror) instead of one partner. The maintainer has not decided either.
- **UNCONFIRMED: roles against the plan.** The role checkboxes in the Save step add to the earlier role marks. The plan's "one role per build" (workstream D, "The flag stays"; workstream G, "Role rule") stays flagged as open against them (section 9); nothing in workstreams D or G was rewritten for this.

### Decided on 2026-12-07, for step 9 (upgrade screen)

The maintainer answered the open questions of the upgrade screen, and later settled four points of the screen as built. Where a row differs from the text of workstream H, these hold. The Topic column names the line each one settles.

| Topic | Decision | State |
| --- | --- | --- |
| Suggested count (workstream H, "As the player's tank") | The Suggested section shows 4 tanks. | Decided |
| Filling Suggested (workstream H) | Favorites first, filled up with random: up to 3 of the 4 slots are usable favorites and at least 1 is random. Empty favorite slots are filled with random usable tanks. A player with no favorites gets all random. | Decided |
| Favorites storage (workstream H) | Per profile slot. The profile save gets a new version. | Decided |
| Randomness of the suggestions (workstream H) | They use their own seeded generator, as the piñata does, not the run's main stream, so existing recorded runs keep their path. | Decided |
| Size of the upgrade screen (workstream H) | It fills the whole view, not the old 550×450 box. | Decided |
| More than three usable favorites (workstream H) | A seeded random three show in Suggested. | Decided |
| The current tank in Suggested (workstream H) | It is left out. | Decided |
| Edit button on Browse rows (workstream H) | Removed. Rows only pick a tank; editing goes through the Edit menu. | Decided |

### Decided on 2026-12-07, for step 9 (hit size)

Background, facts and not decisions: the new code derives a part's hit circle from its type and scale, so it matches the art. Today 159 built-in parts carry a hand-set, larger circle: 157 in the boss (up to 3.3 times the art; a body extent of 622 against 473 px) and 2 in Ajax, a mini-boss (1.7 times). The other 73 tanks differ by rounding only. It is not a limit on scale.

| Topic | Decision | State |
| --- | --- | --- |
| Hit size as a part property (workstream D, "New tank code") | A part may carry its own hit size, separate from the art size, in the tank code. The boss and Ajax then convert to the new code unchanged, with no special case. The maintainer's reason: future bosses and community bosses will be made in the same editor and need the same. | Decided |
| Limits of the hit size (workstream D) | For player-made tanks: only larger than the art, never smaller: 100 % (the art) up to 500 %. The built-in tanks may carry smaller values (see "Hit size below the art"). | Decided |
| Who may use a hit size (workstream D) | Any tank, not only bosses, "just to make it easier". | Decided |
| Hit size in the editor (workstream E, "Right dock") | The editor has a Hit size control, and a part whose hit size is larger than its art must show that on the tank in the editor. | Decided |
| Hit size below the art (workstream D) | Fact: 22 boss parts have a hand-set hit circle smaller than the art (lowest 62.2 %). Decision: player-made tanks stay at 100 to 500 % (the limits row above stands); the built-in tanks alone may carry smaller values, as trusted data. The boss plays exactly as today. | Decided |
| Original Bubble Tanks codes (workstream D, "New tank code") | Left open. The old version-1 format is very probably the original game's and such a code already converts today, but no player-made code from the original game exists in the repo to prove it. It stays unconfirmed until real codes turn up (for example in the workshop beta). | Open (UNCONFIRMED) |

Readings that go beyond the maintainer's words, not confirmed:

- **UNCONFIRMED: the form of the Hit size control and the sign on the tank.** The lead's reading is that the control sits below Scale in the same form (a slider plus a typed percent) and that a part with a larger hit size is drawn with a ring at that size. How it is drawn is not decided.

### Decided on 2026-12-07, for step 9 (security)

The maintainer answered the open choices of the backend security design (`docs/backend-security.md`, pull request #215, approved by the maintainer on 2026-12-07). Where a row differs from an earlier row or from the text of section 4 or workstream G, these hold. The Topic column names the line each one settles.

| Topic | Decision | State |
| --- | --- | --- |
| Session lifetime (section 4, "Security") | 30 days, extended on use, "as a lot of sites do". The maintainer was unsure about a hard upper limit ("maybe with no limit, I don't know"). | Decided |
| Public reads (section 4, "Security") | Open to any site, without a cookie. | Decided |
| Preview builds (section 4, "Security") | No login. They read public data only. | Decided |
| Domains (section 2, "Backend domain"; section 4, "Backend") | The domain `soaptank.net` is not owned. The game is released on `soaptank.wijma.cloud`, where it is hosted now. The API host is `api-soaptank.wijma.cloud` (confirmed). This replaces `soaptank-api.wijma.cloud` with `api.soaptank.net` at launch. A later move to another domain is not planned now. | Decided |
| Who may ban (workstream G, "Moderation and removal") | Moderators and the owner. | Decided |
| Secrets in k3s (section 4, "Security") | The homelab's own method. | Decided |
| Account deletion (workstream G, "Moderation and removal", G17) | Always a soft delete, "just in case they want to return". The username is released at once (the old name is kept privately so it can be given back; the "stored name is scrambled" of the decision needs a secret key, which decision 167 dropped, so as built it is kept as it was in a column no route returns: UNCONFIRMED, see the row "Ban key dropped"). A returning person gets the old username back if it is still free, otherwise picks a new one. This replaces "the personal details are erased" and the proposal to hold a freed handle back. | Decided |
| Real erasure (workstream G) | A soft-deleted account is kept. A person who asks for full erasure, through Discord, has the Discord id wiped by the owner and can then not return to that account. | Decided |
| A ban across erasure (workstream G) | A ban survives erasure: a keyed hash of the Discord id is kept for banned accounts. Changed on 2026-12-08 (decision 167, row "Ban key dropped"): no key; the plain Discord id of an account with a ban on record is kept instead. | Decided |
| IP addresses in logs (section 4, "Security") | They are not kept. | Decided |
| Privacy page (section 8, step 11) | It goes live together with login, with the real facts. The terms may still be placeholders. | Decided |
| The `<username>` in imported tank names (workstream G, "Library") | The Discord display name, used once at import and not stored. The public handle is chosen at the first publish. | Decided |
| Two-step login (workstream G, "Moderation and removal") | Moderators and the owner must have Discord two-step login on before they can use their powers. | Decided |
| Per-address request limits (workstream G, "Popularity") | The API counts addresses in memory only. They are never written to logs or the database, and are lost on a restart. IP addresses are still not kept (the row above stands). This is a stated exception to "The program keeps nothing in memory between requests" (section 4, "Backend"). | Decided |
| A returning account (workstream G, "Moderation and removal", G17) | Gets everything back: the username if it is still free (otherwise a new one), the private library, and the name back on the tanks it published. | Decided |
| Full erasure (workstream G, "Moderation and removal", G17) | Removes the Discord id and the private library, except that an account with a ban on record keeps its plain Discord id for the ban (decision 167, row "Ban key dropped"). Published tanks stay under "deleted user". Reports the person filed stay, without a name. | Decided |
| Two-step login check (workstream G, "Moderation and removal") | Moderators and the owner must log in again at least every 7 days to keep their powers. As a player their session lasts as usual. | Decided |
| What a banned player may do (workstream G, "Bans and appeals") | Only: browse, subscribe, play, own a library, log out, delete their own account. So not: pick a handle, publish, rename or hide a tank, report. This settles the design document's plan reading about a banned player's handle, rename and hide rights: they have none. | Decided |
| Use counts of a banned player (workstream G, "Popularity") | "Ideally not" counted. The lead's reading: use counts are sent without a login, so only a banned player who is logged in can be recognised and left out; a logged-out one cannot be told apart from anyone else. | Decided; the lead's reading is UNCONFIRMED |
| Reports of a returning account (workstream G, "Moderation and removal", G17) | The name comes back on the reports that person filed, as on their published tanks. | Decided |
| Numbers of the two per-address limits (workstream G, "Popularity") | The builder picks starting values and lists them as UNCONFIRMED, as for the other limit numbers. | Decided |
| Approval of the security design (section 8, step 9) | `docs/backend-security.md` (pull request #215) is approved by the maintainer on 2026-12-07, with the answers above written in. Login and roles may be built. | Decided |

Readings that go beyond the maintainer's words, not confirmed:

- **UNCONFIRMED: no hard upper limit on a session.** The lead's reading of "maybe with no limit, I don't know" is that a session that is used keeps being extended with no maximum age. The maintainer has not confirmed it.
- **UNCONFIRMED: "username" in the deletion row.** Read as the publisher handle, the only name the server keeps.
- **UNCONFIRMED: the lead's reading of the banned player's use counts**, as in its row.

Left open by these decisions: nothing. The four questions that the first answers raised (what a returning account gets back, what erasure removes, the per-address limits, the two-step re-check) are answered in the four rows after them, and the last two gaps in the rows on reports of a returning account and the limit numbers. The design document (`docs/backend-security.md`) lists the readings that are still unconfirmed, such as how the old username is stored (a build choice).

### Decided on 2026-12-07, for step 9 (workshop)

The maintainer judged the mockups of the workshop pages in three rounds and answered the questions about them. The last six rows were added on 2026-12-08. Where a later row differs from an earlier one, the later row wins; the Topic column names the line each one settles. Where these rows differ from the text of workstream G, or from the table "Workshop" below, these hold.

| Topic | Decision | State |
| --- | --- | --- |
| Browse layout (workstream G, "Browse") | Variant A: a card grid with a filter band on top. | Decided |
| Tank page layout (workstream G, "Tank page") | Variant B: editor-style docks, with the actions shown with hints. | Decided |
| Publisher page layout (workstream G, "Publisher page") | Variant A: a card grid. | Decided |
| Weekly packs page (workstream G, "Packs") | Variant A (a poster of six tier columns), changed: this week's pack sits directly below the header. There is no "earlier weeks" block at the bottom; instead a ribbon to go back to previous weeks, and a button to jump straight back to this week. | Decided |
| Publish in the editor (workstream E, "Publish"; workstream G, "Publishing and versions") | Variant B: three steps. | Decided |
| Moderation queue layout (workstream G, "Moderation and removal") | A combination: the inbox on the left ("it gives you a clear thing to execute on"); on the right the report's detail with a preview of the tank that can be opened, and the log. Three columns, but the second and third must read as one area: the left is the inbox, the right is everything about the tank. Also wanted: a view of one user, with their past removed tanks and their past reports, to spot someone who reports in bulk for no reason. | Decided |
| Browse: tier on opening (workstream G, "Browse") | The tier looked at last, remembered on the device. The opening tier is replaced by the "All" choice (see "Tiers: an All choice" below). | Partly replaced |
| Browse: search (workstream G, "Browse") | One search box over tank names and publisher handles. | Decided |
| Browse: type filter (workstream G, "Browse") | Three choices: Player, Enemy, and its own "Both" for tanks marked for both. | Decided |
| Browse: loading more (workstream G, "Browse") | Endless scroll. | Decided |
| Tank page: subscribe button (workstream G, "Tank page") | It becomes "Subscribed". Pressing it again unsubscribes, after a short confirm. Unsubscribing is also possible from the library. | Decided |
| What a subscription is (workstream G, "Library"; section 2, "Workshop", Library) | This replaces "follows the latest version". A subscription adds a read-only tank to the library. It does not update by itself. The maintainer's reason: if the owner makes a new version "very offensive, I don't want it to appear in everyone's library by default". A new version shows as available; the player compares it with the one they have and decides. | Decided |
| Version picker (workstream G, "Library") | In the library a subscribed tank has a button to pick a version: back to an older one or on to a newer one. When a new version was released that the player has not seen yet, the same button reads "Upgrade"; it opens the same pop-up, which then points out the new version, to pick or not. "The difference between the version picker and the upgrade is very minor, basically just a label." The game must keep track of whether the player has seen the newest version. The pop-up shows the tank, its specs and the versions on the side, and needs a mockup. The pop-up's layout is then set by the two version picker rows below. | Decided |
| Tank page: report (workstream G, "Moderation and removal") | A reason from a short list plus an optional note. Replaced by the four reasons below. | Replaced |
| Tank page: stats (workstream G, "Tank page") | It shows the part count and the point costs (GP and BP) next to the other stats. | Decided |
| The old Tank viewer screen (workstream E; workstream D, "Shared renderer") | It may be removed, on the condition that a tank can be drawn from the data sent to the client. That holds: the shared in-page card renderer draws a tank from its code, and the stats come from the same code. (Done in row E22a of section 6.) | Decided |
| Tiers: an "All" choice (workstream G, "Browse" and "Publisher page") | Browse and the publisher page both get an "All" button among the tiers. Browse opens on All, showing the newest tanks of all tiers; the publisher page shows all of a publisher's tanks. This replaces "the tier filter is required", and the opening tier of "Browse: tier on opening". | Decided; the lead's reading is UNCONFIRMED |
| Publisher totals (workstream G, "Publisher page") | The number of tanks and the total uses. No 30-day figure. | Decided |
| Renaming a published tank (workstream G, "Publishing and versions") | Never. A published name is permanent. | Decided |
| A tank hidden by its publisher (workstream G, "Publisher page"; section 2, "Workshop", Unpublishing) | It is reachable only by its link: it is left out of the publisher's page and also out of Browse and search. Subscribers keep it. This goes further than "hide from their own page". | Decided |
| Pack week in the address (section 4) | The date of the pack: `/workshop/packs/2026-12-11`. | Decided |
| Tanks per tier in a pack (workstream G, "Packs") | A server setting that only the owner can change. It starts at 10. | Decided |
| What installing a pack is (workstream G, "Packs") | It subscribes the player to the pack's tanks as a group. | Decided |
| A new week (workstream G, "Packs") | A notice says a new week is out, and the player switches when they want. On switching, a dialog lists last week's tanks with a tick per tank, "keep", nothing ticked by default. Ticked tanks stay as the player's own subscriptions, the rest leave with the old pack, and the new week's tanks are installed. The auto-update option is dropped. | Decided |
| Share on the pack page (workstream G, "Packs") | Yes. | Decided |
| Weekly packs page, round 2 (workstream G, "Packs") | Approved as drawn (the packs mockup of round 2). | Decided |
| Moderation page, round 2 (workstream G, "Moderation and removal") | "Almost perfect" (the moderation mockup of round 2). Changes: make it clearly visible that the user can be clicked, and show as chips (tags) on the user how many of their tanks were removed in the past, and whether they were banned before and how long ago. | Decided |
| Version picker, first form (workstream G, "Library") | Neither A nor B. Wanted: a horizontal, scrollable list of versions, newest on the left, oldest on the right. Each version is a column: the tank's picture at the top with the version shown in the picture, the specs below. Primary, secondary and passive come first ("the most important spec"), then tier, health, speed, turn rate and the like, so that all versions can be compared in one view. A click on a picture picks that version. | Decided |
| Library cards (workstream G, "Library") | The library ("My tanks") keeps the gallery style but shows too little. Its cards show the same information as the Browse cards; there is no second card. | Decided |
| Publish: role boxes (workstream G, "Role rule"; "Publishing and versions") | Both "Player" and "Enemy" start ticked, and at least one must stay ticked. | Decided |
| Publisher handle (workstream G, "Publisher page") | Up to 32 characters, spaces allowed, unique, and it may be changed freely. | Decided |
| Publisher page address (section 4; row "Address spellings" of 2026-12-06) | The publisher page is addressed by the publisher's ID. The name may sit in a query parameter, which the server ignores. This replaces the `/workshop/user/<handle>` part of the address spellings. | Decided |
| Publish: lengths (workstream G, "Publishing and versions") | A tank name up to 24 characters, a change note up to 140. | Decided |
| Publish: the "I understand" tick (workstream G, "Publishing and versions") | None. A published tank can be hidden, so publishing is not permanent. | Decided |
| Publish: daily cap (workstream G, "Publishing and versions") | 10 publishes a day per account, a server setting. | Decided |
| After publish (workstream G, "Publishing and versions") | The player lands on the tank's workshop page. | Decided |
| Version picker, round 3 (workstream G, "Library") | Approved as drawn (the version picker mockup of round 3). A click on a version's picture switches at once. | Decided |
| "New version" seen (workstream G, "Library") | It counts as seen when the player opened the picker. | Decided |
| Change note (workstream G, "Library") | It is shown under the picture in the version picker. | Decided |
| Library, round 3 (workstream G, "Library") | "Almost perfect" (the library mockup of round 3). Change: the tier row gets an "All" button before 1. | Decided |
| Moderation, round 3 (workstream G, "Moderation and removal") | Approved as drawn (the moderation mockup of round 3). | Decided |
| Report reasons (workstream G, "Moderation and removal") | Four reasons only: Offensive name or note, Offensive drawing, Broken or unfair tank, Spam or copy. No "Other", and no free text anywhere in a report. This replaces "a reason plus an optional note". | Decided |
| Remove or ban (workstream G, "Moderation and removal") | A written reason by the moderator is required. | Decided |
| Moderation: "Open" (workstream G, "Moderation and removal") | It opens the tank's workshop page, in a new tab. | Decided |
| Moderation: the log column (workstream G, "Moderation and removal") | It shows everything, newest first. | Decided |
| Bulk reporter (workstream G, "Moderation and removal") | A moderator can dismiss all of that user's open reports and take away their ability to report (a "report block") without a full ban. A ban stays possible if they get around the block. Confirmed on 2026-12-08, see "Bulk reporter, confirmed" below. | Decided |
| Name filter (workstream G, "Moderation and removal") | A tank name or handle that hits the filter is refused on the spot. Nothing is queued for moderators. | Decided |
| Bulk reporter, confirmed (workstream G, "Moderation and removal") | Confirmed on 2026-12-08: the row "Bulk reporter" above stands (dismiss all, a report block, a ban stays possible). It is no longer unconfirmed. | Decided |
| Packs ribbon (workstream G, "Packs") | The ribbon of the weekly packs page shows all earlier weeks, scrollable. Decided on 2026-12-08. | Decided |
| Library order (workstream G, "Library") | The library lists the last changed or added tank first, own and subscribed tanks mixed. Decided on 2026-12-08. | Decided |
| Ban history (workstream G, "Moderation and removal", "Bans and appeals") | Bans live in their own table: one row per ban, with when it was given and whether it is active. An account may have several bans over time. An active ban blocks what "What a banned player may do" excludes (picking a handle, publishing, renaming or hiding a tank, reporting); with no active ban the account may do them again. Unbanning ends the ban but keeps the row as history. Decided on 2026-12-08. | Decided |
| Removing a ban (workstream G, "Moderation and removal") | A ban that was unjustified can be "removed": it disappears from the profile and from every moderation view (the "banned before" chip does not count it). Decided on 2026-12-08. The row stays in the database, and the log keeps showing the "banned" and "ban removed" lines to moderators; the removed ban is hidden on the profile and in the chips only (settled on 2026-12-08, row "Removed ban in the log"). | Decided |
| Ban hash key change (workstream G, "Moderation and removal", "A ban across erasure") | Asked twice on 2026-12-08 and not answered; then closed by decision 167 (row "Ban key dropped"): there is no secret ban key, so there is no key to change. | Decided |

Readings that go beyond the maintainer's words, not confirmed:

- **UNCONFIRMED: Browse after the first visit.** The lead's reading of "Tiers: an All choice" is that Browse still remembers the tier looked at last (the replaced row "Browse: tier on opening"), with All as the start.
- **Where a removed ban stays (settled on 2026-12-08, row "Removed ban in the log").** The row stays in the database, and the log shows the "banned" line and the "ban removed" line to moderators; the removed ban is hidden on the profile and in the chips only.

Nothing is left open by these decisions: the key of the ban hash was dropped (row "Ban key dropped").

### Decided on 2026-12-08, for step 9 (common elements)

The maintainer decided on 2026-12-08 that the app gets one set of common UI elements. Where a later row differs from an earlier one, the later row wins; the Topic column names the line each one settles.

| Topic | Decision | State |
| --- | --- | --- |
| Common elements (section 8, step 13) | The app gets one set of common UI elements so the same thing is not built many times. The 17 of the common-elements inventory are the right elements (Button, Orb, Chip group, Tag, User pill, Screen header, Tier picker, Tank card, Tank row, Choice row, Panel, Dialog, Text field, Slider row, Menu, Notice, Stats). The workshop is built from them. | Decided |
| No information lost (common elements) | A common element may not show less than today's element. Example: the tank row keeps a rich variant (with the stats, as on the upgrade screen) next to the simple one. | Decided |
| One look (common elements) | Everything in the lighter bubbly style; no dark elements mixed in. Some variation between elements is fine, but core elements (buttons, input fields) are the same everywhere. | Decided |
| Button (common elements) | Glass pill only. The slate capitals button goes. | Decided |
| Built screens (section 8, step 13) | Moving the already built screens (editor, upgrade screen, enemy sources, library, menus) to the common elements is a new, later step of the plan, not step 9. That step also covers the screens drawn after the original artwork (settings, pause, win, tank info, HUD): same elements everywhere. Step 9 builds the common elements and the workshop on them. The last sentence is replaced by the next row. | Decided |
| Common elements: when (section 8, step 13) | Later the same day: the whole common-elements work (designing the set, building it, moving every screen to it) is one new task, done all the way at the end of the plan, to give it more time. It does not block step 9. Replaces the last sentence of the row "Built screens". In step 9 the workshop is built now from the approved mockups; it reuses elements that exist and does not wait for the common set. The rows "Common elements", "No information lost", "One look" and "Button" are input for that later task. | Decided |

### Decided on 2026-12-08, for step 9 (workshop entry, editor follow-ups, going live)

Decisions 150 to 171 of the step 9 list. Where a later row differs from an earlier one, the later row wins; the Topic column names the line each one settles.

| Topic | Decision | State |
| --- | --- | --- |
| Workshop entry (workstream G) | A "Workshop" button in the main menu, and a "Browse workshop" button in the library. | Decided |
| Subscribed tanks as enemies (workstream H, enemy sources) | Only when switched on: the Enemy sources screen gets a "Subscribed tanks" source, off until ticked, like the other sources. | Decided |
| Erasure lookup (workstream G, "Moderation and removal") | The owner (only) can search an account by Discord id. | Decided |
| Removed ban in the log (workstream G, "Moderation and removal") | The log keeps showing the "banned" line and the "ban removed" line to moderators (as built). The removed ban is hidden on the profile and in the chips only. This settles the reading of the row "Removing a ban". | Decided |
| Unaffordable part (workstream E) | It cannot be picked; it is shown greyed (as built). | Decided |
| Cancelled drag (workstream E) | The part jumps back to where it was. | Decided |
| Editor animation (workstream E) | The tank stands still in the editor by default. A toggle in the top right menu switches the animation on and off. | Decided |
| New tank's author (workstream E) | The name of the profile slot the player is on. | Decided |
| Part details (workstream E) | Damage, description and what the part adds to complexity are shown in the right dock (no pop-up). The old weapon-info pop-up and per-category weapon lists stay gone. | Decided |
| Phone hold hint (workstream E) | None. | Decided |
| Both-role subscribed tank (workstream H) | A subscribed tank marked Player and Enemy is offered as an upgrade choice and joins the enemies when the "Subscribed tanks" source is on. | Decided |
| Both-role library tank (decision 183, maintainer, 2026-12-09; workstream G, "Role rule"; workstream H) | A tank of the player's own library with both role boxes ticked, which is the default for every new tank (decision 169), is an upgrade choice and also fights as an enemy, the same as a subscribed tank for both roles (row above): in the run's enemy pool and the Enemy sources count while the "Your library" source is on, and in the arena's opponent list. The maintainer: "It could happen that you upgrade to a tank that you are able to fight as well. That's fine." So a tank the player drives may also appear as an enemy. This replaces the earlier reading that such a tank was an upgrade choice only. | Decided |
| Restart after an app update (workstream C, "After a game update") | The restarted run keeps all chosen enemy sources, the "Subscribed tanks" source too. | Decided |
| Appeal link (workstream G, "Bans and appeals") | The Discord server for appeals is at `https://discord.gg/TVqJdFJNE9` (given by the maintainer on 2026-12-08). It is public and may sit in the repo as a named setting. | Decided |
| Owner and test account (workstream G, "Moderation and removal") | The maintainer handed over the owner's Discord id and the id of a second account for testing as a normal player. Both go into the server's environment or test notes only, never into the repo. | Decided |
| Discord application (workstream G, "Login") | The maintainer handed over the application's client id and client secret through the private secret card on 2026-12-08. They are used only inside a command that passes them to a local test server, and never go into the repo, a log or a report. | Decided |
| Going live (section 8, step 9) | Not part of this thread's work (maintainer, 2026-12-08): DNS, tunnel, Cloudflare rules and token, homelab secrets, volume and backup folder are done by the maintainer's homelab agent. This step builds the product: the container, the commands and `docs/deployment.md` that the homelab agent follows. Both accounts of the row "Owner and test account" have two-step login on; they are for manual testing later, not now. | Decided |
| Pack tank the player changed (workstream G, "Packs") | Picking a version of a pack tank yourself makes it a normal subscription: leaving or switching the pack no longer removes it. | Decided |
| Ban key dropped (workstream G, "Moderation and removal", "A ban across erasure") | No secret ban key. For an account with a ban on record, erasure removes everything except the plain Discord id, which is kept so the ban still holds when the person logs in again; the privacy page says so. Everyone else's Discord id is removed by erasure as before. This changes the rows "A ban across erasure" and "Full erasure" for banned accounts and closes the row "Ban hash key change". **UNCONFIRMED** (the lead's reading): "a ban on record" means an active ban; an ended or removed ban does not keep the id. | Decided |
| Library sync (workstream G, "Library", "Account") | When logged in, the device library and the account library sync by themselves: every save goes to the account too, a new device gets the account's tanks at login, and offline changes are sent when the device is back online. | Decided |
| Roles of a brand-new tank (workstream E, "Top left"; workstream G, "Role rule") | A brand-new tank has both role boxes ticked in the Save step. Existing tanks keep the role they have. The same decision is recorded in "Decided on 2026-12-07, for step 9 (editor spec questions)", row "Role checkboxes of a brand-new tank". | Decided |
| One profile per browser (section 2, "Decided on 2026-12-03, for step 6", profiles) | For now a browser has one profile and the profile selector leaves the menu. The active slot stays as the one profile and the other slots are deleted from the device. This settles the sync question: the one profile is the one that syncs. It changes the rule of favorites per profile slot only in that there is one slot. The full rule is the row "One profile per browser (decision 170)" under step 6. | Decided |
| Profile name (section 2, "Decided on 2026-12-03, for step 6", profiles) | The name is set in the account window (the account screen or pop-up), not in a profile selector. The full rule is the row "Profile name (decision 171)" under step 6. | Decided |
| Enter tank code pill (decision 172, 2026-12-09; workstream G, "Workshop entry") | The workshop page header has an "Enter tank code" pill (glass pill look, next to the login pill). It opens the existing Enter tank code window and does not change it. The main menu has no such button. On a phone the pill shows its glyph alone. | Decided |
| Weekly pack enemy source (decision 173, 2026-12-09; workstream H, "Enemy sources") | The Enemy sources screen has its own "Weekly pack" tile, switched on and off apart from "Subscribed tanks", off until ticked like the other workshop source. Tanks that still carry the pack mark fight through it; a tank that became a normal subscription (the keep tick, or a picked version) counts under "Subscribed tanks". It replaces the "Coming with the workshop" placeholder. The tile shows the pack's date and tank count, is disabled with a hint when no pack is subscribed, and the choice survives a restart after an app update (decision 161). Use counting keeps telling a chosen tank from a pack tank. | Decided |
| One-time carry-over of "Weekly pack" (decision 176, 2026-12-09; workstream H, "Enemy sources") | Once, on the first start after the update, a profile or a saved run that had "Subscribed tanks" ticked also gets "Weekly pack" ticked, so the fights of existing players do not change. It happens one time only: profile format 10 → 11 is the step that does it, so a player who afterwards unticks "Weekly pack" keeps it unticked, and a new profile never gets it. Data that did not have "Subscribed tanks" ticked stays as it is. A saved run in progress keeps its pack enemies (a continue restores its tanks); the run save itself is not changed, so a restart from an older-format save keeps its own sources and the carry-over cannot repeat (maintainer-facing note: the profile is the one place it happens). The two tiles are switched apart as decision 173 says. | Decided |
| "Open in editor" on the workshop tank page (decision 179, 2026-12-09; workstreams D and G) | Workstream D's "Links and codes" lists "open in editor" among what a tank link offers, and the workstream G tank page list lacked it. The tank page gets an "Open in editor" action for the version shown: an unsaved draft held on the device, as a tank entered from a code (plan, "Enter tank code", "Kept across a reload"), joining the library only when saved. It uses the code windows' own "Open in editor" path (`edit`). The saved tank is the player's own: no subscription; name and author as "Copy to library" gives (the workshop's name, the publisher's handle). Needs no login, like "Try it". Back (the editor's and the browser's) returns to the tank page. | Decided |
| Version in the editor's top left (decision 182, maintainer, 2026-12-09; workstream E, "Top left") | The top left shows the tank's name and its current version, worded as the tank page words a version: `v3`. A tank with no published version shows "Not published". When the tank changed since its last publish, a change of only the roles (decision 177) included, it shows the last published version with a small "changed" mark: "v3, changed" (maintainer's answer to the question raised with close-out audit 4). The test for "changed" is Share's own (`changedSincePublished`, one function used by both, so the label and Share never disagree): the mark appears as soon as the edit is made, and goes when the work is back to the published build and roles (an undo, a box ticked back) or after publishing again. A link made before identities were kept counts as unchanged, as for Share. The label follows the profile link, so opening the tank again after a publish shows the new version without a reload. | Decided |
| Link that names a tank in the wrong role (decision 188, maintainer, 2026-12-09; workstream D, "Which tank"; section 4) | A link that names a tank in the wrong role is refused with a short message, and the arena opens without that tank, like the message for a removed tank. A tank for the enemy role alone as `tank=` ("This tank is an enemy tank and cannot be driven. The arena opens with the tank you used last.") and a tank for the player alone as `enemy=` ("This tank is a player tank and cannot be fought. The arena opens without it.") are refused; a tank marked for both is taken in either place. The two wordings are the lead's, not the maintainer's. | Decided; the wordings are UNCONFIRMED |

**How the items were read (step 9).** These readings were made while doing the work, by the lanes that built it. The maintainer has not confirmed them. The starting values the work chose (rows "Limit numbers" and "Numbers of the two per-address limits") are listed here too, to be tuned.

- **UNCONFIRMED: codes and hit size.** Original Bubble Tanks codes equal today's version-1 format (no real code exists in the repository). A hit size is stored as whole millionths of the art radius, absent meaning 100 %; an out-of-range value is refused with a message, never clamped, and the editor folds typed values into 100 to 500 %. `canonicalBuild` reads the hit size, never a stored radius; editor selection samples at radius times scale; the profile's radius limit is 200 times the hit size. The editor's ring check counts bodies only. The canonical build holds rotation in hundredths of a degree and scale in ten-thousandths; no mark combination is refused, broken twin links are. The code text starts `ST2.`, uses variable-length packing and has a length cap (8,542, and 10,675 with hit sizes); a build's identity is 128 bits, and a card's key keeps the framing scale outside the identity. A tank made from a new code has the roster identity of its id plus its code. Scale stays stored in the code, and the order of the parts in the code is the order of the placed-parts list.
- **UNCONFIRMED: editor.** The phone layout applies only upright and at 899 px or narrower, and tapping the open tab folds its sheet. Each Save adds a new library tank and shows "Saved" until the next change; a failed device write still shows "Saved". With several parts selected, typed X and Y move the selection by its centre, where the decision says X and Y show only when equal. Body size sees a part at 12.36 as 12.35. A part's description is the data's summary plus its story, damage keeps the data's own label, complexity reads "Adds n BP", and on a phone the details lead the sheet. The icon margin is 1 px. X and Y round half away from zero, also for mirror partners and the selection's centre. Role boxes start from the tank's role, Publish starts from the boxes, a role change is not an undo step, a bubble-only new tank needs a weapon or the player box unticked, and a player-only empty new tank resumes as both. A workshop tank that is not the player's own opens in the editor as an unsaved copy, not view-only.
- **UNCONFIRMED: arena, enemy sources and upgrade screen.** "Fight it" on a tank marked for both lets the arena decide by role. (A player's own library tank marked for both is an upgrade choice and also an enemy: decided on 2026-12-09, row "Both-role library tank", no longer a reading.) An old save with a `sources` list but an unknown mix gives no restart choice.
- **UNCONFIRMED: workshop pages and client.** Search debounce 400 ms; report, login and client call limits of 8 s and an answer limit of 4 MiB; the place and the stand-in glyph of the menu's Workshop button (lower right of Play); the login pill at the end of every workshop header, wrapped on a phone held upright, and "no handle yet opens the dialog"; the publisher page opens on All and its Change handle pill sits beside Share; hidden own tanks are fetched one by one and shown first; a tank's drawing is capped at `previewScale` 1.5; Share gives a link, not a code; "Play now" keeps the subscription and uses the enemy sources used last. The words of the login-needed, removed-tank and version picker messages. Library cards show a dash where the game holds no figure, a tap on a card's picture plays it, Try and Copy stay links on a subscribed card, and the tier row is not kept when the screen closes. The version picker has no "Use" button, and a pack tank leaves its pack only by picking another version (the held version cannot be picked, and a repeat Subscribe does not take the mark off). `/exists` takes at most 100 ids; the profile keeps at most 200 published links and a limited number of own tanks and names; editing a library tank saves under a new library id, so published links must be re-pointed by `recordPublished`. Use reports have a batch delay, send timeout and retry delays chosen by the work, and a tank taken from the Edit menu counts. The packs page's ribbon shows all earlier weeks with "+ n more" expanding in place, with the tab labels "Browse" and "Weekly pack", 7 rows per column, no per-row uses, a light style instead of the mockup's dark boxes, a "Leave pack" button, no confirm on the first subscribe, a kept tank that is also in the new pack stays at the version held, the notice and the New tag only for a player with a pack installed, and an "Add the n missing" button. Browse after the first visit remembers the last tier, with All as the start. A hidden tank stays in packs (decision 110 does not say).
- **UNCONFIRMED: account, login and sync.** The account library holds at most 200 tanks; `createdAt` of an account tank means added or last changed; a new-account window of 10 minutes and a started-login window of 15 minutes; the hint key `soaptank.account.v1`; the fallback username "My"; one tank per request. Sync: the newest wins when it is newer by more than 2 minutes, else both are kept; a delete against a change keeps the tank; an empty account list with links deletes nothing; an interval of 60 s and a delay of 1.5 s. "Your name" holds 1 to 40 characters, and in a build with no login address the menu pill shows "Account". With one profile, a broken slot leaves everything on the device and Play makes no new profile, and with several profiles and no selection nothing is deleted. The appeal link counts only on `discord.gg` over https, with no port or credentials.
- **UNCONFIRMED: moderation page.** The page is standalone, not inside the frame area; a logged-out visitor sees a Discord login button; powers are rechecked after 500 ms; tab names "Reports" and "Owner"; the mockup's "Handled" tab and inbox thumbnails are left out; dismiss and dismiss all have no confirm; chip wording ("Banned 8 months ago", "Banned before ...", "Banned now", "Never banned"); the owner tab's layout; moderators are appointed only from an account's page; erasing asks to type the handle.
- **UNCONFIRMED: server values.** Ids are 22 URL-safe characters; times are in milliseconds and days are `YYYY-MM-DD`; report outcomes are `confirmed` and `dismissed`; there are eight moderation actions; use kinds are `chosen` and `pack`, with a fixed rule for a run that reports both. The tank request limit is the longest code plus 4 KiB; defaults are port 8080 and a data file path. A tank marked for neither role is refused, and the server applies the editor rules at level 6 with tier cap 6, so Publish is stricter than Share. The API paths and sorts (`newest`, `updated`, `most-used`, `most-used-recent`), a page size of 20 with a last page of 1000, `s-maxage` 60, "recent" being 30 days including today, `fromLevel` only for player-usable tanks, a removed tank answering 404 and an unknown query part 400. "A day" is the UTC day; `publishes-per-day` ranges from 1 to 1000 and `tanks-per-tier` from 1 to 50; the handle character set, reserved handles and script rule; change notes are not name-filtered; the handle fold for non-ASCII letters; publisher totals count only listed tanks and a deleted account has no page. Use counting: a 7-day late window, a 5-minute future skew, 60 reports an hour per device, 300 an hour per address (memory only), run and device ids of 16 to 64 characters, and caps of 20 runs, 100 uses a run and 200 uses a report; counts are dated by the report day. The roll-up folds days older than 30 into `0000-00-00`; the pack job makes no pack for a week with no tank, a hidden tank stays eligible, and it looks at the 7 days before the Friday. Login start 20 an hour per address, 100,000 counters, IPv6 by /64, the flag `SOAPTANK_BEHIND_CLOUDFLARE`, a stored `owner` role ignored, a banned moderator being a banned player, the owner's own ban mark ignored, nobody acting on themselves. Reports: 20 per account per rolling 24 hours, an inbox cap of 100, a written reason of 1 to 500 characters, own-tank reports refused, a removal needing an open report, one open report per account per tank, a moderator not handling the tank of the owner, of another moderator or of themselves, a log page of 50 (maximum 100). The undo period covers removals, confirm and dismiss, ban and unban, each put back only if its effect still stands. Ban removal is the owner's, with an optional reason; "dismiss all" leaves reports on tanks the moderator may not handle; erasure names the account by internal id and refuses the owner's own account; deleting an account and the owner's lookup by Discord id are not logged. The cache purge has a 5 s timeout and a failure never undoes the action; lists, search and the publisher page's name query are not purged and rely on the 60 s cache. The server's environment names, the image name `ghcr.io/ianwijma/soaptank-server`, the backup keep count (14) and the job times were chosen by the work.
- **UNCONFIRMED: bans and deletion.** "A ban on record" (decision 167) means an active ban. The old username of a deleted account is kept as it was in a column no route returns, because decision 73's "scrambled" needs the secret key that decision 167 dropped. A session that is used keeps being extended with no hard upper limit (decision 67). The role boxes at Publish (decision 120) and in the Save step (decision 40) are the same boxes. The publisher page keeps the `/user/` segment of the address.

### Workshop

| Topic                  | Decision                                                                                                                                                                                                                                                                | State   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Location               | Subpages of the same site, not a separate domain.                                                                                                                                                                                                                       | Decided |
| Login                  | Discord.                                                                                                                                                                                                                                                                | Decided |
| Tank images            | None stored. The server holds tank data only, and every tank is drawn in the browser.                                                                                                                                                                                   | Decided |
| Link preview images    | A server address that returns a picture of a tank, drawn on request. Left for later, not part of the launch.                                                                                                                                                            | Decided |
| Tier filter            | Tier buttons with an "All" choice; Browse opens on All. Changed on 2026-12-07 (it was "Required"), see "Decided on 2026-12-07, for step 9 (workshop)".                                                                                                                 | Decided |
| Publisher pages        | Public page per publisher listing their tanks.                                                                                                                                                                                                                          | Decided |
| Popularity             | Measured by use, not by star ratings. Each tank shows an overall figure and a recent figure.                                                                                                                                                                            | Decided |
| Sorts                  | Newest, latest updated, most used overall and most used recently.                                                                                                                                                                                                       | Decided |
| Use count              | A workshop tank counts one use each time it is part of someone's run, as an enemy source or as a tank the player takes. Once per tank per run, the author's own runs included. Resuming a saved run does not count again. Arena sessions and library adds do not count. | Decided |
| Guest and account      | Without login the library lives on the device and is lost if the browser's storage is cleared. With login it is tied to the account.                                                                                                                                    | Decided |
| Publishing             | A tank is private until its maker publishes it.                                                                                                                                                                                                                         | Decided |
| Versions               | A published tank is one entry with versions. Each version never changes. The latest is shown by default. A new version does not reset the tank's use figures.                                                                                                           | Decided |
| Unpublishing           | Not possible. A published tank stays published. Its author can hide it: it is then reachable only by its link, and subscribers keep it. Changed on 2026-12-07 (it stayed findable elsewhere), see "Decided on 2026-12-07, for step 9 (workshop)".                       | Decided |
| Removal                | Only by a moderator, after confirming a report. Nothing is ever erased: a removed tank is hidden from everyone and the owner can restore it. A removed tank also leaves every pack.                                                                                     | Decided |
| Moderators             | One owner account, the maintainer's, appoints and removes moderators and can undo anything a moderator did.                                                                                                                                                             | Decided |
| Account deletion       | Supported, always as a soft delete: the account is kept, its username is released at once, and its tanks stay, shown under "deleted user". Real erasure only on request. Changed on 2026-12-07, see "Decided on 2026-12-07, for step 9 (security)". | Decided |
| Library                | Two kinds of entry. A subscribed workshop tank is read-only and does not update by itself: a new version shows as available and the player decides (changed on 2026-12-07, see "Decided on 2026-12-07, for step 9 (workshop)"). A copy is the player's own tank, editable, with no link back to the tank it was copied from.                                                                            | Decided |
| Copies                 | Copying someone's tank, changing it and publishing it as your own is allowed. Exact copies are not refused.                                                                                                                                                             | Decided |
| Tanks during a run     | A run keeps the versions it started with. Nothing changes mid-run.                                                                                                                                                                                                      | Decided |
| Tank code              | Deterministic: the same build always produces the same code. Two kinds: a full code holding the whole tank, and a workshop reference pointing to a published tank. A full code is text to copy and paste, never part of a link.                                         | Decided |
| Weekly pack            | The most used tanks of the past week, top 10 per tier (a server setting only the owner can change), installable in one click, which subscribes the player to the pack's tanks as a group. Other "top X" packs later. It ranks only tanks marked usable as an enemy (the role rule, workstream G).                                                                                           | Decided |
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
| Website               | `soaptank.wijma.cloud` (`soaptank.net` is not owned)                                               |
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
| `/workshop/tank/<id>`       | One tank, latest version                            |
| `/workshop/tank/<id>/version/<n>` | One version of a tank                               |
| `/workshop/user/<id>`       | One publisher, by the publisher's ID                |
| `/workshop/packs`        | The weekly packs, this week's first                 |
| `/workshop/packs/<date>` | One pack, by its date, for example `2026-12-11`     |
| `/moderation`            | The report queue, for moderators and the owner      |
| `/terms`, `/privacy`     | What a publisher agrees to, and what data is stored |

The spellings are decided (2026-12-06, section 2): full words everywhere, no short forms. On 2026-12-07 the publisher page became addressed by the publisher's ID (the name may sit in a query parameter, which the server ignores) and a pack by its date.

**No address on purpose.** Settings are a panel over the game. A run in progress has no address either: saves live on the device, so a link to one would mean nothing to anyone else.

**Which tank (editor and arena).** The editor and the arena take the tank from the address. A reload then returns to the same tank, and "can you try this tank?" can be sent as a link.

| In the address     | Meaning                                                                            | Who can open it            |
| ------------------ | ---------------------------------------------------------------------------------- | -------------------------- |
| Nothing            | Editor: a new tank. Arena: the tank used last, or the basic tank if there is none. | Anyone                     |
| `?tank=local:<id>` | A tank kept in the player's library: unpublished, or a copy                        | Only the player who has it |
| `?tank=<id>`       | A published tank, latest version                                                   | Anyone                     |
| `?tank=<id>&version=<n>` | One version of a published tank                                                    | Anyone                     |

What the editor does with each:

- **A tank in the library** opens for editing.
- **The player's own published tank** opens the working copy that becomes its next version. With a version number, the next version starts from that older version.
- **Someone else's published tank** opens for viewing only, with "copy to my library" to edit it. This keeps the rule that only your own tanks can be edited.

The arena drives the named tank. A second value, `enemy=<id>`, names the opponent, which is how "fight it" on a tank page works. Under the role rule (workstream G), `tank=` names a tank marked usable by the player and `enemy=` a tank marked usable as an enemy; a tank marked for both can be named by either. A link that names a tank in the wrong role (an enemy tank as `tank=`, a player tank as `enemy=`) is refused with a short message and the arena opens without that tank, like a link to a removed tank (decision 188, maintainer, 2026-12-09).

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

A second container in the homelab k3s cluster, behind Cloudflare, like the frontend (decided on 2026-12-06; the rented VPS is dropped). Its address is `api-soaptank.wijma.cloud`, and the game is at `soaptank.wijma.cloud`, where it is also released (decided on 2026-12-07; `soaptank.net` is not owned and no move to another domain is planned).

- **Stack.** Bun, the Hono web framework, the Drizzle SQL layer and SQLite.
- **Stateless program, one data file.** The program keeps nothing in memory between requests, with one exception (decided on 2026-12-07): the per-address request counters live in memory only, are never written and are lost on a restart (section 2, "Decided on 2026-12-07, for step 9 (security)"). All persistent data is in one SQLite file on a persistent disk.
- **Backups.** Nightly copies taken in a way that is safe while the database is in use, with a restore that is actually tried. They go to the homelab itself. A separate system of the maintainer's, outside this project, copies them off the machine; the project builds and plans no off-site copy (decided on 2026-12-06).
- **Scheduled jobs as plain commands.** Backups, count roll-ups and the weekly pack build. The pack build can be re-run safely and catches up after downtime.
- **Configuration by environment variables.**
- **Same repository as the game,** so the server runs the same validation and stat calculation as the browser.

**Moving later.** Database access goes through one layer, so the host can change. That is a bounded piece of work, not a switch: moving from SQLite to another database needs a data migration, and moving to Cloudflare Workers changes how scheduled jobs run. If the homelab is outgrown, Cloudflare Workers with D1 is the likely destination.

**Scaling while in the homelab.** Cloudflare's free tier in front caches public, anonymous read endpoints for a short time. Use counts are batched.

### Security

To be designed before the backend is built. The design is in [backend-security.md](backend-security.md), approved by the maintainer on 2026-12-07.

- **Login.** Discord sign-in with the standard protection against forged login responses.
- **Sessions.** A cookie the page's scripts cannot read, sent only over HTTPS, and revocable on the server. The site and the API address count as different origins, so the server lists exactly which origin may call it with a login.
- **Forged requests.** Protection so another website cannot publish or report in a logged-in player's name.
- **Permissions.** Every change is checked against the account making it. Three roles exist: player, moderator and owner.
- **Caching.** Only anonymous responses are cached. Nothing tied to a login is. Cached pages are purged when moderation removes a tank.
- **Input limits.** Size, part-count and number-range limits on every route that accepts a tank, not only on drawing routes.
- **Secrets** stay in the server's environment, never in the repository.

### Operations

- **Monitoring.** Error reporting and an uptime check for the backend, both self-hosted in the homelab (decided on 2026-12-06).
- **Cost.** No VPS: the backend is hosted in the homelab, so its hosting cost is ideally nothing (decided on 2026-12-06).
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

| Item                          | What is in place                                                                                                                                                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Separate random numbers       | The background has its own source. `World` has a second seeded generator for drawing-only rolls. A test shows the background cannot change what the rules draw.                                                                                |
| Shapes from numbers           | Nothing in the game binds a hook any more; the four tank-shape queries stay replaceable for tests only. Hits, widths, shield sizes and shot outlines come from numeric shapes in `src/game/core/art`, the same in a browser and without one.                                                                                   |
| Stepped time                  | The rocket volley counts steps (one shot every 5 steps while the world is running). The rules run at 50 steps a second; the speed options are removed from the settings.                                                                                                  |
| Commands in the record        | Gameplay choices enter through `World.command` and belong to a step. Frames behind the upgrade menu are artwork-only frames (`World.artworkFrame`). Each frame exposes its kind and its commands. At the end of phase 2, tests replayed scripted frames; phase 3 added the recorder.                                          |
| Settings out of the rules     | Screen shake is simulation state, advanced in the step whatever the setting. No rule reads the zoom or a graphics setting.                                                                                                                     |
| No memory-cleanup timing      | Playback runs from ordered lists with explicit removal. The bot's memory workaround is gone.                                                                                                                                                   |
| Hits and animation pose       | The simulation creates every pose a rule reads at a rule event and advances it once per frame. Drawing only reads them. The editor keeps its own poses, outside the game.                                                                                                                                          |
| Artwork code out of the rules | The numeric playback and geometry code lives in `src/game/core/art`, and the input listeners in `src/game/services/game-input.ts`. A test fails when simulation or core imports artwork, rendering, services or components.                    |
| Size calculation              | `bodySize` in `src/game/simulation/body-size.ts`: a fixed grid, each cell counted once, the same on every JavaScript engine. It gives all 75 built-in tanks their stored tier. Nothing uses it yet (workstream K).                             |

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

| Item                 | What is in place                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The check at the start | Without a browser the bot won from seeds 17, 1, 2, 3, 5, 7 and 11, and two runs from seed 17 ended with the same frame count, random state and stats.                                                                                                                                                                                             |
| What is recorded     | The start configuration (seed, custom tanks, starting progression, whether the secondary help was seen), and every frame's kind (step or artwork-only) and commands; a step frame also keeps its input. No setting is stored, because none changes a rule since phase 2. A recording is a text file in `recordings/`.                                                          |
| What is compared     | A fingerprint of selected rule state every 50 frames and after the last one (`tools/recorded-runs/fingerprint.ts`). A failing replay names the first differing checkpoint and the last matching one.                                                                                                              |
| Sources              | 69 runs: the bot's whole game from seeds 17, 1 and 2; one run for each tier 1 to 6; one run for each of the 55 weapon families (a family is one weapon rule; weapons only enemies carry come in on a custom enemy tank); the boss; a downgrade; the escape at level 0; a field crossing with a return; custom enemy tanks and a custom avatar.           |
| What a run must reach | Each run states what only its subject can cause (a weapon's own effect, an arrival, a level drop), and the replay checks it too: a file that replays cleanly but stops short fails.                                                                                                                                                                |
| Without a browser    | `bun run test:recorded`, also part of `bun run check`, and a CI job of its own. All 69 replay in about 2 minutes 15 seconds locally; one whole bot run takes 30 to 40 seconds, and the 66 short runs together about 25.                                                                                                                             |
| In a real browser    | The Bot playthrough job replays the stored seed-17 run in Chrome (Chromium when the runner has no Chrome) and compares all 1,376 fingerprints (`e2e/recorded-run.spec.ts`). A copy with one fingerprint changed must fail at that checkpoint. It takes about 22 seconds locally. Like the other browser jobs, it is skipped for a change to documents only. The three bot runs also replayed without a difference under Node 22, checked once by hand.                                                                                                           |
| Re-recording         | `bun run record`. A change that re-records says why in its pull request description (`docs/delivery.md`).                                                                                                                                                                                                                                                        |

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

| Item | What is in place |
| --- | --- |
| One source for the stage size | `SIMULATION_BOX` and `VISIBLE_AREA` in `src/game/core/constants.ts`, both 550×450. The CSS takes the visible area from three custom properties. `tests/stage-size.test.ts` fails on a bare 550, 450, 275 or 225 outside its list of exceptions. |
| One place that decides sharpness | `src/game/render/sharpness.ts`: the stage resolution per quality setting, the scale artwork is drawn at, and the resolution of the offscreen tank pictures. All are today's values. |
| Split the asset loader | `stand-in-art.ts` decides what is drawn, `part-art.ts`, `svg-compose.ts` and `raster.ts` draw it, `part-cache.ts` keeps it. `AssetPack` is still the one object the rest of the code holds. |
| Input as actions | `GameInput` builds the per-step input record from input devices. `KeyboardMouseDevice` is the only one. Tests written against the old code pin its frames and callbacks. |
| Handling and tier tables as data | `src/game/data/tiers.json`: one row per tier (speed, armor, ring, size limit, weapon points) and one per level (length of the growth bar). The counts come from the table (`src/game/core/tiers.ts`). |
| World state inventory | `docs/world-state.md` lists every field of `World` by kind, and the callbacks and timers attached to rule state. `tests/world-state.test.ts` fails when a field is added or removed without it. |
| Tank code behind one interface | `TankCodeFormat` and a registry in `src/game/services/tank-code.ts`. Today's format is version 1 and the only one. |
| Module boundaries enforced by a linter | `eslint.config.mjs`: a wrong import between layers fails `bun run lint`, which is part of `bun run check` and of CI. |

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

| Item | What is in place |
| --- | --- |
| Render scale | `src/game/services/render-scale.ts` publishes the scale, and `src/game/render/sharpness.ts` turns it into the canvas resolution: draw size times device pixel ratio, stepped up to 0.25, from 0.25 to the GPU's limit (at most 8192 on the longer side). The main canvas and the upgrade and portrait pictures follow it. The Quality setting is removed. |
| Sharp textures | `src/game/assets/art-buckets.ts` draws the leaf pictures at 2, 4 or 8 while the game keeps playing, within the GPU's texture limit and a memory budget. The field disc is a shader (`src/game/render/field-disc.ts`). Different from the bullet: there are no smaller copies for zoom-out; the smallest bucket is the 2× base, the textures have mipmaps, and with zoom gone nothing is drawn below resolution 0.25. |
| Filters | The main game's colour, alpha and glow filters run at the canvas resolution, and a glow keeps its size in stage pixels (`src/game/render/glow-filter.ts`). |
| Wide view | The game, background and flash canvases cover the window, with the 550×450 simulation box centred. `src/game/services/window-view.ts` is the one source of the view. On the start screen, the main menu and the settings, filling the window means that the background and effects cover it and the version label sits in its corner, while the title and buttons keep their 550×450 layout, centred at the draw size (smaller when it does not fit). |
| One coordinate module | `src/game/core/view-geometry.ts` converts between the field, the simulation box, the visible area and screen pixels. The editor and viewer keep their own conversions (workstream E). |
| Narrow screens | Different from the bullet: the view does not shrink to fit the box, so a phone sees less. The draw size (`src/game/core/draw-size.ts`, 0.5 to 3, default 2 on a desktop and 1 on a phone) replaces zoom. |
| Aim reach | Different from the bullet: there is no limit for now. The zoom setting is gone. |
| Off-screen activity | Checked: no rule treats off-screen as inactive. The only off-screen test is the radar's (`src/game/core/tactical-hud.ts`). |
| HUD anchoring | `src/game/core/hud-layout.ts` puts the minimap top-left, the weapon panel top-right, the bars bottom-left and the pause button bottom-right. On a phone at least 821 game pixels wide the bars sit top centre; otherwise they sit at the bottom, as on a desktop. A view narrower than the panel draws them shorter. The tank information shown in pause is placed in the pause panel's box instead. |
| Radar | Off screen means outside the real visible area, and the arrows' ring follows the view (`radarRing` in `view-geometry.ts`). |
| Backgrounds and effects | The particle background (`src/game/render/main-background-view.ts`), flashes, ink, the white screen clip and the dim cover the view. The particle background is one opaque canvas with min(1, draw size) canvas pixels per game pixel and at most 128 particles a layer. The menu's background effect covers the window and its version label sits in the window's corner, as the maintainer asked. |
| Pause, upgrade and win screens | Panels over the live view under a black 50% dim (`src/components/dim-layer.tsx`). Panels over a run are scaled to fit the window. The panel box (`.stage-dialog`) clips without being a scroll container. The frozen-picture and blur code is deleted. |
| Frame rate and smooth motion | At most 60 draws a second (`src/game/services/draw-limiter.ts`) and no setting, which differs from the bullet. Placement is blended between rule steps (`src/game/render/motion-history.ts`). |
| Memory and load time | Pixel copies and PNG text are made on first use, and the load reports steady progress (`src/game/assets/load-steps.ts`). The load itself did not get faster. |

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

| Pull request | Tests |
| --- | --- |
| #73 | Tests that used the Quality row now use Music. |
| #77 | `e2e/pause-bitmap.spec.ts` retired; `e2e/pause-layout.spec.ts` and `tests/pause-motion.test.ts` rewritten. |
| #79 | `tests/stage-capture.test.ts` and `tests/bitmap-blur.test.ts` retired; `tests/upgrade-motion.test.ts` rewritten, with one test about the bitmap seam retired; the win, upgrade and main-effects tests that read the frozen picture edited. |
| #83 | The three header-link tests and the fullscreen parts of two specs retired; "Home and Back before Play" rewritten; specs that used "Actual size" or sized the stage adapted. |
| #85 | `tests/hud-layout.test.ts` edited for the bottom placement of the bars. |
| #87 | The zoom tests of input, profile and settings rewritten for the draw size; the seeded input digest replaced; browser specs and fixtures that used zoom adapted. |
| #81, #88, #89 | Flaky browser tests fixed (load progress, upgrade backdrop, palette tabs). No product code changed. |
| H6: #183, #187, #191, #202, #204 | Nothing retired. Tests were added, or adapted to the new list and to profile version 8. |
| H6d: #197 | The three-card upgrade screen's specs were retired with the screen, each with its replacement. `e2e/upgrade-presentation.spec.ts` "upgrade screen preserves authored three-card geometry, summaries and live fitted artwork" (presentation): `e2e/upgrade-screen.spec.ts` (four cards, each with its three weapon lines and its tier), `e2e/tank-cards.spec.ts` (the shared card picture, inked and played on hover or tap, tested on My tanks) and `e2e/wide-panels.spec.ts` (fills the window); the authored geometry has no counterpart. `e2e/upgrade-defaults.spec.ts` "exact upgrade defaults use newest saved avatars independently of enemy sources" (engine): `e2e/upgrade-screen.spec.ts` "the Edit menu is the full list" (saved tanks listed and picked, health and growth kept, a tank saved in the run listed) and, for the rule that still drives `world.offers`, `tests/upgrade-offers.test.ts` "an upgrade offers the newest saved avatar of its class, whatever the enemy sources are" (#209). `e2e/upgrade-loading.spec.ts` "missing class-three level-one default retains loading and stable offstage previews" (engine): the new screen has no loading state, so that part went with the feature; what is still a rule is guarded, in `e2e/upgrade-screen.spec.ts`, by "an upgrade after a history above the tier limit still has four cards", "an upgrade with nothing to suggest shows the level default tank" (#208), the Tab order tests (#209) and "takes no input while it opens" (#212). `e2e/offscreen-sharpness.spec.ts` "the upgrade menu's tank pictures follow the shown size": `e2e/upgrade-screen.spec.ts` "the upgrade screen's tank pictures are sharp" (screens 1x and 3x, the stage at 2x, a change of screen) and `tests/tank-card-renderer.test.ts` (#209). Removed with them: the helper `e2e/helpers/upgrade-preview.ts` and two allow-list entries of `tests/stage-size.test.ts`. Rewritten: the upgrade menu's fit check in `e2e/wide-panels.spec.ts` (now `expectScreenFillsWindow`), the sample area of `e2e/upgrade-backdrop.spec.ts` (moved to the left edge of the view) and `e2e/edit-flow.spec.ts` (picks Assassin by name). #197 gave the reason (the screen they pinned was replaced: section 2, "Upgrade choices") but named no replacement per test and did not say that two of the specs were engine tests, which the rule above asks to be updated with the reason stated; this row does both. |
| H6 repairs: #206, #208, #209, #212 | #206 rewrote two `tests/suggested.test.ts` World tests that counted the driven tank (decision: it is left out of Suggested) and the in-run Edit test of `e2e/upgrade-screen.spec.ts`, which clicked a Browse row's Edit button that the screen no longer has. #212 retired 35 tests of the three-card code that no player can reach: `tests/upgrade-loading.test.ts` (26, engine), `tests/upgrade-loading-art.test.ts` (2), three in `tests/upgrade-screen.test.ts` (Flash geometry, preview fitting, card contours), two in `tests/upgrade-menu.test.ts` and two in `tests/tier-counts.test.ts` (the last four rewritten on the menu's input and on `World.getOffers`). Of the engine ones, the rules that are still live moved to the live code: class order and the offers per tier to `tests/upgrade-offers.test.ts` and `tests/tier-counts.test.ts`, the level-two offers of a class 2 tank (Nimble, Heavy Seeker, Punisher) to `tests/upgrade-offers.test.ts`, the creator return to the e2e "an unsaved return from the creator keeps its four cards". The bookkeeping of the loading itself (pending counters, null results, the loader animation) went with the feature and has no counterpart. The description of #212 pairs every test with its replacement. |
| E21: #231, #232 | `tests/editor-stats-bar.test.ts` "only ?layout=new on an address of the frame asks for the new editor" rewritten for the cookie that keeps the old creator (E21d). `e2e/editor-frame.spec.ts` "the switch counts only on the editor address" became "the menu opens the new editor with no switch in the address" and "the old creator's cookie keeps the old creator until its code is deleted". `tests/profile.test.ts` and `e2e/creator-validation.spec.ts` messages say "Tier" in place of "class" (decision 27; no assertion weakened), and `tests/editor-validation.test.ts` and `tests/editor-palette.test.ts` guard the wording. |
| E21d | `tests/app-frame.test.ts` "the new editor keeps its switch in the editor address, before the tank" rewritten as "the editor address names only the tank, with no layout switch". `e2e/editor-address.spec.ts` expects an address with no `layout`. The journey helpers for the editor moved to the new editor (`e2e/helpers/journey/editor.ts`); the old ones stay as `e2e/helpers/journey/legacy-editor.ts` for the 56 specs listed in `e2e/legacy-creator.ts`, which run with the old creator's cookie until E22 retires them. The slice weights were cut again for their order (they are a second Playwright project, so they run after the rest). |
| E21e | Seven flow specs moved from the old creator to the new editor and left `e2e/legacy-creator.ts`: `game`, `app-frame`, `editor-session`, `tank-address`, `edit-flow`, `secondary-help` and `upgrade-screen`. **Retired, each with its replacement:** `edit-flow` "in-run save refuses a build over the level's class" and "in-run save judges an enemy-flagged progression tank by the player's gun points" are guarded by `editor-run` "a save in a run is refused above the level's tier, in the editor's own words" and "a save in a run judges an enemy-flagged progression tank by the player's gun points"; `secondary-help` "a second save, after Return to editing behind the pending secondary help, is equipped" (the new editor leaves at once on a save in a run, so the "Tank saved" dialog is gone) is guarded by `editor-run` "a save in a run puts the edited tank into the run and leaves the editor"; `app-frame` "Back from the editor asks like the exit button…" (the new editor keeps a draft and asks nothing) is guarded by the rewritten `app-frame` "Back from the editor leaves for the menu with no question, and the work stays a draft" and by `editor-address` "Back with a window open keeps the new editor, its tank and its address" (which also checks that a refused Back leaves no entry ahead). The two `app-frame` history-jump tests that asked the editor to exit are rewritten to expect a plain leave, the history as it was and the draft back on a jump forward. **Retired with no replacement (the part of the old creator they test is gone):** `app-frame` "Back while the \"load a tank\" picker is open…" and `editor-session`'s picker step, `edit-flow`'s "Load a Tank..." steps (decision 45 drops the Tank viewer from the editor; see the lane report), and `app-frame` "Back while the editor guide is open…" (the new editor has no guide). **Rewritten:** the rest of those seven files use the new editor's helpers and selectors; `edit-flow` "edit slider…" expects the new editor's five category pills and its Back to the upgrade screen. |
| E22a | **The old Tank viewer screen is removed** (decision 106; it was reachable only from the old creator's "Load a Tank...", which decision 45 drops). A tank is drawn everywhere by the shared in-page card renderer, and its numbers come from the tank code. **Retired with the screen, replacement named:** `e2e/tank-viewer.spec.ts`, `viewer-art-components`, `viewer-tank-artwork` and `viewer-warning-art` (the viewer's art and cards): `e2e/tank-cards.spec.ts` (the shared card picture); `viewer-code-flow` and `viewer-panes` (entering a code in the viewer): `e2e/editor-code-share.spec.ts` (the new editor's Enter code); `viewer-save` (save, duplicate suppression, delete): `tests/viewer-storage.test.ts` (kept, `tank-library.tsx` and the shell use it) and `e2e/share.spec.ts` (My tanks import and delete; it moves to the new editor in a later E22 pull request); `viewer-eligibility` and `tests/tank-viewer.test.ts` (engine; candidate class budget, gun and class reasons, missing parts, unlock lists, enemy 1.5 multiplier): `tests/tank-eligibility.test.ts`, which now asserts `tankLoadEligibility` itself (**note:** nothing in the game calls that rule any more, since the viewer was its only caller; it stays with its tests until the maintainer decides whether to delete both); `unlock-retention` and `profile-class` (engine; retained unlocks through two real downgrades, profile class apart from the level's class): `tests/part-unlocks.test.ts` "real world upgrades unlock before offers and retain Radar through two damaging downgrades", `tests/profile-class.test.ts`, `tests/editor-available.test.ts` (the unlock list) and `e2e/editor-run.spec.ts` "a part id dropped on the canvas is held to the unlocks of the level". `tests/part-unlocks.test.ts`, `tests/profile-class.test.ts` and `tests/normalize-design.test.ts` call `tankLoadEligibility` instead of `viewerSelectionError` (same cases, the flags instead of the screen's message). **Retired, the behaviour is gone with the screen (no replacement):** `viewer-guide` (first-run guide), `viewer-sort-statistics`, `viewer-fades`, `viewer-highlights`, `viewer-navigation`, `viewer-rejections`, `local-viewer-actions`, `tests/tank-viewer-layout.test.ts`, `viewer-code-flow`, `viewer-fades`, `viewer-highlights`, `viewer-navigation`, `viewer-panes` and `viewer-rejections` unit tests, `tests/play-stats.test.ts` "the viewer shows the calculated numbers of an enemy design" (a source search of the deleted component), `e2e/workshop-offline.spec.ts` "the online search of the tank viewer says not connected" (the first test of that file stays and the client's own failures are `tests/workshop-client.test.ts`), the viewer tests of `e2e/tap-hints.spec.ts` (sort menu, equipment details, hint line, touch laptop, equipment bar, mouse hover; the tap-for-hover hook `useTapAway` that they also covered is guarded on the new editor by the new test "the menu opens and closes on taps in a browser that does not focus a tapped button" in `e2e/editor-phone.spec.ts`; the old creator's weapon-info tests stay in `tap-hints` until they are retired) and of `e2e/press-hold.spec.ts` ("viewer buttons: hold describes them…"; the same hold rule is in `tests/press-hold.test.ts` and the other tests of that file). **Rewritten:** the viewer steps of `music-lifecycle` and `upgrade-backdrop` are cut; the rest of both is unchanged. |
| E22b | **The viewer's remnants in the frame and the upgrade menu.** `viewer` is no longer a frame screen, `close-picker` no longer a pop action or command, `viewer` no longer an upgrade-menu child and `update-viewer` no longer a menu command. **Retired with the picker, no replacement (the picker is gone):** `tests/app-history.test.ts` "the picker back is run once and the editor's address goes on top" and the random walk's `openPicker` and `closePicker` steps; `tests/app-frame.test.ts` expectations of the `viewer` address and of `close-picker`. The answered-exit rule it showed (the editor's address goes back on top when the editor stays) is still guarded by the editor's exit tests in the same file and by the random walk. **Rewritten:** `tests/upgrade-motion.test.ts` "creator and viewer visits…" (now "editor visits keep the same clock and alpha") and "a retained viewer updates before the closing completion callback" (now a retained editor child does not hold back the closing callback); `tests/upgrade-menu.test.ts` shows the editor child twice instead of the viewer. The profile's `tankViewerHelpSeen` field stays: it is part of the stored profile. |
| E22c | **The specs that only passed through the old creator move to the new editor** (`enter-tank-code`, `feedback`, `mobile-page`, `music-lifecycle`, `press-hold`, `share`, `upgrade-backdrop`, `wide-panels` leave `e2e/legacy-creator.ts`; `feedback` needed no change). **Retired, replacement named:** `enter-tank-code` "the editor opens it" case (via the old creator): `e2e/editor-code-share.spec.ts` ("a pasted code is shown, then loaded as one undo step; a bad one changes nothing", "a code that gives two parts one key is refused in the window"; the editor loads the tank as its work instead of copying it to the library, so the shared window cases differ); `share` "the editor shares the build on screen and gives the focus back": `e2e/editor-code-share.spec.ts` "Share says what is missing, then gives the code of the tank as it is"; `mobile-page` "wheel input reaches a list on the stage": gone with the old palette's custom `Scroll parts` bar (the wheel of the new editor is its canvas zoom, `e2e/editor-canvas.spec.ts`). **Retired, the behaviour is gone with the screen (no replacement):** `press-hold` "a creator part row: hold shows the part, a tap chooses it" (portrait and landscape) and "tablet, landscape 4:3 … the strip lies over the top, clear of the row" (the old palette's held-strip; the hold rule itself is `tests/press-hold.test.ts` and the main menu, pause and minimap cases that stay in the file; whether the new editor's part card needs a hold hint on a phone is open, see the report). **Rewritten:** `music-lifecycle` and `upgrade-backdrop` open and leave the new editor (`openEditor`, `leaveEditor`; the new editor's Back returns to the upgrade screen, decision 42); `wide-panels` "the editor opened over a run" now asserts the window-filling `.editor-screen`, the run drawn for the stage scale it has, and the exit through the editor's "Upgrade" button instead of the old 550x450 fit scale. |
| E22d | **The engine-kind specs that need the new editor move or get a unit test first.** **Moved to the new editor:** `creator-medal` is now `e2e/editor-medal.spec.ts` (fresh copy with a new id, the original untouched, the "Tank Creator" medal after a reload; the new editor has no author field, so the copy keeps the author of the tank it was made from, which the spec now asserts); `shield-turret-reachability` runs on the new editor (the imported layout is held as it is, the saved class and calculated life, reward and speed replace the typed-in ones, and "My enemy tanks" is enabled), which also guards the calculated stats a save stores (the old `creator-enemy-stat-rules` behaviour, retired in a later row with this as its e2e). **Retired, replacement named:** `creator-coordinate-state` (fractional coordinates through display, nudge, drag and undo): `tests/editor-transform.test.ts` "finer saved coordinates show as hundredths, keep their other axis through a nudge, and come back with undo" (new), with the drag half in `tests/editor-mirror.test.ts` ("positions are rounded to hundredths, not twentieths…" and the mirror-mode drags: the new editor drags in hundredths through `roundPosition`, so a drag no longer keeps a finer number; `tests/editor-drag.test.ts` calls the old boolean path and goes with the old creator's twentieths); `part-snapshots` (the class is derived from the bodies, not a large mounted weapon): `tests/editor-stats-bar.test.ts` "the tier follows the size of the bodies, not a large weapon mounted on them" (new). |
| E22e | **The engine-kind specs that guard rules retire, each with its new-editor test.** New tests written first: `tests/editor-mirror-drag.test.ts` (the top-bottom twin rules on the mode path: merge on the line and respawn above the owner, the opaque twin kept when the pointer follows the faded one, the first-move grab offset with one reciprocal twin, the positive 180 rotation of a respawned twin, merging needs both twins selected and a drag with the mirror off never duplicates, the half-pixel snap, a zero move changes nothing; they are the cases of `tests/editor-drag.test.ts`, which calls the old boolean path and goes with the old creator); `tests/editor-transform.test.ts` "growing a body past the tier a level allows keeps the resize and Save says so"; `e2e/editor-available.spec.ts` "a touch the browser cancels places nothing, and keeps a drag as it stood, where a lift places and ends" (a cancelled placing places nothing; a cancelled drag keeps what it moved as one undo step, where the old creator put the parts back: a change of behaviour, reported as an unclear reading); the Save test of `e2e/editor-save.spec.ts` now also reads the stored life, reward, speed and class (the profile's own normalising recalculates them too, so the rule is guarded there as well as here). **Retired, replacement named:** `creator-drag` (twin merge/respawn, quarter-pixel and zero-delta drag): `tests/editor-mirror-drag.test.ts`, `tests/editor-gesture.test.ts` (click selects), `e2e/editor-right-dock.spec.ts` (a drag is one undo step); the quarter-pixel steps are gone, the new editor drags in hundredths (E22d). `creator-validation` test 1 (overspend and a second behavior type refused, stats unchanged, undo to the empty build): `tests/editor-add.test.ts` ("too many gun points or too much complexity…", "a second behavior type is refused"), `tests/editor-stats-bar.test.ts` (an empty enemy tank), `e2e/editor-available.spec.ts` (a part the build cannot take cannot be armed). `creator-validation` test 2 (resize rejection restores the snapshot): a resize is not refused any more (row 50: the build stays and Save says why; the functions are guarded by the tests below, the screen's scale handler has no test that it never refuses), guarded by `tests/editor-transform.test.ts` "growing a body past the tier a level allows…" and "a build over the tier its level allows says so…". `creator-enemy-stat-rules` (defaults and every save keep the calculated stored values): `tests/creator-calculated-stats.test.ts` ("a new enemy tank starts from the calculated numbers of an empty build"), `e2e/editor-save.spec.ts` "Save writes the tank…", `e2e/shield-turret-reachability.spec.ts`. `placement` (preview placement, repeated drops, axis snap, cancel): `e2e/editor-available.spec.ts` (picking a card arms it, a click places it with its copy, undo, picking again lets it go, the touch cancel above), `tests/editor-mirror.test.ts` (snap within three pixels, each mode's copies), `tests/editor-add.test.ts` (a part past the edge is added, not refused). `palette` (unaffordable parts dimmed, rejected edits rolled back): `tests/editor-palette.test.ts` (cost checks and their boundaries, row order), `tests/editor-add.test.ts`, `e2e/editor-available.spec.ts` ("a part that does not fit cannot be armed", dimmed with a note). `creator` (additive selection, marquee, mirrored group edits, front, delete, undo): `tests/editor-gesture.test.ts`, `tests/editor-order.test.ts`, `tests/editor-mirror.test.ts`, `e2e/editor-right-dock.spec.ts`, `e2e/editor-placed.spec.ts`, `e2e/editor-nudge-pad.spec.ts`; the old toggle of a selected pair (2 → 1 → 2) is now a click that narrows the selection (`tests/editor-gesture.test.ts`), and undo after loading a tank goes back to the empty build in `tests/editor-session.test.ts` ("a tank with nothing kept starts as it always did"). **Gone with the screen (no replacement):** the modal creator alert (focus, `inert`, red heading), the Enemy Info panel readouts, the Symmetric Mode checkbox (the mirror dock replaces it), a placed part staying selected, the arrow-key preview placement (Enter or Space on the focused canvas places in the middle of the view), and an unaffordable part staying selectable (it is dimmed and cannot be armed; no earlier decision names this, see the report). |
| E22f | **Shared halves stay, the old-creator specs of recorded drags, sliders and controls retire.** `body-motion` and `parts` keep their fixture halves (all 20 bodies animate; the 73 silhouettes) and run in the `editor` project; their old-creator halves are cut. New tests written first: `e2e/editor-nudge-pad.spec.ts` "a held arrow button ends on the lift of its own pointer, not of another one"; `tests/editor-add.test.ts` "a placed gun or behavior has its own type and the radius of its authored extent". **Retired, replacement named:** `parts` (old half: the placed type and extent of 4004, 4006 and 6003): that unit test; `creator-controls` second test (held nudge ends on its own pointer): the e2e above; `creator-controls` first test: the undo per slider gesture is `e2e/editor-right-dock.spec.ts` "rotation and scale… one undo step per slide", the nudge by Enter and a held repeat is `e2e/editor-nudge-pad.spec.ts`, a no-op release recorded as an undo entry is `tests/editor-session.test.ts` "any new edit clears the redo list, a no-op one too", undo disabled at the start is `e2e/editor-frame.spec.ts`, the class meter is `tests/editor-stats-bar.test.ts`; `creator-part-motion` placing a behavior and one behavior type per design: `tests/editor-add.test.ts` and `e2e/editor-available.spec.ts`; `creator-release-order` marquee, front, back and delete orders and the saved code: `tests/editor-gesture.test.ts`, `tests/editor-order.test.ts`, `e2e/editor-placed.spec.ts`, `e2e/editor-save.spec.ts`; `creator-release-adapters` keyboard fill of scale to several parts and To front keeping the selection: `e2e/editor-right-dock.spec.ts` "several selected… edits for all", `tests/editor-order.test.ts`; `creator-transform` (rotate and scale slider recordings): `tests/editor-transform.test.ts` (whole degrees, 25 to 300 percent, copies, "editing X leaves a finer Y alone", "finer saved coordinates show as hundredths…", scale on several parts), `e2e/editor-save.spec.ts` (the saved code); `creator-point` (drags and placements of the recordings): `tests/editor-add.test.ts` ("a click is rounded to hundredths", mirror copy linked), `tests/editor-mirror.test.ts` (the snap and the hundredths of a drag and a placement), `tests/editor-mirror-drag.test.ts`. (`tests/editor-display.test.ts` and `editor-display.ts` belong to the old creator and are not a replacement: the new editor writes a slider's value live, so the old "held gesture keeps the saved value until release", and with it the class meter that changed only on release, are changed behaviour of the screen, reported as an unclear reading.) The nudge by Enter on a focused arrow is `e2e/editor-nudge-pad.spec.ts` "Enter on a focused arrow button nudges exactly one step" (new); To front keeping the selection is the selection check added to `e2e/editor-placed.spec.ts` "the menu sends a row to the bottom…". The distinct pictures of 4004, 4006 and 6003 had no counterpart: the card art is the shared renderer's, and the editor draws every part from the same part shapes. **Gone with the screen (no replacement):** the recorded twentieths of the drags and placements (`tests/fixtures/creator-point.json`, `creator-transform.json`, `creator-release.json` are deleted with `tests/creator-point.test.ts`, `tests/creator-transform.test.ts` and `tests/creator-controls.test.ts`: the new editor rounds to hundredths, E22d), the old slider geometry and Flash control layout, Align to Center (row 45), the retained marquee flag, `pointercancel` on the old sliders (the new sliders are native range inputs), the Enemy Info texts, and the animation of the old creator's part previews and placed parts (`body-motion`, `creator-part-motion` and `parts` old halves): the new editor draws parts in a still pose, as the renderer rule "still, then animated" says for the cards, and no decision says the editor canvas animates (a QUESTION in the report). |
| E22g | **The old creator's dialog, alert, stats and info specs retire.** New tests written first: `e2e/share.spec.ts` "the code box selects itself, and a refused clipboard says to copy by hand" (the code box of the save dialog); `e2e/editor-medal.spec.ts` "a new tank is saved with an author"; `e2e/editor-phone.spec.ts` "a mouse press outside the menu closes it as well" (the touch-laptop case of `tap-hints`); `e2e/editor-code-share.spec.ts` "Share says what is missing…" now also asserts that no request leaves for another server; `tests/editor-save.test.ts` names with kept punctuation and a pasted span; `tests/profile-storage.test.ts` moves the `creatorHelpSeen` real-boolean test out of `tests/creator-guide.test.ts`. **Retired, replacement named:** `creator-save-dialog` and `creator-save` (the save, tank saved, error and exit dialogs; names to 25 characters; saved id and `nextTankId`; the code, copy and offline sharing; a failed id surviving a reload): `e2e/editor-save.spec.ts` ("a tap on the name edits it…", "Save writes the tank…", "a tank without a bubble is refused…"), `tests/editor-save.test.ts`, `e2e/editor-medal.spec.ts`, `e2e/editor-code-share.spec.ts`, `e2e/share.spec.ts`, and `tests/creator-submission.test.ts` for the failed id (the rule is kept in `submitCreatedTank`; the new editor refuses an empty build before it); exit with a question: `e2e/app-frame.spec.ts` "Back from the editor leaves for the menu with no question, and the work stays a draft" and `e2e/editor-session.spec.ts` "a reload keeps the unsaved build and its undo history" (E21e: the draft is kept and nothing is asked); `creator-alert` (the empty-save alert and the avatar without a weapon): `tests/editor-save.test.ts` and `e2e/editor-save.spec.ts`, the notice with a Dismiss button in `e2e/editor-code-share.spec.ts`; `creator-enemy-stats` (Enemy Info defaults, typed-in numbers replaced, the numbers following the build): `tests/creator-calculated-stats.test.ts`, `e2e/shield-turret-reachability.spec.ts`, `e2e/editor-save.spec.ts`, `tests/editor-stats-bar.test.ts`, `e2e/editor-frame.spec.ts` "the stats follow the loaded tank…"; `creator-stats` (speed as a percent for a player, a number for an enemy): `tests/editor-stats-bar.test.ts`; `creator-selection-info` (weapon icons on the outline, cost popup): `e2e/editor-right-dock.spec.ts` (the dock shows the cost of one part and of several); `tap-hints` (the old creator's selection-info tap tests; `useTapAway`): `e2e/editor-phone.spec.ts`. **Gone with the screen (no replacement):** the modal dialogs and their focus trap, the author field (E22d), the Enemy Info panel and its typed fields (row 118), the old guide and its six pages (E21e; the profile field stays), the per-category weapon lists of the stats panel and the weapon-info popup with its icons (no decision names them: a QUESTION in the report), Share tank online (publishing is reserved). **Unclear readings:** a new tank's author is the catalog's "Unknown author" in the new editor, where the old creator saved "Soap Tank" (a tank with an empty author is saved as "Soap Tank": `e2e/editor-medal.spec.ts`); a name with spaces around it is trimmed on save, where the old creator kept them (`tests/editor-save.test.ts` "a rename takes the trimmed text…"). |
| E22h | **The last seven old-creator specs retire, and the `old-creator` Playwright project goes.** New test written first: `e2e/editor-available.spec.ts` "every part card draws a picture in its icon" (every card's `canvas.editor-part-icon` carries at least 100 pixels of ink, in Body, Weapons and Behavior); the tab test there ("a player tank lists Body, Primary, Secondary and Passive…") now also checks that Secondary lists Sticky Burst and Passive lists Radar. **Retired, replacement named:** `creator-control-components` (the nudge buttons, the held arrow, the control strip): `e2e/editor-nudge-pad.spec.ts`, `e2e/editor-right-dock.spec.ts`, `e2e/editor-frame.spec.ts` (the control geometry of the old strip is gone with it); `creator-palette-tabs` (the three tabs and what each lists): `e2e/editor-available.spec.ts` and `tests/editor-available.test.ts`; `creator-palette` (the locked rows, the scrollbar, the row paint): `tests/editor-available.test.ts` "a locked part is listed last and cannot be placed" (the card says `unlocks at level N`); `creator-details-art` (the picture of each part): `e2e/editor-available.spec.ts` "every part card draws a picture in its icon"; the thumbnail ink of `creator-part-details` is covered by the same test. **Gone with the screen (no replacement):** the hover tooltip of `creator-part-details` (its show and hide cycle, the arrow, `aria-describedby`, the locked part showing no details; the new card has no tooltip, and its text is a QUESTION below), the tooltip and tab geometry and rollover paint of the old strip, the "???" masking of a locked part's name (the new card shows the real name; no decision asks for the mask), the old palette's scrollbar and row paint, `creator-preview` (the part preview beside the palette; arming a card replaces it, E22e and E22f), `creator-text` (the old creator's drawn glyph labels; `tests/text-engine.test.ts` keeps the shared static-text geometry). **Also gone:** `e2e/legacy-creator.ts` (the spec list and the cookie state), `e2e/helpers/journey/legacy-editor.ts`, `e2e/helpers/creator.ts` and `e2e/helpers/flat-backdrop.ts` (no spec calls them any more; the old creator's fixtures `creator-controls`, `creator-details-art`, `creator-palette-rows` and `creator-text` in `tools/` stay until E22i deletes the old creator's code), and the `old-creator` project in `playwright.config.ts`: one `editor` project runs every spec. **Unclear readings (reported as QUESTIONs):** 19 part cards draw their art past the icon edge (ids 1105, 1501–1505, 4004, 4007, 4011, 4016, 4018, 4020, 4021, 4025, 4026, 4032, 6001–6003), so the old "art fits its box" check could not move; the part's detail text on hover or focus (damage, flavor, complexity) has no counterpart on the new card (`creator-part-details`). |
| E22i | **The old creator's code is deleted.** Gone: `tank-creator.tsx`, the `creator-*.tsx` components (alert, controls, enemy-stats, guide, held-strip, palette, part-details, save-dialog, selection-info, stats, text), `stage-pointer.ts`, `core/creator-{alert,controls,details,dialogs,guide,palette}.ts` and the JSON under `game/data/creator-*`, `render/creator-artwork.ts`, `simulation/editor-display.ts`, `simulation/nudge-hold.ts`, `core/editor-layout.ts` (the `soaptank-creator=old` cookie and the shell's `showsNewEditor` switch), and the old creator's fixtures under `tools/` with their `visual-fixtures.ts` entries. Kept and moved into `simulation/editor-save.ts`: `CreatorSaveResult`, `EMPTY_CREATOR_SUBMISSION`, `acceptsCreatorNameInput` and `acceptsCreatorNameEdit`. **Retired unit tests, replacement named:** `creator-alert` "Save validation checks avatar weapon before body…": moved unchanged to `tests/creator-save.test.ts` (the Timer, fade and dialog-metadata halves went with the alert); `normalize-design` "G3: every way a nudge ends leaves no hold…" (the `NudgeHold` class): `e2e/editor-nudge-pad.spec.ts` "a held arrow button ends on the lift of its own pointer…" and `tests/editor-transform.test.ts`; `editor-stats-bar` "the old creator's temporary switch" (the cookie): the address half stays as "the editor's address names the tank and nothing else", and `e2e/editor-frame.spec.ts` "the old creator cookie no longer changes what the menu opens". `tests/editor-display.test.ts` (raw and displayed coordinates of the old creator; clip keys on undo): `tests/editor-transform.test.ts` (hundredths, nudges and undo) and `tests/editor-mirror-drag.test.ts`. **Gone with the screens (no replacement):** `creator-dialog-layout`, `creator-enemy-layout`, `creator-guide`, `creator-palette` and `creator-palette-rules` (authored frame, field, slider and glyph metadata of the old screens; the trailing-comma summary and weapon-id sort of the stats panel, QUESTION 8), `creator-details` (rollover wording, thumbnail size and the selection popup; QUESTION 11). The `.creator` count checks in `editor-address.spec` and `editor-frame.spec` assert nothing now; the `CREATOR_PALETTE.row.codes[4032]` line of `tests/shield-turret-reachability.test.ts` (old palette frame metadata) went with the palette, and the `paletteState` assertion beside it stays. The dead CSS, `createStatsMemo` and the stale architecture notes go in E22j. |
| E22j | **Dead styles and helpers go, the slice weights are cut again.** Gone: every `.creator*`, `.palette-*`, `.part-palette` and `.finger-target` rule in `globals.css` (no `src` file names one) and the two `stage-size` allow-list entries they kept alive; `createStatsMemo` (and its held-nudge path) and `creatorFinalDesign`, which only the old creator called; `firstAffordablePart` (the old palette's first selection). **Tests, replacement named:** `normalize-design` "the stats memo recounts only when committed geometry changes" and "a held nudge does not recount per tick…" (the memo): kept as "the build key follows the committed geometry and nothing else" (the key `buildKey` is still used by `play-stats`); "G1a: with the memo in the held state…": the same rule, without the memo, as "G1a: the saved design takes the tier of its geometry, and the level's class limit refuses it" (the in-run save itself: `tests/editor-save.test.ts`, `e2e/edit-flow.spec.ts`); `editor-palette` "…default selection can remain empty" keeps its ordering asserts, and the empty initial selection is the new editor's (no card is armed until the player arms one). `docs/architecture.md` now describes the editor, not `TankCreator`. **Slice weights:** `SHARD_WEIGHTS` is `35:24:18:54:27:30:28:53:42:40:21:28:15:30:71` (was `40:29:45:40:45:52:47:29:22:41:76:19:38:45:22`); the measured cut of run 47894473218 left one slice at 760 s of tests against 250 s even (see `docs/delivery.md`). |
| E23f | `e2e/editor-available.spec.ts` "every part card draws a picture in its icon" is stronger, renamed "…, inside its edge": the outermost ring of pixels of every card's icon must stay clear (E22h left that half out, because 19 cards drew to the edge). Fixed in `part-icon.tsx`: the scale is also bounded by the measured reach of the art (`src/game/render/part-icon-scale.ts`). New `tests/part-icon-scale.test.ts`: the extent maths, every part fits with the margin, no icon grows, the 19 shrink. |
| E23a | `e2e/editor-available.spec.ts` "a touch the browser cancels places nothing, and keeps a drag as it stood, where a lift places and ends" rewritten as "…places nothing, and puts a drag back, where a lift places and ends": decision 155 (a cancelled drag jumps back, no undo step), so the old "keeps what it moved" asserts became "the parts are as they were, and one undo takes the placed pair". New tests in `e2e/editor-right-dock.spec.ts`: Escape, pointer cancel, lost pointer capture and a step recorded by a lost window focus, each leaving no undo step. |
| S5a: #315 (decision 167) | Server tests of the keyed ban hash, each replaced. `accounts.test.ts` "the same Discord id always gives the same hash, another key another hash" (the function `banHash` is gone): "banned, then erased, then logs in again: still banned, by the plain Discord id kept for the ban" and "a ban of an erased account holds for its Discord id and no other one". `accounts.test.ts` "a ban survives an erasure through the keyed hash: a new account starts banned": the first of those two. `accounts.test.ts` "a hash made with another key does not match…" (a key is no longer part of the ban): "a ban of an erased account holds for its Discord id and no other one". `accounts.test.ts` "an unbanned account that is erased later keeps no hash" rewritten as "banned, then unbanned, then erased: no Discord id is kept and a new login is free"; the not-banned case is guarded by "wipes the Discord id and the old name, so the person cannot return; tanks and reports stay", which now also asserts that no `"100"` is in the row. The other tests that read `banHash` (`accounts`, `account-deletion`, `bans`, `permissions`, `accounts-schema`) read `banDiscordId` and assert the same things. New: `accounts-schema.test.ts` "migration 0011 drops the keyed ban hash, keeps every ban and starts the new column empty". |
| S5b: #317 (decision 167) | Server tests of the secret key, each replaced. `accounts.test.ts` "a short secret is refused" (`deriveKeys` is gone) and `config.test.ts` "refuses SOAPTANK_BAN_HASH_KEY = 'too-short'" (the variable is not read): `config.test.ts` "a leftover SOAPTANK_BAN_HASH_KEY is ignored, whatever it holds, and is not asked for". `accounts.test.ts` "the old username is kept scrambled: not readable from the row, readable with the key" and "a stored name that cannot be opened (a changed key) gives a return with no name": "the old username moves to the kept column as it was (UNCONFIRMED, decision 167: no key), the live handle is empty" (the return gives it back) and "a deleted account with no kept name returns with no name". The unreadable-in-the-row part has no counterpart: that is the change (QUESTION in the PR). `config.test.ts` "all seven variables…" now says six and has no key; "some of them without the others…" names two other variables. New: `accounts-schema.test.ts` "migration 0012 empties the scrambled old usernames…". Every other test only lost the `keys` argument of `loginAccount`, `softDeleteAccount` and `eraseAccount`. |
| C3: one profile (decision 170) | The profile selector and the menu's Profiles button are gone, so **`e2e/profile-selector.spec.ts` and `tests/profile-selector.test.ts` are retired** (their source files `profile-selector.tsx` and `core/profile-selector.ts` with them). **Replaced:** the pieces of the selector that Play still does are guarded by `e2e/one-profile.spec.ts` "Play opens the profile that was started when it was pressed, whatever the shared selection says later", "Play never opens a profile that replaced the one it was pressed on", "Play starts a profile that loads even when the browser will not write the stamp", "a new profile that cannot be written starts in memory with the same notice" and "Tab and Shift+Tab stay inside any dialog, also right after it opens" (each the selector spec's test of the same name, moved to the one-profile start); "a fresh browser lists six empty slots and Play is one click" is guarded by "a fresh browser has nothing to choose: Play is one click and makes the one profile"; "the menu offers the profiles as a fifth round button…" and "the menu button reaches the selector…" by "the menu has no Profiles button, and the Workshop button stands where it mirrors Settings" and by `e2e/menu-pointer.spec.ts` "the Workshop button is picked, hovered, pressed and focused like the other round buttons" (the Profiles test rewritten for the button that took its place) and `tests/main-menu.test.ts` "the Workshop button mirrors Settings across Play, at the same size" (rewritten from the Profiles one). `tests/one-profile.test.ts` is new: the migration (keeps the active profile whole, deletes the others once, runs once, deletes nothing and writes nothing on any unexpected data, a refused or racing removal), Play (which, while anything is unexpected, makes no new profile and writes no selection, so a broken profile that loads again later is never the one deleted) and the import offer. **Retired with no replacement (the selector's own choices, gone with it):** the two-profile switch without a reload, rename, duplicate, upload and download, delete, a broken slot marked and chosen around, the keyboard walk over the slots, the summary of a slot and every unit test of `core/profile-selector.ts` (preselection, dates, summaries, state texts, the duplicate notice), and in `e2e/mobile-page.spec.ts` "the start screen with every slot in use is whole and tappable" (its tallest start screen is gone) and the second visit with the Duplicate and Delete dialog in "the start screen and the menu settings are whole and tappable" (the first visit, the 340-pixel panel and the settings stay, and the pieces checked are now the wordmark, the heading, Play and the two links). In "the pointer to actions with no key is clear of the menu" the menu has six buttons, not seven. The code behind rename, duplicate, import, export and delete stays in `profile-slots.ts` and `profile-download.ts` with its own unit tests, unused, so profiles can come back. **Rewritten:** `tests/profile-validation.test.ts` "the selector summary shows the stored highest level…" is now "a fresh run keeps the stored highest level, not the length of the progression"; `e2e/account-library.spec.ts` "a new account is offered the tanks of all profiles…" now offers the one profile's tanks (plus a new test that a device that held two profiles offers only the one left); `e2e/settings-screen.spec.ts` "the pointer goes once every action has a key…" seeds the older profile in storage instead of uploading a file; `e2e/window-shell.spec.ts` "…the selector goes back to it" says the start screen. |
| H: #333 (decision 173) | The enemy sources screen's "Installed packs / Coming with the workshop" placeholder tile is replaced by the "Weekly pack" tile, so `e2e/enemy-sources.spec.ts` "the screen shows the pool of the choice and a tier chart that follows it" no longer asserts that "Coming with the workshop" is shown (count 1). **Replaced** by `e2e/weekly-pack-source.spec.ts` "the Weekly pack tile replaces the "Coming with the workshop" placeholder" (the placeholder and the "Installed packs" text are gone and the tile is there); the same test in `e2e/enemy-sources.spec.ts` now asserts the placeholder is gone and the tile is disabled with no pack subscribed (stricter, not looser). `e2e/use-counting.spec.ts` "a run counts the tanks of the enemy sources switched on, per version, chosen or from a pack" and "the game plays on, silently, when the workshop cannot be reached, and the use is sent later" now tick the Weekly pack tile as well as Subscribed tanks (the pack tank is no longer under Subscribed tanks); their expectations are unchanged. Nothing else retired. |
| H: decision 176 | `tests/continue-run.test.ts` and `e2e/continue-run.spec.ts` are unchanged in what they expect (the run save is not carried over); `tests/continue-run.test.ts` gains one test that an older-format save never gets the weekly pack at a restart. The profile-format pins move with the version (10 → 11, "newer" 11 → 12) in `tests/profile-upgrade.test.ts`, `profile-file.test.ts`, `profile-storage.test.ts` and `profile-slots.test.ts`; no expectation is loosened. `e2e/one-profile.spec.ts` "a fresh browser has nothing to choose" expects the stored profile at version 11. New: `tests/weekly-pack-carry-over.test.ts` (a-d). Nothing else retired. |
| Decision 190: the placed list's hint line | The line "Right-click for the menu; on a touch screen press and hold." is gone from the placed-parts list on every layout (the hint decision 159 ruled out); the right-click and the press and hold still work. No test expected the line, so none is retired. New: `e2e/editor-placed.spec.ts` "the list has no hint line about the menu, and a right-click still opens it (decision 190)" and `e2e/editor-phone.spec.ts` "the Placed sheet has no hint line about press and hold or right-click (decision 190)": the replacements that assert the line is absent. The existing press-and-hold tests are unchanged. |
| Audit 5, row 12: "Tier" everywhere (plan :348) | `e2e/screens.spec.ts` "tank information shows class attributes and returns to a frozen pause" is renamed "… shows tier attributes …", and its text expectation `Class1Speed1Armor100%…` becomes `Tier1Speed1Armor100%…` (the word only; the rest of the test is as it was, and it now also checks the drawn labels read Tier, Speed, Armor). Nothing else retired. |
| H: decision 179 | `tests/workshop-tank-page.test.ts` "the actions follow the role marks (decisions 3b and 40)" lists `edit` after `copy` for each of the three role-mark cases (every expectation kept, one entry added); nothing retired. New: the Open in editor test there, `tests/workshop-library.test.ts` "open in editor (decision 179)", and `e2e/workshop-open-in-editor.spec.ts` (10). The workshop fake's cards may name a code per version (`versionCodes`). |
| Audit 5, row 7: the workshop header's code window (plan :731, decision 172) | `e2e/open-in-editor-reload.spec.ts` gets a third place, the workshop's Enter tank code window, so the three reload tests (straight after opening; after Save; reload then Save) run for it as for My tanks and the arena. New in `e2e/workshop-code-pill.spec.ts`: a pasted tank opens in the editor from the window on Browse and on a tank page, adds nothing to the library, and the editor's Back (named "Workshop") returns to the page. Nothing retired. |
| H: code windows' draft (workstream D, "Kept across a reload") | New `e2e/open-in-editor-reload.spec.ts`: a real reload straight after "Open in editor" in the Enter tank code window of My tanks and the arena keeps the tank; a reload after Save opens the saved tank; a pasted tank and a workshop tank of the same build are two drafts. `e2e/open-in-editor.spec.ts` is unchanged. Nothing retired. |
| Audit 5, rows 5 and 6: Share panel everywhere (plan, "Share button") | New `e2e/share-everywhere.spec.ts`: the tank page, the publisher page and the pack page show the link with COPY LINK on a desktop, and give the phone's own share window (SHARE…) on a phone; a subscribed tank in My tanks has Share, which gives the link of the version held. Two replacements, named: `e2e/workshop-packs.spec.ts` "Share copies the pack's link" (it copied at once, with no panel) becomes "Share shows the pack's link in the panel, and COPY LINK copies it" (the same clipboard check stays); `e2e/library-cards.spec.ts` "a subscribed tank is read-only" no longer lists Share among the buttons a subscribed card lacks (Edit, JSON and Delete stay absent, Share is asserted present). `e2e/workshop-publisher.spec.ts` "Share gives a link to the page" closes the panel with its own Back button (the page's old dialog said Close). `services/share-link.ts` (copy-at-once) is removed with its one user. |
| E: version in the top left (workstream E, "Top left") | New `tests/editor-version-label.test.ts` (the label: `v<n>`, "Not published" for none or a bad number) and `e2e/editor-version-label.spec.ts` (desktop and phone: unpublished shows "Not published", a published tank its version, a publish of a new version shows it on reopening). The existing "Not published" tests are unchanged. Nothing retired. Decision 182 adds to `tests/editor-version-label.test.ts` (the "changed" label; `changedSincePublished` agrees with `ownShare` for every tank) and a new `e2e/editor-version-changed.spec.ts` (an edit shows "v3, changed" on desktop and phone and an undo takes it away; a roles-only change, from the boxes and from the phone's menu; an older link never shows it; a publish clears it). `tests/share-link.test.ts` is unchanged and still passes through the shared function. |
| F: decision 188 (workstream D, "Which tank") | `e2e/workshop-address.spec.ts` "an enemy tank from the workshop is fought in the arena" pinned that `?tank=foe`, naming an enemy-role workshop tank, stands it in the field with no message and keeps it in the address. The maintainer decided on 2026-12-09 that a link naming a tank in the wrong role is refused, so it is rewritten in place as "an enemy tank named as `tank=` is refused with a message, and the arena opens without it (decision 188)": the message shows, the address names no tank. New: `tests/link-roles.test.ts` and `e2e/arena-link-roles.spec.ts` (each wrong-role case, a tank for both in either place, both wrong at once, the message dismissed and a reload). Two fixtures were wrong for the new rule, every assertion kept: `e2e/share-link.spec.ts` "the arena link reopens the opponent too (`enemy=`)…" used a player-only subscription as the opponent, so its code now marks both roles; `e2e/workshop-tank.spec.ts` "Fight it on a tank marked for both roles…" had a card marked for both whose code marked one role (the server takes the marks from the code), so that card gets a both-marked code. |
| Audit 5, row 4: the notice for a missing tank (plan, "Removed or missing tanks") | New tests in `e2e/tank-address.spec.ts` (the editor's and the arena's "not in your library" notice has a WORKSHOP button that opens the workshop and clears the notice) and `e2e/workshop-address.spec.ts` (a removed workshop tank offers it; an unreachable workshop does not). The notice's old sentence "Tanks of other players will be in the workshop" is now "The workshop may have it."; every existing expectation of the notice (it starts "This tank is not in your library", mentions the workshop, has DISMISS) holds. Nothing retired. |

The H6 rows (workstream H, step 9) are in this table because it is the plan's one list of retired and rewritten tests.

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

- **Pickups in flight.** Clearing a field marks it cleared and pulls its remaining pickups toward the player in the same step (`src/game/simulation/world.ts`), except while a piñata is alive: then the pull waits for its death (see "2026-12-05: Piñata tank"). The save either waits until pulled pickups land or credits them at once; it must not do both. Bubbles waiting for a living piñata are credited at once, never waited for, so Continue keeps their XP.
- **Crossing, upgrade screen, death.** A save is postponed until the game is back in ordinary play.

**Why this is real work.** A running world holds links between objects, registered callbacks, target references and pending timers (`src/game/simulation/world.ts`, `src/game/simulation/step-timers.ts`), none of which can be written to storage as they are. The first tasks are a defined save format and a restore routine that rebuilds those links. An exact freeze-frame was not chosen because it would need every timer and effect to be storable.

**Profile, same workstream.** Soap Tank stores its profile under its own key (`soaptank.profile.v1`) and upgrades it step by step between versions. Today a version mismatch silently resets everything (`loadProfile` in `src/game/services/profile.ts`). Add whole-profile export and import. Since 2026-12-03 this is decided in more detail (section 2): six profile slots with a selector on the start screen, a `.soapprofile` file to download and upload, and a profile that cannot be loaded is marked broken instead of being overwritten. Run saves, subscribed tanks and installed packs need larger storage than `localStorage`.

### D. Tank renderer, codes and links

**Renderer.**

- **Shared renderer.** One off-screen renderer draws any tank from its data and hands the picture to a card. Browsers limit the number of graphics contexts, so one per card would fail. Parts of this existed in the old tank viewer, which is removed (decided on 2026-12-07; the card renderer draws a tank from its code).
- **Lazy and cached.** Cards draw as they scroll into view and are cached by version and size.
- **Still, then animated.** A still pose first; animation on hover or tap.
- **Art.** The game's own artwork, so a tank looks the same to everyone.
- **Runs outside the browser.** The part that turns tank data into shapes has no browser dependency, so a server can use the same code later.

**Today's code, for reference.** `src/game/services/tank-code.ts` holds author, name, player-or-enemy flag, class, life, reward, speed, difficulty, and for each part a name, type, twin link, position, rotation, scale and radius. Among the 75 built-in tanks the median code is about 1,400 characters and the largest, a 227-part boss, about 32,000. Each encoding of the same tank differs, because the code includes random characters used as its key. It is obfuscated, not secret: the key is derived from the code itself and a constant in the source.

**New tank code (decided; the format was confirmed on 2026-12-06).**

- **Full code.** Holds a whole tank. It is text to copy and paste. Entering one in the "enter tank code" window shows the tank, and the player can then copy it to the library, edit it or try it.
- **Workshop reference.** A short id pointing to a published tank, which is also what a link carries. Opening one shows the tank's workshop page, where the player can subscribe.
- **What goes in a full code.** The player-or-enemy flag, and each part in layer order with its type, position, rotation, scale and twin. Twins are referenced by position in the list. A part may also carry its own hit size, separate from its art size (decided on 2026-12-07): for player-made tanks from 100 % (the art) up to 500 %, never smaller; the built-in tanks alone may carry smaller values, as trusted data. Any tank may use it, not only bosses.
- **What stays out.** Name, author and ids travel beside the code. Tier, health, speed, reward and difficulty are calculated from the build (workstream K). Each part's radius is looked up from its type and scale, not stored; a part's own hit size is carried in the code (how a part without one is stored is for workstream D to settle, UNCONFIRMED). Today's built-in parts with a hand-set larger circle (157 parts of the boss and 2 of Ajax) therefore convert to the new code unchanged, with no special case.
- **The flag stays.** Weapons are registered differently for player and enemy tanks (`src/game/simulation/tank.ts`), so a build is made for one role.
- **Exact rules for numbers.** One fixed precision, allowed ranges, rotations folded into one range, and a single form of zero. The same placement must always give the same characters.
- **Part order is kept.** It is the layer order, so it is part of the build.
- **Plain and compact.** No encryption. A packed, URL-safe encoding with a format version at the front, so that codes can be upgraded later. No compression at first. Compression may be added on top later; a build's identity is taken before compression.
- **Identity.** A hash of the canonical data identifies a build. It tells whether a library entry is unchanged, and it is the key for drawn-picture caches.
- **Today's codes.** Soap Tank does not write them. The 75 built-in tanks are converted once from their current codes to the new format and stay built-in tanks. The stats stored in those codes are dropped and calculated from the build (workstream K), except for the boss, whose hand-set stats are kept as trusted game data outside the tank code. Imported and published tanks cannot carry such overrides. A code in today's format that a player pastes is read and converted to the new code: import only (decided on 2026-12-06). An old code from the original game that a player finds should be usable the same way; whether such codes equal today's format is not checked yet (section 10).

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
- **Layout (decided on 2026-12-06; superseded by "Chosen layout" below).** In-depth research into editor layouts comes first, then 4 mockup variants for the maintainer to judge before the editor is built (section 7). The layout must be able to hold future tier 7 and tier 8 tanks and bosses; building boss editing stays in step 12. Mobile editing is supported if possible: one responsive editor (side panels and so on) if it can be made good, or two editors, one for desktop and one for mobile, with 4 mockups for each.
- **Chosen layout (decided on 2026-12-07; changed from the "Layout" line above).** After three rounds of mockups the maintainer chose variant E1, "Tidy E", with three docks (section 2, "Decided on 2026-12-07, for step 9 (mockups)"). One responsive editor; on a phone it is used upright only and has every feature of the desktop editor.
  - **Left dock.** Pill tabs: the available parts, and an ordered list of the parts placed on the tank. The available parts are grouped by the game's own category names: Body, Primary, Secondary, Passive, Behavior. The order of the placed parts is the height a part is drawn at. Several parts can be selected. A part and its mirror copies share one row with a mirror mark and move together. The list's menu has to top, to bottom, up one, down one and delete, and rows can be dragged. There are no layers.
  - **Right dock.** About 250 px wide, for the selected part only: rotation, scale below it, X and Y, and nudging. Rotation is a slider plus typed whole degrees. Scale has the same form, a slider plus a typed percent, from 25 to 300 % (decided on 2026-12-07, "editor spec questions"; the earlier "no scale control" no longer holds). X and Y are whole numbers in hundredths: 12.35 shows as 1235. With several parts selected it shows the count; nudge and rotate apply to all of them, and X and Y show only when they are equal.
  - **Hit size (decided on 2026-12-07; the form is UNCONFIRMED).** The editor has a Hit size control, from 100 % (the art) up to 500 %, and a part whose hit size is larger than its art shows that on the tank in the editor. The lead's reading: the control sits below Scale in the same form (slider plus typed percent) and the part is drawn with a ring at its hit size. The maintainer has not decided either.
  - **Nudge.** Counted in the same hundredths as X and Y: the arrow key moves 1, Ctrl 10, Shift 50, Ctrl and Shift together 100. There is no step chooser; the panel shows the step that applies while the keys are held. On a phone, tapping the centre of the nudge pad cycles the step through 1, 10, 50 and 100.
  - **Mirror.** Horizontal, vertical and four-way, as icons only in a small dock. These buttons are the only mirror control; a part has no "Mirror copy" switch of its own. With nothing selected the mode counts for new parts only. With a part selected, clicking a mode changes that part: its copies are added or removed to match. A part snaps to each active mirror line.
  - **Top left.** The tank's name and its current version. Tapping the name edits it. A Save button next to it writes the draft to the library. A tank that was never published shows "Not published". The role checkboxes are in the Save step, built together with workstream G's role rule; the stats show the player's values when "usable by player" is ticked. Align centre and Load tank are dropped.
  - **Past the edge.** A part may be put past the edge. It is marked invalid, and the tank cannot be saved until it is fixed.
  - **Shortcuts.** Delete, Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, Ctrl+A and Esc.
  - **On a phone.** No mini-map; a Fit button instead.
  - **In a run.** Editing during a run uses the same editor in a run mode: no Enter code, Share or Publish, and Back returns to the upgrade screen.
  - **Cost.** Each part's cost in GP and BP is clear next to the complexity bar.
  - **Tier 7 and 8.** The layout keeps room for them. Their GP and BP caps are set in step 12; today's cap of 100 BP stays in step 9.
- Full-window workspace with zoom and pan.
- Touch-friendly palette and controls. Today's 20-pixel palette rows are too small for phones.
- Drafts save automatically.
- **Live stats.** The bottom dock shows the overview of the tank's stats: the calculated tier, size and distance to the next tier, health, speed, turn rate, weapon points used and allowed, the level from which the tank can be used, and difficulty, updating as parts are placed (workstream K). Today's sliders for an enemy's life, reward and speed are removed.
- **Test** opens the arena with the current tank and returns to the editor exactly as it was, undo history included. Under the role rule (workstream G), a player-role design is driven, and an enemy-role design becomes the opponent of the player's last-used tank (the basic tank if there is none). An unfinished design says what is missing instead of failing.
- **Only your own tanks can be edited.** A subscribed workshop tank must first be copied to the library.
- **Publish** sends the tank to the workshop, in three steps (decided on 2026-12-07; see workstream G, "Publishing and versions"). The button arrives with workstream G.

Possible later addition on wide screens: editor and live arena side by side.

**Pull requests (proposed; UNCONFIRMED).** The maintainer decided how the editor behaves (section 2). The split below is the lead's build spec, not judged by the maintainer, and it replaces the earlier split. E1 (the stats the editor lacked), E2 (the editor session held by the frame) and E3 (drafts that save automatically) are merged and keep their numbers. Each row is one pull request. Until E21 the new editor is reachable only behind a development switch (`/editor?layout=new`, not linked from the game), so each one leaves `develop` working and the old creator stays the shipped one. No row changes simulation rules. The recorded runs are replayed in every row as a check, and the expectation is that no row re-records one (UNCONFIRMED: the lead's expectation).

| #   | Title                                       | Scope                                                                                                                                                                                                                                        | Depends  |
| --- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| E4  | Mirror groups in the rules                  | Off and three mirror modes: top-bottom, left-right and four-way. A group is a cycle of `twin` keys, so today's pairs stay as they are. A mode change adds or removes copies. The 3 px snap applies to each active mirror line. New positions are in hundredths. | none     |
| E5  | Placed-parts order rules                    | One row per mirror group. To top, to bottom, up one, down one, move to a place (drag) and delete, all acting on whole groups.                                                                                                                | E4       |
| E6  | Nudge, typed X and Y, rotation, scale, edge | X, Y and nudge steps in hundredths (1, 10, 50, 100), nudging in both directions. Whole-degree rotation and whole-percent scale from 25 to 300 %. A part past the edge stays and is listed as invalid; the save check refuses it.             | E4       |
| E7  | Redo                                        | A redo list beside undo, kept in the drafts; any new edit clears it. Older drafts still read.                                                                                                                                                | none     |
| E8  | View transform                              | Zoom, pan, fit to the tank and screen-to-tank coordinates, as pure functions.                                                                                                                                                                | none     |
| E9  | Editor frame (behind the switch)            | Three docks, top bar and stats bar in the game's style. Publish is reserved and greyed until workstream G; unwired buttons are disabled.                                                                                                     | E7       |
| E10 | Canvas                                      | The tank with tier rings and mirror lines, zoom and pan, a mini-map on desktop only, invalid parts outlined.                                                                                                                                 | E6, E8, E9 |
| E11 | Available tab and placing                   | Pill tabs, part cards with their GP and BP cost, search, the category pills, locked parts, placing by click or drag.                                                                                                                         | E9, E10  |
| E12 | Mirror dock for new parts                   | The icon-only mirror pill; with nothing selected, its mode is used for new placements.                                                                                                                                                       | E4, E11  |
| E13 | Selecting and the right dock                | Selecting whole mirror groups, several parts, marquee and drag. The right dock with X, Y, rotation and scale; the mirror pill acts on the selection.                                                                                        | E6, E10, E12 |
| E14 | Nudge pad and keys                          | The nudge pad, the arrow keys with Ctrl and Shift, the phone cycle, and the shortcuts Delete, Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, Ctrl+A and Esc.                                                                                               | E13      |
| E15 | Placed tab                                  | The placed-parts list front first, one row per group, search, synced selection, drag to reorder and the five-item menu.                                                                                                                      | E5, E11  |
| E16 | Name and saving                             | Tap the name to rename, the Save button, the "Not published" label, and Save refused while a part is invalid. The role checkboxes arrive in workstream G's role-rule row.                                                                    | E9, E13  |
| E17 | Phone upright                               | The upright layout: overflow menu, bars, canvas with a Fit button, the mirror pill and a bottom tab bar whose sheets hold every desktop feature.                                                                                             | E11 to E16 |
| E18 | Enter tank code and Share                   | Wires the two top-bar buttons to the code window and the share panel (workstream D).                                                                                                                                                         | E9, D4   |
| E19 | Test in the arena and back                  | The arena with the current tank, back with undo and redo intact; an unfinished or invalid design says what is missing.                                                                                                                       | E6, E9   |
| E20 | Editor follows the address                  | `?tank=local:<id>` opens a library tank; a tank that is not the player's own is view-only, with copy to the library.                                                                                                                         | D11, E9  |
| E21 | Switch over, run mode, "Tier" wording       | The development switch goes: `/editor` and the in-run Edit open the new editor, in its run mode there (no Enter code, Share or Publish; Back returns to the upgrade screen). Align centre and Load tank are not carried over. Every player-facing "class" in the editor's texts becomes "Tier". The old creator file stays but is unreachable.                      | E11 to E19 |
| E22 | Retire the old creator                      | Delete the old creator and its presentation modules, keep the rule modules, list each retired creator test with its replacement, and re-check the slice timing (`docs/delivery.md`).                                                         | E21      |

Workstream G's Publish in the editor depends on E9. The role checkboxes join E16's Save step in workstream G's role-rule row (decided on 2026-12-07). **UNCONFIRMED: note to workstream D.** The lead's reading is that D's twin links must read as "the next member of the cycle" and its position precision as hundredths; section 2 ("editor spec questions") records the reading.

### F. Test arena and quick play

**Test arena.** One field with no waves, upgrades or game over.

- **Opponents.** Spawn any tank marked usable as an enemy on demand (role rule, workstream G): built-in roster or library. Workshop tanks join when workstream G exists.
- **Damage.** A practice target that does not die and reports damage per hit, per second and in total.
- **Speed.** A live movement-speed readout with the tank's stats.
- **Controls.** Invulnerability, enemy fire on or off, restart, slow motion.
- **Linkable.** The address names the tank being driven and, if chosen, the opponent (section 4). The share button gives a link that opens the arena with the same published tank, so a player can ask someone to try it. A tank that is not published is tried by entering its code.

The engine already supports the core of this: a world can start with a chosen tank, and `spawnEnemy` in `src/game/simulation/world.ts` places a specific design at a point. A mode with waves and progression switched off is needed and has not been scoped.

**Quick play.** One click from the menu, the editor or a workshop tank starts a normal run with no setup. Every run begins as the basic tank and works up. Enemy sources are the ones used last time. On the menu, Play is quick play with the last-used sources, and a separate "Enemy sources" button opens the sources screen (decided on 2026-12-06).

- **"Play now" on a workshop tank** subscribes to it and starts a run. The tank appears among the upgrade choices when the run reaches a level where it can be used. Driving a tank immediately is what the test arena is for.
- **Starting as another tank.** A run that begins as a chosen or random higher tank is not quick play. It could be a separate mode later. The rules agreed for it: upgrades work as in a normal run from there on, and death drops the player to the built-in default tank one tier below.

### G. Workshop

**Browse (`/workshop`).**

- **Sorts.** Newest (first published), latest updated, most used overall and most used recently.
- **Layout (decided on 2026-12-07).** A card grid with a filter band on top. Cards load by endless scroll.
- **Filters.** Tier and type. The tier row has an "All" button, and Browse opens on All, showing the newest tanks of all tiers (decided on 2026-12-07; this replaces "the tier filter is required"). The type has three choices: Player, Enemy, and "Both" for tanks marked for both. One search box covers tank names and publisher handles. UNCONFIRMED: after the first visit Browse still remembers the tier looked at last, with All as the start.
- **Cards** show tier, the level from which the tank can be used, overall and recent use, and publisher. The library's cards show the same information (see "Library").

**Tank page.** Live drawing, stats, the list of versions, and the actions: subscribe, copy to library, open in editor (decision 179, 2026-12-09: the version shown opens as an unsaved draft held on the device, as a tank entered from a code does, and joins the library only when saved; no login needed), try it (arena), play now, fight it (arena, as an enemy), share and report. Each version has its own address. Decided on 2026-12-07:

- **Layout.** Editor-style docks, with the actions shown with hints.
- **Stats** include the part count and the point costs (GP and BP) next to the other stats.
- **Subscribe** becomes "Subscribed". Pressing it again unsubscribes, after a short confirm; unsubscribing is also possible from the library.
- **Report** takes one of four reasons (see "Moderation and removal").

**Publisher page (`/workshop/user/<id>`; decided on 2026-12-07: addressed by the publisher's ID, and the name may sit in a query parameter, which the server ignores).**

- The publisher's tanks as a card grid, one entry each however many versions, with the same sorts and filters (including the "All" tier button, which shows all of the publisher's tanks) and the publisher's totals: the number of tanks and the total uses. There is no 30-day figure.
- The author name on every card links to it.
- An owner can hide a tank. A hidden tank is reachable only by its link: it is left out of this page and also out of Browse and search, and subscribers keep it. UNCONFIRMED: it stays in packs, as before; the decision does not mention packs. (Decided on 2026-12-07; this goes further than hiding it from the page alone.)
- Publishers pick a unique handle the first time they publish: up to 32 characters, spaces allowed, and it may be changed freely. Discord names are not unique and some people will not want theirs shown.
- Authorship comes from the account, never from free text in a tank.

**Popularity.**

- **Use is the rating.** There are no star ratings. A tank's standing is how much it is played.
- **Two figures.** Overall use since publication, and recent use. Recent means the past 30 days (decided).
- **Versions share the figures.** A new version does not reset anything. If an update makes the tank worse or better, the recent figure shows it.
- **Easy to inflate.** A counter like this can be pushed up by a script. That is accepted for now. Cheap protections only: request limits per device and per address, a unique id per run so a resend is not counted twice, and a time limit on late offline reports. The work picks starting values for these limits and records them as unconfirmed (decided on 2026-12-06). There is no daily cap per device: each run counts once, as below.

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

- **Subscribed tank.** A reference to a workshop tank. It adds a read-only tank to the library and cannot be edited. It does not follow the latest version (decided on 2026-12-07): a new version shows as available, and the player compares it with the one they have and decides. The maintainer's reason: a very offensive new version should not appear in everyone's library by default.
- **Version picker (decided on 2026-12-07).** A subscribed tank has a button to pick a version, back to an older one or on to a newer one. When a new version was released that the player has not seen yet, the same button reads "Upgrade" and opens the same pop-up, which points out the new version. The game keeps track of whether the player has seen the newest version; it counts as seen when the player opened the picker. The pop-up is a horizontal, scrollable list of versions, newest on the left and oldest on the right. Each version is a column: the tank's picture at the top with the version shown in it, the change note under the picture, and the specs below, primary, secondary and passive first, then tier, health, speed, turn rate and the like, so that all versions compare in one view. A click on a version's picture switches to that version at once. Approved as drawn.
- **Library cards (decided on 2026-12-07).** The library ("My tanks") keeps the gallery style, and its cards show the same information as the Browse cards; there is no second card. Its tier row gets an "All" button before 1. The library lists the last changed or added tank first, own and subscribed tanks mixed (decided on 2026-12-08).
- **Copy.** The player's own tank with no link to the tank it was copied from. It can be edited and published as a new tank under the player's name.
- **During a run** the versions in play are fixed. An update takes effect from the next run.
- **Guest.** Without login the library is kept on the device. Clearing the browser's storage clears it.
- **Account.** With login the library is tied to the account and follows the player to other devices. When logged in, the device library and the account library sync by themselves (decided on 2026-12-08, "Library sync"): every save goes to the account too, a new device gets the account's tanks at login, and offline changes are sent when the device is back online. A browser holds one profile for now (decision 170), and that profile is the one that syncs.
- **First login (decided on 2026-12-06).** As part of account creation the game finds the local tanks of the profile (before decision 170, in all six profile slots; tanks are stored per slot) and asks whether to import them into the account. Each gets a placeholder name, `<username> tank 1` and so on, which the player can change. The `<username>` is the Discord display name, used once at import and not stored; the public handle is chosen at the first publish (decided on 2026-12-07). Import makes private, unpublished copies in the account; the local tanks stay in their profiles.

**Publishing and versions.**

- **Publishing is explicit.** A tank built in the editor is a private draft. Nothing reaches the workshop until its maker presses Publish. Publish is a flow of three steps in the editor, and afterwards the player lands on the tank's workshop page (decided on 2026-12-07). There is no "I understand" tick: a published tank can be hidden, so publishing is not permanent.
- **One tank, many versions.** Publishing again from a published tank adds a version (v1, v2, v3) to the same entry, so a page does not fill up with near-copies.
- **Versions never change.** Each published version is fixed for good. Older versions stay listed on the tank page.
- **Latest by default.** Cards and the tank page show the latest version. A subscription keeps the version the player has (see "Library").
- **Tier.** A new version can be a different size, so the tank is listed under its latest version's tier.
- **Limits.** A cap on new versions per tank per day. The work picks its starting value and records it as unconfirmed (decided on 2026-12-06). A further cap of 10 publishes a day per account, a server setting (decided on 2026-12-07).
- **Role boxes.** Both "Player" and "Enemy" start ticked, and at least one must stay ticked (decided on 2026-12-07).
- **Name and change log (decided).** The name belongs to the tank and is never renamed after publishing: a published name is permanent (decided on 2026-12-07). Each version can carry a short note saying what changed, and the tank page shows these notes as a change log. A tank name is up to 24 characters and a change note up to 140 (decided on 2026-12-07).

**Packs.**

- **Weekly top pack.** The most used tanks of the past seven days, 10 per tier, a server setting that only the owner can change (decided on 2026-12-07): up to 60 tanks across six tiers and 80 with tiers 7 and 8. One click installs it as an enemy source. Installing a pack subscribes the player to the pack's tanks as a group (decided on 2026-12-07).
- **Page (decided on 2026-12-07).** The weekly packs page is a poster of six tier columns, with this week's pack directly below the header. A ribbon goes back to previous weeks (all earlier weeks, scrollable; decided on 2026-12-08), with a button to jump straight back to this week. A pack is addressed by its date (`/workshop/packs/2026-12-11`), and the pack page has a Share button. Approved as drawn.
- **Role rule (decided; changed on 2026-12-06).** A tank can be marked usable as an enemy, usable by the player, or both: two checkboxes. Enemy tanks and player tanks follow the same pattern and the same stats. The pack ranks only tanks marked usable as an enemy. The same restriction applies everywhere a role matters: enemy sources and arena opponents take tanks marked usable as an enemy; driving, "play now" and upgrade choices take tanks marked usable by the player. A tank page offers only the actions its marks allow. Today weapons are registered by side (`src/game/simulation/tank.ts`) and the enemy roster skips player tanks (`waves.ts`), so a tank marked for both needs its own design there. How the marks enter the code and the build's identity, and what a tank marked for both does where one role is picked, are open (section 9).
- **Ranking.** By uses in that week where players chose the tank themselves. Uses that came from a pack are left out, or pack tanks would keep their place indefinitely. Ties go to the tank with the higher overall use since publication (decided). If that is also equal, the tank published first gets the place.
- **Which version.** The latest version of each tank at the moment the pack is built. The pack keeps that version whatever is published later.
- **Schedule.** A job builds the pack every Friday at 06:00 UTC, so it is ready for the weekend. Nobody curates it by hand.
- **History.** Every week's pack is kept and stays installable. A pack stores its own copy of each tank, with the name and publisher credit as they were that week.
- **Stats.** Tanks in old packs are calculated with the current stat formulas, like every other tank.
- **Advertised.** The game and the workshop show when a new week's pack is available.
- **Offline.** Installing stores the tank data on the device.
- **A new week (decided on 2026-12-07).** An installed pack stays as it is. A notice says a new week is out, and the player switches when they want. On switching, a dialog lists last week's tanks with a tick per tank, "keep", nothing ticked by default. Ticked tanks stay as the player's own subscriptions, the rest leave with the old pack, and the new week's tanks are installed. The auto-update option is dropped.
- **Thin tiers.** A tier with few used tanks gets a shorter list.
- **Later.** All-time, curated and themed packs use the same mechanism.

**Stats.** Tier, health, speed, reward and difficulty are calculated on the server with the same code the browser runs (workstream K). The server never trusts a value sent by a browser. The tier it stores for filtering is a cached result, recalculated when the formulas change.

**Moderation and removal.**

- **Roles.** One owner account, the maintainer's. The owner appoints and removes moderators.
- **Reports.** A report button on every tank. A report alone removes nothing. A moderator confirms it first. A report has one of four reasons and nothing else: Offensive name or note, Offensive drawing, Broken or unfair tank, Spam or copy. There is no "Other" and no free text anywhere in a report (decided on 2026-12-07).
- **The queue screen (decided on 2026-12-07).** The inbox is on the left. On the right is everything about the tank: the report's detail, a preview of the tank that can be opened, and the log. The log shows everything, newest first. "Open" opens the tank's workshop page in a new tab. A moderator can click a user to see their past removed tanks and past reports, with chips showing how many of their tanks were removed before and whether and how long ago they were banned. Removing a tank or banning a user requires a written reason by the moderator. Approved as drawn. How the queue works beyond this is not designed.
- **Bulk reporter (decided on 2026-12-07).** A moderator can dismiss all of a user's open reports and take away their ability to report (a "report block") without a full ban. A ban stays possible if they get around the block. Confirmed on 2026-12-08.
- **Bans (decided on 2026-12-08).** Bans live in their own table: one row per ban, with when it was given and whether it is active. An account may have several bans over time. An active ban blocks picking a handle, publishing, renaming or hiding a tank, and reporting (section 2, "What a banned player may do"); with no active ban the account may do them again. Unbanning ends the ban but keeps the row as history. A ban that was unjustified can be "removed": it disappears from the profile and from every moderation view, and the "banned before" chip does not count it. The row stays in the database, and the log shows the "banned" and "ban removed" lines to moderators (decided on 2026-12-08). There is no secret ban key (decision 167): an account erased while it has a ban on record keeps its plain Discord id, so the ban holds when the person logs in again (UNCONFIRMED: only a ban in force counts as "on record").
- **Removal hides, it never erases.** A removed tank disappears from listings, packs and link caches, and nobody but the owner can reach it. Its data stays on the server.
- **Everything can be undone.** Every moderator action is logged with who did it and when. The owner can restore one tank, or undo everything one moderator did in a period, in case an account is misused or taken over.
- **Limits of removal.** Copies already installed on a device cannot be recalled; the game drops them the next time it is online.
- **Account deletion (changed on 2026-12-07).** Supported, because the server stores personal data (a Discord id and a handle) and European privacy law lets people have theirs erased. A deletion is always a soft delete, in case the person wants to return: the account is kept, its username is released at once (the old name is kept privately so it can be given back; as built, since decision 167 dropped the secret key, it is kept as it was in a column no route returns: UNCONFIRMED), and its tanks stay, shown under "deleted user". A returning person gets everything back: the old username if it is still free (otherwise they pick a new one), the private library and their name on the tanks they published. Real erasure happens only on request, through Discord: the owner wipes the Discord id, and the person can then not return to that account. Erasure removes the Discord id and the private library; published tanks stay under "deleted user" and reports the person filed stay without a name. A ban survives erasure: the plain Discord id of an account with a ban on record is kept (decision 167; before that, a keyed hash), and the privacy page says so. This is the one case where something is truly erased, and only on request.
- **Bans and appeals (decided on 2026-12-06).** A ban stops publishing and reporting, not playing or browsing. An appeal goes through the Soap Tank Discord server.
- **Terms.** A statement of what a publisher agrees to, including that a published tank can be hidden, so publishing is not permanent (row "Publish: the \"I understand\" tick", section 2). Publishing opens with placeholder terms (decided on 2026-12-06); the final terms come with the public launch (section 8, step 11).
- **Name filter (decided on 2026-12-07).** A tank name or handle that hits the filter is refused on the spot. Nothing is queued for moderators.

**Data.**

- Stored: users (Discord id, handle), tank versions, reports, use counters, packs. Store as little Discord data as possible.
- Publishing and reporting need login. Browsing, subscribing and playing do not.

**Existing hook.** `CommunityTanks` in `src/game/services/extensions.ts` (search, publish, rate) is the stub the workshop client replaces.

### H. Community tanks in a run

**As enemies.** The engine already accepts custom enemy designs per run. A wave asks for an enemy by rule: tier, weapon and body points, difficulty, speed, reward, support role and health (`matchesRule` in `src/game/simulation/waves.ts`). Where a custom tank matches a rule, the game today picks it or a built-in one at even odds, behind one switch (`UnitRoster`). Soap Tank replaces the switch with an **enemy sources** screen:

- **Sources.** Toggle the built-in roster, the library, each installed pack and, as one source called "Subscribed tanks", the subscribed tanks (off until ticked, like the others; decided on 2026-12-08). A subscribed tank marked Player and Enemy joins the enemies when that source is on, and a restarted run after an app update keeps every chosen source. Layout (decided on 2026-12-07): two panes, the sources on the left and a live tier chart of the enemy pool on the right.
- **Mix.** Built-in only, mixed or community only. In mixed mode a wave picks uniformly from all matching tanks in the pool, community and built-in alike. This replaces today's even odds per pick (decided on 2026-12-06).
- **Per run.** Chosen when starting a run and fixed for that run. Play starts with the last-used sources; the "Enemy sources" button on the menu opens this screen (workstream F, "Quick play").
- **Gaps.** A wave whose rule no enabled tank matches must fall back to a built-in tank. Today a missing match can cut a wave short.
- **Stat changes move tanks.** Because waves pick by stats, recalculating stats (workstream K) changes which tanks fit which waves, not only how tough they are. Step 6 widens the wave bounds so that every rule keeps its built-in tanks (section 2, decided on 2026-12-03); the new stats and bounds still decide which other tanks qualify.

**As the player's tank.** The upgrade screen is rebuilt.

- **Today** it offers at most three tanks: one default each for the tier below, the same tier and the tier above (`getOffers` in `src/game/simulation/world.ts`).
- **Soap Tank** makes every tank the player can use at the new level available: built-in tanks, their own tanks and subscribed workshop tanks. There can be many, so the screen needs grouping by tier, scrolling, and both search and favorites (decided on 2026-12-06). It does not show them all at once; see "Layout" below (decided on 2026-12-07).
- **Layout (decided on 2026-12-07; changed from showing every tank at once).** Showing every tank at once is too much. A Suggested section comes first, and the full list sits in a separate Browse panel. Where the search and the favorites sit in that layout is not decided. Suggested is a mix with no toggle: mostly the player's favorites, plus one or two random usable tanks. It shows 4 tanks: up to 3 are usable favorites and at least 1 is random; empty favorite slots are filled with random usable tanks, and a player without favorites gets all random. With more than three usable favorites, a seeded random three show. The current tank is left out. The suggestions use their own seeded generator, not the run's main stream, so recorded runs keep their path. Favorites are stored per profile slot, and the profile save gets a new version. The screen fills the whole view, not the old 550×450 box, and Browse rows only pick a tank (editing goes through the Edit menu). All decided on 2026-12-07, see "Decided on 2026-12-07, for step 9 (upgrade screen)".
- **Cards (decided on 2026-12-07).** A card shows the tank's primary, secondary and passive weapon by full name, as today's screen does, which the first mockups had lost. The label is "Tier", never "Class".
- **The in-run Edit menu** shows the same full list as the new upgrade screen (decided on 2026-12-06). Whether it also gets the Suggested section is not decided.
- **Usable** means the tank is marked usable by the player (role rule, workstream G), its tier is unlocked, its weapons are unlocked and its weapon points fit the level's budget.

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
- **Mockups for new screens.** Every new screen gets mockups that the maintainer judges before it is built: 4 variants for the editor (workstream E), 2 for each other screen, such as the enemy sources screen, the upgrade screen and the workshop pages (decided on 2026-12-06). New screens follow the style the game has today: the first mockups of the enemy sources and upgrade screens were rejected for looking completely apart from the bubbly feeling of the current game (decided on 2026-12-06). Three rounds on 2026-12-07 chose the enemy sources layout, the upgrade screen layout and the editor layout (section 2, "Decided on 2026-12-07, for step 9 (mockups)").
- **Works without the backend.** The game, the editor and installed packs keep working when the server is down or the device is offline.
- **Name and rights.** Soap Tank lives at `soaptank.wijma.cloud` (section 3; `soaptank.net` is not owned). The name and the documents are Soap Tank's own. The stand-in artwork still uses part names, texts, layouts and colors taken from the original game (`NOTICE.md`), and those stay for now by decision. Before the public launch come the artwork overhaul and the terms under which players publish tanks.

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

   Pull requests of later sub-steps that depend on nothing earlier may run alongside D. Each still merges on its own (decided on 2026-12-06).
10. **I. Further gameplay:** tiers 7 and 8, then the endgame.
11. **Public launch**, the release on `soaptank.wijma.cloud`: the artwork overhaul, the publishing terms, and feedback from the game (L1 and L2) covered by the privacy page.
12. **Later:** link preview images, community-made bosses, difficulty levels.
13. **Common UI elements:** design one common set, build it, and move every screen to it (also the original-artwork screens). This is the last step of the plan (decided on 2026-12-08, section 2, "Decided on 2026-12-08, for step 9 (common elements)"), done at the end to give it more time. Its scope: one set of common elements (the 17 of the inventory: Button, Orb, Chip group, Tag, User pill, Screen header, Tier picker, Tank card, Tank row, Choice row, Panel, Dialog, Text field, Slider row, Menu, Notice, Stats), and every built screen moved to it: the editor, the upgrade screen, enemy sources, the library and the menus, and also the screens drawn after the original artwork (settings, pause, win, tank info, HUD), so the same elements are used everywhere. The recorded input is the four rows "Common elements", "No information lost", "One look" and "Button". Step 9 does not wait for it: the workshop is built in step 9 from the approved mockups and reuses the elements that exist.

**J. Own artwork and sound** runs alongside from step 6: the stand-in artwork stops being a fallback, own sound effects and music replace the placeholders, and new parts get artwork as they are added.

**L. Feedback from the game** starts after step 9.5 (the backend) and is needed before step 11: a Feedback button in the menus and the pause panel sends the player's message, a picture of the game, the save and game details through a route on the backend to issues in the private repository `ianwijma/soaptank-feedback` (L1 text reports, L2 attachments). A triage agent, run by hand, groups new reports into issues in `soaptank` and links both ways (L3). An in-browser recording from the last checkpoint comes later, after L3 (L4). The plan is in `docs/feedback-plan.md`.

Delivery follows `docs/delivery.md`: small pull requests, each merged into `develop` on its own after a second review.

## 9. Open questions

**Undecided, needed later:**

- How tiers 7 and 8 open after the first boss: together, or tier 8 at a later level (section 2, workstream I).
- How link preview pages are routed on the same site address (workstream D).
- Tank roles (workstream G, "Role rule"): the two role marks are built (they are in the code and the build's identity, and the Save step has the two boxes; workstream D's sentence "a build is made for one role" is out of date), but how "the same stats" relates to the player health factor per tier (section 2, step 6) is not decided, and what a tank marked for both does where one role is picked is only partly settled. Settled: a player's own both-role library tank is an upgrade choice and also fights as an enemy, as a subscribed one does (maintainer, 2026-12-09, row "Both-role library tank"). Only read, not confirmed (section 2, "How the items were read (step 9)"): the arena decides by role for "Fight it", and Publish starts from the boxes.
- Whether old codes from the original game equal today's format (workstream D, "Today's codes"). Left open on 2026-12-07: the format is very probably the original game's and such a code already converts, but no player-made code from the original game exists in the repository to prove it. It stays unconfirmed until real codes turn up (for example in the workshop beta).
- The GP and BP caps for tiers 7 and 8 are left to step 12 by decision (section 2, "Decided on 2026-12-07, for step 9 (mockups)"). Step 9 keeps today's cap of 100 BP.
- The real terms text. Publishing opens with placeholder terms (section 2, "Decided on 2026-12-06, for step 9"); the placeholder terms and the privacy text are in the game, and the final text comes with the public launch (step 11).
- Questions of the step 9 build that nobody answered: whether a subscribed pack tank should leave its pack when the version already held is picked again, or on a repeat Subscribe; whether the owner may delete their own account (a soft-deleted owner or moderator reads as a plain player); whether the owner's lookup by Discord id should be logged; whether the old username of a deleted account may stay readable in the database (decision 73 said scrambled); which profile stays when a broken slot and a healthy one meet during the move to one profile; and whether names are trimmed on save (the old editor kept spaces).

**Proposed, not yet confirmed:**

- The store texts and tags (section 3).

**Left for implementation:**

- The piñata tank's exact health and speed are left for implementation (it no longer counts toward or breaks the wave rules since step 9, row H2). The XP pull of a cleared field waits for a living piñata (decided 2026-12-06, see "2026-12-05: Piñata tank").

**Step 9 close-out (audit of 2026-12-08, on `develop` at `018b036`).** Step 9 is not recorded as done, because the audit found rows that are not built. The step's pull requests are #159 to #324. In place: workstreams D (the card renderer, the new code, hit sizes, the built-in tanks on the new code, the code window, the address), E (the new editor of E4 to E23, with the old creator and the viewer deleted), F (arena opponents, damage per second, enemy fire and restart, quick play from the menu), H (enemy sources, no short waves, usable tanks, the new upgrade screen), the backend (security design approved, login, roles, backups, monitoring, the container, the deployment steps) and G (the workshop pages, publishing, subscriptions and the version picker, use counting, roll-ups, weekly packs, moderation, bans, deletion, the library sync, terms and privacy pages).

- **Not built (found by the audit).** The menu has no "Enter tank code" button (the question of its place and symbol was never answered). A pasted workshop reference is read by `readPastedTank` but the code window never calls it, so it does not open the tank's page. The library and arena windows have no "open in editor". The Share button in My tanks, the editor and the arena always offers the code and says the tank is not published, even for a tank that is published, so these three give no link to a published tank, and the arena has no share link (the workshop's tank and packs pages do share a link). The arena address has no `enemy=`. There is no quick play from the editor. The enemy sources screen still shows an "Installed packs" tile that says "Coming with the workshop". A new week's pack is advertised only inside the workshop, not on the menu. Only the account's cap of 10 publishes a day exists, not a cap on new versions per tank per day.
- **Re-records.** Only pull request #233 (the built-in tanks on the new code) re-recorded a run: `bot-seed-17`, because the fingerprint hashes the part keys as text and the keys change, and number rounding to the code's units moves the rules at frame 194. The two new recordings of #182 (mixed and community-only) are additions. Eleven other stored runs already stopped matching and were not re-recorded.
- **Recorded runs are off.** Frame-exact replays are switched off in CI and in `bun run check` (issue #145). They were not run in this step, so the tests of the plan for source mixes exist as recordings that nothing replays.
- **Known flaky tests.** `mixed mode picks uniformly from the matching tanks, saved and built-in alike` (a 5-second timeout, failed on about one in eight develop runs, always passes on rerun, no issue yet); browser slices run close to their 15-minute limit (issue #142; slice 4 took 13 minutes in a recent run); `e2e/tactical-hud.spec.ts` (issue #158) and the binding refusal in `e2e/mobile-page.spec.ts` (issue #156) are set aside with `test.fixme`, and so is the menu background sample in `e2e/wide-view.spec.ts` (issue #167, closed). `journey-play` and `body-size` are still on the step 8 list. `creator-alert` and `creator-guide` are gone with the old creator.
- **Checks left open.** The maintainer's real-device check of the editor's touch controls, of large tanks and of large enemy sources on the iPhone; the fullscreen check from step 8; a played session of step 9 reported by the maintainer (none has been reported); a real Discord login (only a stand-in Discord was used in tests, and the application's keys were never given to the work); going live, which the maintainer's homelab agent does (DNS, tunnel, Cloudflare rules and token, homelab secrets, volume and backup folder, decision "Going live"); the readings under "How the items were read (step 9)".

Decided on 2026-12-03 and recorded in section 2: what happens when health reaches zero at the lowest level, what editing the tank in a run keeps (health and growth), the boss trigger (level 6 with the growth bar half full, on the first crossing into a field not visited before), the Back button of the edit menu, health from weapons, the player health factors and the lowest player health, speed from size alone at the start, the widened wave bounds, the stats panel of today's creator, and the profiles (six slots, the selector, broken profiles and the `.soapprofile` file).

Also decided for step 7 and recorded in section 2: no aim limit for now, how much of the field is shown, the draw size and its steps, no Quality setting, at most 60 frames a second, what counts as a phone, the bars on a phone and on a narrow view, the dim behind the panels, the removed pause placeholder, key hints, About and page header, the second review during step 7, and which screens fill the window.

Also decided for step 8 and recorded in section 2: the movement rule, the most recently used device, stick aim and teleport distance, where handling values are shown, the map key, refused conflicting bindings, gamepad rebinding, who sees touch controls, the secondary-fire button, how aim assist values are set (the starting values themselves are unconfirmed), portrait, separate volume sliders, app icons, the update notice, IndexedDB for run saves, what a run save is, pickups at a field clear, Continue, what makes a save no longer match, the arena mode (a World option), the basic arena, the `/arena` address, graphics context loss, audio after a tab switch, the iPhone silent switch, the restored position, the tanks and avatar library stored in a save, the installed app display mode, asking before a new game replaces a save, page zoom, what a run save leaves out (the player's own effects, uncollected bubbles) and keeps (allies), a save belonging to its profile, Duplicate and Download leaving the run save out, who does the second review, two devices in the same instant, that the volume sliders replace the on/off switches and what they are called, Escape while rebinding, leaving the hotkey menu, what the map key opens, an older profile that already uses a key that a new action has as its default (the old binding wins), pushes ignoring the speed cap, longer coasting after a diagonal push, the right-click menu on the game stage, the pointer on the menu for actions without a key, where the update notice shows, Efficiency Mode and volume, sticks giving only a direction, the gamepad in menus, the portrait pause button, the large map in portrait, settings, tank info and the start screen in portrait, the arena field edge, zero health in the arena, the damage target, what the pointer for actions without a key looks at, the gamepad teleport with the aim stick at rest, the tank hidden behind settings and tank info in portrait, the New game button, a damaged saved run, the arena panel, arena slow motion, the arena menu button, hints on controls that act on tap, the touch secondary-fire button resting at a fixed spot, the Swap sticks setting, aim assist and the arena damage target, aim assist and teleport, where the aim assist switch sits, separate touch and gamepad aim distances, the save after a game update (Continue with a notice, replacing the old save without a confirm, tanks from the profile, the same enemy choice), a save from a newer game version, the arena panel while a touch stick is held, the word "Click" in hints on touch, creator hints on touch, and the hold time for hints.

Also decided for step 9 and recorded in section 2 ("Decided on 2026-12-06, for step 9"): the tank code format, import of old codes, the address spellings, tank roles as two marks, mockups for new screens, the look of new screens, the editor layout, quick play and the "Enemy sources" button, mixed-mode weighing, search and favorites on the upgrade screen, the in-run Edit menu, no VPS and its cost, backend hosting in the homelab, the backend domain, self-hosted error reporting and uptime, where the backups go, placeholder terms, the guest library at first login, bans and appeals, who picks the limit numbers, and the allowed overlap in the step 9 order.

Also decided for step 9 on 2026-12-07 and recorded in section 2 ("Decided on 2026-12-07, for step 9 (mockups)"): the style of the mockups, the enemy sources layout, the editor on a phone, the editor tools, the mirror modes, the editor layout, no layers and the placed-parts list with its menu, several parts selected, the point caps of tiers 7 and 8, the upgrade screen layout and cards, the suggested tanks and the word "Tier". The scale control and the nudge steps first decided that day were replaced by the answers below.

Also decided for step 9 on 2026-12-07 and recorded in section 2 ("Decided on 2026-12-07, for step 9 (editor spec questions)"): the Save button, the "Not published" label, the role checkboxes in the Save step, renaming, the editor in a run, the scale control back with its 25 to 300 % range, the category names, dropping Align centre and Load tank, no mini-map on a phone, the mirror buttons as the only mirror control, X and Y in hundredths, the nudge steps 1, 10, 50 and 100, parts past the edge, the shortcuts, snapping to each active mirror line and the rotation input.

Also decided for step 9 on 2026-12-07 and recorded in section 2 ("Decided on 2026-12-07, for step 9 (upgrade screen)"): the 4 Suggested tanks and how they are filled, favorites per profile slot, the suggestions' own seeded generator, the upgrade screen filling the whole view, a seeded three of many favorites, the current tank left out, and no Edit button on Browse rows. In "(hit size)": a hit size per part, from 100 % to 500 % of the art for player-made tanks (the built-in tanks alone may carry smaller values), for any tank, with a control and a sign in the editor. In "(security)": the session lifetime, open public reads, previews without login, the API host `api-soaptank.wijma.cloud` and no domain move, who may ban, secrets by the homelab's method, soft deletion of accounts with erasure on request, a ban surviving erasure, no IP addresses kept, the privacy page with login, the display name used once at import, and two-step login for moderators and the owner.

Also decided for step 9 on 2026-12-07 and recorded in section 2 ("Decided on 2026-12-07, for step 9 (workshop)"): the layouts of the workshop pages, publishing in three steps, the moderation screen, Browse with an "All" tier button, search, the type filter and endless scroll, what a subscription is (no automatic update) with the version picker and the "Upgrade" label, the publisher page by ID and its totals, hiding a tank, never renaming a published tank, weekly packs by date with installing as a group subscription and the switch to a new week, library cards, the publisher handle and the publish lengths and daily cap, no "I understand" tick, the four report reasons, a written reason for a removal or ban, the report block for a bulk reporter (confirmed on 2026-12-08), and the name filter. Added on 2026-12-08: all earlier weeks in the packs ribbon, the library order, the table of bans with their history, and removing an unjustified ban. Also decided on 2026-12-08, in "Decided on 2026-12-08, for step 9 (common elements)": one set of common UI elements, built later in step 13 (it does not block step 9). Decisions 150 to 171 are in "Decided on 2026-12-08, for step 9 (workshop entry, editor follow-ups, going live)": the workshop entry buttons, subscribed tanks as an enemy source, the owner's lookup by Discord id, the editor follow-ups, the appeal link, going live, the pack tank a player changed, no secret ban key, the library sync, both roles on a brand-new tank, one profile per browser and the profile name in the account window.

Also decided, and recorded in the sections above: Soap Tank never reads another game's files, music included, and gets its own music; the data in `src/game/data` is hand-maintained source; a use counts once per run, with no daily cap per device; the role rule (workstream G); the license is `AGPL-3.0-only`; no contributor agreement for now; full health after an upgrade, with survival of several hits tuned later rather than guaranteed now; tiers 7 and 8 open only after the first boss; the built-in tanks are converted to the new format (workstreams D and K); no trademark search for the name.

The smaller proposals were all confirmed: the 30-day recent window, the aim-reach limit, names with a per-version change log, and weekly-pack ties going to the tank with the higher overall use. The aim-reach limit was replaced on 2026-12-03: there is no limit for now (section 2).

Left for the implementation phase, by decision: the balance between tiers, the size and weapons of tiers 7 and 8, the design of the bosses and special fields, and how the report queue works beyond the screen decided on 2026-12-07.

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
- Whether old codes from the original game equal today's tank code format, so that the import of today's codes reads them too (workstream D). Only the 75 built-in codes are evidence; no code made by a player of the original game is in the repository.
- Login with a real Discord account: the login, the sessions and the roles are tested only against a stand-in Discord and in-process servers. The backend has not run outside tests, and going live (DNS, tunnel, Cloudflare rules and token, homelab secrets, volume and backup folder) is the maintainer's homelab agent's job.
- A played session of step 9: the maintainer has not reported one, and the editor's touch controls, large tanks and large enemy sources have not been tried on a real phone.
- Recorded runs: frame-exact replays are switched off (issue #145), so nothing replays the recordings of step 9 (the re-recorded `bot-seed-17` and the two source-mix runs).
- Whether "Soap Tank" is free in the trademark registers (not searched, by decision).
- Whether the kept content may be published under these terms. No legal review has been done.
- itch.io's current tag list and Discord's length limit for a server description.

Verified in step 7: no rule treats off-screen enemies as inactive. Non-player tanks are deactivated by the field radius, projectiles by a radius and AI ranges are world distances; the only off-screen test is the radar's. Pixi 8.22 runs a filter at resolution 1 by default, and a filter stack at its lowest filter's resolution; fixed in #75.
