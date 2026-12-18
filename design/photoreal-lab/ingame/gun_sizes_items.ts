// What the gun-sizes picture shows (decision 227); shared by the Pixi page (`gun_sizes_lab.ts`), the
// capture script (`capture_gun_sizes.ts`) and, through `layout.json`, the sheet. No DOM here.

/** From the smallest Machine Gun to the biggest cannon. */
export const WEAPONS_SHOWN = [2003, 2005, 2001, 2002, 3008, 3017, 3015, 3020] as const;
/** One cell, in layer pixels at field scale 1: the gun on its bubble, then one shot flying right. */
export const CELL_W = 340;
export const CELL_H = 130;
/** Where the part's origin sits in a cell, and where the shot is. */
export const ORIGIN = { x: 70, y: 65 };
export const SHOT_AT = { x: 225, y: 65 };
/** The picture is drawn this many times larger than the layer's pixels. */
export const ZOOM = 1.5;
/** `new`: the New look; `photo`: the photoreal look; `exact`: the photoreal look with the New look's outlines over it. */
export const MODES = ['new', 'photo', 'exact'] as const;
