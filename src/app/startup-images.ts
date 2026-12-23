/** The portrait iPhone screens (CSS points and pixel ratio) that get a startup image. */
const SCREENS = [
  { width: 375, height: 667, ratio: 2 }, // SE, 8
  { width: 414, height: 736, ratio: 3 }, // 8 Plus
  { width: 375, height: 812, ratio: 3 }, // X, XS, 11 Pro, 12 mini, 13 mini
  { width: 414, height: 896, ratio: 2 }, // XR, 11
  { width: 414, height: 896, ratio: 3 }, // XS Max, 11 Pro Max
  { width: 390, height: 844, ratio: 3 }, // 12, 12 Pro, 13, 13 Pro, 14
  { width: 428, height: 926, ratio: 3 }, // 12 Pro Max, 13 Pro Max, 14 Plus
  { width: 393, height: 852, ratio: 3 }, // 14 Pro, 15, 15 Pro, 16
  { width: 430, height: 932, ratio: 3 }, // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  { width: 402, height: 874, ratio: 3 }, // 16 Pro, 17, 17 Pro
  { width: 420, height: 912, ratio: 3 }, // 17 Air
  { width: 440, height: 956, ratio: 3 }, // 16 Pro Max, 17 Pro Max
];

/** The launch pictures' version, part of their address: raise it when the art changes. */
const STARTUP_VERSION = 2;

/**
 * Each startup image: its file name, pixel size and the media query that picks it. A landscape
 * image has the sides swapped, but its query names the same device size: iOS reports
 * `device-width` and `device-height` of the screen in portrait, whatever way it is held.
 */
export const STARTUP_IMAGES = SCREENS.flatMap(({ width, height, ratio }) =>
  (['portrait', 'landscape'] as const).map((orientation) => {
    const pixels =
      orientation === 'portrait'
        ? { width: width * ratio, height: height * ratio }
        : { width: height * ratio, height: width * ratio };
    return {
      ...pixels,
      ratio,
      orientation,
      // New art gets a new address: v0.6.0's pictures were cached "immutable" for a year, so a
      // device that has them would never ask again. The old address still answers (`legacyFile`).
      file: `${pixels.width}x${pixels.height}-${STARTUP_VERSION}.png`,
      legacyFile: `${pixels.width}x${pixels.height}.png`,
      media:
        `(device-width: ${width}px) and (device-height: ${height}px) and ` +
        `(-webkit-device-pixel-ratio: ${ratio}) and (orientation: ${orientation})`,
    };
  }),
);
