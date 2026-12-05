# Notice

## Content kept from an earlier game

The content below is kept from an earlier game and credited to its original creators. It is not covered by the license of this repository (`AGPL-3.0-only`), which applies only to the code written for this project by its author and contributors.

Content kept from that game and excluded from the license:

- The built-in tank designs and their stored stats (`src/game/data/tanks.json`) and the two ally designs (`src/game/data/allies.json`). The game shows their author as "Unknown author"; the designs remain the work of that game's creators.
- The waves and enemy roster (`src/game/data/waves.json`, `src/game/data/roster.json`).
- The part names, costs and texts, including flavor text (`src/game/data/parts.json`), and the other game texts shown on screen.
- The menu and editor layouts.
- The display data in `src/game/data`: timelines, layouts, geometry, colors and effect clips that the stand-in artwork and screens are drawn from.
- That game's rules as such. The code in `src/game/simulation` and `src/game/core` that implements them was written for this project and is covered by the license like the rest of the code; the license cannot grant rights to the rules themselves.

No image, music or sound file from that game is bundled. Soap Tank draws its own stand-in artwork from the layout, geometry and animation data listed above, synthesizes its sound effects and placeholder music, and never reads another game's files.

## Third-party software

Dependencies keep their own licenses, found in their packages. Their own dependencies, some of which are bundled into the game, do the same.

Runtime dependencies:

- Next.js, MIT License
- React and React DOM, MIT License
- PixiJS, MIT License

Code adapted from other software:

- `src/game/core/exact-math.ts` is a TypeScript port of the sin, cos, atan and atan2 routines of fdlibm as kept in musl (`__sin.c`, `__cos.c`, `__rem_pio2.c`, `__rem_pio2_large.c`, `atan.c`, `atan2.c`; originally FreeBSD's `k_sin.c`, `k_cos.c`, `e_rem_pio2.c`, `k_rem_pio2.c`, `s_atan.c` and `e_atan2.c`). Two upstream notices apply, each kept as given.

  For `__sin.c`, `__cos.c`, `__rem_pio2.c`, `__rem_pio2_large.c` and `atan2.c`:

  ```text
  ====================================================
  Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

  Developed at SunSoft, a Sun Microsystems, Inc. business.
  Permission to use, copy, modify, and distribute this
  software is freely granted, provided that this notice
  is preserved.
  ====================================================
  ```

  `__rem_pio2.c` also says "Optimized by Bruce D. Evans."

  For `atan.c`:

  ```text
  ====================================================
  Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

  Developed at SunPro, a Sun Microsystems, Inc. business.
  Permission to use, copy, modify, and distribute this
  software is freely granted, provided that this notice
  is preserved.
  ====================================================
  ```

Development dependencies, used to build, check and test the game:

- Tailwind CSS and its PostCSS plugin, MIT License. The stylesheet it generates is part of the built game.
- TypeScript, Apache License 2.0
- Playwright Test, Apache License 2.0
- Prettier, MIT License
- Type definitions for Bun, Node.js, React and React DOM, MIT License
