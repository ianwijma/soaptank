/**
 * The HUD panels' own rectangles, in stage pixels from their origins (the origins are in
 * hud-geometry.json). Drawing (render/hud-view.ts) and placement (hud-layout.ts) both read them.
 */
export const BARS_PANEL = { x: -17.7, y: 0, width: 524.2, height: 43, radius: 7 } as const;
export const WEAPONS_PANEL = { x: -26.05, y: 0.45, width: 122.45, radius: 7 } as const;
/** The pause button: its size and its distance to the corner in the 550x450 layout. */
export const PAUSE_BUTTON = { right: 14, bottom: 16, size: 24 } as const;

/**
 * What the bars panel holds when it is drawn `width` wide: the two bars get shorter by what the
 * panel loses, the text keeps its size, the name stays on the left and the count keeps its distance
 * to the right edge.
 */
export function barsContent(width: number = BARS_PANEL.width) {
  const cut = BARS_PANEL.width - width;
  return {
    panel: { ...BARS_PANEL, width },
    health: { x: -7.5, y: 20, width: 501.5 - cut, height: 10 },
    healthFrame: { x: -7.85, y: 19.65, width: 502.2 - cut, height: 10.7 },
    growth: { x: -7.5, y: 33, width: 501.5 - cut, height: 5 },
    growthFrame: { x: -7.85, y: 32.65, width: 502.2 - cut, height: 5.7 },
    /** Left edge of the tank's name. */
    name: { x: -5.5, y: 5.45 },
    /** Right edge of "N Bubbles left". */
    count: { x: 492.95 - cut, y: 5.45 },
  };
}
