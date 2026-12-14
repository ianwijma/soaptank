import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { STARTUP_IMAGES } from '../../startup-images';

// Drifting bubbles as portrait fractions of the screen: x and y of the screen, radius of its short
// side. Every size shows the same picture. The top and bottom 8% stay empty (notch, home bar). A
// landscape image turns the picture on its side (x and y swap), so the left and right 8% stay
// empty instead.
const BUBBLES: [x: number, y: number, r: number][] = [
  [0.127, 0.204, 0.127],
  [0.882, 0.168, 0.076],
  [0.789, 0.321, 0.041],
  [0.187, 0.356, 0.047],
  [0.9, 0.587, 0.144],
  [0.076, 0.556, 0.059],
  [0.221, 0.739, 0.098],
  [0.746, 0.775, 0.051],
  [0.543, 0.833, 0.03],
  [0.399, 0.141, 0.029],
  [0.645, 0.25, 0.022],
  [0.933, 0.391, 0.025],
  [0.449, 0.775, 0.022],
  [0.594, 0.72, 0.015],
  [0.322, 0.61, 0.019],
];
// Small highlights on some bubbles: x and y of the screen, radius of its width.
const GLINTS: [x: number, y: number, r: number][] = [
  [0.089, 0.184, 0.012],
  [0.857, 0.158, 0.008],
  [0.848, 0.563, 0.014],
  [0.191, 0.722, 0.009],
  [0.072, 0.55, 0.006],
];
/**
 * The transparent branding icon (`tank.png`, made by `bun tools/app-icons.ts`) as a data URI. Not
 * named `icon.png`: Next.js would serve that as the tab icon of this folder.
 */
async function iconDataUri() {
  const png = await readFile(join(process.cwd(), 'src/app/startup/tank.png'), 'base64');
  return `data:image/png;base64,${png}`;
}

/** The icon's width as a fraction of the short side, and (portrait) the height of its middle. */
const ICON = { width: 0.22, centerY: 0.442 };

function backdrop(width: number, height: number, landscape: boolean) {
  const short = Math.min(width, height);
  const circle = ([x, y, r]: number[]) =>
    `<circle cx="${(landscape ? y : x) * width}" cy="${(landscape ? x : y) * height}" r="${r * short}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<defs><radialGradient id="bg" cx="50%" cy="35%" r="75%">` +
    `<stop offset="0" stop-color="#15343d"/><stop offset="0.42" stop-color="#0c2028"/>` +
    `<stop offset="0.85" stop-color="#08171e"/></radialGradient>` +
    `<radialGradient id="b" cx="35%" cy="25%" r="75%">` +
    `<stop offset="0" stop-color="#d5fbff" stop-opacity="0.16"/>` +
    `<stop offset="0.6" stop-color="#69d8f8" stop-opacity="0.05"/>` +
    `<stop offset="1" stop-color="#bbfaff" stop-opacity="0.14"/></radialGradient></defs>` +
    `<rect width="${width}" height="${height}" fill="url(#bg)"/>` +
    `<g fill="url(#b)" stroke="#a2d8e3" stroke-opacity="0.28" stroke-width="${short * 0.0025}">` +
    BUBBLES.map((bubble) => circle(bubble)).join('') +
    `</g><g fill="#e8fcff" fill-opacity="0.35">` +
    GLINTS.map((glint) => circle(glint)).join('') +
    `</g></svg>`
  );
}

// The startup images (the iPhone shows one while the Home Screen app loads), as static files.
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return STARTUP_IMAGES.map(({ file }) => ({ file }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const { width, height, orientation } = STARTUP_IMAGES.find((image) => image.file === file)!;
  const landscape = orientation === 'landscape';
  const iconSize = Math.round(Math.min(width, height) * ICON.width);
  const centerY = landscape ? 0.5 : ICON.centerY;
  const background = `data:image/svg+xml;base64,${Buffer.from(backdrop(width, height, landscape)).toString('base64')}`;
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative' }}>
      <img src={background} width={width} height={height} alt="" style={{ position: 'absolute' }} />
      <img
        src={await iconDataUri()}
        width={iconSize}
        height={iconSize}
        alt=""
        style={{
          position: 'absolute',
          left: Math.round((width - iconSize) / 2),
          top: Math.round(height * centerY - iconSize / 2),
        }}
      />
    </div>,
    { width, height },
  );
}
