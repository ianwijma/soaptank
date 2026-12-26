/**
 * The colours of an infected and a sticky tank in the game's own picture (decision 307): a player
 * and an enemy of the same build, drawn healthy, infected, sticky and healthy again, and the pixels
 * round each compared with its healthy picture. Fixture bundle only.
 */
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { ENEMIES } from '../../src/game/data/catalog';
import { pinRenderTime } from '../../src/game/render/render-clock';
import { pinWorldLight } from '../../src/game/render/world-light-source';
import { createTank } from '../../src/game/simulation/tank';
import { World } from '../../src/game/simulation/world';
import { fixtureRenderer } from './fixture-renderer';

/** The pixels looked at round a tank, in stage pixels from its centre. */
const HALF = { x: 62, y: 52 };
/** The enemy stands this far right of the player. */
const APART = 160;
/** A pixel counts as changed when a channel moved by more than this. */
const CHANGED = 16;

export interface StatusDifference {
  /** The share of the box's pixels which differ from the healthy picture. */
  share: number;
  /** Of those, the share which are now greenest in green, and the share that are amber. */
  green: number;
  amber: number;
}

export async function showStatusColours(pack: AssetPack, host: HTMLElement) {
  const design = ENEMIES.find((t) => t.id === 'E10000044')!;
  const world = new World([], [], 31);
  world.field.enemies.length = 0;
  const { uid, x, y } = world.player;
  const player = createTank(uid, design, 'player', x, y, undefined, undefined, world);
  Object.assign(world, { player });
  const enemy = world.spawnEnemy(design, { x: x + APART, y });
  player.rotation = enemy.rotation = 0;
  // Past every fade, whenever the status began.
  player.artAge = enemy.artAge = 100;
  pinRenderTime(4000);
  const renderer = await fixtureRenderer(pack, host, DEFAULT_SETTINGS);
  const states = ['healthy', 'infected', 'sticky', 'recovered'] as const;

  const picture = (state: (typeof states)[number]) => {
    for (const tank of [player, enemy]) {
      tank.status.infect = state === 'infected' ? Infinity : 0;
      tank.status.sticky = state === 'sticky' ? 40 : 0;
      tank.infectStartedAt = 0;
    }
    renderer.draw(world, DEFAULT_SETTINGS);
    // Copied in the task that drew it (the canvas keeps no buffer).
    const canvas = host.querySelector('canvas')!;
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(canvas, 0, 0);
    const k = canvas.width / 550;
    return [0, APART].map(
      (dx) =>
        ctx.getImageData(
          Math.round((275 + dx - HALF.x) * k),
          Math.round((225 - HALF.y) * k),
          Math.round(2 * HALF.x * k),
          Math.round(2 * HALF.y * k),
        ).data,
    );
  };
  const difference = (healthy: Uint8ClampedArray, now: Uint8ClampedArray): StatusDifference => {
    let changed = 0,
      green = 0,
      amber = 0;
    for (let i = 0; i < healthy.length; i += 4) {
      const moved = [0, 1, 2].map((c) => Math.abs(now[i + c]! - healthy[i + c]!));
      if (Math.max(...moved) <= CHANGED) continue;
      changed++;
      const [red, g, blue] = [now[i]!, now[i + 1]!, now[i + 2]!];
      // Water and the side's film are bluest (or, for an enemy, pink): neither of these.
      if (g > red && g > blue) green++;
      else if (red > g && g > blue) amber++;
    }
    return {
      share: changed / (healthy.length / 4),
      green: changed ? green / changed : 0,
      amber: changed ? amber / changed : 0,
    };
  };

  const waters: Record<string, Record<string, StatusDifference[]>> = {};
  try {
    for (const [water, light] of [
      ['light', 1],
      ['dark', 0.05],
    ] as const) {
      pinWorldLight(light);
      await renderer.settle(world);
      const healthy = picture('healthy');
      waters[water] = Object.fromEntries(
        states.slice(1).map((state) => {
          const now = picture(state);
          return [state, now.map((data, i) => difference(healthy[i]!, data))];
        }),
      );
    }
  } finally {
    pinWorldLight(null);
    pinRenderTime(null);
    renderer.destroy();
  }
  return waters;
}
