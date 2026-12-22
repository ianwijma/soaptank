/**
 * Makes the app icons from the branding art (decision 174):
 *   src/app/icons/soaptank-{192,512,maskable-512}.png  the manifest icons
 *   src/app/apple-icon.png                              the iPhone icon (180)
 *   src/app/favicon.ico                                 the tab icon (16, 32, 48)
 *   src/app/startup/tank.png                            the icon on the startup images
 *   public/loading/icon-1.webp                          the icon on the loading screen
 * Sources: assets/branding/soaptank-icon.png (with background) and
 * assets/branding/soaptank-icon-transparent.png (transparent).
 *   bun tools/app-icons.ts
 * Rerun after changing the branding art, and give the manifest icons new file names then (cache).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type Sharp } from 'sharp';

const root = join(import.meta.dir, '..');
const BG = join(root, 'assets/branding/soaptank-icon.png');
const TR = join(root, 'assets/branding/soaptank-icon-transparent.png');
// The art is detailed, so lossless PNGs are large: a 256-colour palette keeps them small.
const png = { compressionLevel: 9, palette: true, quality: 90, effort: 10, dither: 0.8 } as const;

const resizeBg = (size: number) =>
  sharp(BG).resize(size, size, { kernel: 'lanczos3' }).removeAlpha();

async function save(image: Sharp, path: string) {
  writeFileSync(join(root, path), await image.png(png).toBuffer());
}

/** Smallest circle (approx.) round the visible art: centre searched near the bounding box middle. */
async function enclosingCircle() {
  const { data, info } = await sharp(TR)
    .ensureAlpha()
    .extractChannel(3)
    .resize(314, 314, { kernel: 'nearest' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const points: [number, number][] = [];
  let minX = w,
    minY = w,
    maxX = 0,
    maxY = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i]! <= 40) continue;
    const x = i % w,
      y = Math.floor(i / w);
    points.push([x, y]);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const scale = 1254 / w;
  const mx = (minX + maxX) / 2,
    my = (minY + maxY) / 2;
  let best = { r: Infinity, cx: mx, cy: my };
  for (let dx = -10; dx <= 10; dx++)
    for (let dy = -10; dy <= 10; dy++) {
      let r = 0;
      for (const [x, y] of points) r = Math.max(r, Math.hypot(x - mx - dx, y - my - dy));
      if (r < best.r) best = { r, cx: mx + dx, cy: my + dy };
    }
  return { r: best.r * scale, cx: best.cx * scale, cy: best.cy * scale };
}

async function maskable(size: number) {
  const { data, info } = await resizeBg(size)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  // The golden cannon would smear yellow into the blur: blue only.
  for (let i = 0; i < data.length; i += 4)
    if (data[i]! > 40) {
      data[i] = 2;
      data[i + 1] = 105;
      data[i + 2] = 195;
    }
  const background = await sharp(data, { raw: info })
    .blur(size * 0.09)
    .png()
    .toBuffer();
  const { r, cx, cy } = await enclosingCircle();
  const scale = (0.4 * size * 0.97) / r;
  const side = Math.round(1254 * scale);
  const art = await sharp(TR).resize(side, side, { kernel: 'lanczos3' }).png().toBuffer();
  return sharp(background)
    .composite([
      {
        input: art,
        left: Math.round(size / 2 - cx * scale),
        top: Math.round(size / 2 - cy * scale),
      },
    ])
    .removeAlpha();
}

/** The transparent art cut to its visible box, centred in a transparent square. */
async function favicon() {
  const { data, info } = await sharp(TR).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width,
    minY = info.height,
    maxX = -1,
    maxY = -1;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] === 0) continue;
    const p = (i - 3) / 4;
    const x = p % info.width,
      y = Math.floor(p / info.width);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const width = maxX - minX + 1,
    height = maxY - minY + 1;
  const side = Math.max(width, height);
  const cropped = await sharp(TR)
    .extract({ left: minX, top: minY, width, height })
    .png()
    .toBuffer();
  const square = await sharp({
    create: { width: side, height: side, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      {
        input: cropped,
        left: Math.floor((side - width) / 2),
        top: Math.floor((side - height) / 2),
      },
    ])
    .png()
    .toBuffer();
  const sizes = [16, 32, 48];
  const entries = await Promise.all(
    sizes.map((size) =>
      sharp(square).resize(size, size, { kernel: 'lanczos3' }).png(png).toBuffer(),
    ),
  );
  // ICONDIR (6 bytes), one ICONDIRENTRY (16 bytes) per image, then the PNG data.
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(entries[i]!.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += entries[i]!.length;
  });
  return Buffer.concat([header, ...entries]);
}

await save(resizeBg(192), 'src/app/icons/soaptank-192.png');
await save(resizeBg(512), 'src/app/icons/soaptank-512.png');
await save(await maskable(512), 'src/app/icons/soaptank-maskable-512.png');
await save(resizeBg(180), 'src/app/apple-icon.png');
writeFileSync(join(root, 'src/app/favicon.ico'), await favicon());
await save(sharp(TR).resize(320, 320, { kernel: 'lanczos3' }), 'src/app/startup/tank.png');
// The loading screen's icon: transparent, 768 px (62 % of a 430 px screen at 3 pixels per point is
// 800). The `-1` is the version: new art gets a new name, so the service worker and caches fetch it.
mkdirSync(join(root, 'public/loading'), { recursive: true });
writeFileSync(
  join(root, 'public/loading/icon-1.webp'),
  await sharp(TR)
    .resize(768, 768, { kernel: 'lanczos3' })
    .webp({ quality: 86, alphaQuality: 92, effort: 6 })
    .toBuffer(),
);
