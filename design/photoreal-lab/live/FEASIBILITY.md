# Photoreal live bubbles: feasibility

Prototype: `live/index.html` (raw WebGL2, one file). Media: `out/live/behaviour.mp4`, `out/live/behaviour-sheet.png`. Spec: `live/SPEC.md`.

**Verdict:** Feasible as rendering-only behaviour. Film look, shared walls, wobble, drag, dent/ripple, progressive thinning, rupture and chain-pop all run in one shader draw per tank plus < 1 ms JS for 400 bubbles. Phone GPU cost is the open risk: not measurable here.

## What is feasible in Pixi 8, and how
| Effect | Route in Pixi | Notes |
|---|---|---|
| Film look (Fresnel, thin-film, env reflection, refraction) | One `Mesh` + custom `Shader` per tank (quad over tank bounds), bubble data in a uniform block | Refraction needs the blurred background as a texture: render the arena once per frame (or once per level, it barely moves) to a half-res `RenderTexture` + blur |
| Shared walls (double-bubble) | Same shader: power-diagram owner per pixel, bright line where two bubbles tie | Only possible per tank in one draw; sprites cannot do it |
| Wobble modes 2-4, drag lag, dent, ripple, rupture hole | CPU: tiny spring per mode per bubble (render-only); GPU: radius `R(θ)` in the shader | Cheap on CPU (~10 floats per bubble) |
| Droplets, tiny bubbles, falling gun | Pixi `ParticleContainer` / sprites | Same as today's FX |
| Alternative: baked sprites + normal map | Keep `dewdrop-atlas`, add a normal/thickness map, light in a small filter; wobble = sprite scale/skew along an axis | Cheaper and stays near decisions 142/157, but no shared walls, no true dent/hole, modes 3-4 impossible |

## Cost on phones
Measured: headless Chromium, **SwiftShader software rendering** (no GPU), 16 CPU cores, 600 rAF frames, all tanks kept alive.

| Case | Bubbles | avg ms | p95 ms | fps | JS ms |
|---|---|---|---|---|---|
| real, stress 40 tanks | 377 | 62.1 | 133.3 | 16.1 | 0.76 |
| current stiff, stress | 400 | 54.4 | 116.6 | 18.4 | 0.63 |
| real, 1 vs 1 | 13 | 20.2 | 33.4 | 49.6 | 0.26 |
| current stiff, 1 vs 1 | 13 | 21.7 | 33.4 | 46.0 | 0.25 |

Can conclude: CPU side is tiny (behaviour physics < 1 ms for 400 bubbles); the real behaviour costs ~15% more raster than the same shader without walls/modes. Cannot conclude: any GPU or phone frame time. Software raster is 10-50× slower than a phone GPU and scales differently; the ~20 ms floor in 1 vs 1 is mostly the full-screen background + blur passes. Note "current stiff" here is the lab's shader, not the game's baked sprites, so this does not compare with today's game.
Rule of thumb: cost is fill-rate (pixels covered by bubbles × loop over bubbles in the tank). 550×450 stage at dpr 2-3 means ~1-2 M pixels; a tank-bounds quad looping 10 bubbles is ~10 power tests per covered pixel. Mid phones manage that; 40 tanks overlapping on low-end GPUs need a cap (Efficiency Mode: baked sprites). Decision 38 says Tier 8+ phone performance is still unverified; this would make it worse, not better. Needs a real-device check before any decision.

## Hitboxes
Rendering only: sim keeps its shapes, hit tests do not move. Wobble amplitude ≤ 18% of r and drag offset ≤ 3 px, so the visible edge stays within a few px of the hitbox. Today hits use the art silhouette (`tank-shapes.ts:66 hitPart`), not `body-circles.json`; the shader must stay inside that silhouette at rest.

## Damage: two options (QUESTION)
Today: one health pool per tank (`tank.ts:33`, `damage.ts:9`). Enemy parts are already *hidden* by degradation debt (`degradation.ts:37-78`) and come back on heal; player tanks never lose parts (`damage.ts:45-62`).
- **(a) Visual only, from health %.** Bubbles thin, tremble and pop by health %; hitboxes and rules stay. Mismatch: a popped bubble still blocks and takes shots (bullets hit empty water), the gun still fires after its bubble is gone, and a healed tank must "re-grow" bubbles. Player tanks would show loss the rules do not have.
- **(b) Popping really removes parts.** Rule change: part leaves hit test and mass/size; gun on a lost part stops firing (or drops); healing does or does not restore parts; player tanks lose parts too; tank codes unchanged (part IDs stable, loss is match state only); balance pass for smaller targets late in a fight.
Enemy degradation already sits between the two: it hides parts in the rules today, so (b) for enemies is mostly a visual change.

## Conflicts with decisions
- 142/143/157: approved look is baked "D Dewdrop", colour baked, no runtime tint. A shader film replaces it.
- `art-direction-plan.md:51` rejects a per-bubble SDF shader, `:53` rejects filters; this route needs both kinds of thing.
- 144 approves today's squash, wobble and pop; `art-direction-plan.md:96-100` wobble budgets; 173 no beam wobble in Efficiency Mode.
- 60 fps cap (`v2-plan.md:141`), step-5 10% frame-time gate (`art-direction-plan.md:140`).

## Risks
- Phone GPU fill-rate and thermal throttling; untested on real hardware.
- Shader branch on old WebGL1 / low-end Mali/Adreno; needs a fallback.
- Readability: photoreal film is mostly transparent; team colours and tank shape read less well on a busy arena.
- Reopens decided look (above) and art budget.

## Arena transition: leaving a giant bubble
Prototype: `live/transition.html`, `out/live/transition.mp4`, `out/live/transition-sheet.png`.
- **Fits today:** field is already a circle (`field-radius.ts`, r 423.75 × scale) with an edge trigger (`world.ts:980`), locked control and a 9%-per-step slide (`world.ts:2144`). The giant film is just a render of that circle; push/bulge starts before the trigger, "through" happens at the trigger, drift = the slide, entry seal at arrival. No rule timing changes.
- **Cost:** one extra full-screen-ish pass for the rim (a thin band, so mostly discarded pixels); bulge is one bump per tank. Cheap next to the tank film.
- **Conflicts:** wave arena has closed edges until wave 6 (decisions 35, 46): the film must look "hard" there. Bullets: today they bounce or die at r 415 × scale, before the film (423.75); ripple must be drawn at the film, a few px off. Depth darkening is close to decision 140/146 (darker further out); "one step per field" needs a check against that curve. Test arena skips `jump`.
- V1 (seal) vs V2 (burst): user's choice.

### Round 2: four journeys (leave, travel, join)
Page `live/journeys/` (pick J1-J4, replay, slow motion); media `out/round2/journeys/` (J1-J4.mp4, all-journeys.mp4, sheet-journeys.png).
- **Today's transition:** about 1.1-1.3 s. The 9%-of-remaining slide needs ln(distance/5)/0.094 steps: 55 steps (1.1 s) for 850 stage px, at 50 steps/s. Control is locked throughout.
- **Journeys run 6.6-7.6 s.** That is 5-6 s more locked time per field change. In a run that crosses many fields this adds up, and it breaks the flow of a fight that carries over the edge. Options: play the full journey only when going deeper (or the first time), use a ~1.5 s cut of leave + join otherwise, and let input skip it. The 50 steps/s and the edge trigger stay as they are.
- **Cost in the game:** one full-screen film pass while a transition runs (≤ 6 shapes, a short loop per pixel), plus up to 48 tiny-bubble sprites. Only during the transition, when there is no fight, so it does not add to the combat frame budget. J3 pulls the camera back to about 0.22×, which needs far-field art the game does not have yet: other fields drawn as bubbles over the reef.

### Round 3: J1 "Pinch off", final
Page `live/journeys/` (J1: play again with a new variation, seed field, variation on/off, distance slider). Media `out/round2/journeys-final/`.
- **Today's rule (copied):** exit is 4-way (`nearestExit`, world.ts:2229; no diagonals); fields sit on the col,row grid, centres `1391.9·sNext + trunc(1391.9·(sCur−sNext)/2) − 4` game px apart (world.ts:2016-2021), radius `423.75·s`, `s = min(3, 1 + floor(hypot(col,row))/60)`. Control locks when the tank's centre crosses the wall (world.ts:980); the tank slides straight along the centre line, heading unchanged, to `317·sNext` px from the new centre; control returns on arrival (world.ts:2079).
- **Path in the prototype:** the same straight line, eased in and out (smootherstep) over the journey length instead of the game's 9%-of-the-rest slide. Same path for every seed. Measured per step: no sideways movement, no heading change, never backwards; largest speed change 1.86 game px/step per step (60 fields; 0.04 at the centre). The camera stays on the tank, as the game's transit moves it.
- **Duration by distance** (confirmed): 7.0 s at the centre to 1.5 s at 60 fields, smoothstep like world light. Three constants at the top of `journeys.js` (`JOURNEY_SECONDS_CENTRE`, `_FAR`, `JOURNEY_CURVE`). The ease's slow start and end keep pinch and join readable; travel takes the fast middle. Wobble keeps its own speed and rings on after control returns.

| Distance (fields) | 0 | 10 | 20 | 30 | 40 | 50 | 60 |
|---|---|---|---|---|---|---|---|
| Seconds | 7.0 | 6.6 | 5.6 | 4.3 | 2.9 | 1.9 | 1.5 |

- **Total for a centre-to-edge run** (60 field changes, d = 0..59): about **258 s** with the curve (4.3 s average), vs **420 s** at always 7 s, vs **66 s** today (1.1 s each).
- **Variation at equal distance:** every seed has the same path and the same arrival, so spread is 0 s (rule: ≤ 0.3 s).
- **State the game must supply:** col,row before and after (exit direction follows from them); the player tank's outer radius (body extent, as `editor-validation.ts:118-120` computes it); next field position; a seed. Nothing else: the journey reads no fight state.
- **Tank size:** the real outer radius, not a curve. The game does not tie tier to distance, so the prototype pairs typical avatar sizes with distance (tier 1 39 units at 0, 64 at 20, 100 at 40, tier 5 138 at 60; one table, `TANK_UNITS_AT`). Own bubble radius = 1.18 × tank radius + margin; the shared wall may only press in as far as that margin, so the tank never pokes through. The only player sprites are two 39-unit layouts; far out the dark one is scaled up, not a true tier-5 layout.
- **Variation per seed** (render-side, never moves the tank): tiny bubbles 3-25 as string, cluster, spray or one large with satellites; a 3-7 droplet chain where the neck breaks; neck short/thick to long/thin, leaning up to ~12°; calm to lively wobble with a dominant shape mode 2-5 on both fields and the own bubble; own bubble spin; dent depth; wall pops top, middle or bottom; 0-12 leftovers.
- **Neighbours:** all fields sit at their true grid positions with their own growth; the ones in view are drawn dimmed (`grid-check.mp4`, with a grid overlay and a cross on every real centre).
- **Seed stays out of the simulation:** derive it render-side from the run seed + field index. The sim never reads it and draws no random numbers for the journey; the sim only sees "transition started / finished" at the planned step. Replays and tank codes stay deterministic.
- **Neck and own bubble** scale with tank size, so the far case shows a large tank (by-distance.mp4).

## Recommended route
Hybrid, staged: keep baked dewdrop sprites as the base and fallback; add render-only behaviour first (modes 2-4 as sprite squash along axis, drag lag, dent + ripple, rupture + droplets, chain-pop, gun falling off) because it is cheap and fits today's pipeline. Try the per-tank film shader only behind a quality setting after a real-phone test. Whether to reopen 142/143/157 and which damage option: user's choice (see QUESTIONs in report).
