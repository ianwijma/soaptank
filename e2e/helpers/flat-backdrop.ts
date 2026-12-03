/**
 * A screenshot `style` for exact picture comparisons inside the tank creator: the gradient behind
 * everything goes flat black. Two captures of an unchanged page can differ there by one shade
 * (1/255) in a few pixels; what is painted over it comes out the same every time.
 */
export const FLAT_CREATOR_BACKDROP = `
  .stage-frame, .stage-background { background: #000 !important; }
  .stage-background::after { display: none !important; }
`;
