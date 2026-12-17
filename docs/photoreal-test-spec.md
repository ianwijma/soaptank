# Photoreal playable test: spec

Status: proposal (2026-12-17). Answers open question 1 in `docs/open-questions.md` with "a small playable test behind a switch".
Follows decisions 137-143, 157, 170-194 (`docs/decisions.md`; 189-191 are the coordinator's answers worked in below; 194 picks the rendering route). Lab sources: `design/photoreal-lab/README.md`, `live/FEASIBILITY.md`, `live/journeys/journeys.js`.

## 1. Goal

Let the user play the photoreal look in the real game on their own phone and judge look and speed at depth 0, 20, 40 and 60.
Without the switch the game, its download and its tests stay exactly as today.

## 2. The switch

- URL parameter `?photoreal=1` (any page that starts a run). Read once at boot in `src/game/core/app-frame.ts`, kept in `sessionStorage` (`soaptank.photoreal`) so in-app navigation keeps it; `?photoreal=0` clears it.
- Not a setting, not in the profile, not in `Look` (`core/types.ts:426`). Settings, menus and HUD are untouched (decision 188 applies only to a real build).
- Code: everything lives in a new folder `src/game/render/photoreal/`, loaded with one dynamic `import()` inside the switch branch in `pixi-renderer.ts`. Assets live in `public/photoreal/` and are fetched only by that module. Without the switch: no extra chunk, no extra request (checked by an e2e test).
- Extra parameters (only with the switch): `depth=0|20|40|60` (start depth, see 7), `film=shader|sprite` (rendering route, see 3; default `shader`).

## 3. Rendering route (decided: B, live film shader; A is the fallback)

Decision 194: the live film shader (route B) is the default. The phone speed page (`design/photoreal-lab/live/phone-test/`) held 60 fps with 400 live-film bubbles on the user's iPhone; slower phones were not measured. Baked sprites (route A) stay as the fallback: when WebGL2 is missing, when a shader fails to compile or link, and with `film=sprite`. Package 8 builds B; package 3 is the fallback and is kept simple.

| | A. Baked sprites + light by alpha | B. Per-tank film shader (lab route) |
|---|---|---|
| How | Blender-baked Soap film bubble frames (transparent film, rim, highlight) in one atlas; 2 Sprites per bubble like Dewdrop today (`tank-view.ts:76-126`); world light sets the film/highlight layer alpha (no colour tint, so 157's reason holds); blue/pink baked in | One `Mesh` + custom `Shader` per tank over its bounds, bubble data in a uniform block; needs a half-res blurred background `RenderTexture` |
| Draw calls | Same as today: one atlas, auto-batched; about 3-6 per frame for tanks | 1 per tank + 2 blur passes; 40 tanks = 40+ calls |
| Phone (measured) | Fill rate as Dewdrop today | iPhone (iOS 18.7, Apple GPU): 60 fps with 13, 80 and 400 bubbles on the phone page; slower phones not measured |
| Look loss | No shared walls, no lensing, wobble only as squash/skew, dent as sprite squash + ripple overlay | Full lab look |

- Efficiency Mode: route A only (forces `film=sprite`), no wobble, no ripple animation, background without cross-fade (nearest key image), max 12 tiny bubbles per pop/journey. Journey length unchanged.
- Reduced motion (`reduced-motion.ts`): no bubble wobble in fights, no dent/ripple, pops are a fade. The journey plays in full, same length and animation (decision 190). Kept separate from Efficiency Mode.
- Route B falls back to A when WebGL2 is missing or a shader fails to compile or link; the readout then shows route A and the reason.
- Route B keeps every shader under WebGL2's minimum of 224 fragment uniform vectors (iPhone and low-end Android promise no more).

## 4. Longer journey: planned transit length in the sim (switch only)

The game keeps running during the journey (decision 189); pausing the world is out.

### 4.1 What runs during a transit today (`simulation/world.ts`)
Each step while `world.transit` is set: `stats.frames++`, `tickActiveFields`, `pollEffects`, `tickTransit`; `tickAvatar` is skipped (`:966-974`).

| Thing | During transit today |
|---|---|
| Old field and next field | Both tick fully (`:1093-1097`); other fields only animate |
| Enemies | Move and aim; their new shots are declined (`:305-307`, `weapons.ts:433`) but the cooldown resets, so shots are lost |
| Enemy bullets in flight | Keep flying and can hit the player (`projectiles.ts:124`); no transit invulnerability |
| Player bullets in flight | Keep flying in the old field |
| Player fire, secondaries | Blocked (`stopShoot`, `:1016`, `:2055`) |
| Player status and timers | Frozen (in `tickAvatar`): stun, jam, ink, weaken, infection damage, shield regen, gun counters, hurt counter. Still running: `sticky` (`:1044`), `secondaryCounter`. No life regeneration exists |
| World timers | Wave-arena timer skipped (`:1126`); pickups collectable in both fields, no expiry; `visited` written at jump start |
| Arrival (`:2110-2145`) | Shield zeroed, gun counters reset, control back; no spawn protection; next field's enemies have moved the whole transit |
| Randomness | Enemy movement draws from the rule RNG each step, so transit length shifts all later randomness |

### 4.2 Smallest rule change
1. New run option `journey: true`, set only by the switch, passed to the `World` constructor (`:587-612`) and written in the replay header only when set (`tools/recorded-runs/codec.ts:140-157`, same pattern as `arena`). Not in checkpoints, profile or tank codes; a restored run takes it from the switch again (no checkpoint can be taken mid-transit, `checkpoint.ts:249`).
2. With the option, `jump` stores `plannedSteps` and `start` in `Transit` (`:137-145`). `plannedSteps = JOURNEY_STEPS[min(d, 60)]`, an integer table (350 at d 0 to 75 at d 60) generated from `journeys.js:32-37` (7.0 s to 1.5 s, smoothstep) and committed, so no float curve runs in the rules. `d` = rule distance of the field being left (`floor(hypot(col,row))` with `exact-math.ts`).
3. With the option, `tickTransit` places the avatar at `start + (target - start) * smootherstep(age / plannedSteps)` and ends at `age == plannedSteps`, exactly on `target`. Straight line, heading unchanged (decision 187).
4. With the option, the next field only ticks during the last 55 steps of the transit (today's length), so arrival looks like today (handling of effect 3 below).
5. With the option, `sticky` and `secondaryCounter` are frozen during transit like the other player timers (effect 4).
Without the option every branch is skipped, so replays, recorded runs, saves, tank codes and all crossing tests (`tests/crossing-order.test.ts`, `world.test.ts:401-406`, `field-runtime.test.ts:232-235`, `e2e/crossing.spec.ts`) stay identical. The renderer reads `transit.age / plannedSteps` to drive the Pinch off journey; the variation seed is hash(run seed, col, row), render-side only.

### 4.3 Gameplay effects of a longer transit

| # | Effect | Suggested handling |
|---|---|---|
| 1 | Enemy shots are lost for up to 7 s instead of 1.1 s | Keep; it is only lost enemy fire |
| 2 | Enemy bullets already in flight (homing too) can hit the player, who now lingers near the old wall longer (slow ease start) | Keep as today: bullets in flight can hit, no new enemy shots (decision 193) |
| 3 | Next field's enemies move for up to 7 s and can gather at the arrival point; no spawn protection, so shot on arrival | Next field ticks only in the last 55 steps, about 1.1 s (4.2 step 4, decision 192) |
| 4 | Free cooldown: `secondaryCounter` charges and `sticky` wears off during the journey | Freeze both with the option (4.2 step 5) |
| 5 | Free regeneration or reload | None: shield regen and gun counters are frozen and reset on arrival as today |
| 6 | Old field keeps fighting while the player leaves (enemies regroup, pickups stay) | Keep; the player does not return mid-transit, and orphaned fields only animate after arrival |
| 7 | Status effects on the player (infection, stun, weaken) | Frozen as today; no extra damage or cure from a longer journey |
| 8 | Run time (`stats.frames`) grows by up to 5.9 s per crossing (centre-to-edge run about 258 s vs 66 s) | Keep counting; used only for display and arena/practice damage. No time-based scores or drops exist |
| 9 | Pickups on the path | Same straight path as today, so same pickups |
| 10 | Rule RNG shifts after the first crossing | Fine: deterministic per option; a switch run is a different run, recordings say so in the header |
| 11 | Quitting mid-journey | No checkpoint during transit (today too); the window is longer. Keep |
| 12 | Boss trigger, wave arena, field visit | Unchanged: written at jump start; test arena skips `jump` |

## 5. Popping and health (no rule or hitbox change)

- Enemies: `degradeTank` already hides bubbles (type < 2000) as damage grows and shows them again on heal (`simulation/degradation.ts:37-78`). The test pops a bubble (rupture, droplets, tiny bubbles) when it becomes hidden and re-grows it (fade + swell) when it comes back. This applies to every enemy. Permanent loss exists only for seeker carrier 4013 (`projectile-contact.ts:94-103`; enemies E10000032, E10000042, E10000050, E10000070, E10000073): its bubble pops and the gun falls loose and fades.
- Core gun bubbles (parts type > 2000) are never hidden by the rules, so they never pop in the test (except 4013 above).
- Player (visual only, decision 178): `popped = floor((1 - life/maxLife) * (bubbleCount - 1))`, never the last bubble, never a gun bubble. Order: outermost bubble first (distance from tank centre), ties by part index, so the same tank always pops the same way. Heal re-grows in reverse order. With 1 bubble (starter A10000063) the bubble thins and trembles below 50% instead. Use the existing `?tank=` parameter (`app-frame.ts:65`) to test a bigger tank.
- Hitboxes: unchanged (`core/art/tank-shapes.ts:66`). Known mismatch kept: a hidden or visually popped bubble may still take hits.

## 6. Assets

No download budget exists in the docs; memory budget is 256 MB of artwork (`v2-plan.md:162`). Test budget: download below 20 MB (decision 200), graphics memory up to 512 MB as the working limit (decisions 203, 204), aimed at high-end phones and desktop first; all lazy, and per-weapon gun assets load only for weapons in play or about to come and are freed afterwards, so a long run does not grow (iOS Safari reloads a page that uses too much memory). The readout shows the estimated graphics memory. Quality bar (decision 199): it must look like an actual game, not a mobile or browser game; looks come before download size. Drawing (decision 201): render live by the engine where possible, a sprite only where live is not possible. Efficiency Mode and route A stay the light version.

| Asset | Content | Format, size | Download | GPU |
|---|---|---|---|---|
| `public/photoreal/bubbles.webp` + `.json` | Soap film bubble, 5 size classes (radius 12-192 art px, as Dewdrop), blue and pink, 2 layers (film body, rim + highlight); Core gun collar per size class; 6 tiny-bubble and 4 droplet frames | 2048x2048 WebP with alpha, q 80; JSON frame map like `dewdrop-atlas.ts` | ~0.7 MB | 16 MB |
| `public/photoreal/reef-0.webp` ... `reef-3.webp` | Reef to abyss key images at world light 1.0, 0.66, 0.33, 0 (Natural colour, our own coral, decision 184), pre-blurred | 1536x1024 WebP q 75 | ~0.9 MB | 2 resident x 6 MB |
| `public/photoreal/arena-film.webp` | Giant-bubble film strip for the arena edge, wraps around the circle | 1024x64 WebP | ~0.04 MB | 0.25 MB |

| Gun models, one per weapon part (decisions 196, 197, 201) | 75 guns, each its own model and textures (no shared gun textures); first route: live 3D models (`.glb`, quantized positions/normals/UVs, colour + normal + occlusion/roughness/metal maps, side-colour accent as vertex attribute `_ACCENT`); fallback: one sprite frame per part ID in `public/photoreal/guns.webp` + `guns.json` (same format, frame per part ID) | glb + WebP maps; WebP atlas | to be measured, within the 20 MB | per weapon loaded, freed when out of play |

Gun art (decisions 196, 197, 201; replaces "no new gun art"): each weapon part's gun hangs inside its film bubble and is seen through the film (film reflection and highlight over the metal, shading by depth light), with no pink wash on the steel: only the accent takes the side colour. Live route: drawn in Pixi's WebGL2 context with a small mesh shader, metal reflections from one environment map, light by depth, turning with the aim, recoil on firing; no second canvas, no new 3D library. The barrel leaves the bubble through the collar and turns with the part's aim (`FILM_ANGLE` + barrel heading of `collars.ts`). Lookup per part ID from the table, nothing hard-coded per family. Behaviour-mark parts with no gun (6001-6005) and any part missing keep today's gold ring; the sprite is the fallback for route A and failing shaders, the gold ring when the files fail to load.
Production (a new folder `design/photoreal-lab/ingame/`, scripts only; outputs go to `public/photoreal/`):
- `bake_bubbles.py`: Blender, uses look L1 from `tanks2/look_lib.py` and `tanks2/single.py`; renders each frame on a transparent background with film transmission as alpha (no ground behind, so no lensing), then packs the atlas with Pillow. Run: `blender -b -noaudio --python ingame/bake_bubbles.py -- public/photoreal`.
- `export_reef.py`: takes the `backgrounds3/reef3.py` + `post3.py` output, cuts the 4 depth keys, blurs, writes WebP.
- `arena_strip.py`: Pillow, film strip from the bubble frames.
Check before commit: sizes above, and that the coral is our own render (decision 184; AGENTS.md asset rule).

## 7. Readout and depth jump (switch only)

- Small box over the canvas at the left edge, half way down (DOM, not Pixi, outside the HUD; the HUD keeps the corners and the bottom, and the box is hidden while the large map is open). A tap on its fps line folds it to that line only, a second tap opens it again: fps (1 s average), worst frame time (last 5 s), draw calls per frame (count `drawElements`/`drawArrays` on the WebGL context, only with the switch), visible bubble count, route (A/B), depth. Buttons `0 20 40 60`.
- Depth jump (decision 191): moves the run for real, never saved. A test-only restart builds a new `World` (same tank, same enemy sources, `testRun`, `journey`) and places it at field (d, 0) with `placeAtDepth` (`simulation/test-run.ts`): it sets the public `mapPosition` to (d-1, 0), makes the rules' own `jump` east and steps the world until the crossing ends. So the field's size and enemies are what the game rolls for that distance. The checkpoint restore path was not used: it takes enemies as data and cannot roll a wave for a distance, and a sim hook was not wanted. A jump that does not land leaves the run shown as it is (at start, a fresh run at depth 0), and the background is moved to the new place as after Continue. The new run replaces the old one: its upgrade menu, win screen, edit overlay and callbacks are dropped. Such runs write no checkpoint, profile, records, unlocks, stats or workshop use reports: with the switch on every run is a test run, and `services/test-run-gate.ts` is the one gate for what a run itself writes.

## 8. Work packages (one brief each, in order)

| # | Package | Files | Tests | After |
|---|---|---|---|---|
| 1 | **Switch, readout, depth jump.** Switch plumbing, lazy `photoreal/` module, readout, depth jump; renders today's New look unchanged. The route question is answered by the separate phone-test page, not here. | `core/app-frame.ts`, `render/pixi-renderer.ts`, new `render/photoreal/{index,readout,depth-jump}.ts`, `services/stage-runtime.ts` (read only) | unit: switch parse + storage; e2e: no switch = no `photoreal` chunk or request, no readout; switch = readout visible, depth 40 jump lands at light of d 40 | - |
| 2 | **Asset bake.** Scripts of section 6, outputs in `public/photoreal/`, sizes checked. | `design/photoreal-lab/ingame/*`, `public/photoreal/*` | script size check; contact sheet image for the user | parallel with 1 |
| 3 | **Soap film tanks, route A (fallback, kept simple).** Bubble atlas loader, film sprites per bubble with blue/pink, light by alpha, Core gun collar. | new `render/photoreal/{atlas,tank-film}.ts`, hook in `tank-view.ts` look branch | unit: frame pick per size, alpha by light; before/after images at d 0/40 | 1, 2 |
| 4 | **Reef background + giant arena edge.** Key image cross-fade by world light inside and outside the arena (`world-light-source.ts`, `transitLight`), arena film ring at `fieldRadius` replacing `field-gates.ts` drawing in the switch. | new `render/photoreal/{reef,arena-film}.ts` | unit: key pick and blend weights; images at d 0/20/40/60 | 1, 2; parallel with 3 |
| 5 | **Motion.** Render-only wobble springs per bubble (seeded by tank id + part index), dent on the struck bubble from hit records (#156), ripple on the arena film where shots die at the wall (render detects a projectile ending within 12 px of `415*s`, no new FX kind). Efficiency and reduced-motion rules of section 3. | new `render/photoreal/{wobble,dent-ripple}.ts` | unit: spring stays within 18% of r and 3 px offset; no reads in `simulation/` | 3, 4 |
| 6 | **Popping.** Section 5 for enemies (hide/show events), 4013 gun falling, player mapping. | new `render/photoreal/pop.ts` | unit: player pop order and count per life, heal reverse, never last bubble; images | 3; parallel with 5 if it stays in its own file |
| 7a | **Planned transit (rules).** Section 4.2: run option `journey`, `JOURNEY_STEPS` table, eased path, next-field tick window, sticky/secondary freeze, replay header key. | `simulation/world.ts`, new `simulation/journey-steps.ts`, `tools/recorded-runs/{codec,recording}.ts`, `core/app-frame.ts` (pass option) | unit with option: transit lasts exactly 350/280/145/75 steps at d 0/20/40/60, ends on `target`, no sideways move or heading change, next field ticks only in the last 55 steps, sticky/secondary frozen; two runs with the option give the same fingerprint; header round-trip; without option: `bun run test:recorded` and all crossing tests unchanged, header bytes identical | 1; parallel with 2-6 |
| 7b | **Pinch off journey (view).** Journey view ported from `journeys.js` (neck, own bubble, tiny bubbles, leftovers, seed variation), driven by `transit.age / plannedSteps`. | new `render/photoreal/journey.ts` | unit: same seed = same variation, no `simulation/` writes; e2e crossing with switch arrives at the right field; images | 4, 7a |
| 9 | **Real guns (decision 196).** Live gun models per part ID (route B; decision 201), sprite frame per part ID as the fallback (route A, failing shader), loaded per weapon in play and freed after; gun inside its bubble, barrel through the collar, turned to the aim, not tinted by the film; gun falls loose when its bubble pops (package 6). Gold ring fallback when the files fail. | new `render/photoreal/guns.ts`, hook in `tank-film-sprites.ts` / `film-shader.ts` / `collars.ts`; assets by the designer (package 2 scripts) | unit: part ID to model lookup, unknown part and failed load fall back to the ring, heading = aim; images phone d 0/40 | 2 (guns bake), 8 |
| 8 | **Route B, the default (decision 194).** Per-tank film shader (`film=shader`, default), blurred background texture, fallback to package 3. | new `render/photoreal/film-shader.ts`, hook in `tank-view.ts` | unit: fallback path, switch off; readout shows B | 1, 2, 3 (fallback); 5 and 6 hook into it later |

Order: 1 and 2 in parallel; then 4, 7a and 8 (with 3 as its fallback) in parallel; then 5, 6 and 7b in parallel (separate files); 9 when the gun bake lands. Steps for `JOURNEY_STEPS` at d 20/40 are rounded from the table in `FEASIBILITY.md` (5.6 s, 2.9 s); the generated table is the source.
Every package: `bun run check`, `bun run format`, `bun run test:e2e` for affected flows, before/after images (user rule). Coders read `node_modules/next/dist/docs/` on serving files from `public/` first.

## 9. Not in the test

- No rule change except the switch-only planned transit of 4.2; no hitbox, health, balance, wave, save or tank code changes; no real part loss for the player; enemies only lose what degradation already hides.
- No settings entry, no change to the Classic/New choice, no menu or HUD restyle, no photoreal UI.
- No shared bubble walls, lensing or true dent holes in route A.
- No far-field view (other arenas as bubbles over the reef), no camera pull-back; neighbours not drawn.
- No player input to skip or steer the journey; no transit invulnerability or arrival protection.
- No closed-edge look for the wave arena before wave 6 (film drawn the same); test arena skips `jump`.
- No pinata or shield restyle; projectiles and FX stay the New look. Gun art: only the shared gun models of package 9 (decision 196).
- No performance budget gate in CI; the readout numbers on the user's phone are the result.

## 10. Decisions applied

- 189: a small playable test behind a hidden switch; the game keeps running during the journey.
- 194: rendering route B (live film shader) is the default, baked sprites the fallback.
- 190: reduced motion shows the full journey; Efficiency Mode is separate.
- 191: depth jump moves the run for real, never saved.
- 192: the next field's enemies start moving only in the last 1.1 s (55 steps) of the journey.
- 193: enemy bullets already in flight can still hit the player during the journey; no new enemy shots.
- 195: the reef, arena edge and soap film tanks as built are approved; next come wobble, popping and the journey.
- 196: real metal guns inside the bubbles, barrel out (package 9).
- 197: every weapon its own gun texture/model, no shared ones.
- 198-200, 202-204: budgets as in section 6 (download below 20 MB, graphics memory 512 MB working limit).
- 199: looks like an actual game; looks before download size.
- 201: render live by the engine where possible; sprites only where not.

No open QUESTIONs.

## 11. Coder briefs

Rules for both: AGENTS.md (keep render, browser services and simulation separate; per-step units), `docs/delivery.md`, this spec, decisions 175-204. Edit files only with Read/Edit/Write. If a step cannot be done as written, report `BLOCKED:` with one question; do not invent a rule.

### Package 1: switch, readout, depth jump
Files:
- new `src/game/core/photoreal-switch.ts`: pure `parsePhotoreal(search: string, stored: string | null) -> { on: boolean, depth: 0|20|40|60 | null, film: 'sprite'|'shader', store: string | null }` (`film` defaults to `shader`, decision 194). `photoreal=1` turns on, `photoreal=0` turns off and clears, otherwise `stored` decides. Invalid `depth`/`film` values are ignored.
- new `src/game/services/photoreal-store.ts`: reads and writes `sessionStorage['soaptank.photoreal']`; no-op when storage throws.
- `src/game/core/app-frame.ts`: read the switch once at boot next to the `tank`/`enemy` params (`:65`, `:112-114`) and expose it to the viewport.
- `src/game/render/pixi-renderer.ts`: when on, `await import('./photoreal/index')` once; when off, no import and no other change.
- new `src/game/render/photoreal/{index,readout,draw-counter,depth-jump}.ts`: readout is a DOM box over the canvas, top-left, `aria-hidden`, pointer events only on its buttons. Shows fps (1 s average), worst frame ms (last 5 s), draw calls per frame (counter wraps `drawElements`, `drawArrays` and their instanced forms on the Pixi WebGL context, only while on), visible bubble sprites, route, depth. Buttons `0 20 40 60`. The module sets `window.__soaptankPhotoreal = true` for tests.
- Depth jump: find where a run is created and restored (start at `src/components/game-viewport.tsx:197` and `src/game/simulation/checkpoint-restore.ts:121`). Start a new run with the current tank at field (d, 0) through the restore path, so field size and enemies are those of that depth. Mark the run `testRun`; every checkpoint write, record, stat and unlock is skipped for a `testRun` (find each write site and gate it). `?depth=` does the same at start.
Behaviour without the switch: identical game, no import of `photoreal/`, no request under `/photoreal/`, no readout.
Tests:
- `tests/photoreal-switch.test.ts`: parse table (on, off, stored, invalid values).
- `tests/photoreal-test-run.test.ts`: a `testRun` writes no checkpoint, record, stat or unlock.
- `e2e/photoreal-switch.spec.ts`: no switch: `window.__soaptankPhotoreal` undefined, no readout, no `/photoreal/` request. `?photoreal=1`: readout visible, numbers change within 2 s. `?photoreal=1&depth=40`: run starts at col 40 (check world light of d 40 or the field key). Reload without the param keeps the switch; `?photoreal=0` removes it.
Done when: the tests above pass, `bun run check`, `bun run test:recorded` and `bun run test:e2e` are green, `bun run format` is run, and a phone screenshot of the readout at depth 0 and 40 is attached.

### Package 7a: planned transit (rules, switch only)
Files:
- new `src/game/simulation/journey-steps.ts`: `JOURNEY_STEPS: readonly number[]` with 61 integers, index = distance 0..60, value = `round(50 * journeySeconds(d))` from `design/photoreal-lab/live/journeys/journeys.js:32-37` (350 at 0, 280 at 20, 145 at 40, 75 at 60). Generated once and committed as literal numbers, with a comment naming the formula. `journeySteps(d)` clamps d to 0..60. `NEXT_FIELD_WAKE_STEPS = 55`.
- `src/game/simulation/world.ts`: optional constructor option `journey?: boolean` (`:587-612`). `Transit` (`:137-145`) gets optional `plannedSteps` and `start`. In `jump` (`:2034-2043`), with the option only: `start` = avatar position, `plannedSteps = journeySteps(d)`, d = `floor(hypot(col,row))` of the field being left using `core/exact-math.ts`. In `tickTransit` (`:2064`), with the option only: position = `start + (target - start) * s`, `s = t*t*t*(t*(6t-15)+10)`, `t = age / plannedSteps`; heading unchanged; finish on `age >= plannedSteps` at exactly `target`, running today's arrival code (`:2110-2145`). In `tickActiveFields` (`:1093-1097`), with the option only: skip `tickField` for `transit.next` while `plannedSteps - age > 55` (artwork may still animate like orphaned fields). With the option only, do not advance `sticky` (`:1044`) and `secondaryCounter` during transit. Enemy fire and in-flight bullets stay exactly as today (decision 193).
- `tools/recorded-runs/recording.ts` (`RunConfig`, `:7-22`) and `codec.ts` (`:140-157`): optional `journey`, written only when true; `RUN_VERSION` unchanged.
- `src/game/core/app-frame.ts` or the run start site: pass `journey: true` when the switch is on.
Without the option: no behaviour, RNG draw or header byte changes.
Tests (new `tests/journey-transit.test.ts`, plus codec test):
- with the option, a crossing from d 0, 20, 40, 60 lasts exactly 350, 280, 145, 75 steps and ends at `target`;
- every step moves along the centre line only (no sideways offset, heading constant, never backwards);
- next-field enemies do not move until 55 steps before arrival, then do;
- `sticky` and `secondaryCounter` unchanged during transit with the option, changing without it;
- an enemy bullet in flight at jump start can still damage the player during transit; no new enemy bullets appear;
- two identical runs with the option give the same fingerprints; header round-trips `journey`;
- without the option: all existing tests and `bun run test:recorded` unchanged; encoded header of an existing recording is byte-identical.
Done when: the tests above, `bun run check`, `bun run test:recorded` and `bun run test:e2e` are green; `bun run format` is run; no file under `src/game/render` changed.
