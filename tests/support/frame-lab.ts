import { expect } from 'bun:test';
import { addressOf, type FrameAddress, type FrameScreen } from '../../src/game/core/app-frame';
import {
  advance,
  createHistory,
  type FrameCommand,
  type FrameEvent,
  type FrameHistory,
  type FrameView,
} from '../../src/game/core/app-history';

// A model of the browser's session history and of the shell around the sequencer, so that
// event sequences can be replayed against something that behaves like the real thing:
//
//   FakeBrowser  entries with the frame's index in their state, a position, push cutting the
//                entries ahead, and a queue of traversals. A traversal executes in order, moves
//                the position (clamped to the ends) and fires one popstate unless it went nowhere.
//                `go` is relative to the position when it executes, as in a real browser: it can
//                run after traversals the user queued earlier.
//   FrameLab     what `GameShell` does with the sequencer: feeds events, runs the commands, shows
//                a screen only when React commits it, arms the undo timer on a `go`.
//
// `check()` is the invariant every sequence must keep: when the sequencer is idle, the address it
// believes the browser shows is the address of the area the frame shows (and, once nothing is in
// flight, the browser really shows it, and every entry's index is its physical position).

export interface Entry {
  address: FrameAddress;
  /** The frame's index in the entry's state; null: an entry the frame never wrote or stamped. */
  key: number | null;
}

type Traversal = { kind: 'go'; delta: number } | { kind: 'jump'; entry: Entry } | { kind: 'hash' };

export class FakeBrowser {
  entries: Entry[];
  position = 0;
  queue: Traversal[] = [];

  constructor(
    address: FrameAddress,
    key: number | null,
    private popstate: (address: FrameAddress, index: number | null) => void,
  ) {
    this.entries = [{ address, key }];
  }

  get current(): Entry {
    return this.entries[this.position]!;
  }

  /** `pushAddress`: stamp an unindexed entry with `index - 1`, cut the entries ahead, add one. */
  push(address: FrameAddress, index: number) {
    if (this.current.key === null) this.current.key = index - 1;
    this.entries.splice(this.position + 1);
    this.entries.push({ address, key: index });
    this.position += 1;
  }

  /** `stampEntry`: only the state of the entry the browser is on. */
  stamp(index: number) {
    this.current.key = index;
  }

  go(delta: number) {
    this.queue.push({ kind: 'go', delta });
  }

  jump(entry: Entry) {
    this.queue.push({ kind: 'jump', entry });
  }

  /** The user adds `#a` to the address bar: a new entry, same path, no frame state. */
  addHash() {
    this.queue.push({ kind: 'hash' });
  }

  /** Run the oldest traversal. Returns false when none is waiting. */
  execute(): boolean {
    const next = this.queue.shift();
    if (!next) return false;
    const before = this.position;
    if (next.kind === 'go') {
      this.position = Math.min(Math.max(this.position + next.delta, 0), this.entries.length - 1);
    } else if (next.kind === 'jump') {
      const at = this.entries.indexOf(next.entry);
      if (at >= 0) this.position = at;
    } else {
      this.entries.splice(this.position + 1);
      this.entries.push({ address: this.current.address, key: null });
      this.position += 1;
      this.popstate(this.current.address, null);
      return true;
    }
    if (this.position !== before) this.popstate(this.current.address, this.current.key);
    return true;
  }
}

export class FrameLab {
  browser: FakeBrowser;
  state: FrameHistory;
  /** What the shell has committed: the sequencer's view. */
  screen: FrameScreen = 'menu';
  returnTo: FrameScreen | null = null;
  dialogOpen = false;
  busy = false;
  /** The editor's exit dialog (save or discard) is open. */
  editorDialog = false;
  /** The editor refuses the exit request (a guide, an alert or a dialog has it inert). */
  inert = false;
  /** An `undo-lost` timer is running (armed by a `go`, cleared when the undo ends). */
  timer = false;
  commands: FrameCommand[] = [];
  stamps: number[] = [];
  trace: string[] = [];
  /** How often the undo timer ran out. */
  expired = 0;
  private fresh = false;
  /** Screens that are set but not committed yet, oldest first. */
  private commits: { screen: FrameScreen; returnTo: FrameScreen | null }[] = [];

  /** `stamped`: the page loaded on an entry that already carries index `key` (a reload). */
  constructor(address: FrameAddress = '/', key: number | null = null) {
    this.browser = new FakeBrowser(address, key, (a, index) =>
      this.feed({ type: 'pop', address: a, index }),
    );
    this.state = createHistory(address, key ?? 0, key !== null);
  }

  get view(): FrameView {
    return {
      screen: this.screen,
      returnTo: this.returnTo,
      dialogOpen: this.screen === 'menu' && this.dialogOpen,
      busy: this.busy,
    };
  }

  get pushes() {
    return this.commands.filter((c) => c.type === 'push');
  }

  /** Feed one event, as `GameShell.feed` does. */
  feed(event: FrameEvent) {
    const step = advance(this.state, event, this.view);
    this.state = step.state;
    this.trace.push(
      `${JSON.stringify(event)} -> ${step.state.phase}${step.command ? ' ' + JSON.stringify(step.command) : ''}`,
    );
    if (this.trace.length > 80) this.trace.shift();
    if (step.state.phase !== 'undoing') this.timer = false;
    else if (event.type === 'pop') this.timer = true; // the timer runs from the latest popstate
    if (step.stamp !== null) {
      this.stamps.push(step.stamp);
      this.browser.stamp(step.stamp);
    }
    if (step.command) this.runCommand(step.command);
    // The invariant that holds after every event.
    if (this.state.started && this.state.phase === 'idle') {
      expect(this.state.browser, this.explain('idle: browser address is the frame address')).toBe(
        this.state.frame,
      );
    }
  }

  private runCommand(command: FrameCommand) {
    this.commands.push(command);
    if (command.type === 'push') {
      this.browser.push(command.address, command.index);
      this.feed({ type: 'settled' });
    } else if (command.type === 'go') {
      this.timer = true;
      this.browser.go(command.delta);
    } else if (command.type === 'apply') {
      if (command.action === 'open-menu') this.show('menu', null);
      else if (command.action === 'open-library') this.show('library', null);
      else this.show('creator', this.screen);
    } else if (command.type === 'ask-exit') {
      // The editor's own exit request: it opens its dialog unless something keeps it inert.
      const accepted = this.screen === 'creator' && !this.inert;
      if (accepted) this.editorDialog = true;
      this.feed({ type: 'answered', accepted });
    } else {
      this.show('creator', this.returnTo); // the picker's own back
      this.feed({ type: 'answered', accepted: true });
    }
  }

  /** React state: the screen is set now and committed later (`commit`). */
  show(screen: FrameScreen, returnTo: FrameScreen | null) {
    this.commits.push({ screen, returnTo });
  }

  // The player.
  play() {
    this.fresh = true;
    this.feed({ type: 'start' });
  }
  /** The header link before Play. */
  homeBeforePlay() {
    this.feed({ type: 'navigate', address: '/' });
  }
  openLibrary() {
    this.show('library', null);
  }
  openEditor() {
    this.show('creator', this.screen);
  }
  openPicker() {
    this.show('viewer', this.returnTo);
  }
  startRun() {
    this.show('game', null);
  }
  /** The editor's exit button (the same request Back makes). */
  pressExit() {
    if (this.screen === 'creator' && !this.inert) this.editorDialog = true;
  }
  confirmExit() {
    if (!this.editorDialog) return;
    this.editorDialog = false;
    this.show(this.returnTo ?? 'menu', null);
  }
  cancelExit() {
    if (!this.editorDialog) return;
    this.editorDialog = false;
    this.feed({ type: 'declined' });
  }
  goHome() {
    this.editorDialog = false;
    this.dialogOpen = false;
    this.show('menu', null);
  }
  toggleDialog() {
    if (this.screen === 'menu' && !this.busy) this.dialogOpen = !this.dialogOpen;
  }
  back() {
    this.browser.go(-1);
  }
  forward() {
    this.browser.go(1);
  }

  // Time passing, one thing at a time.
  /** React commits the oldest set screen. Returns false when none is waiting. */
  commit(): boolean {
    const next = this.commits.shift();
    if (!next) return false;
    // The first commit after Play always runs the shell's effect (the asset pack just arrived).
    const changed = next.screen !== this.screen || this.fresh;
    this.fresh = false;
    this.screen = next.screen;
    this.returnTo = next.screen === 'creator' || next.screen === 'viewer' ? next.returnTo : null;
    if (next.screen !== 'creator' && next.screen !== 'viewer') this.editorDialog = false;
    if (next.screen === 'menu' && changed) this.busy = true;
    if (changed) this.feed({ type: 'screen' });
    return true;
  }
  /** The menu's motion ends; the stage's next step looks again. */
  settleMenu() {
    this.busy = false;
    this.feed({ type: 'settled' });
  }
  /** The undo's timer runs out. Returns false when none runs. */
  expire(): boolean {
    if (!this.timer) return false;
    this.timer = false;
    this.expired += 1;
    this.feed({ type: 'undo-lost' });
    return true;
  }
  /** Deliver everything that is in flight: the browser first, then React, the menu, the timer. */
  quiesce() {
    let stalled = false;
    for (let i = 0; i < 500; i++) {
      if (this.browser.execute()) continue;
      if (this.commit()) continue;
      if (this.busy) {
        this.settleMenu();
        continue;
      }
      if (this.expire()) continue;
      if (this.state.phase === 'settling' && !this.state.applied && !stalled) {
        const before = JSON.stringify(this.state);
        this.feed({ type: 'settled' }); // a stage step
        stalled = JSON.stringify(this.state) === before;
        continue;
      }
      return;
    }
    expect.unreachable(this.explain('the sequencer never settled'));
  }

  explain(what: string) {
    return `${what}\nstate ${JSON.stringify(this.state)}\nview ${JSON.stringify(this.view)}\nbrowser ${JSON.stringify(this.browser.entries)} @${this.browser.position}\n${this.trace.slice(-30).join('\n')}`;
  }

  /** The invariant, once nothing is in flight (call after `quiesce`). */
  check() {
    const { state, browser } = this;
    const why = (what: string) => this.explain(what);
    expect(state.started, why('started')).toBe(true);
    expect(state.phase, why('idle once nothing is in flight')).toBe('idle');
    expect(state.pending, why('nothing waits')).toBeNull();
    expect(state.expect, why('no undo is expected')).toBeNull();
    expect(state.frame, why('the frame shows the area of the screen')).toBe(addressOf(this.screen));
    expect(browser.current.address, why('the browser shows the frame address')).toBe(state.frame);
    expect(state.browser, why('the sequencer knows the address')).toBe(state.frame);
    // The index of every entry whose position is known is its physical position.
    browser.entries.forEach((entry, position) => {
      if (entry.key !== null && entry.key >= 0)
        expect(entry.key, why(`entry ${position} carries its position`)).toBe(position);
    });
    const key = browser.current.key;
    if (key !== null) expect(state.at, why('the sequencer knows the position')).toBe(key);
    else expect(state.at, why('an unstamped first entry')).toBe(state.root);
  }
}
