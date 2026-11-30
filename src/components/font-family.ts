/**
 * Layout data names fonts by neutral identifier. No font file is shipped for
 * the `display-*` identifiers, so they are drawn in the browser's serif
 * face. Other names pass through.
 */
const DISPLAY_FONTS = new Set([
  'display-condensed',
  'display-round-small',
  'display-round',
  'display-heavy',
]);

export const cssFontFamily = (font?: string) => (font && DISPLAY_FONTS.has(font) ? 'serif' : font);
