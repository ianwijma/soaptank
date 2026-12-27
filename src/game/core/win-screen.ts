/** How visible the content is in each frame of its fade. */
const FADE = [
  0, 0, 0.0859375, 0.16796875, 0.2421875, 0.31640625, 0.38671875, 0.453125, 0.515625, 0.57421875,
  0.62890625, 0.6796875, 0.7265625, 0.76953125, 0.8125, 0.84765625, 0.87890625, 0.90625, 0.93359375,
  0.953125, 0.96875, 0.984375, 0.9921875, 1, 1,
];

/** The last value of `WinScreenState.progress`: the 40-frame preparation before the fade. */
export const WIN_PROGRESS_LAST = 39;

export function winScreenPresentation(age: number) {
  const contentFrame = age < 40 ? 1 : Math.min(25, age - 38);
  return {
    contentFrame,
    alpha: age < 40 ? 0 : FADE[contentFrame - 1]!,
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
