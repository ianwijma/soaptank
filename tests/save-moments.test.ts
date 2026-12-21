import { describe, expect, test } from 'bun:test';
import {
  RunKeeper,
  createRunSaves,
  listenForTabExit,
  type RunSave,
} from '../src/game/services/run-saves';
import type { RunStore } from '../src/game/services/run-store';
import { bubblesInFlight } from '../src/game/simulation/save-moments';
import { World, emptyInput } from '../src/game/simulation/world';

/** A run store that notes what it is asked and answers at once. */
function fakeStore(answer = true) {
  const writes: RunSave[] = [];
  const removed: number[] = [];
  const store: RunStore = {
    write: async (_, save) => {
      writes.push(structuredClone(save) as RunSave);
      return answer;
    },
    read: async () => ({ status: 'none' }),
    expire: async () => false,
    remove: async (slot) => {
      removed.push(slot);
      return answer;
    },
  };
  return { store, writes, removed };
}

/** Lets the writes that wait behind one another reach the store. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(store = fakeStore()) {
  const world = new World([], [], 17);
  const saves = createRunSaves(store.store);
  const keeper = new RunKeeper(world, 2, 'profile-a', saves);
  /** A frame as the browser plays it: the world's step, then the due save. */
  const frames = async (count = 1) => {
    for (let i = 0; i < count; i++) {
      world.step(emptyInput());
      keeper.takeDue();
      await settle();
    }
  };
  /** The save of the run's start is taken and forgotten, so a test sees only what follows. */
  const started = async () => {
    await frames();
    store.writes.length = 0;
  };
  return { world, saves, keeper, frames, started, ...store };
}

function cross(world: World, col: number) {
  world.jump({ x: col, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  expect(world.mode).toBe('playing');
}

/** Kills the field's enemies; the next steps complete the field and pull its bubbles in. */
function clearField(world: World) {
  expect(world.field.enemies.length).toBeGreaterThan(0);
  for (const enemy of [...world.field.enemies]) world.damage(enemy, enemy.life * 100);
}

describe('save moments', () => {
  test('the start of a run, with the profile it belongs to', async () => {
    const { frames, writes } = setup();
    await frames(3);
    expect(writes).toHaveLength(1);
    expect(writes[0].profileId).toBe('profile-a');
    expect(writes[0].checkpoint.map.position).toEqual({ col: 0, row: 0 });
  });

  test('entering a field, once, and not during the crossing', async () => {
    const { world, frames, started, writes } = setup();
    await started();
    world.jump({ x: 1, y: 0 });
    for (let i = 0; i < 300 && world.mode === 'transit'; i++) {
      expect(writes).toHaveLength(0);
      await frames();
    }
    await frames(3);
    expect(writes).toHaveLength(1);
    expect(writes[0].checkpoint.map.position).toEqual({ col: 1, row: 0 });
  });

  test('clearing a field waits for its bubbles, which are neither lost nor counted twice', async () => {
    const { world, frames, started, writes } = setup();
    await started();
    cross(world, 1);
    await frames();
    writes.length = 0;
    clearField(world);
    let waited = 0;
    for (let i = 0; i < 600 && !writes.length; i++) {
      await frames();
      if (bubblesInFlight(world)) {
        waited++;
        expect(writes).toHaveLength(0);
      }
    }
    expect(waited).toBeGreaterThan(0);
    expect(writes).toHaveLength(1);
    const [{ checkpoint }] = writes;
    expect(checkpoint.map.fields.find((field) => field.col === 1)!.cleared).toBe(true);
    expect(world.pickups).toHaveLength(0);
    // What landed is in the save, and nothing is left in the world to be credited again.
    expect(checkpoint.stats.collected).toBe(world.stats.collected);
    expect(checkpoint.stats.collected).toBeGreaterThan(0);
    expect(checkpoint.growth).toBe(world.growth);
    expect(checkpoint.tank.life).toBe(world.player.life);
    await frames(50);
    expect(writes).toHaveLength(1);
    expect(world.growth).toBe(checkpoint.growth);
  });

  /** A run whose field was just cleared: its bubbles fly and its save is due. */
  async function justCleared(hurt = 0) {
    const run = setup();
    await run.started();
    cross(run.world, 1);
    await run.frames();
    run.writes.length = 0;
    run.world.player.life -= hurt;
    clearField(run.world);
    await run.frames();
    expect(bubblesInFlight(run.world)).toBe(true);
    expect(run.writes).toHaveLength(0);
    return run;
  }

  /** What bubbles add to. */
  const gains = ({ growth, tank, stats }: RunSave['checkpoint']) => ({
    growth,
    life: tank.life,
    collected: stats.collected,
  });

  // Hurt by a little or by a lot: the bubbles fill health first, the rest the growth bar.
  test.each([0, 3, 40])(
    'leaving while bubbles fly saves the clear as it will land (hurt by %i)',
    async (hurt) => {
      const { world, keeper, frames, writes, removed } = await justCleared(hurt);
      const live = () => ({
        growth: world.growth,
        life: world.player.life,
        collected: world.stats.collected,
      });
      const before = live();
      keeper.leave();
      await settle();
      expect(writes).toHaveLength(1);
      const saved = gains(writes[0].checkpoint);
      expect(writes[0].checkpoint.map.fields.find((field) => field.col === 1)!.cleared).toBe(true);
      // The save counts the bubbles; the world has not credited them.
      expect(live()).toEqual(before);
      expect(saved.collected).toBeGreaterThan(before.collected);
      // Played on, the bubbles land and give exactly what the save holds, once.
      await frames(600);
      expect(world.pickups).toHaveLength(0);
      expect(live()).toEqual(saved);
      expect(gains(writes.at(-1)!.checkpoint)).toEqual(saved);
      expect(removed).toEqual([]);
    },
  );

  test('a tab exit while bubbles fly saves at once, and again when they have landed', async () => {
    const { keeper, frames, writes } = await justCleared();
    keeper.tabExit();
    keeper.tabExit();
    await settle();
    expect(writes).toHaveLength(1);
    await frames(600);
    expect(writes).toHaveLength(2);
    expect(writes[1].checkpoint.growth).toBe(writes[0].checkpoint.growth);
  });

  test('pause', async () => {
    const { world, frames, started, writes } = setup();
    await started();
    await frames(5);
    world.command({ type: 'pause' });
    await frames(5);
    expect(writes).toHaveLength(1);
    expect(writes[0].checkpoint.stats.frames).toBe(world.stats.frames);
  });

  test('the tab hidden or closed, without another frame', async () => {
    const { world, keeper, frames, started, writes } = setup();
    await started();
    await frames(5);
    const page = Object.assign(new EventTarget(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    });
    const view = new EventTarget();
    const stop = listenForTabExit(() => keeper.tabExit(), page, view);
    page.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(writes).toHaveLength(0);
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(writes).toHaveLength(1);
    world.player.life -= 1;
    view.dispatchEvent(new Event('pagehide'));
    await settle();
    expect(writes).toHaveLength(2);
    stop();
    world.player.life -= 1;
    view.dispatchEvent(new Event('pagehide'));
    await settle();
    expect(writes).toHaveLength(2);
  });

  test('a moment that finds the same run is not written again', async () => {
    const { world, keeper, frames, started, writes } = setup();
    await started();
    await frames(5);
    world.command({ type: 'pause' });
    keeper.takeDue();
    keeper.tabExit();
    keeper.tabExit();
    await settle();
    expect(writes).toHaveLength(1);
  });

  test('watching takes due saves after the stage’s steps until it is stopped', async () => {
    const { keeper, writes } = setup();
    let step: (() => void) | undefined;
    let exit: (() => void) | undefined;
    const stop = keeper.watch(
      {
        subscribe: (listener) => {
          step = listener.step;
          return () => (step = undefined);
        },
      },
      (onExit) => {
        exit = onExit;
        return () => (exit = undefined);
      },
    );
    step!();
    await settle();
    expect(writes).toHaveLength(1);
    expect(exit).toBeDefined();
    stop();
    expect([step, exit]).toEqual([undefined, undefined]);
  });
});

describe('postponed saves', () => {
  test('a pause during a crossing is saved on arrival', async () => {
    const { world, keeper, frames, started, writes } = setup();
    await started();
    world.jump({ x: 1, y: 0 });
    world.command({ type: 'pause' });
    keeper.tabExit();
    await frames(5);
    expect(writes).toHaveLength(0);
    world.command({ type: 'resume' });
    for (let i = 0; i < 300 && world.mode === 'transit'; i++) await frames();
    await frames();
    expect(writes).toHaveLength(1);
    expect(writes[0].checkpoint.map.position).toEqual({ col: 1, row: 0 });
  });

  test('the upgrade screen', async () => {
    const { world, keeper, frames, started, writes } = setup();
    await started();
    world.growth = world.growthLength;
    await frames();
    expect(world.mode).toBe('upgrade');
    keeper.tabExit();
    await settle();
    expect(writes).toHaveLength(0);
    const [design] = world.offers;
    world.selectUpgrade(design);
    if (world.mode === 'secondary-help') world.closeSecondaryHelp();
    await frames();
    expect(writes).toHaveLength(1);
    expect(writes[0].checkpoint.level).toBe(1);
    expect(writes[0].checkpoint.tank.design.id).toBe(design.id);
  });

  test('death', async () => {
    const { world, keeper, frames, started, writes } = setup();
    await started();
    world.player.life = 0;
    keeper.tabExit();
    await settle();
    expect(writes).toHaveLength(0);
    // At level 0 the lethal hit throws the tank into another field.
    for (let i = 0; i < 300 && !writes.length; i++) await frames();
    expect(writes).toHaveLength(1);
    expect(writes[0].checkpoint.tank.life).toBeGreaterThan(0);
  });
});

describe('writing', () => {
  const save = (growth: number) => ({ profileId: 'a', checkpoint: { growth } }) as RunSave;

  test('has one write in flight, and the newest waiting one wins', async () => {
    const started: [number, number][] = [];
    const finish: (() => void)[] = [];
    const store: RunStore = {
      ...fakeStore().store,
      write: (slot, value) => {
        started.push([slot, (value as RunSave).checkpoint.growth]);
        return new Promise((resolve) => finish.push(() => resolve(true)));
      },
    };
    const saves = createRunSaves(store);
    saves.write(1, save(1));
    saves.write(1, save(2));
    saves.write(1, save(3));
    expect(started).toEqual([[1, 1]]);
    finish[0]();
    await settle();
    expect(started).toEqual([
      [1, 1],
      [1, 3],
    ]);
    finish[1]();
    await settle();
    expect(started).toHaveLength(2);
  });

  test('neither death, winning nor leaving removes the save', async () => {
    const { world, keeper, frames, started, writes, removed } = setup();
    await started();
    world.player.life = 0;
    for (let i = 0; i < 300 && !writes.length; i++) await frames();
    for (let i = 0; i < 300 && world.mode !== 'playing'; i++) await frames();
    writes.length = 0;
    // The boss field is cleared: the win screen holds the world and its bubbles still fly.
    world.currentWrapper.boss = true;
    clearField(world);
    await frames(5);
    expect(world.mode).toBe('won');
    expect(writes).toHaveLength(0);
    // Main menu on the win screen.
    keeper.leave();
    await settle();
    expect(writes).toHaveLength(1);
    expect(writes[0].checkpoint.boss.defeated).toBe(true);
    expect(removed).toEqual([]);
  });

  test('a leaving save does not wait behind the write in flight', async () => {
    const started: number[] = [];
    const finish: (() => void)[] = [];
    const store: RunStore = {
      ...fakeStore().store,
      write: (_, value) => {
        started.push((value as RunSave).checkpoint.growth);
        return new Promise((resolve) => finish.push(() => resolve(true)));
      },
    };
    const saves = createRunSaves(store);
    saves.write(1, save(1));
    saves.write(1, save(2));
    saves.writeNow(1, save(3));
    // In the same call: a closing tab may run nothing after it.
    expect(started).toEqual([1, 3]);
    saves.writeNow(1, save(3));
    for (const done of finish) done();
    await settle();
    expect(started).toEqual([1, 3]);
  });

  test('a tab exit hands its save to the store at once', async () => {
    const { world, keeper, frames, started, store } = setup();
    await started();
    let finish = () => {};
    const handed: number[] = [];
    store.write = (_, value) => {
      handed.push((value as RunSave).checkpoint.stats.frames);
      return new Promise((resolve) => (finish = () => resolve(true)));
    };
    await frames(5);
    world.command({ type: 'pause' });
    await frames();
    world.command({ type: 'resume' });
    await frames(5);
    expect(handed).toHaveLength(1);
    keeper.tabExit();
    expect(handed).toEqual([handed[0], world.stats.frames]);
    finish();
  });

  test('a removal drops the save that still waits behind a write', async () => {
    const { store, writes, removed } = fakeStore();
    const saves = createRunSaves(store);
    saves.write(1, save(1));
    saves.write(1, save(2));
    saves.remove(1);
    await settle();
    expect(writes.map((written) => written.checkpoint.growth)).toEqual([1]);
    expect(removed).toEqual([1]);
    // What was removed is not taken for written.
    saves.write(1, save(1));
    await settle();
    expect(writes).toHaveLength(2);
  });

  test('a failing store leaves play alone, and the next moment writes again', async () => {
    for (const write of [
      async () => false,
      async () => Promise.reject(new Error('full')),
      () => {
        throw new Error('broken');
      },
    ] as RunStore['write'][]) {
      let attempts = 0;
      const store = fakeStore(false);
      store.store.write = (slot, value) => {
        attempts++;
        return write(slot, value);
      };
      const { world, keeper, frames } = setup(store);
      await frames(5);
      keeper.tabExit();
      await settle();
      expect(attempts).toBe(2);
      expect(world.stats.frames).toBe(5);
      expect(world.saveDue).toBe(false);
    }
  });

  test('a run that cannot be read is reported and play goes on', async () => {
    const { world, keeper, writes } = setup();
    const error = console.error;
    let reported = 0;
    console.error = () => reported++;
    try {
      Object.defineProperty(world, 'keptDraws', {
        get: () => {
          throw new Error('unreadable');
        },
      });
      keeper.takeDue();
      keeper.takeDue();
    } finally {
      console.error = error;
    }
    expect(reported).toBe(1);
    expect(writes).toHaveLength(0);
  });
});
