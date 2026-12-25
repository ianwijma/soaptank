import type { Sprite } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Pickup } from '../../src/game/core/types';
import { fixtureRenderer } from './fixture-renderer';
import { spawnPickups } from '../../src/game/simulation/pickups';
import { World } from '../../src/game/simulation/world';

/** Artificial physical-child controls; neither ordinary gameplay nor real clip timing. */
export async function showPickupOwnership(pack: AssetPack, host: HTMLElement) {
  const world = new World([], [], 151);
  spawnPickups(world, { x: -90, y: 30 }, 55);
  const [a, b, c] = world.pickups;
  b.x = -30;
  c.x = 30;
  const old = world.field,
    names = new Map<Pickup, string>([
      [a, 'A50'],
      [b, 'B5'],
      [c, 'C1'],
    ]);
  const clips = [a, b, c].map((p) => world.pickupDisplays.read(p)!.clip);
  world.pause();
  const renderer = await fixtureRenderer(pack, host);
  await renderer.settle(world);
  const sheet = document.createElement('canvas');
  sheet.width = 550;
  sheet.height = 600;
  sheet.style.height = host.style.height = '600px';
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = '#0b3c5a';
  ctx.fillRect(0, 0, 550, 600);
  // What photoreal draws per pickup: a pooled drop sprite, in display order, and the glow's history,
  // which is kept per pickup object.
  const inner = renderer as unknown as {
    pickupBubbles: { bodies: { children: Sprite[] } };
    photorealHandle: { pickupGlow: { histories: WeakMap<Pickup, object> } };
  };
  const sprites = () => inner.pickupBubbles.bodies.children.filter((sprite) => sprite.visible);
  const history = (p: Pickup) => inner.photorealHandle.pickupGlow.histories.get(p);
  // Where the layer puts field x, from the three sprites of the first draw, in no order.
  let offset = 0;
  const drawn = () =>
    sprites().map(
      (sprite) => [...names].find(([p]) => Math.abs(p.x + offset - sprite.x) < 1)?.[1] ?? 'unknown',
    );
  const snapshots: { label: string; order: string[]; count: number }[] = [];
  const draw = () => renderer.draw(world, DEFAULT_SETTINGS);
  const panel = (label: string) => {
    draw();
    const index = snapshots.length,
      x = (index % 2) * 275,
      y = Math.floor(index / 2) * 150;
    ctx.drawImage(renderer.app.canvas, x, y, 275, 130);
    ctx.fillStyle = '#e7f7ff';
    ctx.font = '12px Arial';
    ctx.fillText(label, x + 6, y + 145);
    if (!index)
      offset =
        sprites().reduce((sum, sprite) => sum + sprite.x, 0) / sprites().length -
        (a.x + b.x + c.x) / 3;
    snapshots.push({ label, count: sprites().length, order: drawn() });
  };
  try {
    panel('First object children');
    const originals = [a, b, c].map(history);
    const rng = world.rng.state;
    world.pickups = [];
    a.uid = b.uid; // A UID write cannot rename/rebuild the existing physical display.
    a.dead = true;
    a.value = 1;
    panel('Run empty / UID alias / dead retained');
    const arrayRetention = [a, b, c].every(
      (p, i) => !!originals[i] && history(p) === originals[i] && drawn().includes(names.get(p)!),
    );
    world.pickupDisplays.attach(a, old);
    panel('Actual addChild moves A to the end');
    const twin = { ...b, x: 90 };
    names.set(twin, 'D5');
    world.pickupDisplays.construct(twin);
    world.pickupDisplays.attach(twin, old);
    world.pickupDisplays.setup(twin, 5, old, world.player);
    world.pickups = [twin, { ...c, x: 150 }]; // An unconstructed raw entry is not displayed.
    panel('Distinct physical object / same UID');
    const uidIndependent =
      twin.uid === b.uid &&
      !!history(twin) &&
      history(twin) !== history(b) &&
      world.pickupDisplays.read(twin)!.clip !== world.pickupDisplays.read(b)!.clip &&
      drawn().includes('B5') &&
      drawn().includes('D5');
    world.pickupDisplays.remove(b, old);
    panel('Explicit physical removal');
    const explicitRemoval = !drawn().includes('B5') && !world.pickupDisplays.read(b)!.parent;
    world.pickupDisplays.attach(b, old);
    panel('Reattach retained clip lifetime');
    const lifetimeRetention = [a, b, c].every(
      (p, i) => world.pickupDisplays.read(p)!.clip === clips[i],
    );
    const reattachedView = drawn().includes('B5') && history(b) === originals[1];
    const animationFrames: number[][] = [];
    for (let i = 0; i < 15; i++) world.advanceArtwork();
    animationFrames.push(clips.map((c) => c.pose.frame));
    panel('Retained animation at stage15');
    for (let i = 0; i < 15; i++) world.advanceArtwork();
    animationFrames.push(clips.map((c) => c.pose.frame));
    panel('Retained animation at stage30');
    const state = JSON.stringify(clips);
    for (let i = 0; i < 5; i++) {
      draw();
    }
    const pureReads =
      state === JSON.stringify([a, b, c].map((p) => world.pickupDisplays.read(p)!.clip)) &&
      rng === world.rng.state;
    const playback = clips.map((clip) => ({
      symbol: clip.symbol,
      totalFrames: clip.totalFrames,
      ...clip.playback,
      poseFrame: clip.pose.frame,
    }));
    return {
      snapshots,
      animationFrames,
      arrayRetention,
      uidIndependent,
      explicitRemoval,
      lifetimeRetention,
      reattachedView,
      pureReads,
      playback,
    };
  } finally {
    renderer.destroy();
    host.replaceChildren(sheet);
  }
}
