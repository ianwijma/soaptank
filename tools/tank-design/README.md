# Tank design tools

Headless tools to look at tanks and to fit a picture with the game's real bubble parts. They never change game rules, part ids or `src/game/data`.

| Tool                  | Use                                                                    |
| --------------------- | ---------------------------------------------------------------------- |
| `bun run tank:render` | Render a tank, contact sheets, facts, tank code, animation frames      |
| `bun run tank:fit`    | Fit a silhouette (image to bubbles) and write a tank JSON + comparison |

Run either without arguments for the full usage text.

## Layout

- `lib/` is pure and reusable (a future in-app image-to-tank flow can import it): `mask.ts` (picture to mask), `fit-bubbles.ts` (the fit), `style*.ts` (house-style metrics), `tank-facts.ts`, `tank-load.ts`, `limbs.ts`, `overlap.ts`, `render-svg.ts`, `contact-sheet.ts`, `sheet-spec.ts`, `compare.ts`.
- `render.ts` and `fit.ts` are thin CLIs: parse flags, call `lib/`, write files.
- `photoreal/` draws with the game's own picture maker: `page.ts` runs in headless Chromium, `painter.ts` serves it and asks for pictures, `paint-when-ready.ts` waits for the guns.
- Tests: `tests/tank-design-*.test.ts` (fit, limbs, mask, options, render, style), `e2e/tank-tool.spec.ts`.

## tank:render

```
bun run tank:render <id|code|file.json> [--out x.png] [--size 512] [--ring] [--facts]
bun run tank:render --sheet players|enemies|bosses|all --out x.png
bun run tank:render --ids a,b --files a.json,b.json --out x.png
bun run tank:render --items id:Manta,file:a.json@A,id:Maelstrom --row-breaks 1,2 --out x.png
```

Pictures are photoreal, as on the game's tank cards and in the editor. In play the film is a little fainter: cards and the editor thicken it. A single tank whose gun would cross the edge is drawn a little smaller than on its card. This needs Chromium (`bunx playwright install chromium`).

| Use        | When                                                                               |
| ---------- | ---------------------------------------------------------------------------------- |
| photoreal  | the look of the cards and the editor: final checks, A/B choices, guns, sides       |
| `--flat`   | a fast overview of shapes, bubble types and colour families; no browser; an `.svg` |
| `tank:fit` | always flat: fitting is about shape                                                |

- `--flat` draws the flat drawing. An `.svg` output is always flat.
- `--side player|enemy` (default player, as on every tank card). Photoreal only.
- `--background none|game|#rgb|#rrggbb` (default `#101a2b`). `game` is the sand (photoreal only); `none` is transparent: a sheet without panels, a single tank without text.
- `--no-label` leaves the text off a single tank; it is also left off below `--size 200`.
- `--size` 16-4096, `--cell` 64-2048. An unknown flag is an error.
- `--style-labels`, rings and facts work both ways.
- `--items` keeps order and mixes ids and files (a bare entry is an id). `@label` after an entry (text after the last `@`) shows as the first label line: A/B versions side by side.
- `--row-breaks 3,7` starts a new row at those tank indexes (from 0) on a custom sheet.
- `--rings` draws each tank's tier ring at the shared scale; with `--square`, tier 5+ also gets the +-283.5 placement square.
- `--style-labels` prints key style figures with the house range under each tank (orange = outside, red = far outside).
- Sheet labels read like `T8 · 50 parts · 6 animated`. Also: `--columns n --cell px --title text`.
- Single tank: `--ring` draws the ring. `--facts` prints JSON, `--facts-out file.json` writes it.
- Code: `--code` prints the tank code, `--code-out file.txt` writes it.
- Animation: `--frames N [--step K]` renders N frames K game frames apart (default 5) as `--out x.webp`, or `--strip --out x.png` for all frames side by side.
- `--style-ref --out-json file.json` computes the metrics of every built-in tank and the house range.

### Facts

`tier`, `bodyCells` (cells the game turns into the tier), `tierRange` (that tier's min/max cells), `parts`, `animatedParts` (1501-1505), `bp`/`bpCap`, `gp`/`gpCap`, `ring`, `extent`, `bodyExtent`, `maxCentre` (largest |x| or |y| of any part centre), `overlap` (1 - union / sum of body circle areas), `weaponScaleRange`, `mirrorSymmetric`, `style`, `styleFlags`, `valid` (the game's own save check plus twin-link problems; `[]` is good).

## Tank JSON

```json
{
  "name": "X",
  "parts": [
    { "type": 1005, "x": 0, "y": 0, "scale": 1, "key": "core" },
    { "type": 1002, "x": 40, "y": 20, "key": "a", "mirror": true }
  ],
  "limbs": [
    {
      "path": [
        [0, 10],
        [-40, 30],
        [-90, 50]
      ],
      "kind": "smooth-tentacle",
      "scale": [1, 0.6],
      "mirror": true,
      "key": "tail"
    }
  ]
}
```

- `key` names a part. `twin` is a key or an index in `parts`; twins must be reciprocal groups of 2 to 4.
- `"mirror": true` adds a copy mirrored across y=0 (y -> -y, rotation -> -rotation), twinned with it. A part on y=0 gets no copy.
- `limbs` are expanded after `parts` (keys `<key>-<i>`). Fields: `path`, `kind`, `scale` (n or [start,end], 0.1 to 3), `type`, `radius` [r0,r1], `gap`, `mirror`, `key`.
  - `tentacle` = part 1503 (41.8 px long at scale 1), `smooth-tentacle` = 1504 (45.55 px), `wiggle` = 1501 (13.1 px). Art points -x from the base; each part's base sits where the last ended, turned by path direction + 180 degrees.
  - `bubbles` = a chain of `type` bubbles, radius r0 -> r1, touching or `gap` px apart.
- If the file has both `code` and `parts`, `parts` wins (a differing code gives a warning on stderr).

## tank:fit (image to bubbles)

```
bun run tank:fit shape.svg --tier 8 --mirror y --reserve-bp 40 --name x --out-dir DIR
```

Flow: silhouette -> mask (`--mode auto|alpha|dark|light`, `--threshold`, `--fill-holes`, `--raster`) -> fit -> `DIR/x.json` (tank) and `DIR/x-compare.png`.

- Orientation: picture up = tank forward (+x). `--orient right` keeps the picture as is. `--mirror y` mirrors across the picture's vertical centre line.
- Budget: `--reserve-bp N` keeps BP for weapons; `--bp-budget N` sets body BP (default tier cap minus reserve); `--reserve x,y,r;...` keeps weapon spots free; `--max-parts N` (default 400).
- Look: `--palette base,dark,light`, `--sizes 1001,1005`, `--no-scale`, `--extent px`, `--min-radius`, `--no-outline`, `--refine n`, `--penalty n`, `--cell px`, `--max-overlap f`.
- Style: `--style house` (default) gives loose bubbles like the built-ins: no deep overlaps, a little seeded jitter, gaps accepted; IoU is traded for style. Tuning: `--max-depth` (1.05), `--min-depth` (0.7), `--max-neighbours` (4), `--seed` (1). `--style tight` covers the silhouette as closely as possible.
- Thickening: if the shape is short of the tier's body area it is grown outward; the compare sheet then says `grown N px`. Gaps may close; make the shape fuller, or use `--no-thicken` and add mass by hand.

### Compare sheet

Panels: source | mask | bubbles | overlay (mask tinted, bubbles outlined) | flat drawing (faces right). For the game's look, run the `look:` command `tank:fit` prints. Text: IoU, precision, recall (vs the mask), IoU vs the plain picture, overlap, parts, BP used/budget, body cells, extent/ring. A low IoU vs the picture with a high IoU vs the mask means thickening, not a bad fit. Overlap 0 = bubbles never overlap; high = many buried bubbles.

## Style figures

Measured on body bubbles (limb parts left out). Each figure is one number per tank:

| Figure | Meaning                                                            |
| ------ | ------------------------------------------------------------------ |
| depth  | median overlap depth of overlapping pairs                          |
| deep   | share of pairs deeper than the deep limit                          |
| edge   | share of bubbles whose overlaps are all shallow (sitting on a rim) |
| buried | share of bubbles whose centre lies inside another bubble           |
| gaps   | share of the closed outline not covered                            |
| sizeCv | coefficient of variation of radii                                  |
| irreg  | irregularity of nearest-neighbour spacing (0 on a lattice)         |
| nbrs   | median neighbours per bubble                                       |

House range: min..max of each figure over the player and enemy tanks of tiers 1-6, widened by 5% of the span, so no such built-in is flagged. The first boss is reported but does not define the range (outlier). `styleFlags` lists figures outside it; aim for 0-1.

## Game limits that matter

- Tier = covered body cells (overlap counted once), not reach or part count. Tier N holds cells up to `maxBodyPixels` in `src/game/data/tiers.json`: 3465, 7600, 12370, 18850, 29700, 46800 (t6), 73700 (t7); tier 8 above 73700.
- BP: 1 per bubble at any scale; the 1004 family (1004/1104/1204) costs 3. Caps (decision 42): 100 for tiers 1-6, 150 tier 7, 200 tier 8.
- Scale: bodies 0.2-3, weapons 25-300%, no cost.
- Tier 5+ save rule: part centres within +-283.5 (a square). The ring is only enforced below tier 6.
- GP caps: `gunPoints` per tier and level in `tiers.json` (decision 40): tier 7 28/35/44 (levels 6/7/8), tier 8 38/48 (levels 7/8).
- At most 400 parts.
