# Spec: live photoreal bubble lab

Exploration only. Touch ONLY `design/photoreal-lab/live/` and `design/photoreal-lab/out/live/`.
No game source, menus or docs edits. Files are created/edited only with Write/Edit (no heredocs, `>`, sed, tee, python file writes). Scripts and temp files go in the scratchpad dir given in the brief, never in the repo.

## Goal
One self-contained page `design/photoreal-lab/live/index.html` (raw WebGL2 + inline JS, no libraries, no fetched assets, works from `file://`) showing a top-down cluster tank of soap bubbles that look photoreal and move like real bubbles. Rendering only: the "sim" (circle positions/radii, per-frame units, fixed 60 steps/s, never scaled by wall-clock dt) is a separate JS object; the renderer only reads it and adds visual offsets/deformations.

## Layout
- Canvas 550x450 CSS px (dpr 1), dark page, controls row below: `Hit`, `Pop one`, `Pop all`, `Rebuild`, toggle `Mode: real / current stiff`, toggle `Stress (40 tanks)`, readout `FPS / frame ms (avg, p95) / bubbles`.
- Keyboard: H hit, P pop one, A pop all, R rebuild, M mode, S stress, Space fire.

## Sim (JS, per frame, deterministic, seeded PRNG)
- Tank = list of circles {x,y,r} in tank-local space. Default cluster (approx, scale 1): one 28.8 core, two 22.5, three 12.6, two 7, packed touching or overlapping ~10% (soap clusters share walls). Radii set used by the game: 7, 12.6, 22.5, 28.8, 32.7.
- Player tank steers to mouse: desired velocity toward pointer, max 2.2 px/frame, accel 0.12 px/frame², heading turns toward velocity max 0.06 rad/frame. Inside canvas bounds.
- Firing: Space / auto every 40 frames in stress. Spawns a small shot bubble (r 4) moving 5 px/frame; gives a recoil impulse.
- Stress: 40 tanks (~10 bubbles each = 400) wandering with seeded random targets, all firing. Same renderer.
- Hit: pick bubble + impact angle (seeded), record {bubble, angle, frame}. Pop: mark bubble rupturing at frame f with origin angle. Rebuild: restore the full cluster.
- Expose `window.lab = { setMode('real'|'stiff'), hit(), popOne(), popAll(), rebuild(), stress(bool), fire(), setPointer(x,y), pause(bool), step(n) /*advance n sim+render frames synchronously*/, stats() /*{fps, ms, p95, bubbles}*/ , seed(n) }`. `?auto=1` runs a scripted 13 s demo loop (move, hit, pop one, pop all, rebuild). `?mode=stiff` starts in stiff mode. `?stress=1` starts stress.

## Render-only behaviour, "real" mode (per bubble state in JS)
1. Shape modes n=2,3,4: each has amplitude (cos, sin) with damped oscillator per frame: `v += -w_n^2*a - g*v + F; a += v`. `w_n = k*sqrt(n(n-1)(n+2)/r^3)` (Lamb), k tuned so a 22.5 px bubble mode 2 rings at ~4 Hz (~15 frames period); small bubbles ring faster. Damping so ringing visibly lasts ~0.5-1 s. Clamp |a| <= 0.18.
   Forcing: cluster acceleration (in bubble frame, projected to n=2 at accel direction -> stretch along motion), angular accel (n=3), recoil (n=2+3 at gun side), hit (all modes at impact angle, strongest n=2).
2. Water drag: each bubble has a render offset spring (k ~0.08, damping ~0.25) driven by -tank acceleration * (r/30); bigger bubbles lag a bit more; offset max ~3 px. Cluster visibly stretches/lags when accelerating and settles.
3. Shared walls: one draw per tank, quad covering tank bounds; fragment gets uniform arrays of up to 16 bubbles (center incl. offset, radius, mode amps vec4 x2, rupture state). Per pixel compute power `p_i = d_i^2 - R_i(theta)^2` where `R_i(theta)` includes modes and ripple. Pixel is inside if min p < 0; owner = argmin. Wall between owner and second-best when both < 0 and |p1 - p2| small relative to r -> draw a thin bright wall line (Plateau border, brighter where 3 walls meet). Lost bubble => no wall; neighbors' walls vanish and they become round there.
4. Hit ripple: on hit, radius gets `A*exp(-t/τ)*sin(k*angDist - ω t)` around the impact angle AND the film shading shows an expanding bright ring from the impact point across the film (speed ~1.5 px/frame, fades ~40 frames). Plus a mode kick.
5. Death/rupture (~12 frames): hole grows from origin point on the rim (radius grows fast, ~4 px/frame accelerating); pixels in hole discarded; thick bright retracting rim at hole edge; then bubble removed and spawn 6-12 droplets (bright tiny dots, outward velocity, drag, fade over ~40 frames) and 3-6 tiny bubbles (r 1.5-3, same film shader in a particle pass or small circles, drift up/out, fade ~90 frames). Neighbours: render offset pulled toward gap by ~2 px then spring back; their mode-2 kicked.
6. Metal gun: one barrel rectangle (approx 18x5 px) + dark strap band across one large bubble, metallic shading (anisotropic stripe highlight). Its transform = host bubble center incl. drag offset, rotated with tank heading plus small rotation from host bubble's mode-2/3 amplitude; slides with recoil (3 px, springs back).

## "current stiff" mode (reproduce today's game)
No modes, no drag offset, no shared-wall geometry (each bubble a plain overlapping circle, drawn with same shader but walls off), hit = uniform scale squash 1->0.85->1 over ~8 frames on the hit bubble (like tank-view.ts), pop = bubble just disappears instantly with small burst of 6 droplets. Same film look so only behaviour differs.

## Look (fragment shader)
- Background pass to texture: procedural underwater (deep blue-teal gradient, animated caustic light pattern, a few soft dark rock/sand shapes, light rays), then blurred (2 separable passes at half res) into a second texture used for refraction.
- Bubble: dome normal from local pos `n = (p/R, sqrt(1-|p/R|^2))`. Fresnel (Schlick, F0 0.02) -> transparent center, bright rim. Refraction: sample blurred bg at `uv + n.xy * 0.03 * scale` (thin film: subtle). Reflection: procedural environment (bright surface window top-left, soft sky gradient, dark bottom) sampled by reflect vector + sharp specular highlight + small secondary highlight.
- Thin-film interference: thickness field `t(x,y,time)` = base 300-700 nm, flowing noise swirl advected over time, draining: thicker band near the rim, thinning in the cap over time (cycle). Colour = approximate spectral interference for R,G,B wavelengths (650,532,450 nm), n=1.33: `I_c = 0.5 - 0.5*cos(4π n t / λ_c)` mixed into the reflected light weighted by Fresnel. Very thin regions go dark/gold (black film) occasionally.
- Shared wall line and Plateau junctions brighter white-ish with thin-film tint.
- Premultiplied alpha blending over background.

## Combat (scope addition)
- Second tank (enemy, smaller cluster, own gun) at the right side, wanders slowly and shoots at the player every ~70 frames. Player fires with `Fire` button / Space / left click toward the pointer.
- Bullets = small photoreal shot bubbles (r 4-5, same film shader, slight trail of micro-bubbles) moving ~5 px/frame. Sim hit test = circle vs circle against bubble circles (unchanged circles; visual stays render-only).
- Bullet contact, by incidence angle (angle between bullet velocity and the hit bubble's surface normal):
  - Head-on (< ~50 deg): film dents inward at the impact point (negative radial bump, Gaussian in angle, depth ~25% r, ~6 frames), then rebounds; ripple runs out; bullet then either bursts on the film (droplet spray, 50%) or merges into it (bullet shrinks into the film over ~8 frames, the host bubble swells briefly, 50%), seeded.
  - Glancing (>= ~50 deg): bullet slides along the film tangent (small dent travels with it), deflected out, keeps ~70% speed; small ripple only.
- Progressive damage: each tank has health (player 100, enemy 60); a head-on hit costs 8, glancing 2. Visual damage driven by health %: bubbles are assigned a pop order (outermost / nearest-to-hit first; host bubble of the gun not last). As health falls each bubble's "stress" s in 0..1 rises before its pop threshold: film drains (thickness lowered -> interference goes from colour bands to pale silver to black film patches), tremble (small high-frequency noise in modes, amplitude ~ s), then the bubble ruptures (rupture as in 5) when health crosses its threshold. Neighbours re-settle into the gap.
- Gun loses grip: when its host bubble pops, gun detaches: falls/tumbles with its own velocity and spin, drifts, sinks (fades) over ~90 frames; tank cannot fire after.
- Death at 0 health: remaining bubbles chain-pop outward from the last impact point, delay proportional to distance (~1 frame per 3 px), each with its own rupture, droplets, tiny bubbles.
- Rebuild restores both tanks to full health. Controls row adds `Fire` and `Enemy on/off`. `window.lab` adds `fire()`, `enemyFire()`, `shootAt(tankIndex, angleDeg)` (spawn a bullet that will hit the given tank at given incidence: 0 = head-on, 70 = glancing), `setHealth(tank, hp)`.
- Stiff mode for combat: bullet just vanishes on contact with the squash; no progressive thinning; at 0 health all bubbles vanish at once.
- Stress mode: tanks also fight each other (random targets).

## Perf
- requestAnimationFrame; one fixed sim step per rAF (per-frame units). Measure: frame ms = rAF-to-rAF; also CPU ms of JS update+draw calls; keep rolling 120-frame avg and p95. No per-frame allocations in hot loop.

## Verify (coder)
1. Headless Chromium (playwright-core from `/home/ian/.t3/worktrees/soaptank/t3-42dc9112-59cf423be0a11c89/node_modules/playwright-core`, browser at `~/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome`, flags `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`) opens `file://.../index.html`, no console errors, WebGL2 context exists, screenshot of canvas shows bubbles. Long output to a log file in scratchpad.
2. Check each control via `window.lab` and screenshot.

## Capture (coder, after page works)
Scripts in the scratchpad. Use `lab.pause(true)` + `lab.step(2)` + canvas screenshot per output frame (deterministic, independent of software-render speed), encode with ffmpeg at 30 fps.
1. `design/photoreal-lab/out/live/behaviour.mp4`, 15-20 s, real mode: move (pointer path), accelerate/turn, player fires at enemy (head-on burst, merge, glancing slide), enemy hits player, progressive thinning + pop one by one with gun falling off, pop one, pop all, rebuild, enemy chain-pop death from last impact. Add a small caption bar per segment (draw in the page via `lab.caption(text)` overlay on the canvas, not ffmpeg drawtext).
2. `design/photoreal-lab/out/live/behaviour-sheet.png`: grid, columns "current stiff" | "real", rows: idle, accelerating, hit (+3 frames), bullet dent head-on, glancing slide, thinning (health 40%), pop one mid-rupture, gun lost, chain-pop death mid-way, pop all aftermath. Same seed/frame for both columns. Compose by a sheet HTML in the scratchpad that lays out the PNG stills with labels, screenshot it with Playwright.
3. Stress measurement: `?stress=1`, warm up 120 frames, then measure 600 frames real rAF timing (not stepped) in both modes; record avg/p95 frame ms, fps, JS CPU ms. Write the numbers into the final reply. Note it is SwiftShader software rendering.
4. Delete the scratchpad frames after encoding. Nothing else in the repo.

