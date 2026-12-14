/** The colours a growth bubble (a pickup) is drawn with: glow, body, rim and highlight. */
export const GROWTH_BUBBLE = {
  glow: 0x9dff35,
  body: 0x5bc52e,
  rim: 0xb6ff63,
  highlight: 0xeaffb9,
} as const;

/**
 * The piñata's bubble colour in the new look (decision 160), as a pair like the palette's colour
 * pairs: the growth bubble's rim colour in dark water, its body colour in light water.
 */
export const PINATA_DEWDROP = { dark: GROWTH_BUBBLE.rim, light: GROWTH_BUBBLE.body } as const;

/**
 * The piñata's shimmer: the growth bubble's colours in the order the tint cycles through them,
 * back down again so the colour never jumps.
 */
export const PINATA_SHIMMER: readonly number[] = [
  GROWTH_BUBBLE.body,
  GROWTH_BUBBLE.glow,
  GROWTH_BUBBLE.rim,
  GROWTH_BUBBLE.highlight,
  GROWTH_BUBBLE.rim,
  GROWTH_BUBBLE.glow,
];
/** Simulation frames a shimmer colour takes to blend into the next one. */
export const PINATA_SHIMMER_FRAMES = 8;

const channel = (color: number, shift: number) => (color >> shift) & 0xff;

/**
 * The 4x5 colour matrix (the `ColorMatrixFilter` layout) that washes a drawing toward a shimmer
 * colour: part of each pixel is kept, so the body's detail and the orange limbs stay readable,
 * part becomes the colour scaled by the pixel's brightness, and a little of the colour is added
 * on top, so the tank glows brighter than it is drawn instead of darker (a multiply tint cannot).
 */
export function pinataMatrix(color: number): number[] {
  const KEEP = 0.38,
    WASH = 0.95,
    GLOW = 0.2,
    luma = [0.3, 0.59, 0.11],
    rows = [16, 8, 0].map((shift) => channel(color, shift) / 255);
  return [
    ...rows.flatMap((c, row) =>
      luma
        .flatMap((l, col) => (col === row ? KEEP + WASH * c * l : WASH * c * l))
        .concat(0, GLOW * c),
    ),
    0,
    0,
    0,
    1,
    0,
  ];
}

/** The shimmer tint at a frame of the simulation: a smooth blend between the palette's colours. */
export function pinataTint(frame: number): number {
  const steps = PINATA_SHIMMER.length,
    position = (Math.max(0, frame) / PINATA_SHIMMER_FRAMES) % steps,
    from = PINATA_SHIMMER[Math.floor(position)],
    to = PINATA_SHIMMER[(Math.floor(position) + 1) % steps],
    mix = position - Math.floor(position);
  const blend = (shift: number) =>
    Math.round(channel(from, shift) + (channel(to, shift) - channel(from, shift)) * mix);
  return (blend(16) << 16) | (blend(8) << 8) | blend(0);
}
