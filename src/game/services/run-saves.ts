/**
 * When the running game writes its checkpoint (plan, workstream C). The World says that a save is
 * due (`World.saveDue`); this takes it between frames, once it is safe, and writes it to the run
 * store without waiting. Nothing here throws into the game loop.
 */
import type { Checkpoint } from '../simulation/checkpoint';
import { captureForSave } from '../simulation/save-moments';
import type { World } from '../simulation/world';
import { runStore, type RunStore } from './run-store';
import type { StageRuntime } from './stage-runtime';

/** What the run store holds for a slot. */
export interface RunSave {
  /** The profile the run belongs to; a save of another profile is not that profile's run. */
  profileId: string;
  checkpoint: Checkpoint;
}

/**
 * The writes to the run store: at most one in flight, and of those that wait for it only the newest
 * of each slot. A save equal to the one last written is skipped, so that the backup stays an older
 * checkpoint when two moments find the same run (a pause, then the tab hidden).
 */
export function createRunSaves(store: RunStore = runStore) {
  const waiting = new Map<number, RunSave>();
  const written = new Map<number, string>();
  let writing = false;

  async function drain() {
    if (writing) return;
    writing = true;
    for (let next = waiting.entries().next(); !next.done; next = waiting.entries().next()) {
      const [slot, save] = next.value;
      waiting.delete(slot);
      try {
        const text = JSON.stringify(save);
        if (written.get(slot) === text) continue;
        // Noted before the write ends, so that a `remove` meanwhile forgets it.
        written.set(slot, text);
        if (!(await store.write(slot, save))) written.delete(slot);
      } catch {
        // Anything thrown here would leave every later save waiting.
        written.delete(slot);
      }
    }
    writing = false;
  }

  return {
    write(slot: number, save: RunSave) {
      waiting.set(slot, save);
      void drain();
    },
    /** Removes the slot's run save, and the ones still waiting to be written. */
    remove(slot: number) {
      waiting.delete(slot);
      written.delete(slot);
      // The store keeps the order of its calls: a write in flight cannot bring the save back.
      void store.remove(slot);
    },
  };
}

export type RunSaves = ReturnType<typeof createRunSaves>;

/** The writes of this browser's run saves. */
export const runSaves = createRunSaves();

/**
 * Calls `onExit` when the tab is hidden or the page is left. A closing tab fires both; the first
 * one is the one with time left to finish a write.
 */
export function listenForTabExit(
  onExit: () => void,
  page: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> = document,
  view: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
) {
  const hidden = () => {
    if (page.visibilityState === 'hidden') onExit();
  };
  page.addEventListener('visibilitychange', hidden);
  view.addEventListener('pagehide', onExit);
  return () => {
    page.removeEventListener('visibilitychange', hidden);
    view.removeEventListener('pagehide', onExit);
  };
}

/** The saving of one run, in the slot and for the profile it is played in. */
export class RunKeeper {
  private ended = false;
  constructor(
    private readonly world: World,
    private readonly slot: number,
    private readonly profileId: string,
    private readonly saves: RunSaves = runSaves,
  ) {}

  /** Takes the save that is due, if it is safe now; otherwise it stays due. Call between frames. */
  takeDue() {
    if (this.ended || !this.world.saveDue) return;
    try {
      const result = captureForSave(this.world);
      if (!result.safe) return;
      this.world.saveDue = false;
      this.saves.write(this.slot, { profileId: this.profileId, checkpoint: result.checkpoint });
    } catch (error) {
      // Not tried again until the next save moment.
      this.world.saveDue = false;
      console.error('The run could not be saved.', error);
    }
  }

  /** The tab is hidden or closed: a save is due, and no further frame may come to take it. */
  tabExit() {
    this.world.saveDue = true;
    this.takeDue();
  }

  /** Takes due saves after each step of the stage and on tab exit, until the returned call. */
  watch(stage: Pick<StageRuntime, 'subscribe'>, exit = listenForTabExit) {
    const unsubscribe = stage.subscribe({ step: () => this.takeDue() });
    const unlisten = exit(() => this.tabExit());
    return () => {
      unsubscribe();
      unlisten();
    };
  }

  /** The run is over: its save is removed and nothing more is written. */
  end() {
    this.ended = true;
    this.saves.remove(this.slot);
  }
}
