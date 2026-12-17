# Photoreal lab

Concept art and rendering-only prototypes for a photoreal Soap Tank look. Nothing here is part of the game build. Only the final choices are kept; older rounds and unused looks were removed.

## Final choices (docs/decisions.md)

| Decisions | Choice | Where |
| --- | --- | --- |
| 175, 188 | Core gun mount; replaces the "New" look only if built | `out/tanks/sheet-mounts-*.png` |
| 176, 181, 184 | "Reef to abyss", Natural colour, our own 3D coral | `backgrounds3/`, `out/round3/backgrounds/` |
| 177, 178, 180 | Soap film look (L1), cool blue player, warm pink enemy, popping | `tanks2/`, `out/round2/bubbles/` |
| 179 | Arena is the inside of one giant bubble | `out/round3/backgrounds/reef-fight.png` |
| 182, 183, 185-187 | Pinch off journey, 7 s falling to 1.5 s, automatic | `live/journeys/`, `out/round2/journeys-final/` |

## Re-render

- Reef: `blender -b -noaudio --python backgrounds3/reef3.py -- <dir> <res%> <samples>`, then `blender -b -noaudio --python backgrounds3/post3.py -- <dir>/passes.exr out/round3/backgrounds`.
- Descent and reef-fight sheets: `python3 backgrounds3/sheets3.py <work_dir>`.
- Soap film tanks: `tanks2/put_looks.py` (see its header), single bubble test `sh tanks2/run_single.sh <outdir>`.
- Real game screens and tank designs: `screens/capture/` (run with the repo's bun tooling).
- Scripts name some inputs and outputs that were removed (older backgrounds, giant bubble cache, round 2 journeys). They are rendered again on demand or can be regenerated with the scripts above. Some sheets were saved as `.webp`; the scripts still write `.png`.

## Open the live pages

Serve this folder, because WebGL textures do not load from `file://`:

```sh
cd design/photoreal-lab && python3 -m http.server 8080
```

- Journeys: http://localhost:8080/live/journeys/index.html (`?scale=2` for the full frame)
- Bubble lab: http://localhost:8080/live/index.html (notes in `live/FEASIBILITY.md`)
