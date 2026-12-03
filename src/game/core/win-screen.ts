import geometry from '../data/win-geometry.json';

export const WIN_SCREEN = geometry;

/** The last value of `WinScreenState.progress`: the 40-frame preparation before the fade. */
export const WIN_PROGRESS_LAST = 39;

export function winScreenPresentation(age: number) {
  const contentFrame = age < 40 ? 1 : Math.min(25, age - 38);
  return {
    contentFrame,
    alpha: age < 40 ? 0 : WIN_SCREEN.fade[contentFrame - 1],
    progress: Math.min(age, WIN_PROGRESS_LAST),
  };
}

/** A 40-frame preparation (the dim comes in) followed by the container's authored fade. */
export class WinScreenState {
  age = 0;
  /** Counts 0 to 39 over the preparation, then holds. */
  get progress() {
    return winScreenPresentation(this.age).progress;
  }
  /** `progress` as a fraction of its range, 0 to 1. */
  get progressFraction() {
    return this.progress / WIN_PROGRESS_LAST;
  }
  get contentFrame() {
    return winScreenPresentation(this.age).contentFrame;
  }
  get alpha() {
    return winScreenPresentation(this.age).alpha;
  }
  get complete() {
    return this.contentFrame === 25;
  }
  advance() {
    if (!this.complete) ++this.age;
  }
}
