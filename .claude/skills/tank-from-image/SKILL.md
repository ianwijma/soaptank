---
name: tank-from-image
description: Make a Soap Tank tank from an image or an idea. Turn a picture into a mask, fit it with the game's real bubble parts in the house style, compare, add limbs and hand-placed weapons, validate for the tier and render A/B sheets. Use when asked to design, redesign or iterate on the look of a Soap Tank tank, or to turn a picture into a tank.
---

# Tank from an image

Tools live in `tools/tank-design/` (CLIs `render.ts`, `fit.ts`; pure code in `lib/`). Read `tools/tank-design/README.md` first for all flags, the JSON format and the limits. Run `bun run tank:render` or `bun run tank:fit` with no arguments for usage. The tools never change rules, part ids or `src/game/data`; do not change them while designing.

## Facts

- The tank faces +x. In `tank:fit` the picture's "up" becomes forward (`--orient right` keeps the picture as is).
- Tier = covered body cells (overlap counted once), not reach or part count. Cell ranges: `src/game/data/tiers.json` (`maxBodyPixels`).
- BP: 1 per bubble at any scale (1004/1104/1204 cost 3). Caps 100 (tiers 1-6), 150 (tier 7), 200 (tier 8). Max 400 parts.
- GP caps per tier and level: `tiers.json` `gunPoints`. Weapon gp/bp/min tier: `src/game/data/parts.json`.
- Tier 5 and up: part centres within +-283.5 (square).
- House style (decision 63): loose bubbles of mixed sizes that overlap only at the edges, animated parts used sparingly.

## Steps

1. **Concept.** One line: what it is, why it fits the tier, a name. Look at `bun run tank:render --sheet players --flat --out sheet.png` (fast, shapes only) so it differs from existing tanks.
2. **Image.** An SVG or PNG silhouette, forward = up. Bold features, gaps at least 1/8 of the width, no limbs thinner than a small bubble. Animated limbs (tentacles) are better added as `limbs` in step 6.
3. **Mask and bubbles.** `bun run tank:fit shape.svg --tier 8 --mirror y --reserve-bp 40 --name x --out-dir DIR`.
   - The mask is read with `--mode auto|alpha|dark|light`, `--threshold`, `--fill-holes`.
   - Default `--style house` gives loose bubbles. Use `--style tight` only when the shape must be covered closely.
4. **Compare.** Open `DIR/x-compare.png` (source | mask | bubbles | overlay | flat drawing) and read the IoU line. The last panel is not the game's look (step 9).
   - If the mask panel is wrong, fix the mask flags first.
   - Do not chase IoU; style comes first. "grown N px" means the shape was thickened to reach the tier: fill the shape out, or use `--no-thicken`.
5. **Style figures.** `bun run tank:render DIR/x.json --facts`: `styleFlags` should have 0 to 1 entries (figures outside the tier 1-6 built-in range). Clean up by hand in `DIR/x.json`: fewer purposeful bubbles beat many; mix sizes, taper, depth from sizes and overlap (the 11xx/12xx colour families do not show in the game's look); avoid hex packs and chains of equal bubbles. Use `key`, `twin`, `"mirror": true`.
6. **Limbs.** Add `"limbs"` (`smooth-tentacle`, `tentacle`, `wiggle`, `bubbles`) with a `path`, a tapering `scale` and `"mirror": true`. Check motion: `bun run tank:render DIR/x.json --frames 3 --step 15 --strip --out s.png`.
7. **Weapons, by hand.** Place them in the JSON on features (tips, rims, centre). Weapons scale 25-300% at no cost: scale up (1.5-2.5x) so they read next to big bubbles. Pick a loadout for the concept. Reference: `bun run tank:render Maelstrom --facts`.
8. **Validate.** `bun run tank:render DIR/x.json --facts`: `valid` is `[]`, `tier` as wanted, `bp`/`gp` under the caps, `bodyCells` inside `tierRange`, `maxCentre` <= 283.5.
9. **Render.** Same-scale sheet with rings and style labels:
   `bun run tank:render --items "id:Maelstrom,file:DIR/x.json@A,file:DIR/x2.json@B" --rings --style-labels --out sheet.png`.
   This is photoreal, as is step 6: the look of the game's tank cards and editor (in play the film is a little fainter). For the last check add `--background game`, and on a single tank also try `--side enemy`.
   Tank code for the editor: `bun run tank:render DIR/x.json --code-out x.code.txt`.

## Feedback loop

- Show images, not text: the sheet and the compare image. Look at them yourself first.
- Offer A/B versions side by side with `@label`. Ask short yes/no questions, one decision per question.
- Keep old versions: write each round to a new file (`x-v1.json`, `x-v2.json`) and put old and new on one sheet.
- After each round, say in one line what changed.
