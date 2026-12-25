import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';

type Point = { x: number; y: number };
type Shot = { kind: 'beam' | 'healBeam'; start: Point; end: Point; touching: boolean };
type Shown = {
  look: string;
  light: number;
  beams: number;
  contact: boolean;
  beamView: { beams: number; ropes: number; splash: boolean } | null;
  shots: Shot[];
  stage: { width: number; height: number };
  photoreal: boolean;
  paint: {
    kind: Shot['kind'];
    along: number[];
    last: number;
    control: number;
    rgb: number[];
  }[];
  contacts: Record<Shot['kind'], Point>;
};

/** The beam look fixture's proof (the JSON in the status dataset). */
async function shown(page: Page, query: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:3102/?fixture=beam-look&${query}`);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-beam-look'))!) as Shown;
  expect(errors).toEqual([]);
  return proof;
}

/** The stage canvas as RGB pixels, one per stage px. */
async function pixels(page: Page, proof: Shown) {
  const png = await page.locator('#stage canvas').screenshot();
  const { data, info } = await sharp(png)
    .resize(Math.round(proof.stage.width), Math.round(proof.stage.height))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    at: (x: number, y: number) => {
      const i = (Math.round(y) * info.width + Math.round(x)) * info.channels;
      return x < 0 || y < 0 || x >= info.width || y >= info.height
        ? undefined
        : ([data[i], data[i + 1], data[i + 2]] as const);
    },
  };
}
type Pixels = Awaited<ReturnType<typeof pixels>>;

const whiteish = (p: readonly number[]) => Math.min(p[0], p[1], p[2]) > 215;
const diff = (p: readonly number[], q: readonly number[]) =>
  Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);

/** Positions across the beam at u of its length: the normal's unit vector and the point. */
function across(shot: Shot, u: number) {
  const dx = shot.end.x - shot.start.x,
    dy = shot.end.y - shot.start.y,
    len = Math.hypot(dx, dy);
  return {
    x: shot.start.x + dx * u,
    y: shot.start.y + dy * u,
    nx: -dy / len,
    ny: dx / len,
    len,
  };
}

/**
 * How much colour the beam adds around its middle: the mean of (pixel - background) over a band
 * across the beam, skipping white pixels (the core and the splash), where the background is read
 * 30 px to the side. Returns the three channel means.
 */
function cast(px: Pixels, shot: Shot, absolute = false) {
  const sum = [0, 0, 0];
  let count = 0;
  for (const u of [0.4, 0.5, 0.6]) {
    const c = across(shot, u);
    for (let o = -10; o <= 10; o++) {
      const p = px.at(c.x + c.nx * o, c.y + c.ny * o),
        bg = px.at(c.x + c.nx * (o + 30), c.y + c.ny * (o + 30));
      if (!p || !bg || whiteish(p)) continue;
      for (let i = 0; i < 3; i++) sum[i] += absolute ? p[i] : p[i] - bg[i];
      count++;
    }
  }
  return sum.map((s) => s / Math.max(1, count));
}

/** Pixels across the beam that differ from the background 30 px away, at the best of 5 places. */
function widest(px: Pixels, shot: Shot) {
  let best = 0;
  for (const u of [0.3, 0.4, 0.5, 0.6, 0.7]) {
    const c = across(shot, u);
    let n = 0;
    for (let o = -16; o <= 16; o++) {
      const p = px.at(c.x + c.nx * o, c.y + c.ny * o),
        bg = px.at(c.x + c.nx * (o + 36), c.y + c.ny * (o + 36));
      if (p && bg && diff(p, bg) > 14) n++;
    }
    best = Math.max(best, n);
  }
  return best;
}

/** Bright (near white) pixels within `r` px of a beam's end. */
function brightNear(px: Pixels, at: Point, r: number) {
  let n = 0;
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++) {
      const p = px.at(at.x + x, at.y + y);
      if (p && x * x + y * y <= r * r && whiteish(p)) n++;
    }
  return n;
}

for (const light of [1, 0])
  test(`a beam reaches its contact and no further, heal told from damage: ${
    light ? 'light' : 'dark'
  } water`, async ({ page }) => {
    const proof = await shown(page, `reducedMotion=1&light=${light}`);
    expect(proof.photoreal).toBe(true);
    expect(proof.light).toBe(light);
    expect(proof.beams).toBe(3);
    expect(proof.contact).toBe(true);
    for (const shot of proof.shots.filter((s) => s.touching)) {
      // The beam ends on the tank it touches (a body of 22.5 px).
      const contact = proof.contacts[shot.kind];
      expect(Math.hypot(shot.end.x - contact.x, shot.end.y - contact.y)).toBeLessThan(22.5);
    }
    expect(proof.paint).toHaveLength(3);
    for (const [index, beam] of proof.paint.entries()) {
      const note = JSON.stringify(beam);
      // Painted all along its length (the wall beam's far half is off the screen) ...
      expect(beam.along.length, note).toBeGreaterThanOrEqual(proof.shots[index].touching ? 4 : 2);
      for (const across of beam.along) expect(across, note).toBeGreaterThanOrEqual(3);
      expect(beam.control, note).toBe(0);
      if (!proof.shots[index].touching) continue;
      // ... and ending in its burst, which reaches 17 to 22 px past the end, by its pulse: less is a
      // beam that stops short, more is one that runs on.
      expect(beam.last, note).toBeGreaterThanOrEqual(16);
      expect(beam.last, note).toBeLessThanOrEqual(23);
    }
    const damage = proof.paint.find((p, i) => p.kind === 'beam' && proof.shots[i].touching)!,
      heal = proof.paint.find((p) => p.kind === 'healBeam')!;
    const note = `heal ${heal.rgb} damage ${damage.rgb}`;
    // The heal beam is green; the player's damage beam is the side's blue, not the enemy's pink (which
    // has more blue than green too, but the most red).
    expect(heal.rgb[1], note).toBeGreaterThan(heal.rgb[0] + 30);
    expect(heal.rgb[1], note).toBeGreaterThan(heal.rgb[2] + 15);
    expect(damage.rgb[2], note).toBeGreaterThan(damage.rgb[1] + 25);
    expect(damage.rgb[2], note).toBeGreaterThan(damage.rgb[0] + 50);
  });

// Old look only: goes with step 14. Classic's beam line and the drop beam (`R/beam-view.ts`).
for (const [name, query, look, light] of [
  ['classic', 'look=classic', 'classic', undefined],
  ['new look in light water', 'look=new&light=1', 'new', 1],
  ['new look in dark water', 'look=new&light=0', 'new', 0],
] as const)
  test(`beam look scene has three beams and a damage beam in contact: ${name}`, async ({
    page,
  }) => {
    const proof = await shown(page, query);
    expect(proof.look).toBe(look);
    if (light !== undefined) expect(proof.light).toBe(light);
    expect(proof.beams).toBe(3);
    expect(proof.contact).toBe(true);
    if (look === 'new') {
      expect(proof.beamView?.beams).toBe(3);
      expect(proof.beamView?.ropes).toBeGreaterThanOrEqual(12);
      expect(proof.beamView?.splash).toBe(true);
    } else expect(proof.beamView?.beams ?? 0).toBe(0);
  });

// Old look only: goes with step 14. The drop beam's core, sheath and splash (`R/beam-view.ts`).
for (const [name, query] of [
  ['light water', 'look=new&light=1'],
  ['dark water', 'look=new&light=0'],
] as const)
  test(`the damage beam reads pink, the heal beam green, the sheath is wide: ${name}`, async ({
    page,
  }) => {
    const proof = await shown(page, query),
      px = await pixels(page, proof);
    const damage = proof.shots.find((s) => s.kind === 'beam' && s.touching)!,
      wall = proof.shots.find((s) => s.kind === 'beam' && !s.touching)!,
      heal = proof.shots.find((s) => s.kind === 'healBeam')!;
    expect(damage && wall && heal).toBeTruthy();
    // (a) pink: the beam adds clearly more red than green or blue to the water (which is teal,
    // so red is the channel pink changes most); (b) green: it adds clearly more green than blue,
    // and is not red-dominated (the film strands carry some red and gold).
    const pink = cast(px, damage),
      green = cast(px, heal);
    expect(pink[0] - pink[1], `pink ${pink}`).toBeGreaterThanOrEqual(5);
    expect(pink[0], `pink ${pink}`).toBeGreaterThan(pink[2]);
    expect(green[1] - green[2], `green ${green}`).toBeGreaterThanOrEqual(15);
    // (the water is red-poor teal, so any beam colour adds red to it: the added colour alone
    // cannot say "green". The pixels themselves can: the heal ribbon is green-dominant.)
    const healPixels = cast(px, heal, true),
      damagePixels = cast(px, damage, true);
    expect(healPixels[1] - healPixels[0], `heal pixels ${healPixels}`).toBeGreaterThanOrEqual(50);
    expect(healPixels[1], `heal pixels ${healPixels}`).toBeGreaterThan(healPixels[2]);
    // heal and damage separate clearly on the green-minus-red axis (added colour and pixels)
    expect(
      green[1] - green[0] - (pink[1] - pink[0]),
      `heal ${green} damage ${pink}`,
    ).toBeGreaterThanOrEqual(60);
    expect(
      healPixels[1] - healPixels[0] - (damagePixels[1] - damagePixels[0]),
      `heal ${healPixels} damage ${damagePixels}`,
    ).toBeGreaterThanOrEqual(55);
    // (c) the sheath is wide: at least half the beam width of pixels differ from the water
    expect(widest(px, damage)).toBeGreaterThanOrEqual(8);
    expect(widest(px, heal)).toBeGreaterThanOrEqual(8);
    // (d) the splash sits at the damage beam's end, (e) not at the end of the beam to the wall
    expect(brightNear(px, damage.end, 14)).toBeGreaterThanOrEqual(12);
    expect(brightNear(px, wall.end, 14)).toBeLessThanOrEqual(2);
  });
