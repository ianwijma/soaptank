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
//   FakeBrowser  entries and a position. A push cuts the entries ahead and fires no popstate. A
//                user traversal (Back, Forward, a jump from the history menu, `#a` added to the
//                address) runs in order and fires one popstate when it lands on another entry; one
//                that goes nowhere does nothing. The page may be entered with older entries in the
//                stack, from this site or from another one (`null`). The frame can push, and rewrite the
//                entry it stands on: it has no way to move the browser, so it can never take it
//                out of the site. The user is
//                modelled as staying on the site: a traversal onto another site's entry (which
//                would unload the page) is not played.
//   FrameLab     what `GameShell` does with the sequencer: feeds events, runs the commands, shows
//                a screen only when React commits it, and answers an exit request as the editor's
//                `requestExit` does (it opens its dialog, unless a guide, an alert or a dialog,
//                the exit dialog itself included, already has the editor inert).
//
// `check()` is the invariant every sequence must keep, once the sequencer is idle: the browser's
// current entry is a frame address whose area is the area the frame shows. Besides that the lab
// checks at every step that the frame only ever issued the five commands there are, and that
// unsaved editor work is only dropped after an exit that was confirmed (or Home, which drops it
// by design).

export interface Entry {
  /** The frame address the entry's path belongs to; null: an entry of another site. */
  address: FrameAddress | null;
  /**
   * The tank the entry's query names (`?tank=local:<id>`); absent or null: none. For a workshop
   * entry it is the tail of the address, the place in the area.
   */
  tank?: string | null;
}

type Traversal =
  { kind: 'step'; delta: number } | { kind: 'jump'; entry: Entry } | { kind: 'hash' };

export class FakeBrowser {
  entries: Entry[];
  position: number;
  queue: Traversal[] = [];
  /** The popstates fired, for the lab's own checks. */
  popstates = 0;

  constructor(
    older: Entry[],
    address: FrameAddress,
    private popstate: (address: FrameAddress, tank: string | null) => void,
    tank: string | null = null,
  ) {
    this.entries = [...older, { address, tank }];
    this.position = this.entries.length - 1;
  }

  get current(): Entry {
    return this.entries[this.position]!;
  }

  /** `pushAddress`: cut the entries ahead, add one, stand on it. No popstate. */
  push(address: FrameAddress, tank: string | null = null) {
    this.entries.splice(this.position + 1);
    this.entries.push({ address, tank });
    this.position += 1;
  }

  /** `replaceAddress`: the entry the browser stands on gets another address. No popstate. */
  replace(address: FrameAddress, tank: string | null = null) {
    this.entries[this.position] = { address, tank };
  }

  /** The user's Back (-1), Forward (1) or `history.go` of the page's own script. */
  traverse(delta: number) {
    this.queue.push({ kind: 'step', delta });
  }

  jump(entry: Entry) {
    this.queue.push({ kind: 'jump', entry });
  }

  /** The user adds `#a` to the address bar: a new entry, same path. */
  addHash() {
    this.queue.push({ kind: 'hash' });
  }

  private land(position: number) {
    const entry = this.entries[position];
    // Out of range does nothing; so does leaving the site (not modelled: the page would unload).
    if (!entry || entry.address === null || position === this.position) return;
    this.position = position;
    this.popstates += 1;
    this.popstate(entry.address, entry.tank ?? null);
  }

  /** Run the oldest traversal. Returns false when none is waiting. */
  execute(): boolean {
    const next = this.queue.shift();
    if (!next) return false;
    if (next.kind === 'step') {
      this.land(this.position + next.delta);
    } else if (next.kind === 'jump') {
      this.land(this.entries.indexOf(next.entry));
    } else if (this.current.address !== null) {
      this.entries.splice(this.position + 1);
      this.entries.push({ address: this.current.address, tank: this.current.tank ?? null });
      this.position += 1;
      this.popstates += 1;
      this.popstate(this.current.address, this.current.tank ?? null);
    }
    return true;
  }
}

const COMMANDS = ['push', 'replace', 'apply', 'ask-exit', 'close-picker'];
const inEditor = (screen: FrameScreen) => screen === 'creator' || screen === 'viewer';

export class FrameLab {
  browser: FakeBrowser;
  state: FrameHistory;
  /** What the shell has committed: the sequencer's view. */
  screen: FrameScreen = 'menu';
  /** The library tank the committed editor or arena shows (the address names it). */
  tank: string | null = null;
  /** The ids of the tanks in the library: a link to any other finds nothing. */
  library = new Set<string>();
  returnTo: FrameScreen | null = null;
  dialogOpen = false;
  busy = false;
  /** The editor's exit dialog (save or discard) is open. */
  editorDialog = false;
  /** A guide or an alert has the editor inert: the exit request does nothing. */
  inert = false;
  /** The editor has no dialog to ask first (the new editor): an exit request leaves at once. */
  exitsAtOnce = false;
  /** How many exit requests left at once. */
  lefts = 0;
  commands: FrameCommand[] = [];
  trace: string[] = [];
  /** Exits that were confirmed (or Home pressed) in the editor and not dropped yet. */
  private allowDrop = false;
  private fresh = false;
  /** Screens that are set but not committed yet, oldest first. */
  private commits: { screen: FrameScreen; returnTo: FrameScreen | null; tank: string | null }[] =
    [];

  /**
   * The page loaded on `address` (naming `tank`), with `older` entries (this site's or another's)
   * before it.
   */
  constructor(address: FrameAddress = '/', older: Entry[] = [], tank: string | null = null) {
    this.browser = new FakeBrowser(
      older,
      address,
      (a, t) => this.feed({ type: 'pop', address: a, tank: t }),
      tank,
    );
    this.state = createHistory(address, tank);
  }

  get view(): FrameView {
    return {
      screen: this.screen,
      returnTo: this.returnTo,
      dialogOpen: this.screen === 'menu' && this.dialogOpen,
      busy: this.busy,
      tank: this.tank,
    };
  }

  /** The tank an apply opens: the library's, or none (the link finds nothing). */
  private found(id: string | undefined): string | null {
    return id !== undefined && this.library.has(id) ? id : null;
  }

  get pushes() {
    return this.commands.filter((c) => c.type === 'push');
  }

  /** A screen is set and React has not committed it yet. */
  get committing() {
    return this.commits.length > 0;
  }

  /** Feed one event, as `GameShell.feed` does. */
  feed(event: FrameEvent) {
    const step = advance(this.state, event, this.view);
    this.state = step.state;
    this.trace.push(
      `${JSON.stringify(event)} -> ${step.state.phase}${step.command ? ' ' + JSON.stringify(step.command) : ''}`,
    );
    if (this.trace.length > 80) this.trace.shift();
    if (step.command) this.runCommand(step.command);
    // The invariant that holds after every event.
    if (this.state.started && this.state.phase === 'idle') {
      expect(this.state.browser, this.explain('idle: browser address is the frame address')).toBe(
        this.state.frame,
      );
      expect(this.state.browserTank, this.explain('idle: browser tank is the frame tank')).toBe(
        this.state.frameTank,
      );
    }
  }

  private runCommand(command: FrameCommand) {
    expect(COMMANDS, this.explain('the frame only issues the five commands')).toContain(
      command.type,
    );
    this.commands.push(command);
    if (command.type === 'replace') {
      this.browser.replace(command.address, command.tank ?? null);
      this.feed({ type: 'settled' });
    } else if (command.type === 'push') {
      this.browser.push(command.address, command.tank ?? null);
      this.feed({ type: 'settled' });
    } else if (command.type === 'apply') {
      // A traversal never takes the editor away: only the editor's own exit does.
      expect(inEditor(this.screen), this.explain('apply while the editor is open')).toBe(false);
      if (command.action === 'open-menu') this.show('menu', null);
      else if (command.action === 'open-library') this.show('library', null);
      else if (command.action === 'open-arena') this.show('arena', null, this.found(command.tank));
      // The workshop takes its place from the tail of the address, whatever it is.
      else if (command.action === 'open-workshop')
        this.show('workshop', null, command.tank ?? null);
      else this.show('creator', this.screen, this.found(command.tank));
    } else if (command.type === 'ask-exit') {
      const left = this.requestExit() === 'left';
      this.feed({ type: 'answered', left });
    } else {
      this.show('creator', this.returnTo); // the picker's own back
      this.feed({ type: 'answered' });
    }
  }

  /**
   * The editor's `requestExit`: the dialog opens unless something already has the editor inert. An
   * editor with no dialog (`exitsAtOnce`, the new editor) leaves at once, to the screen it came from.
   */
  private requestExit(): 'asked' | 'left' | 'refused' {
    if (this.screen !== 'creator' || this.inert || this.editorDialog) return 'refused';
    if (this.exitsAtOnce) {
      this.lefts += 1;
      this.allowDrop = true;
      this.show(this.returnTo ?? 'menu', null);
      return 'left';
    }
    this.editorDialog = true;
    return 'asked';
  }

  /**
   * React state: the screen is set now and committed later (`commit`). Screens set before React
   * commits are one batch: the last one wins and the others are never shown.
   */
  show(screen: FrameScreen, returnTo: FrameScreen | null, tank: string | null = null) {
    this.commits = [{ screen, returnTo, tank }];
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
  /** The arena opens in the app, driving `tank` of the library when there is one. */
  openArena(tank: string | null = null) {
    this.show('arena', null, tank);
  }
  /** The editor opens in the app, on `tank` of the library when there is one. */
  openEditor(tank: string | null = null) {
    this.show('creator', this.screen, tank);
  }
  /**
   * The workshop opens in the app, or moves to another place in it: `tail` is the rest of its
   * address (null: the list). The shell shows the place and the sequencer carries the tail.
   */
  openWorkshop(tail: string | null = null) {
    this.show('workshop', null, tail);
  }
  openPicker() {
    this.show('viewer', this.returnTo);
  }
  startRun() {
    this.show('game', null);
  }
  /** The editor's exit button (the same request Back makes). */
  pressExit() {
    if (this.screen === 'creator') this.requestExit();
  }
  confirmExit() {
    if (!this.editorDialog) return;
    this.editorDialog = false;
    this.allowDrop = true;
    this.show(this.returnTo ?? 'menu', null);
  }
  /** The dialog's cancel: the editor stays and nothing else happens. */
  cancelExit() {
    this.editorDialog = false;
  }
  goHome() {
    if (inEditor(this.screen)) this.allowDrop = true;
    this.editorDialog = false;
    this.dialogOpen = false;
    this.show('menu', null);
  }
  toggleDialog() {
    if (this.screen === 'menu' && !this.busy) this.dialogOpen = !this.dialogOpen;
  }
  back() {
    this.browser.traverse(-1);
  }
  forward() {
    this.browser.traverse(1);
  }

  // Time passing, one thing at a time.
  /** React commits the oldest set screen. Returns false when none is waiting. */
  commit(): boolean {
    const next = this.commits.shift();
    if (!next) return false;
    // The first commit after Play always runs the shell's effect (the asset pack just arrived).
    // A move to another place in the workshop is a change the shell's effect sees, too.
    const changed =
      next.screen !== this.screen ||
      this.fresh ||
      (next.screen === 'workshop' && next.tank !== this.tank);
    this.fresh = false;
    if (inEditor(this.screen) && !inEditor(next.screen)) {
      expect(
        this.allowDrop,
        this.explain('unsaved editor work dropped without a confirmed exit'),
      ).toBe(true);
      this.allowDrop = false;
    }
    if (inEditor(next.screen)) this.allowDrop = false;
    this.screen = next.screen;
    // Only the editor and the arena show a tank of the address; the workshop its place.
    this.tank =
      inEditor(next.screen) || next.screen === 'arena' || next.screen === 'workshop'
        ? next.tank
        : null;
    this.returnTo = inEditor(next.screen) ? next.returnTo : null;
    if (!inEditor(next.screen)) this.editorDialog = false;
    if (next.screen === 'menu' && changed) this.busy = true;
    if (changed) this.feed({ type: 'screen' });
    return true;
  }
  /** The menu's motion ends; the stage's next step looks again. */
  settleMenu() {
    this.busy = false;
    this.feed({ type: 'settled' });
  }
  /** Deliver everything that is in flight: the browser first, then React, the menu. */
  quiesce() {
    let stalled = false;
    for (let i = 0; i < 500; i++) {
      if (this.browser.execute()) continue;
      if (this.commit()) continue;
      if (this.busy) {
        this.settleMenu();
        continue;
      }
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
    expect(state.frame, why('the frame shows the area of the screen')).toBe(addressOf(this.screen));
    expect(browser.current.address, why('the browser is on a frame address')).not.toBeNull();
    expect(browser.current.address, why('the browser shows the frame address')).toBe(state.frame);
    expect(browser.current.tank ?? null, why('the browser names the tank the frame shows')).toBe(
      this.tank,
    );
    expect(state.frameTank, why('the frame knows the tank shown')).toBe(this.tank);
    expect(state.browserTank, why('the sequencer knows the tank in the address')).toBe(this.tank);
    expect(state.browser, why('the sequencer knows the address')).toBe(state.frame);
    expect(
      this.commands.every((c) => COMMANDS.includes(c.type)),
      why('only the five commands'),
    ).toBe(true);
  }
}
