import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  LOADING_ICON,
  LOADING_LOOK,
  LOADING_REEF_UPRIGHT,
  LOADING_REEF_WIDE,
} from '@/components/loading-pictures';
import { STARTUP_IMAGES } from '../../startup-images';

/**
 * The look of the loading screen (decisions 278 and 289), made again here in pixels so that the
 * iPhone's launch picture and the page that follows it are one picture. Brightness, blur and
 * overlay are `LOADING_LOOK`; the icon's numbers are those of `.loading-icon` in globals.css.
 */
const { brightness: BRIGHTNESS, saturate: SATURATE, blur: BLUR, overlay: OVERLAY } = LOADING_LOOK;
/** The reef is made this many times smaller than the picture and stretched (file size). */
const SOFT = 3;
/** The icon: the share of the width, of the height, and where its middle is (a tall window). */
const ICON = { width: 0.62, height: 0.4, centreY: 0.45 };
/** A short window (a phone on its side, at most 520 screen pixels high): the icon rises and shrinks. */
const ICON_SHORT = { height: 0.36, centreY: 0.36 };
const ICON_SHADOW = { offset: 6, blur: 16, colour: { r: 0, g: 16, b: 26 }, alpha: 0.4 };

/** CSS `brightness()` then `saturate()` as one colour matrix. */
function colourMatrix(): [
  [number, number, number],
  [number, number, number],
  [number, number, number],
] {
  const s = SATURATE,
    b = BRIGHTNESS;
  return [
    [b * (0.213 + 0.787 * s), b * (0.715 - 0.715 * s), b * (0.072 - 0.072 * s)],
    [b * (0.213 - 0.213 * s), b * (0.715 + 0.285 * s), b * (0.072 - 0.072 * s)],
    [b * (0.213 - 0.213 * s), b * (0.715 - 0.715 * s), b * (0.072 + 0.928 * s)],
  ];
}

const publicFile = (address: string) => readFile(join(process.cwd(), 'public', address));

/** The launch picture of one screen: the blurred reef, the overlay and the icon with its shadow. */
async function launchPicture(width: number, height: number, ratio: number, landscape: boolean) {
  const reef = await publicFile(landscape ? LOADING_REEF_WIDE : LOADING_REEF_UPRIGHT);
  // The reef is soft anyway: it is made at a third of the size and stretched, which keeps the PNG
  // small (400 KB at most). Only the icon is drawn at full size.
  // The page's rules (globals.css): a window at most 520 px high, else an upright one at most
  // 780 px high (the SE and the 8 Plus), else the tall one. A launch picture is shown upright or on
  // its side at the device's own size, so its height in screen pixels is `height / ratio`.
  const screenHeight = height / ratio;
  const stops =
    landscape || screenHeight <= 520
      ? OVERLAY.short
      : screenHeight <= 780
        ? OVERLAY.low
        : OVERLAY.tall;
  const colour = `rgb(${OVERLAY.colour.join(',')})`;
  const halfWidth = Math.round(width / SOFT),
    halfHeight = Math.round(height / SOFT);
  const overlay = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${halfWidth}" height="${halfHeight}">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="${stops.from}" stop-color="${colour}" stop-opacity="0"/>` +
      `<stop offset="${stops.to}" stop-color="${colour}" stop-opacity="${OVERLAY.alpha}"/>` +
      `</linearGradient></defs><rect width="${halfWidth}" height="${halfHeight}" fill="url(#g)"/></svg>`,
  );
  const half = await sharp(reef)
    .resize(halfWidth, halfHeight, { fit: 'cover', kernel: 'lanczos3' })
    .blur((BLUR * ratio) / SOFT)
    .recomb(colourMatrix())
    .removeAlpha()
    .composite([{ input: overlay, left: 0, top: 0 }])
    .raw()
    .toBuffer({ resolveWithObject: true });
  // The raw description is spelt out: the `info` of a composite says "premultiplied", which would
  // make the stretch change the colours.
  const { data, info } = await sharp(half.data, {
    raw: { width: half.info.width, height: half.info.height, channels: half.info.channels },
  })
    .resize(width, height, { kernel: 'cubic' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const short = landscape; // a phone on its side is a short window
  const iconSize = Math.round(
    Math.min(width * ICON.width, height * (short ? ICON_SHORT.height : ICON.height)),
  );
  const centreY = height * (short ? ICON_SHORT.centreY : ICON.centreY);
  const left = Math.round((width - iconSize) / 2),
    top = Math.round(centreY - iconSize / 2);
  const icon = await sharp(await publicFile(LOADING_ICON))
    .resize(iconSize, iconSize, { kernel: 'lanczos3' })
    .png()
    .toBuffer();

  // The shadow: the icon's shape in the shadow's colour, blurred and moved down a little.
  const pad = Math.ceil(ICON_SHADOW.blur * ratio * 1.5);
  const silhouette = await sharp({
    create: {
      width: iconSize,
      height: iconSize,
      channels: 4,
      background: { ...ICON_SHADOW.colour, alpha: 0 },
    },
  })
    .composite([{ input: icon, blend: 'dest-in' }])
    .extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: { ...ICON_SHADOW.colour, alpha: 0 },
    })
    .blur((ICON_SHADOW.blur * ratio) / 2)
    .linear([1, 1, 1, ICON_SHADOW.alpha], [0, 0, 0, 0])
    .png()
    .toBuffer();

  return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .composite([
      {
        input: silhouette,
        left: left - pad,
        top: top - pad + Math.round(ICON_SHADOW.offset * ratio),
      },
      { input: icon, left, top },
    ])
    .png({ compressionLevel: 9, palette: true, quality: 70, effort: 10, dither: 0 })
    .toBuffer();
}

// The startup images (the iPhone shows one while the Home Screen app loads), as static files.
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return STARTUP_IMAGES.flatMap(({ file, legacyFile }) => [{ file }, { file: legacyFile }]);
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const image = STARTUP_IMAGES.find((one) => one.file === file || one.legacyFile === file)!;
  const png = await launchPicture(
    image.width,
    image.height,
    image.ratio,
    image.orientation === 'landscape',
  );
  return new Response(new Uint8Array(png), {
    headers: {
      'content-type': 'image/png',
      // The versioned address never changes its picture. The old address (v0.6.0's) answers with
      // the new picture too, but a device that asks again may get newer art, so no year.
      'cache-control':
        file === image.file
          ? 'public, immutable, no-transform, max-age=31536000'
          : 'public, no-transform, max-age=3600',
    },
  });
}
