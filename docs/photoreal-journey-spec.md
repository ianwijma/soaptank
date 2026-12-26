# Package 7b: pinch-off journey view (photoreal test)

**History in part.** Photoreal is the only look (decision 275): there is no "switch off" picture, and `field-gates.ts` and `field-under-avatar-view.ts`, named below, are deleted.

Status: brief for a coder (2026-12-17). Parent: `docs/photoreal-test-spec.md` section 8, package 7b. Decisions 246-251 and 210-223 apply (`docs/decisions.md`).
Rules are in (7a: `src/game/simulation/journey-steps.ts`, `Transit.plannedSteps` / `Transit.start` in `simulation/world.ts:138-152`, eased tick `:2103-2134`). This package is render-only.

## Goal

With `?photoreal=1`, an arena change looks like the lab's J1 "Pinch off" (`design/photoreal-lab/live/journeys/journeys.js`, approved art `design/photoreal-lab/out/round2/journeys-final/`): the tank presses into the arena film, a neck forms, it pinches off into the tank's own travel bubble, travels straight, joins the next arena film (shared wall pops), and the film rings on. Slight variation each time. Without the switch nothing changes or loads.

## Ownership (others work in this worktree)

- Yours: new `src/game/render/photoreal/journey*.ts`, small hooks in `arena-film.ts`, `index.ts`, `pixi-renderer.ts` (keep these edits small), new tests, capture script under `design/photoreal-lab/ingame/`, outputs in `design/photoreal-lab/out/ingame/journey.*`.
- Not yours, do not edit: `film-*`, `tank-film-*`, `collars.ts`, `pop.ts`, `tank-view.ts` (tank architect); `public/photoreal/*`, gun bake (designer); anything in `src/game/simulation`.
- Commit only your own paths, by name (`git add <paths>`), small commits, no push. Files only through Read/Edit/Write (no sed, heredocs or redirects into files).

## Core idea: geometry drives the journey, not a clock

The sim already moves the avatar from `transit.start` to `transit.target` on a straight line over `plannedSteps` (105 at depth 0 to 70 at depth 60; round 3, decision 224; it was 350 to 75 before). The view takes the tank's interpolated position (the same `motion.avatar()` the tank is drawn at) and derives every shape from where the tank is relative to the two arena circles. So the picture always matches the tank, at any length, and there is no jump at the start or end.

Shapes, in world units (`u` = distance along the path direction `dir = normalize(target - start)`):

- `A`: current arena circle (centre, radius `R_A` = its field radius, scale from the field transform), `B`: next arena (`transit.next`).
- `rb`: own bubble radius = `1.18 * tankRadius + 6`. `tankRadius` = the player tank's outer radius in world units; find a render-side source (tank bounds as drawn; `editor-validation.ts:118-120` shows how body extent is computed). Read only, never write sim state.
- Film distance for each arena: `r(θ) = R * (1 + Σ_{n=2..5} a_n cos(nθ + φ_n)) + bump(θ)`, as `blobD` in `journeys.js:165-189`; `a_n`, `φ_n` from the wobble state below.

Phases (all from geometry and step counters, no wall clock):

1. **Press** (before the transit, switch on, player only): when the tank's front (`dist(tank, A.centre) + rb`) passes `R_A - 0.5 rb` at an edge the player can cross (use the same predicate that decides gates/closed edges in `field-gates.ts` / the wave arena; closed edges get no press), A's film bulges out around the tank: `bump = max(0, dist + rb - R_A) * gauss(Δθ, width = 1.3 rb / R_A)`. Backing off relaxes it smoothly. At transit start the bulge equals what the neck phase starts from (continuity).
2. **Neck**: from transit start, A's film and the own bubble join with a polynomial smooth-min (`journeys.js:159`) with `k = kNeck` (variation). Break when the gap between the own bubble and A's wall exceeds `k / 2` (`journeys.js:748`), but never before 12 steps after transit start. After the break `k` decays to 0 over 8 steps (lab: 0.04 s, too fast for a phone; 8 steps), A's wall gets a dent-and-ripple at the pinch angle, and the pinch tiny bubbles and droplet chain are emitted.
3. **Travel**: own bubble around the tank, wobble modes 2-5 (lab kick every 25 steps, `journeys.js:805`), spin.
4. **Join**: when the own bubble touches B's film, smooth-min with `k = 320/164 * rb` (`journeys.js:833`, scaled) plus the shared wall (`wallAt`, `journeys.js:209-229`); the shared wall pops after at least 6 steps of contact (leftover tiny bubbles), the own bubble merges into B over at least 12 steps.
5. **Ring-on**: after arrival, B's film rings down over 60 steps (dent at the entry angle, modes decaying to 0). Counted in steps since arrival, kept render-side.
   At 70 steps (the shortest journey) the minimum durations above (neck >= 12, merge >= 12, ring 60) keep every phase visible; check this in the 70-step unit test.

Scale the lab's pixel constants by `rb / 164` (lab own bubble 164 px at d 0): neck `k` 130-420 px, dent 40-120 px, tiny radius 3-22 px, ripple 14-58 px.

## Variation (render-side seed)

Port `makeVariation` (`journeys.js:612-641`) and mulberry32 (`:489`) to `journey-variation.ts`. Seed = hash of (from col, row, to col, row, jump frame = `world.stats.frames - transit.age`). The sim draws nothing for it. Same seed gives the same variation. Ranges as the lab (neck, lively, tiny count 3-25 and pattern, chain 3-7, spin, dent, leftovers 0-12, lean ±0.11 rad of the neck only). Path stays straight: variation never moves or turns the tank.

## Drawing (one full-screen film pass)

- `JourneyFilm` (new, `journey-film.ts`): one full-view `Mesh` with a custom shader in the `walls` layer, active only during press, transit (with `plannedSteps`) and ring-on. While active it draws A's and B's films itself and `ArenaFilm` hides those two fields (add `ArenaFilm.update(fields, hidden?: ReadonlySet<Field>)`, hidden fields get `visible = false`). Outside those windows: hidden, and `ArenaFilm` as today.
- Look = the approved arena edge: port `arena-film.ts` fragment (strip `arena-film.webp` by angle and `inside / uBand`, veil, ~1 px soft edge from screen pixels per unit) and evaluate it on the deformed shape: `inside` = signed distance into the smooth-min union, angle around the owning centre (A, B or own bubble). With all deformations at 0 the result must equal `ArenaFilm` pixel for pixel (seam test below). The own bubble uses the same strip with band `ARENA_FILM_BAND * rb / R_A` (minimum 6 units) and a lens like the tank film (sample `reef.filmBackdrop` offset by `q * rb * 0.16 * fresnel`, as `film-shader-source.ts:212`). Do not draw any reef of your own: the game's reef (`reef.ts`) is the background; the lab's mirrored reef is not ported.
- Signed distance gradient: use `dFdx/dFdy` (WebGL2), not repeated shape evaluation.
- Tiny bubbles and droplets: one `Mesh` of up to 64 small quads (per-vertex centre, radius, alpha), same film fragment in circle mode, rebuilt on the CPU each frame. They live in world coordinates and rise/sway as the lab (`journeys.js:375-402` for motion), lifetime 40-90 steps, may outlive the transit.
- Uniforms per frame from a pure function `journeyShapes(input) -> shapes` in `journey-state.ts` (no Pixi, unit-testable): input = A/B placement and radius, tank position, `rb`, `age`, `plannedSteps`, steps since arrival, variation, efficient flag.
- Time: step counters plus the renderer's `alpha` for smoothness; never wall-clock time.
- Efficiency Mode: journey on, tiny bubbles capped at 12, no lens. Reduced motion: full journey, unchanged (decision 247).
- Fallback: compile/link the journey shader once (same way as `filmShaderWorks`, `film-shader.ts:46-77`); if it fails, or the pictures are not loaded, the journey layer stays off and the crossing is today's slide with the new arena edge.
- Hooks: `index.ts` creates `JourneyFilm` in the photoreal handle and drives it from `drawScene` (pass the interpolated avatar position and `alpha` in; keep the signature change small); `pixi-renderer.ts` only passes those values.

## Cost (report it)

Per covered pixel: 3 shape evaluations (A, B, own bubble, each 4 cos terms) + 2 smooth-min + 1-2 strip samples + 1 backdrop sample inside the own bubble band; target <= 80 ALU ops and <= 3 texture reads. Coverage: one full-view quad, only while active; it replaces the two `ArenaFilm` quads that cover the view anyway. Tiny bubbles: <= 64 small quads, one draw call. Count shader instructions roughly from the source and put the figure in the report.

## Tests

- `tests/journey-state.test.ts`: at transit start, shapes equal the press shapes of the same position (no jump); at arrival + 60 steps all deformation is 0; at 70, 79 and 105 planned steps the neck shows >= 12 steps, merge >= 12 steps; tank-centred shapes follow the given position exactly (no sideways offset); same seed same variation, different jump frame different variation; closed edge gives no press.
- `tests/journey-variation.test.ts`: ranges, determinism.
- Seam: a fixture or e2e capture at the arena edge with the journey layer forced active at zero deformation versus `ArenaFilm`; max channel difference <= 2/255.
- e2e (extend `e2e/photoreal-switch.spec.ts`): with `?photoreal=1` a crossing at depth 0 and depth 60 completes and arrives at the right field; no console errors; without the switch no `journey` code runs (module already lazy). Run `e2e/crossing.spec.ts` too.
- `bun run check`, `bun run test:recorded` unchanged, `bun run format`.

## Deliverables (`design/photoreal-lab/out/ingame/`)

- `journey.webp`: phone upright (390x844 CSS px, dpr 3 scaled to tiles about 260 px wide). Two blocks, depth 0 and depth 40. Each block: a row of six moments of the journey (press, neck, pinch off, travel, join with wall pop, ring-on) and below it the same six progress points of today's crossing (same build without `?photoreal`). Labels per tile.
- `journey.mp4` (H.264, <= 15 s, phone upright): one crossing at depth 0 (7 s) and one at depth 60 (1.5 s), real speed.
- Script: extend `design/photoreal-lab/ingame/capture_ingame.ts` (or a sibling `capture_journey.ts`); drive the crossing with the depth jump and steering input, step-accurate via the game's own frame counter. Start your own dev server on a free port (`bun run dev -- --port <N>`), stop it after.
- Look at both critically before handing back: continuity at start and end, seam between neck and edge, readability at depth 60.

## Round 2 (decisions 254, 255 and 200-204; review of round 1)

Phone result: the lab journey with live film runs at 60 fps on the user's iPhone (iOS 18.7, 60 Hz, canvas 1375x2213; worst 5% 17 ms, 0% missed). The lab's cost per pixel (pass 2: 3x `field()` = 42 `blobD`, 2 `fbm`, 2 `wallAt`, 3-4 scene reads, a tiny-bubble loop of up to 64 with 2 `texelFetch`) is the reference. Going above it is allowed where it clearly improves the picture (decision 255); report by how much. Graphics memory up to 512 MB, download below 20 MB; full-resolution render targets are fine where they show (film, neck, reef seen through the film). Free them after the journey and report the MB used during a journey. Everything live by shader (decision 201): film, neck, snap, droplets, tiny bubbles, water light. No prerendered frames or sprite sheets. Name any part that cannot be done live, with the reason.

Round 1 review (`out/ingame/journey.webp`):

- Depth 0: the film is nearly invisible on the light reef. Press, neck, pinch and travel look the same, and the own bubble barely reads.
- Depth 40: the bulge reads, but no neck, snap, own bubble or tiny bubbles are visible.
- The "today" row at depth 40 shows depth 0 water, because the depth jump needs the switch. Label it honestly, or get to depth 40 without the switch by another route.

Changes:

1. **Start from the motion package's press, not before it.** Before the rules start the jump, the journey layer is off. The arena film shows the motion package's squash and bulge (`photoreal/press.ts`, `dent.ts`, arena-film hooks; owned by the motion architect). At transit start the journey takes over from the press state exactly: it reads the same bulge and squash through a read-only getter of `press.ts` and continues it into the neck, with no jump. If the player turns back before the jump, press and dent spring back on their own (not your code). Wall contact alone never shows a travel bubble.
2. **The pale disc goes.** With the switch on, `field-under-avatar-view.ts` (the circle of radius 50, `0xbbd9f2`, placed near `pixi-renderer.ts:741`) is not drawn. The own film bubble replaces it. With the switch off it is unchanged. Shader fallback: a film-like bubble, i.e. an `ArenaFilm` circle node of radius `rb` around the avatar during transit, instead of the flat disc.
3. **Weight** (decision 255; Pinch off, straight path and lengths unchanged):
   - Film stretches and shimmers as the tank pushes in: film thickness thins along the stretch, so the thin-film colour bands slide and brighten, plus a moving shimmer.
   - The neck visibly thins before it snaps: its waist narrows over at least 10 steps, then the snap.
   - After the snap, both the arena wall and the own bubble rebound: overshoot plus a damped spring of at least 2 visible swings.
   - Tiny bubbles and droplets stay behind and drift and rise for 60-120 steps. They are drawn live with the film look.
   - The reef passes below with depth: the own bubble lenses the reef (full-res backdrop allowed) with a visible refraction offset and a rim highlight. Also a soft shadow or caustic of the bubble on the reef.
   - The film must read on the light reef at depth 0: stronger rim and Fresnel, thicker colour at the edges. Compare with the approved tank film and arena edge, not brighter than they are.
4. Deliverables again. `journey.webp` adds two moments: press with spring-back, and wall contact without leaving (no bubble). `journey.mp4` adds a turn-back before leaving. Keep the tank large enough to judge: if the phone view is too wide, add a 2x crop of the tank region per moment.

## Round 3 (decisions 224-225): faster, and no lock at the edge

- **Durations (224).** `JOURNEY_STEPS[d] = round(50 * s(d))`, `s(d) = 2.1 + (1.4 - 2.1) * smoothstep(d / 60)`: 105 steps at depth 0, 96 at 20, 79 at 40, 70 at 60. Shallow is still a little longer than deep (at most 1.5 times).
- **Cause of the lock (225).** The path ran on `smootherstep(age / N)`, which has zero speed and zero acceleration at the start. The tank came through the edge at about 6 px a step, then the path speed fell to 0 and crawled up again (step 50 of 350 covered 2.3% of the way). At depth 60 the short `N` hid it.
- **Curve.** A cubic Hermite that starts at the tank's incoming speed and ends at rest: `journeyProgress(t, m0) = (t^3 - 2t^2 + t) * m0 + (3t^2 - 2t^3)`, `t = age / N`. `m0 = clamp(v * N / D, 0, 3)`, with `v` the avatar's speed along the path on the jump frame (`player.velocity`, which already holds the push), `D = |target - start|`, 0 if `D` is 0. Up to 3 the curve is monotone: no overshoot, never backwards. `Transit.entrySlope` stores `m0`; the rules (`tickTransit`) and the renderer (`pathAt`, through `journey-track.ts`) call the same `journeyProgress`. It still ends exactly on the marker at step `N`.
- **Render floors.** The neck, waist and merge minimums (12, 10, 12 steps) only shape the film; none of them holds the drawn tank, which is the avatar's own position every step. With `N = 70` every phase stays visible.
- **Not decided.** Steering or firing during travel: no control is added (decision 225 leaves it open).

## Round 4 (decision 236): the edge bulges around the tank's body

- **Cause.** The arena film's bulge came only from the motion package's wall spring (`dent.ts` `wallTarget`, `wobble.ts` `easeWall`): per bubble, the share of its radius pressed in, capped at 0.24, so a bubble gave the wall at most about 0.26 of its radius, however far it was over the rim. A body half over the rim moved it a few pixels, and the journey (which continues the strongest press at its start) began from that small bulge. The journey's own trigger (rules, `journey-steps.ts`, `World.transit`) was never involved and is unchanged.
- **Now.** `WallPress.noteBody` (`press.ts`), called after `motion.shape` in both film routes, takes the tank's bubbles as drawn (wobble in, layer units) and for each one whose outer edge is past the rim (`distance to the wall's centre + radius - wall radius > 0`) adds a contact at its direction from the wall's centre, as high as it is over (capped at `MAX_BULGE` 192 field units) and `PRESS_WIDTH` radii wide. It starts at the first touch and grows with the overlap, continuously. The six strongest contacts are kept (`MAX_PRESS`; the uniform count is the same); the arena shader takes the highest bump (`max`, no longer a sum) so neighbouring bubbles make one outline. `ArenaFilm` swaps in a quad that reaches further past the wall (steps of 48 units) while the bulge is high, and tells `wallPress` its walls each frame (`setWalls`).
- **Hand-over.** `wallPressState()` (the strongest player contact) now carries this height, so the journey's `bump0`, angle and width at the jump frame are exactly the bulge last drawn, with the same shape as the arena shader (gaussian, same width form). Nothing in the journey shader changes; its neck, pinch and rim code are the same.
- **Settings.** Reduced motion (dent rules off): no body press, as before. Efficiency Mode keeps the dent rule, so it keeps the press. A closed wave arena draws the same edge; the press is a rendering effect of the field's wall in both.
- **Tests.** `tests/photoreal-edge-bulge.test.ts`.

## Round 5: the journey in every run

- **Cause.** The journey was drawn only for a crossing the rules had planned (rule option `journey`). Since photoreal became the New look (`43be0a5b`, #456) players' runs no longer have that option, but the old flat bubble under the tank stayed hidden (`journeyBubble`). So the tank crossed with no bubble.
- **Now.** `JourneyTrack` draws every crossing. An ordinary one has no planned length or start: both are worked out from the rules' own pace (91 % of the way is left after each step, `crossingProgress`). Render only; rules, timing and positions are unchanged.
- **Shorter neck.** An ordinary crossing is fastest at the start, so its neck breaks after 3 steps, not 12, and the own bubble has its full size 2 steps later. Merge and ring keep their lengths.
- **Reduced motion** sees it too (decision 247). Efficiency Mode as before: no lens, at most 12 tiny bubbles.
- **Light.** The journey's shader takes the arenas' veil, dark-water light and rim from the same code and the same numbers as the arena film (`arena-rim-glsl.ts`, `writeRim`), so a crossing changes no colour at any depth.
- **Flat start.** Where the wall was drawn flat (reduced motion, no press), the film starts flat and the neck and bubble grow out from under the tank.
- **Thrown on halfway.** A crossing that replaces another one after its neck broke has no neck: the bubble stays in full size, and nothing snaps (no flash, droplets or rebound).
- **Cost.** Measured with software GL at 780x1688: a frame of a crossing takes 175 to 190 ms, 135 to 155 ms before round 5; the journey's one draw is 60 to 70 ms of it, the arena film's 12 to 15 ms. Not measured on a phone since round 1. The shader leaves out open reef, and the bubble's work away from the bubble; software GL gains nothing from that.
- **Tests.** `tests/journey-track.test.ts`, and a player's crossing and the arenas' light in `e2e/photoreal-switch.spec.ts`.

## Done when

Tests above green, images and video delivered, own paths committed by name, report (<= 150 words) with: commits, test results, per-pixel cost figure, anything that deviates from this brief. Open product choices: stop and report `QUESTION:`; technical blockers: `BLOCKED:` with one question.
