# Photoreal lab

Rendering scripts and prototypes for a photoreal Soap Tank look. Nothing here is part of the game build. Only scripts and live pages are kept; the pictures, videos and sheets they made were removed (they are made again by the scripts below).

## Final choices (docs/decisions.md)

| Decisions | Choice | Where |
| --- | --- | --- |
| 175, 222 | Core gun mount; replaces the "New" look only if built | `tanks/` |
| 210, 215, 218 | "Reef to abyss", Natural colour, our own 3D coral | `backgrounds3/` |
| 211, 212, 214 | Soap film look (L1), cool blue player, warm pink enemy, popping | `tanks2/` |
| 213 | Arena is the inside of one giant bubble | `backgrounds3/` |
| 216, 217, 219-221 | Pinch off journey, 7 s falling to 1.5 s, automatic | `live/journeys/` |

## Re-render

- Reef: `blender -b -noaudio --python backgrounds3/reef3.py -- <dir> <res%> <samples>`, then `blender -b -noaudio --python backgrounds3/post3.py -- <dir>/passes.exr <out dir>`.
- Descent and reef-fight sheets: `python3 backgrounds3/sheets3.py <work_dir>`.
- Soap film tanks: `tanks2/put_looks.py` (see its header), single bubble test `sh tanks2/run_single.sh <outdir>`.
- Game pictures and models (`public/`): `ingame/bake_*.py`, `export_guns.py`, `pack_*.py`, `reef_pieces.py`, `arena_strip.py` (see each header).
- Real game screens and tank designs: `screens/capture/` (run with the repo's bun tooling).
- Scripts name some inputs and outputs that were removed. They are rendered again on demand or can be regenerated with the scripts above.

## Open the live pages

Serve this folder, because WebGL textures do not load from `file://`:

```sh
cd design/photoreal-lab && python3 -m http.server 8080
```

- The journeys page loads its backgrounds and tank sprites from `out/` (removed); render them with the scripts above first.
- Journeys: http://localhost:8080/live/journeys/index.html (`?scale=2` for the full frame)
- Bubble lab: http://localhost:8080/live/index.html (notes in `live/FEASIBILITY.md`)
