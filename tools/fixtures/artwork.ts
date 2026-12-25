import { setFieldFixtureLayout } from './field-layout';
import { importAvatarFixture } from './avatar-attachments';
import { importActorFixtures } from './actor-attachments';
import { fixtureRenderer } from './fixture-renderer';
import {
  bytesOf,
  changedPixels,
  onStage,
  paintPanel,
  shotPicture,
  stageCrop,
} from './picture-pixels';
import { Rectangle, type Container } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { rasterPixels } from '../../src/game/assets/raster';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Projectile } from '../../src/game/core/types';
import { STARTER } from '../../src/game/data/catalog';
import { createProjectile } from '../../src/game/simulation/create-projectile';
import { tickBullet } from '../../src/game/simulation/projectiles';
import { createTank } from '../../src/game/simulation/tank';
import { World, emptyInput } from '../../src/game/simulation/world';

/** Authored dimensions, the actual procedural paint and the shoot-down adapter. */
export async function showArtworkProof(pack: AssetPack, host: HTMLElement) {
  const world = new World([], [], 43);
  const mount = document.createElement('div');
  host.append(mount);
  const renderer = await fixtureRenderer(pack, mount);
  const canvas = document.createElement('canvas');
  canvas.width = 550;
  canvas.height = 450;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#0b3c5a';
  ctx.fillRect(0, 0, 550, 450);
  const panels: { row: number; ink: number; painted: number; control: number }[] = [];
  // Accent pixels of each live mount: how its side's colour differs from the other side's.
  type Accents = { bluer: number; redder: number };
  let livePalette: { player: Accents; enemy: Accents } | undefined;
  type Picture = {
    shown: HTMLCanvasElement;
    bare: HTMLCanvasElement;
    ink: number;
    control: number;
  };
  const panel = (row: number, label: string, picture: Picture) => {
    const y = row * 112.5;
    const painted = paintPanel(ctx, picture, 0, y, 275, 112.5);
    ctx.fillStyle = '#e7f7ff';
    ctx.font = '11px Arial';
    ctx.fillText(label, 7, y + 13);
    panels.push({ row, ink: picture.ink, painted, control: picture.control });
  };
  const capture = (row: number, label: string) =>
    panel(
      row,
      label,
      shotPicture(
        renderer,
        world,
        DEFAULT_SETTINGS,
        onStage(renderer, new Rectangle(-120, -40, 240, 80)),
      ),
    );
  /** The two live mounts: what the guns alone paint, found by hiding the film's gun meshes. */
  const captureMounts = (row: number, label: string) => {
    // The film layer is the piñata glow, the film and the shields; the film's second child holds
    // the live guns. The ink asserted below proves it is them.
    const guns = (renderer as unknown as { photorealHandle: { filmLayer: Container } })
      .photorealHandle.filmLayer.children[1].children[1];
    // The retained avatar stays at World-local0. Place the live-mount comparison in separate
    // crop halves without moving that avatar.
    const frame = onStage(renderer, new Rectangle(-60, -40, 240, 80));
    renderer.draw(world, DEFAULT_SETTINGS);
    const shown = stageCrop(renderer, frame);
    // The same scene drawn once more.
    renderer.draw(world, DEFAULT_SETTINGS);
    const again = bytesOf(stageCrop(renderer, frame));
    guns.visible = false;
    const bare = stageCrop(renderer, frame);
    guns.visible = true;
    const pixels = bytesOf(shown),
      without = bytesOf(bare);
    // The same two guns with the sides swapped: what changes on them is the side's colour.
    const enemy = world.field.enemies[0];
    world.player.side = 'enemy';
    enemy.side = 'ally';
    renderer.draw(world, DEFAULT_SETTINGS);
    const swapped = bytesOf(stageCrop(renderer, frame));
    world.player.side = 'player';
    enemy.side = 'enemy';
    renderer.draw(world, DEFAULT_SETTINGS);
    // Gun pixels of one half that are clearly redder, or bluer, than with the other side.
    const accents = (right: boolean) => {
      const found = { bluer: 0, redder: 0 };
      for (let i = 0; i < pixels.length; i += 4) {
        if ((i / 4) % shown.width >= shown.width / 2 !== right) continue;
        const gun = [0, 1, 2].some((c) => pixels[i + c] !== without[i + c]);
        if (!gun) continue;
        const warmth = pixels[i] - pixels[i + 2] - (swapped[i] - swapped[i + 2]);
        if (warmth < -30) found.bluer++;
        if (warmth > 30) found.redder++;
      }
      return found;
    };
    livePalette = { player: accents(false), enemy: accents(true) };
    panel(row, label, {
      shown,
      bare,
      ink: changedPixels(pixels, without),
      control: changedPixels(pixels, again),
    });
  };
  const make = (world: World, options: Partial<Projectile>) =>
    createProjectile(world.nextId(), {
      owner: world.player.uid,
      enemy: false,
      kind: 'shell',
      symbol: 1721,
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      damage: 1,
      ...options,
    });
  const sizes: { symbol: number; width: number; height: number }[] = [];
  try {
    world.field.tutorial = 0;
    world.fieldDisplays.selectTutorial(world.field, 0);
    const body = { ...STARTER.parts[0], type: 1003, radius: 22.5, x: 0, y: 0 };
    world.player = createTank(
      world.nextId(),
      { ...STARTER, parts: [body, { ...STARTER.parts[1], type: 2001, x: 24, y: 0 }] },
      'player',
      0,
      0,
    );
    importAvatarFixture(world);
    world.field.enemies = [
      createTank(
        world.nextId(),
        {
          ...STARTER,
          id: 'palette-enemy',
          avatar: false,
          parts: [body, { ...STARTER.parts[1], type: 4001, x: 24, y: 0 }],
        },
        'enemy',
        // Far enough right that its mount stays in its own half of the crop.
        100,
        0,
      ),
    ];
    importActorFixtures(world);
    // Settled with both weapons on the field, so that their gun models are up.
    await renderer.settle(world);
    captureMounts(0, 'Weapon colors · player / enemy');
    world.field.enemies = [];
    const rows = [
      [
        { symbol: 1721, x: -75 },
        { symbol: 1721, x: -15, artScale: 2.5 },
        { symbol: 1794, x: 65, kind: 'pierce' },
      ],
      [
        { symbol: 1809, x: -65, kind: 'seeker', enemy: true },
        { symbol: 1827, x: 0, kind: 'seeker' },
        { symbol: 2016, x: 70, kind: 'orbital' },
      ],
      [
        { symbol: 2177, x: -65, kind: 'rocket', enemy: true },
        { symbol: 2031, x: 0, kind: 'flak' },
        { symbol: 1831, x: 70, kind: 'sapper', enemy: true },
      ],
    ] as Partial<Projectile>[][];
    for (let row = 0; row < rows.length; row++) {
      world.bullets = rows[row].map((options) => make(world, options));
      for (const b of world.bullets) {
        world.projectileTimelines.initialize(b);
        if (b.kind === 'flak') world.projectileTimelines.hold(b, 15);
        const bounds = pack.projectileBounds(b);
        sizes.push({ symbol: b.symbol, width: bounds.width, height: bounds.height });
      }
      capture(
        row + 1,
        [
          'Basic12 / heavy30 / Massive74',
          'Enemy homing / seeker / orbital',
          'Rocket / Flak15 / Sapper3',
        ][row],
      );
    }
    const intercept = (() => {
      const world = new World([], [], 43);
      world.player.x = -200;
      setFieldFixtureLayout(world);
      world.hitTest = () => false;
      const shell = make(world, { artScale: 2.5 });
      const seeker = make(world, {
        kind: 'seeker',
        symbol: 1809,
        enemy: true,
        x: 10,
        owner: 999,
        targetId: world.player.uid,
      });
      world.addBullet(shell);
      world.addBullet(seeker);
      const hit = pack.hitProjectile(shell, seeker.x, seeker.y);
      tickBullet(world, seeker, emptyInput());
      return {
        hit,
        seekerRemoved: seeker.dead,
        shellAlive: !shell.dead,
        outsideOldRadius: Math.hypot(seeker.x - shell.x, seeker.y - shell.y) > shell.radius,
      };
    })();
    const palette = (id: number) => {
      const r = pack.part(id),
        values = [0, 0, 0],
        pixels = rasterPixels(r);
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4)
        // Compare saturated paint; differently sized rims/glints skew a whole-image average.
        if (pixels[i + 3] > 128 && pixels[i] - pixels[i + 2] > 100) {
          count++;
          for (let c = 0; c < 3; c++) values[c] += pixels[i + c];
        }
      return { r: values[0] / count, g: values[1] / count, b: values[2] / count, count };
    };
    const bodyRaster = pack.part(1003),
      cx = Math.floor(bodyRaster.canvas.width / 2),
      cy = Math.floor(bodyRaster.canvas.height / 2),
      offset = (cy * bodyRaster.canvas.width + cx) * 4;
    const bodyPixel = [...rasterPixels(bodyRaster).slice(offset, offset + 4)];
    let galleryHash = 2166136261;
    for (const byte of ctx.getImageData(0, 0, 550, 450).data)
      galleryHash = Math.imul(galleryHash ^ byte, 16777619);
    return {
      sizes,
      intercept,
      panels,
      palette: {
        player: palette(2001),
        enemy: palette(4001),
        bodyAlpha: bodyPixel[3],
        bodyPixel,
      },
      livePalette,
      galleryHash: galleryHash >>> 0,
    };
  } finally {
    renderer.destroy();
    host.replaceChildren(canvas);
  }
}
