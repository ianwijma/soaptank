/** Timer callbacks count simulation steps independently of stage/part Run. */
export class StepTimers {
  private timers: {
    owner: number;
    wait: number;
    interval: number;
    count: number;
    tick: (index: number) => void;
    index: number;
  }[] = [];
  repeat(owner: number, interval: number, count: number, tick: (index: number) => void) {
    this.timers.push({ owner, wait: interval, interval, count, tick, index: 0 });
  }
  cancel(owner: number) {
    this.timers = this.timers.filter((timer) => timer.owner !== owner);
  }
  /** One simulation step. Timers due together fire in registration order. */
  advance() {
    for (const timer of [...this.timers]) {
      if (--timer.wait) continue;
      timer.wait = timer.interval;
      timer.tick(timer.index++);
      if (!--timer.count) this.timers = this.timers.filter((other) => other !== timer);
    }
  }
}
