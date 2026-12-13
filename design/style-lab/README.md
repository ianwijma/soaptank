# Style lab

Static mock-up boards (2400x1600) for new art directions. Shapes and gameplay never change: tanks come from the
real data (`src/game/data` via `tankShapes`), only shading, effects and UI skin differ per style.

## Render

```
bun design/style-lab/render.ts            # every style -> out/<nn>-<slug>.png
bun design/style-lab/render.ts 01 03      # by number prefix or full name
bun design/style-lab/render.ts 01 --clip=832,40,1528,700   # also out/<name>-clip.png, a 1:1 crop to inspect
bun design/style-lab/render.ts --serve    # http://127.0.0.1:3110/?style=01-iridescent-film (live reload by refresh)
```

Needs `bun install` and Playwright's Chromium. `data/tanks.json` is regenerated on every render
(`build-data.ts`). "Before" captures of the real game: `out/baseline/` (`capture-baseline.ts`, `capture-beam.ts`).

## Add a style

1. Copy `styles/00-current.js` to `styles/<nn>-<slug>.js` (two digits, kebab slug).
2. Set `id` (= file name), `name`, `blurb`, `palette`, `fonts`; override the hooks you care about.
3. Render it and look at the PNG. Do not edit `lib/` or `scene.js`: every board has the same layout and content.

## Style interface (`export default { ... }`)

Every hook is `(g, data, ctx)`; `g` is a 2D canvas context already moved into the panel. Hooks you skip fall back to
`lib/defaults.js`. Always `g.save()` / `g.restore()` around state changes.

| Key | Purpose |
| --- | --- |
| `id`, `name`, `blurb` | board card text |
| `palette` | `bg`, `text`, `accent`, `team: {player, enemy: [tier 1..8]}`, `swatches: [{name, color}]` (8 fit) |
| `fonts` | `display`, `ui` css stacks, `displayWeight`, optional `faces: [{family, url, weight}]` |
| `background(g, {kind}, ctx)` | water for a panel: kind `menu game hit heavy closeup`; fill `ctx.w x ctx.h` |
| `arena(g, {cx,cy,r}, ctx)` | edge of the play field |
| `tankUnder` / `tankOver(g, {name,tier,team,extent}, ctx)` | halo or overlay, tank space, +x forward |
| `bubble(g, b, ctx)` | one bubble: `x y r base rim lineWidth glints alpha team tier kind` (kind `tank free debris target`) |
| `pickup(g, {x,y,r,kind,color}, ctx)` | health / ammo / upgrade |
| `projectile(g, {x,y,r,angle,kind,color,trail}, ctx)` | kind `player enemy big`; `trail` is oldest first |
| `beam(g, {x0,y0,x1,y1,width,color,t}, ctx)` | beam weapon; `t` seconds, use it for wobble |
| `impact(g, {x,y,r,age,angle,kind,color}, ctx)` | kind `hit burst beam`; `age` 0..1 |
| `particle(g, {x,y,r,age,alpha,kind,color}, ctx)` | small shed droplets |
| `pop(g, {x,y,r,age}, ctx)` | a bubble popping |
| `hud(g, {name,left,hp,xp,level,minimap}, ctx)` | minimap, level and xp, life bar |
| `menuTitle(g, {title,cx,cy,size}, ctx)`, `menuButton(g, item, ctx)` | menu in 550x450 stage units; item has `cx cy w h icon iconSize primary hovered label` |
| `infoCard(g, {name,id,blurb}, ctx)` | optional; replaces the default name + swatch card |

`ctx`: `w h` panel size, `px` screen pixels per local unit (use it to keep hairlines crisp inside scaled tanks),
`rot` total rotation (counter-rotate highlights so the light stays fixed in the world), `t` seconds,
`palette`, `fonts`, `rng(seed)`, `util` (`mix lighten hsl rgba text icon roundRect ...`, see `lib/util.js`).
Team and tier arrive on every tank bubble (`b.team`, `b.tier`): keep them readable as a tint.

## Current direction (round 7)

- **World light by distance.** Lightness belongs to the world: bright shallow water near the centre, the calm Deep
  look (`11-film-deep`) far out. One module drives it: `styles/_world-film.js` (`worldStyle(light, id, name, blurb, bubble)`,
  light 1 = start, 0 = far out). Boards 18-22 are round 5 (kept), boards 23-25 are the current look.
- **Dewdrop bubbles** (rendering D, chosen in round 6): soft fresnel rim, no inner ring, a lensed body, darker underside,
  crescent highlight. Small drops stay light (body, shade and lens fade with size) so dense tanks do not turn muddy.
  Pass `'D'` as the 5th argument of `worldStyle`; `'A'`-`'C'` are the other round 6 renderings.
- **Subtle colour:** thin-film colour at about 65% of round 5 (`shellIri`), fading to none in the dark.
- Non-round controls and HUD plates use `glassCapsule` (edge falloff, soft top highlight), not a stretched circle.
- Files: `styles/_film-kit.js` (renderer: `shellFilm`, `glassCapsule`), `styles/_world-film.js`,
  `styles/23-dewdrop-start.js`, `24-dewdrop-mid.js`, `25-dewdrop-far.js`.
- Sheets: `bun design/style-lab/bubble-study.ts` (round 6 study), `bun design/style-lab/round7-sheets.ts` (round 7:
  start vs far, before/after, effects; needs boards 18, 22, 23, 25), older ones via `sheet.ts` and `world-sheet.ts`.
