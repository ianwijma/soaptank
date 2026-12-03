# Icon

The icon files in this folder are the project's own branding artwork, made with an image generator.

- The file without a suffix is the full-resolution square design: a translucent cyan bubble body with three bubble lobes and a golden cannon, on a dark blue background.
- The file ending in `-transparent` is the same design with the background removed.

Neither file is used by the application. The browser tab icon is `src/app/icon.svg`. The icons of an installed copy are PNGs drawn from that same file when the game is built (`src/app/app-icon.tsx`). All three are kept as Soap Tank artwork until the artwork overhaul.

## How the icon was made

This is a summary of the instructions given to the image generator, in three steps.

1. **Design.** A finished square app icon, 1024 × 1024 PNG, for a browser game about tanks made of bubbles: a top-down tank in a cheerful underwater arcade style. A large translucent cyan-blue circular bubble body with a crisp pale cyan rim, three smaller overlapping bubble lobes around the lower half, and one short golden-yellow rounded cannon pointing toward the upper right, clearly attached and reaching past the rim. No wheels or treads. Bold, simple shapes that stay recognizable at 32 pixels, filling about 75 percent of the canvas. A full-bleed deep navy and dark teal background with a soft radial glow; no border, rounded corners or mockup. A clean, vector-like emblem with restrained gradients and curved white highlights, avoiding photorealism, military realism, complex 3D and heavy neon bloom. No text, labels, watermark or extra symbols.
2. **Background removal.** Remove only the background, the glow and any loose bubbles outside the tank, leaving genuinely transparent pixels around the tank and in the gaps between its lobes. Keep the tank exactly as it is: shape, proportions, framing, colors, highlights, internal bubbles and rims.
3. **Edge cleanup.** Refine only the edge of the cutout: remove ragged fringe, specks and leftover glow so the outline is a smooth antialiased curve on any background. Keep the tank, its scale and its framing unchanged, with no added stroke or halo.
