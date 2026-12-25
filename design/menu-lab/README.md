# Menu prototype

The look and movement of the menu overhaul (decisions 292 to 296): one reef, a camera that flies between the screens, and a UI kit made of soap film. Throwaway code: nothing in the game imports it.

```sh
bun run dev --port 3177   # once, for the tank pictures; the next line writes them to out/site/art
bun design/menu-lab/bake-run.ts Manta Loki Pillbug "Crab Fortress" Hellbug Kraken Dragon
bun design/menu-lab/build.ts --serve   # http://localhost:3188
```

(`bake-run.ts` without names lists every built-in tank.)

| File | What it is |
| --- | --- |
| `film.ts` | The soap film, one piece of shader for everything |
| `foam.ts` | The lump of bubbles of the home and pause menus |
| `skins.ts`, `looks.ts` | The kit's parts and their colours (Smoked in the menus, Clear in the game) |
| `main.ts` | The world, the camera and the screens, with filler content |
| `check.ts`, `feel.ts`, `fps.ts` | A walk through all screens, the controls, the frame rate |
| `shots.ts`, `boards.ts`, `options.ts` | Pictures, before/after boards, option boards |

`out/` is not in git. The loose bubbles also need four sprites there that were cut by hand from the game's bubble atlas: `art/b-film-blue-192.webp`, `b-film-pink-192.webp`, `b-rim-blue-192.webp` and `b-rim-pink-192.webp`. The page does not start when one of these or of the seven tanks is missing.
