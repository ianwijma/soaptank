import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

/** The background of `icon.svg`, painted behind it where an icon has to be a full square. */
const ICON_BACKGROUND = '#0b2029';

/**
 * `rounded` is the tab icon as it is. `square` fills the corners, for a system that cuts its own
 * shape (iOS). `maskable` also draws the art a little smaller, so that all of it stays inside the
 * middle circle (80% of the width) that a launcher's mask never cuts into.
 */
export type IconShape = 'rounded' | 'square' | 'maskable';

/** The tab icon (`icon.svg`) as a data URI, for an `<img>` inside an `ImageResponse`. */
export async function iconDataUri() {
  const svg = await readFile(join(process.cwd(), 'src/app/icon.svg'), 'base64');
  return `data:image/svg+xml;base64,${svg}`;
}

/** A PNG of the tab icon (`icon.svg`), drawn when the game is built. */
export async function appIcon(size: number, shape: IconShape) {
  const src = await iconDataUri();
  const art = shape === 'maskable' ? Math.round(size * 0.9) : size;
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: shape === 'rounded' ? 'transparent' : ICON_BACKGROUND,
      }}
    >
      <img src={src} width={art} height={art} alt="" />
    </div>,
    { width: size, height: size },
  );
}
