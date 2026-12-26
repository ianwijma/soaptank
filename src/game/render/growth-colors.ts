/** The colours of a growth bubble (a pickup): its body, and the lighter rim colour. */
export const GROWTH_BUBBLE = {
  body: 0x5bc52e,
  rim: 0xb6ff63,
} as const;

/**
 * The piñata's bubble colour (decision 160), as a pair like the palette's colour pairs: the growth
 * bubble's rim colour in dark water, its body colour in light water.
 */
export const PINATA_DEWDROP = { dark: GROWTH_BUBBLE.rim, light: GROWTH_BUBBLE.body } as const;
