# New art direction (Dewdrop and world light): plan

Status: **history** (2026-12-26). The choice of looks has ended: photoreal is the only look (decision 275, `docs/photoreal-only-spec.md`). Classic, the drop-style New look and the Look setting are gone. What this plan still describes in the game:

| Still drawn | File |
| --- | --- |
| XP bubbles (the drop) | `render/dewdrop-drops.ts`, `render/dewdrop-sprites.ts` |
| Hit effects | `render/fx/` |
| World light | `core/world-light.ts` |
| Water background | `render/water-background.ts` |
| Glass of the screens that are not made of the UI kit yet (decision 294) | `app/globals.css` |

The rest of this plan says what was planned. Some files it names are gone: `projectile-view.ts`, `beam-view.ts`, `dewdrop-shot-view.ts`, `dewdrop-weapon.ts`, `data/main-background.json`, `tools/look-compare.ts` and the fixtures `dewdrop-tanks`, `dewdrop-atlas`, `heavy-shot`, `projectiles` and `hit-effect`.

The look was approved in decisions #137 to #144; open questions answered in #145 to #152 (see "Decided"); bubble colour sets in #159 to #161. Source of truth of the mock: `design/style-lab/README.md` and the round-7 boards `design/style-lab/out/23-dewdrop-start.png`, `24-dewdrop-mid.png`, `25-dewdrop-far.png`. Mock code: `design/style-lab/styles/_film-kit.js` (`shellFilm` shell `D`, `glassCapsule`, effects) and `_world-film.js` (`worldConfig(light)`).

## 1. Goal and limits

Build the round-7 look in the real game (PixiJS 8). Shading, texture, effects and UI skin only.

- Tank shapes, part layout, hit boxes, gameplay and simulation outcomes do not change (#137).
- Every new value is render-only. Rules layers import nothing from rendering (`docs/architecture.md`), drawing never uses the rules' generator, and the renderer keeps no world poses.
- `bun run test:recorded` (recorded runs) must stay green on every step: proof that outcomes did not move.

## 2. Today (what we build on)

| Area | Now | File |
| --- | --- | --- |
| Tank bubbles | One `Sprite` (or `SymbolView`) per part, rasterised art textures shared per leaf; Glow and Color filters; enemy tint `0xffe6cc`; no hit squash | `render/tank-view.ts`, `symbol-view.ts`, `art-textures.ts` |
| Background | Canvas linear gradient (top to bottom) + 2 particle layers with parallax | `render/main-background-view.ts`, `data/main-background.json` |
| Projectiles | Polygons from `core/art/projectile-art.ts`; heavy shots are just bigger (Heavy Cannon 2002 size 2.5, Massive Cannon 3008 size 4) | `render/projectile-view.ts`, `pixi-renderer.ts:623-670` |
| Beam | 2 px line (cyan, green for heal); end = origin + angle x `beamLength`, no hit point | `pixi-renderer.ts:633-639`, `simulation/beams.ts` |
| Pickups | One `Graphics` each | `pixi-renderer.ts:676-707` |
| Effects | Collapse ring, ink/flash clips, growing rings; created and destroyed per effect, no pool | `render/combat-effects-view.ts` |
| Flash | `world.mainEffects.flashes` over the view | `pixi-renderer.ts:721-737` |
| Events | `World.events`: `shoot hit hurt pop collect death upgrade jump win achievement`, no position; only audio drains it | `core/types.ts` `WorldEvent`, `world.ts:630` |
| HUD | Pixi: life/fire bars, labels, minimap, tactical HUD. DOM: world map, pause button | `render/hud-view.ts`, `components/game-hud.tsx` |
| Menu | DOM `.menu-orb` buttons, plain CSS classes | `components/main-menu.tsx`, `app/globals.css:564+` |
| Settings | `shake`, `efficient`; no quality level, no JS reduced-motion check | `core/types.ts:423`, `settings-screen.ts` |
| World position | Fields on a grid, start at `col 0,row 0`; distance `hypot(col,row)` already drives field growth | `core/field-radius.ts` |

## 3. Dewdrop rendering in PixiJS

**Recommended: pre-baked Dewdrop textures in one atlas, two sprites per bubble, bubble colour baked in (#157).**

| Layer | Content | Transform |
| --- | --- | --- |
| Body | soft body, darker underside, fake lens (brighter background tone inside), thin crisp rim | follows the part (scale, ellipse, rotation); colour baked in, no runtime tint (#157): player, enemy (#159), pinata (#160), and weapon bubbles as a gold ring on every side (thick gold ring around a clear, gold-tinted centre, #161); at light 0 the rim keeps the normal blend, the mock's brighter rim on board 25 is a blend leak (#156) |
| Film + highlight | thin-film colour band and crescent highlight | position and scale follow the part, rotation counter-rotated so light stays fixed in the world (as `ctx.rot` in the mock) |

- Baked on a 2D canvas by porting `shellFilm` shell `D` (the mock is already canvas-2D), so fidelity is near 1:1.
- Size classes (e.g. radius 12, 24, 48, 96, 192 px, mipmapped) keep the rim hairline crisp; small classes bake lighter (mock: "small drops stay light").
- Light buckets: bake per quantised light value (9 steps, 0 to 1) and bubble colour, lazily, LRU of 8 (4 sets x 2 crossfading buckets: player, enemy, pinata, weapon gold ring). Light only changes during transit, so a re-bake is rare; crossfade two buckets during transit.
- Lensing: the background is one even tone per screen (#140), so a brightened copy of that tone inside the body reads as lensing. No backdrop sampling.
- Dense tanks stay clean: each tank gets two child layers, all bodies first, then all rims/highlights, so a body never covers a neighbour's rim. Body alpha fades with size class.
- Drop the per-part Glow filter for bubble leaves (big cost today). Weapon bubbles use the gold-ring set (#161); symbols and other non-bubble art keep their current path.
- Cost: 140 bubbles x 2 sprites = 280 sprites per tank, one atlas, one batch: about 3000 sprites for 10 high-tier tanks, a few draw calls. Fine on mobile.

Rejected:

| Option | Why not |
| --- | --- |
| Custom shader per bubble (SDF quad) | Best continuous light, but a custom batcher in Pixi 8, more fragment cost on big bubbles on mobile; keep as a later upgrade if baking falls short |
| `Graphics` radial gradients | Re-tessellates per bubble and per light change, no cheap crescent counter-rotation, many draw calls |
| Filters (displacement for real lensing, blur) | One render pass per tank; too slow with many enemies on mobile |
| Re-rasterising the original art with new colours | Keeps the old flat shading; cannot get crescent and film |

## 4. World light

| Item | Plan |
| --- | --- |
| Input | Current field `col,row` (and the next field during transit) |
| Formula | `d = hypot(col,row)`; `light = 1 - smoothstep(0, FAR, d)`; `FAR` = 60 fields: fully dark at 60 (#146) |
| Transit | Blend from the old field's light to the new one over the transit progress (render alpha) |
| Where | `src/game/core/world-light.ts`: pure function, no Pixi, no state, never written back. Readable by render, DOM and tools |
| Palette | `src/game/render/dewdrop-palette.ts`: port of `worldConfig(light)` numbers (player colour, one shared enemy colour, background stops, film amount `shellIri 0.65`, ink, UI text switch at 0.55) |
| Fixtures | URL/fixture override `light=0..1` so screenshots do not depend on the map |
| No field | Arena, editor, workshop and library use light = 1 (#148) |

Consumers:

| Renderer | Uses |
| --- | --- |
| `main-background-view.ts` | even fill per screen (replaces the gradient), caustics and bokeh amount, vignette |
| Dewdrop atlas (`tank-view`, pickups, projectiles) | light bucket, film amount, rim ink |
| Effects | flash and pop-ring strength, toned down in light water (#144) |
| HUD (Pixi) and DOM HUD | text colour switch (dark ink on light water), plate alpha |

## 5. Effects system (render only)

- New `src/game/render/fx/`: one `FxSystem` with pooled particles (Sprites from the Dewdrop atlas) and pooled rings; fixed budgets, oldest dropped first.
- Time from render frame time and a render-local seeded RNG (hash of tank id, part index, frame). Never the rules' generator.

| Effect | Trigger | Needs |
| --- | --- | --- |
| Contact glint | projectile hits a tank | hit point, angle |
| Squash and shrink of the struck bubble | same | tank id, part index |
| Blow-off droplets + pop ring | part removed (degrade) or bubble popped | part position, radius |
| Heavy burst | heavy projectile ends | position, size |
| Beam splash | beam in contact | beam end point while `contactFrames > 0` |

Events (#149): today's `WorldEvent` has no position, so it does not cover this. Decided: an add-only render channel `world.fx` (plain records `{kind,x,y,field,tankId,part,angle,size}`), pushed at existing hit/degrade/pop sites, capped per step, drained by the renderer, never read by rules, not saved, off in headless runs. Outcomes stay identical; recorded runs guard it.

Hit records carry the struck part (#156): on each hit, only while the channel is on, the sim finds the part with a read-only per-part scan (same geometry as the hit test) and puts its key in the record; `null` only when no single part is touched (shield, forcefield). A heavy shot emits a `burst` record on every removal (#155): impact, leaving the field, neutralised. The record carries a render-only `cause` (`hit`, `neutralised`, `leave`); the new look draws a full burst on a hit, a small fizzle when neutralised and nothing when the shot leaves the field (#167).

Budgets (proposal):

| Setting | Particles | Rings | Squash | Wobble/trail |
| --- | --- | --- | --- | --- |
| Normal | 400 | 24 | yes | yes |
| Efficiency Mode | 120 | 8 | yes | trail only |
| Reduced motion | 0 (fade only) | 8, no growth | no | no |

In Efficiency Mode the new look's beam sheath is drawn without wobble, like the heavy shot (#173); the beam core, the splash and the classic look are unchanged. Reduced motion still freezes the whole beam.

Reduced motion (#150): follow `prefers-reduced-motion` (read in JS) by default, plus a control in the game settings that overrides it: Device (default, follows the device) / Off / On (#170).

## 6. Beam and heavy projectile

| Item | Approach |
| --- | --- |
| Normal shot | the mock's solid drop (glow, dark outline, bright core) as one baked sprite, team colour baked in (#157, enemy orange #159), atlas film on top; pierce and leech are the same drop stretched to the classic ellipse (#164); short fading trail of small drops along the shot's real past positions (render-only history per shot) |
| Shaped shot (rockets, mines, seekers, whip, orbital, sapper, flak, grow, infect, star, turret) | keeps the classic silhouette and size (#165): every ellipse of the classic art is a stretched drop sprite, a piece that is no whole ellipse is Graphics in the same body colour and outline |
| Pickup | green drop, the classic growth green at every light (#166) |
| Heavy shot (weapons 2002 and 3008, chosen by weapon, not by size; #168 makes 3008 round like 2002, replacing #164 for it) | big round Dewdrop sprite; wobble = x/y scale sine by render time and id; trail of shrinking droplets; end effect per cause (#167). Apocalypse, cluster, singularity and turrets are not heavy even though size >= 2.5 |
| Beam | `MeshRope` along origin to end: bright core texture + 2-3 film sheath strands with vertex wobble (mock `beamDark`/`beamMid`, switch at light 0.35); additive core glow at the muzzle; splash FX at the end while in contact. Heal beam keeps its green identity |

## 7. Menu and HUD scope

| Part | Tech | Change |
| --- | --- | --- |
| Main menu buttons, title, version | DOM/CSS | `.menu-orb` as Dewdrop bubble via layered radial gradients + one baked highlight image; play button large bubble |
| Menu plates, panels (pause, settings, dialogs) | DOM/CSS | `glassCapsule` look: edge falloff, soft top highlight (CSS gradients + `backdrop-filter` with fallback) |
| Life/fire bars, level/XP, boss bar | Pixi | glass-capsule plate as a baked `NineSliceSprite` |
| Minimap, tactical HUD | Pixi | capsule plate, light-aware ink |
| DOM HUD (world map, pause button) | DOM/CSS | same CSS tokens as the menu |
| Menu background | Pixi | world light 1 (start look) |
| Settings screen | DOM | new "Look" (Classic / New) and "Reduced motion" (Device / Off / On) rows under Efficiency Mode, in the existing settings UI; the other rows move up (#147, #150, #169, #170, #172) |

Shared CSS custom properties (`--glass-*`, `--bubble-*`) in `globals.css`; no new framework.

## 8. Delivery steps

The look is a player setting `look: 'classic' | 'new'` and both looks are kept for good (#147). Until step 13 the setting is hidden and defaults to classic, so the game stays shippable. Every visual step attaches before/after images: the same fixture captured with `look=classic` and `look=new` side by side. Both looks stay covered by fixtures and tests for good.

Note (decision 275): the choice has ended. There is no `look` setting and no `look=` for fixtures. What this section says about two looks is history.

| # | Slice | Files | Verify | Size | Needs |
| --- | --- | --- | --- | --- | --- |
| 1 | **Done, merged in PR #416 on 2026-12-14.** `look` setting (render-only field next to `shake`/`efficient` in `core/types.ts:423`, persisted with the other settings, default classic; fixture override `look=classic\|new`), side-by-side capture script; commit slim `design/style-lab/` (tool + boards 23-25 + `out/baseline/`; `design/style-lab/.gitignore` already ignores the other `out/` files, check with `git status --short --ignored design/`) | `core/types.ts`, settings load/save, `pixi-renderer.ts`, `tools/fixtures/browser.ts`, new `tools/look-compare.ts`, `design/style-lab/.gitignore` | `bun run check`; classic fixtures pixel-identical; setting survives reload | S | - |
| 2 | **Done on branch `t3/world-light-palette` (2026-12-14).** `world-light.ts` + `dewdrop-palette.ts`; the shared enemy colour (#151) is not in the palette yet, it needs a decision before step 5 | new `core/world-light.ts`, `render/dewdrop-palette.ts` | unit tests: curve, transit blend, palette at 0/0.5/1 against mock values | S | 1 |
| 3 | **Done on branch `t3/world-light-background` (2026-12-14).** Background by world light: the mock water (`render/water-background.ts`) in the new look, light from `render/world-light-source.ts`; fixture override `light=`, `--query` in `look:compare` | `main-background-view.ts`, `data/main-background.json` | new fixture `world-light` (light 1, 0.5, 0; 0 at 60 fields); compare with boards 23-25 | M | 2 |
| 4 | **Done on branch `t3/dewdrop-atlas-baker` (2026-12-14).** Dewdrop atlas baker + atlas fixture; body frame (colour baked in, #157) + film frame, additive film share composed into premultiplied pixels so 2 sprites match the mock; frame pad 1.4r for the contact shadow; light 0 rim kept as baked (#158) | new `render/dewdrop-atlas.ts` | fixture `dewdrop-atlas` (all sizes x 3 lights) vs mock bubble study | M | 2 |
| 5 | **Done on branch `t3/dewdrop-tank-bubbles` (2026-12-14).** Tank bubbles in Dewdrop, 4 baked sets (player, enemy #159, pinata #160, weapon gold ring #161; #157), counter-rotated highlight, body/rim layers; perf bench | `tank-view.ts`, `symbol-view.ts`, `growth-colors.ts` (pinata), `tools/tank-design/render.ts`, new fixture `perf-tanks` | fixtures `tank-art`, `dewdrop-tanks` (Striker, Hellbug, Maelstrom at 3 lights); bench: 10 tier-8 tanks, frame time at 4x CPU throttle within 10% of classic; `tests/tank-design-render.test.ts`. Bench result (`bun run bench:tanks`): 10 tier-8 tanks, 4x CPU throttle, freeze+step minimum over 20 interleaved repeats: classic 23.83 ms, new 23.54 ms (-1.2%), classic-vs-classic control +1.6% | L | 4 |
| 6 | **Done on branch `t3/pickups-projectiles`, merged in PR #431 (2026-12-14).** Pickups and projectiles: every shot but heavy ones and beams is the mock's solid drop (glow, dark outline, bright core, baked in the player or enemy colour, atlas film on top); pierce and leech stay ellipses (#164), shaped shots keep their silhouette made of drops (#163), trail along past positions; growth bubbles are green drops (#166); heavy shots (step 9) and beams stay as they are | `pixi-renderer.ts`, new `render/dewdrop-shots.ts`, `render/dewdrop-shot-view.ts`, `render/dewdrop-drops.ts`, `render/dewdrop-sprites.ts` | fixtures `pickups`, new `projectiles` | M | 4 |
| 7 | **Done, merged in PR #419 (2026-12-14).** FX channel + pooled `FxSystem` | `simulation/world.ts`, `damage.ts`, hit sites, new `render/fx/*` | `bun run test:recorded` green; unit tests: pool caps, no rules reads of `world.fx`, hit records name the struck part (#156), burst on every heavy-shot removal (#155) | M | 1 |
| 8 | **Done on branch `t3/hit-sequence` (2026-12-14).** Hit sequence: contact, squash/shrink, blow-off, pop ring; toned-down flash and collapse ring | `render/fx/*`, `tank-view.ts`, `combat-effects-view.ts`, `pixi-renderer.ts:721` | fixture `hit-effect` at frozen ages 0/0.25/0.5/0.75; short video only for squash timing | L | 5, 7 |
| 9 | **Done on branch `t3/heavy-shot-step-9` (2026-12-14).** Heavy shot: wobble, trail, burst per cause (#167) | `projectile-view.ts`, `render/fx/*` | fixture `heavy-shot` (frozen time) | M | 6, 7 |
| 10 | **Done on branch `t3/beam-art-direction-step-10` (2026-12-14), not merged yet.** Beam: core, sheath, splash | new `render/beam-view.ts`, `pixi-renderer.ts` | fixture `beam-contracts` + new `beam-look` | M | 4, 7 |
| 11 | Pixi HUD glass capsules | `hud-view.ts`, `minimap-view.ts`, `tactical-hud-view.ts` | fixture HUD frames at 3 lights; e2e HUD specs | M | 2 |
| 12 | **Done on branch `t3/menu-dom-hud-restyle` (2026-12-14), not merged yet.** Menu and DOM HUD restyle | `main-menu.tsx`, `game-hud.tsx`, `globals.css` | fixture `main-menu`; e2e menu specs; keyboard focus ring still visible | M | - |
| 13 | **Done on branch `t3/settings-ui-default-flip` (2026-12-14), not merged yet.** Settings UI: "Look" entry (classic / new) and "Reduced motion" toggle (device setting by default); efficiency and reduced-motion budgets; show the setting; classic stays the default while the new look is built; flip the default to the new look when it is finished (#153). Classic is not removed | `settings-screen.ts`, `render/fx/*`, renderer | e2e: switch look in settings and reload; e2e with `reducedMotion: 'reduce'`; full fixture sweep under both looks; new baselines for the new look, classic baselines kept | M | 8-12 |

Order: 1-2, then 3/4/7/12 can run in parallel; 5 before 6; 8-10 after 7.

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| Performance with many high-tier tanks on mobile | Atlas + batching, no per-part filters, perf bench in step 5 as a gate; FX budgets |
| Player vs enemy less readable as soft colours, worst in light water; one enemy colour means tiers are not told apart by colour | 2 bubble colours only (player, enemy), both darker in light water via `worldConfig`; tier stays readable by size and shape; readability fixture (`design/style-lab/readability.ts` idea) per step 5 |
| Determinism | FX channel write-only for rules, no RNG use, recorded runs on every step |
| Overlap mud in dense tanks | body/rim two-layer order, size-faded body alpha |
| Texture memory (sizes x lights) | lazy bake, LRU of 8 entries (4 sets x 2 light buckets); memory about 4x because each set is baked separately |
| Existing e2e pixel reads (27 specs read pixels, e.g. `pause-backdrop.spec.ts`) and fixtures assume old colours | run full e2e per step under both looks; both looks stay in the suite for good (#147) |
| Double upkeep of two looks | classic path is frozen: only render code behind `look`; shared logic untouched |
| Views without a field | light = 1 (#148) |
| `design/style-lab/` is untracked | committed slim in step 1 (#152) |

## 10. Decided

| # | Decision | Plan effect |
| --- | --- | --- |
| 145 | Round-8 flash and pop ring approved | Step 8 effect look |
| 146 | Fully dark 60 fields from the start | `FAR` = 60 (section 4) |
| 147 | Look is a player setting; both looks kept | Steps 1 and 13; both looks tested for good |
| 148 | Arena, editor, workshop, library: light = 1 | Section 4 |
| 149 | Sim may emit render-only hit records | Section 5, step 7 |
| 150 | Reduced motion: device setting plus toggle | Section 5, step 13 |
| 151 | One enemy colour, only the player differs | 2 bubble colours; risk row in section 9 |
| 152 | `design/style-lab/` committed slim | Step 1; `design/style-lab/.gitignore` |
| 153 | Classic stays default while the new look is built; default flips to new when finished (no longer applies, 275) | Step 13 |
| 155 | Heavy shot emits a burst record on every removal | Section 5, steps 7 and 9 |
| 156 | Hit FX records carry the struck part | Section 5, step 7 |
| 157 | Atlas bakes the bubble colour in (player, enemy); no runtime tint | Section 3, steps 4 and 5 |
| 158 | Light 0 rim keeps the atlas look; the mock's brighter rim (board 25) is a blend leak, not copied | Section 3, step 4 |
| 169 | Look and Reduced motion are two rows under Efficiency Mode, Off/On pair style; existing rows move up | Section 7, step 13 |
| 170 | Reduced motion has three choices: Device / Off / On; Device is the start value | Section 5, step 13 |
| 171 | Profiles saved with the classic look before the look was choosable move to the new look once | Step 13 |
| 172 | Wording: "Look: Classic / New" and "Reduced motion" | Section 7, step 13 |
| 173 | In Efficiency Mode the beam sheath is drawn without wobble, like the heavy shot | Section 5, step 13 |
| 275 | Photoreal is the only look. Replaces 147, 172 (the Look wording), 222, 267 and 268 | `docs/photoreal-only-spec.md` |
