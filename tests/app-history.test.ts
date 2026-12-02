import { expect, test } from 'bun:test';
import type { FrameAddress, FrameScreen } from '../src/game/core/app-frame';
import {
  advance,
  createHistory,
  type FrameCommand,
  type FrameEvent,
  type FrameHistory,
  type FrameView,
} from '../src/game/core/app-history';
import { FrameLab } from './support/frame-lab';

// The sequencer is pure, so the races that Playwright cannot force are replayed here as event
// sequences. `Run` plays them and records every command; `answers` stands for the shell, which
// answers an exit request with what the editor's guard says.
const view = (screen: FrameScreen, extra: Partial<FrameView> = {}): FrameView => ({
  screen,
  returnTo: null,
  dialogOpen: false,
  busy: false,
  ...extra,
});

class Run {
  state: FrameHistory;
  commands: FrameCommand[] = [];
  stamps: number[] = [];
  constructor(
    address: FrameAddress,
    index = 0,
    public current: FrameView = view('menu'),
  ) {
    this.state = createHistory(address, index);
  }
  send(event: FrameEvent, shows: FrameView = this.current) {
    this.current = shows;
    const step = advance(this.state, event, shows);
    this.state = step.state;
    if (step.stamp !== null) this.stamps.push(step.stamp);
    if (step.command) this.commands.push(step.command);
    return step.command;
  }
  pop(address: FrameAddress | null, index: number | null) {
    return this.send({ type: 'pop', address, index });
  }
  start() {
    return this.send({ type: 'start' });
  }
  /** The screen React committed after an `apply`. */
  commit(shows: FrameView) {
    return this.send({ type: 'screen' }, shows);
  }
  pushes() {
    return this.commands.filter((c) => c.type === 'push');
  }
}

/** A frame that is started on the menu, with entries `/` (0) and `/library` (1) on My tanks. */
function onLibrary() {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.commands.length = 0;
  run.commit(view('library')); // in-app: My tanks opens
  expect(run.commands).toEqual([{ type: 'push', address: '/library', index: 1 }]);
  run.commands.length = 0;
  return run;
}

test('an area change made while idle pushes its address once', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  expect(run.commands).toEqual([{ type: 'apply', action: 'open-menu' }]);
  run.commit(view('creator', { returnTo: 'menu' }));
  expect(run.commands.at(-1)).toEqual({ type: 'push', address: '/editor', index: 1 });
  expect(run.state.phase).toBe('idle');
});

// A: the old effect pushed whatever address differed from the screen, also for a screen that a
// traversal caused, so Back-then-Forward before the menu commit pushed "/" and cut the stack.
test('A: Back then Forward before the menu commits never pushes; the stack stays [/, /library]', () => {
  const run = onLibrary();
  // Back: the browser is on entry 0 ("/") while the library is still shown.
  expect(run.pop('/', 0)).toEqual({ type: 'apply', action: 'open-menu' });
  // Forward arrives before React commits the menu: the browser is on "/library" again.
  expect(run.pop('/library', 1)).toBeNull();
  expect(run.state.pending).toEqual({ address: '/library', index: 1 });
  // The menu commits; the browser's address is "/library" now. Old code pushed "/" here.
  expect(run.commit(view('menu', { busy: true }))).toBeNull(); // the menu still moves: waits
  expect(run.state.phase).toBe('settling');
  expect(run.send({ type: 'settled' }, view('menu'))).toEqual({
    type: 'apply',
    action: 'open-library',
  });
  expect(run.commit(view('library'))).toBeNull();
  expect(run.pushes()).toEqual([]);
  expect(run.state).toMatchObject({
    phase: 'idle',
    shown: 1,
    frame: '/library',
    browser: '/library',
  });
});

test('A: a screen change that a traversal caused is never pushed, even with nothing queued', () => {
  const run = onLibrary();
  expect(run.pop('/', 0)).toEqual({ type: 'apply', action: 'open-menu' });
  expect(run.commit(view('menu'))).toBeNull();
  expect(run.pushes()).toEqual([]);
  expect(run.state).toMatchObject({ phase: 'idle', shown: 0 });
});

test('A: an in-app change that happens while a traversal is undone is pushed once it ends', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.commit(view('game')); // a run on "/": no push
  run.commands.length = 0;
  // Forward to "/editor" (entry 1) is refused during a run: the undo go(-1) is in flight.
  expect(run.pop('/editor', 1)).toEqual({ type: 'go', delta: -1 });
  expect(run.state.phase).toBe('undoing');
  // The player opens the editor from the run meanwhile: its address is the browser's, no push.
  expect(run.commit(view('creator', { returnTo: 'game' }))).toBeNull();
  expect(run.pushes()).toEqual([]);
  // The undo lands on "/", and the editor the frame shows gets its address then, once.
  expect(run.pop('/', 0)).toEqual({ type: 'push', address: '/editor', index: 1 });
  expect(run.pushes()).toHaveLength(1);
});

// B: the old marker was a bare boolean: any popstate cleared it, and one that never came kept
// the frame waiting. Now only the landing on the expected entry is the undo's own.
test('B: only the popstate that lands on the expected entry is taken for the undo', () => {
  const run = new Run('/', 2);
  run.start();
  run.commit(view('game'));
  run.commands.length = 0;
  // Back to entry 1 ("/editor") is refused during a run: go(+1) is issued.
  run.pop('/editor', 1);
  expect(run.commands).toEqual([{ type: 'go', delta: 1 }]);
  expect(run.state).toMatchObject({ phase: 'undoing', expect: 2 });
  // A different traversal arrives first (the user pressed Back again): it is not our undo.
  run.pop('/library', 0);
  expect(run.state.phase).toBe('undoing'); // refused too: undone with its own go(+2)
  expect(run.commands.at(-1)).toEqual({ type: 'go', delta: 2 });
  // The landing of that undo, on entry 2, is consumed and the frame is idle again.
  expect(run.pop('/', 2)).toBeNull();
  expect(run.state).toMatchObject({ phase: 'idle', expect: null, shown: 2, pending: null });
});

test('B: of the traversals that arrive while one is applied only the latest is handled, once', () => {
  const run = new Run('/', 3);
  run.start();
  run.commit(view('library'));
  run.commands.length = 0;
  // Entries 0:/ 1:/editor 2:/ 3:/library. Back to "/" (2) is the menu's: applied.
  expect(run.pop('/', 2)).toEqual({ type: 'apply', action: 'open-menu' });
  // Two more arrive while the commit is awaited: the browser stands on the last one, and the
  // earlier one is history (it is not replayed, nothing is applied for it).
  run.pop('/library', 3);
  expect(run.state.pending).toEqual({ address: '/library', index: 3 });
  run.pop('/', 2);
  expect(run.state.pending).toEqual({ address: '/', index: 2 });
  // The menu commits; the one traversal is judged from the menu to "/": nothing to do.
  expect(run.commit(view('menu'))).toBeNull();
  expect(run.commands.map((c) => c.type)).toEqual(['apply']);
  expect(run.state).toMatchObject({ phase: 'idle', pending: null, shown: 2, at: 2 });
});

test('B: an undo that never lands does not freeze the frame: the next popstate is handled', () => {
  const run = new Run('/', 1);
  run.start();
  run.commit(view('game'));
  run.pop('/editor', 0); // refused: go(+1), which never arrives (nothing in that direction)
  expect(run.state.phase).toBe('undoing');
  run.pop('/library', 5); // the user used the history menu: overtakes the lost undo
  expect(run.state.expect === 5).toBe(false);
  expect(run.state.pending).toBeNull();
  expect(run.commands.at(-1)).toEqual({ type: 'go', delta: -4 }); // handled (refused) on its own
});

test('B: the editor request is answered once, then undone; the landing is not a second request', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.commit(view('creator', { returnTo: 'menu' }));
  run.commands.length = 0;
  expect(run.pop('/', 0)).toEqual({ type: 'ask-exit' });
  expect(run.state.phase).toBe('handling');
  expect(run.send({ type: 'answered', accepted: true })).toEqual({ type: 'go', delta: 1 });
  expect(run.state.exit).toEqual({ address: '/', index: 0 });
  expect(run.pop('/editor', 1)).toBeNull(); // the landing of our own undo
  expect(run.commands.map((c) => c.type)).toEqual(['ask-exit', 'go']);
  // Cancelling keeps the editor; confirming later leaves by finishing that Back, no push.
  run.send({ type: 'declined' });
  expect(run.state.exit).toBeNull();
});

test('B: confirming the exit dialog finishes the Back instead of adding an entry', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.commit(view('creator', { returnTo: 'menu' })); // entry 1
  run.commands.length = 0;
  run.pop('/', 0);
  run.send({ type: 'answered', accepted: true }); // go(+1)
  run.pop('/editor', 1);
  // The editor is left through the dialog: the frame shows the menu.
  expect(run.commit(view('menu'))).toEqual({ type: 'go', delta: -1 });
  expect(run.pop('/', 0)).toBeNull();
  expect(run.pushes()).toEqual([]);
  expect(run.state).toMatchObject({ phase: 'idle', shown: 0, exit: null });
});

// C: the old listener returned early for an entry without the frame's index, so a jump back to
// the page's first entry left the editor under "/".
// A new entry (the user added `#a`) is the one right after the entry the browser stood on. The
// page's first entry has no index until a push stamps it, so while that has not happened an
// unindexed entry could be that one too: its position is unknown (negative), also whenever the
// browser stood on an unknown entry itself.
test('C: an unindexed entry is stamped with the position after the entry the browser came from', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  expect(run.pop('/', null)).toBeNull(); // #a: entry 1
  expect(run.stamps).toEqual([1]); // state only; the address is not part of a stamp
  expect(run.state).toMatchObject({ at: 1, shown: 1 });
  // The next push follows it, so the indexes stay consecutive.
  expect(run.commit(view('library'))).toEqual({ type: 'push', address: '/library', index: 2 });
  // The page's first entry is stamped by a push from it, so a later unindexed entry is new.
  const other = new Run('/', 0);
  other.start();
  other.commit(view('menu'));
  other.commit(view('library')); // push from the first entry stamps it
  other.pop('/', 0);
  other.commit(view('menu'));
  expect(other.pop('/', null)).toBeNull(); // #a made on entry 0: position 1 (it cuts /library)
  expect(other.stamps).toEqual([1]);
});

test('C: a popstate on an entry of unknown position is stamped and asks the editor to exit', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.pop('/', null); // #a: entry 1 (the first entry has no index yet)
  run.commit(view('creator', { returnTo: 'menu' })); // entry 2
  run.commands.length = 0;
  // Back to the first entry: it has no index, and cannot be told from another new entry.
  expect(run.pop('/', null)).toEqual({ type: 'ask-exit' });
  expect(run.stamps).toEqual([1, -1]);
  // The distance is unknown, so nothing can be undone with go(): the current area's address
  // goes on top instead (at an unknown position too), and the dialog stays on the editor.
  expect(run.send({ type: 'answered', accepted: true })).toEqual({
    type: 'push',
    address: '/editor',
    index: -2,
  });
  expect(run.state).toMatchObject({ phase: 'idle', exit: null, browser: '/editor' });
  // Leaving the editor now is an ordinary push of "/".
  expect(run.commit(view('menu'))).toEqual({ type: 'push', address: '/', index: -3 });
  expect(run.commands.map((c) => c.type)).toEqual(['ask-exit', 'push', 'push']);
});

test('C: an unindexed entry that the screen cannot enter is refused with the fallback push', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('game')); // a run
  run.pop('/', null); // #a: entry 1
  run.commands.length = 0;
  expect(run.pop('/library', null)).toEqual({ type: 'push', address: '/', index: -2 });
  expect(run.stamps).toEqual([1, -1]);
});

test('C: an unindexed entry is a traversal like any other when the area can be entered', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  expect(run.pop('/library', null)).toEqual({ type: 'apply', action: 'open-library' });
  expect(run.stamps).toEqual([1]);
  expect(run.commit(view('library'))).toBeNull();
  expect(run.pushes()).toEqual([]);
  // Another one after it gets its own stamp.
  run.pop('/', null);
  run.pop('/', null);
  expect(run.stamps).toEqual([1, -1, -2]);
});

// D: the old frame queued the Back that arrived on the start screen and ran it after Play.
test('D: before Play Home and Back only move the address; Play shows the area it names then', () => {
  // Loaded on /editor: Home, Back, Home again.
  const run = new Run('/editor', 0);
  expect(run.send({ type: 'navigate', address: '/' })).toEqual({
    type: 'push',
    address: '/',
    index: 1,
  });
  expect(run.pop('/editor', 0)).toBeNull(); // nothing queued, nothing applied
  expect(run.state.pending).toBeNull();
  expect(run.send({ type: 'navigate', address: '/' })).toEqual({
    type: 'push',
    address: '/',
    index: 1,
  });
  // Play at "/": the menu, not the editor the stale Back would have opened.
  expect(run.start()).toEqual({ type: 'apply', action: 'open-menu' });
  expect(run.commit(view('menu'))).toBeNull();
  expect(run.commands.filter((c) => c.type === 'apply')).toEqual([
    { type: 'apply', action: 'open-menu' },
  ]);
  expect(run.state).toMatchObject({ phase: 'idle', started: true, pending: null });
});

test('D: Play at /editor or /library opens that area, and a traversal before Play is not queued', () => {
  const editor = new Run('/editor', 0);
  editor.pop('/', 0);
  editor.pop('/editor', 1);
  expect(editor.state.pending).toBeNull();
  expect(editor.start()).toEqual({ type: 'apply', action: 'open-editor' });
  const library = new Run('/library', 0);
  expect(library.start()).toEqual({ type: 'apply', action: 'open-library' });
});

test('Home clicked on the menu before Play at "/" pushes nothing', () => {
  const run = new Run('/', 0);
  expect(run.send({ type: 'navigate', address: '/' })).toBeNull();
});

test('a dialog on the menu refuses the traversal: it is undone, not applied', () => {
  const run = new Run('/', 1);
  run.start();
  run.commit(view('menu'));
  run.commands.length = 0;
  run.current = view('menu', { dialogOpen: true });
  expect(run.pop('/library', 0)).toEqual({ type: 'go', delta: 1 });
});

test('the editor request that the guide refuses is undone and keeps no exit pending', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.commit(view('creator', { returnTo: 'menu' }));
  run.commands.length = 0;
  expect(run.pop('/', 0)).toEqual({ type: 'ask-exit' });
  expect(run.send({ type: 'answered', accepted: false })).toEqual({ type: 'go', delta: 1 });
  expect(run.state.exit).toBeNull();
  expect(run.pop('/editor', 1)).toBeNull();
  expect(run.state.phase).toBe('idle');
});

test('the picker back is run once and the traversal is undone', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.commit(view('creator', { returnTo: 'menu' }));
  run.commit(view('viewer', { returnTo: 'menu' })); // same address: no push
  run.commands.length = 0;
  expect(run.pop('/', 0)).toEqual({ type: 'close-picker' });
  expect(run.send({ type: 'answered', accepted: true })).toEqual({ type: 'go', delta: 1 });
  expect(run.state.exit).toBeNull();
});

// Rule 3: an index is a physical position. A push lands right after the entry the browser stands on.
test('R3: a push is numbered after the entry the browser stands on, not after the newest one', () => {
  const run = onLibrary(); // entries 0:/ 1:/library
  run.pop('/', 0);
  run.commit(view('menu'));
  // The editor opens from the menu: its entry replaces /library in the same slot.
  expect(run.commit(view('creator', { returnTo: 'menu' }))).toEqual({
    type: 'push',
    address: '/editor',
    index: 1,
  });
});

test('R3: an entry the user made is the position after the one the browser came from', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.commit(view('library')); // 1
  run.commit(view('menu')); // a button: 2
  run.commands.length = 0;
  run.pop('/', null); // #a on entry 2
  expect(run.stamps).toEqual([3]);
  expect(run.commit(view('creator', { returnTo: 'menu' }))).toEqual({
    type: 'push',
    address: '/editor',
    index: 4,
  });
});

// Rule 2: an undo that does not land ends, and the area's address goes on top.
test('R2: a lost undo falls back to pushing the current area and ends in idle', () => {
  const run = new Run('/', 2);
  run.start();
  run.commit(view('game'));
  run.commands.length = 0;
  expect(run.pop('/editor', 1)).toEqual({ type: 'go', delta: 1 });
  expect(run.state.phase).toBe('undoing');
  expect(run.send({ type: 'undo-lost' })).toEqual({ type: 'push', address: '/', index: 2 });
  expect(run.state).toMatchObject({ phase: 'idle', expect: null, shown: 2, at: 2, browser: '/' });
});

test('R2: a lost undo adds nothing when the frame already shows the browser address', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('game'));
  run.commands.length = 0;
  run.pop('/editor', 1); // refused: go(-1)
  run.commit(view('creator', { returnTo: 'game' })); // the player opens the editor meanwhile
  expect(run.send({ type: 'undo-lost' })).toBeNull();
  expect(run.state).toMatchObject({ phase: 'idle', expect: null });
});

test('R2: undo-lost outside an undo changes nothing', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  const before = run.state;
  expect(run.send({ type: 'undo-lost' })).toBeNull();
  expect(run.state).toEqual(before);
});

test('R2: no go is issued from or to a position that is unknown', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('game'));
  run.pop('/', null); // #a: entry 1
  run.pop('/', null); // not told from a new entry: unknown (-1)
  run.commands.length = 0;
  // A refusal with the browser on an unknown entry: push, never go.
  expect(run.pop('/library', null)).toEqual({ type: 'push', address: '/', index: -3 });
  expect(run.commands.some((c) => c.type === 'go')).toBe(false);
});

// Rule 1: only the browser's latest position matters.
test('R1: traversals that arrive while the menu moves collapse into the latest one', () => {
  const run = new Run('/', 2);
  run.start();
  run.commit(view('menu', { busy: true }));
  run.commands.length = 0;
  run.pop('/editor', 1);
  run.pop('/', 0);
  run.pop('/editor', 1);
  run.pop('/', 2);
  expect(run.state.pending).toEqual({ address: '/', index: 2 });
  expect(run.send({ type: 'settled' }, view('menu'))).toBeNull();
  expect(run.commands).toEqual([]);
  expect(run.state).toMatchObject({ phase: 'idle', pending: null, shown: 2, at: 2 });
});

test('R1: the undo is measured from the entry the browser stands on, not from an earlier one', () => {
  const run = new Run('/', 3);
  run.start();
  run.commit(view('game'));
  run.commands.length = 0;
  expect(run.pop('/editor', 2)).toEqual({ type: 'go', delta: 1 });
  // The user presses Back twice more before the undo lands: the browser stands on entry 1.
  expect(run.pop('/library', 1)).toEqual({ type: 'go', delta: 2 });
  // And once more: two of our own gos may be on their way now, so no third is issued from a
  // guess. The position is recorded, and when the browser is quiet the undo is measured from
  // the entry it really stands on (0).
  expect(run.pop('/editor', 0)).toBeNull();
  expect(run.state).toMatchObject({ phase: 'undoing', at: 0, pending: { index: 0 } });
  expect(run.send({ type: 'undo-lost' })).toEqual({ type: 'go', delta: 3 });
  expect(run.state).toMatchObject({ phase: 'undoing', expect: 3, at: 0, pending: null });
});

// The fake browser: every sequence ends with the invariant checked.
function lab(address: FrameAddress = '/') {
  const l = new FrameLab(address);
  l.play();
  l.quiesce();
  return l;
}

test('lab: the first screen follows the address and the invariant holds', () => {
  for (const address of ['/', '/library', '/editor'] as const) {
    const l = lab(address);
    l.check();
    expect(l.screen).toBe(
      address === '/' ? 'menu' : address === '/library' ? 'library' : 'creator',
    );
    expect(l.pushes).toEqual([]);
  }
});

test('lab A: Back then Forward before the menu commits leaves My tanks and the stack alone', () => {
  const l = lab();
  l.openLibrary();
  l.quiesce();
  l.back();
  l.forward();
  while (l.browser.execute()); // both popstates arrive before React commits anything
  l.quiesce();
  l.check();
  expect(l.screen).toBe('library');
  expect(l.browser.entries.map((e) => e.address)).toEqual(['/', '/library']);
  expect(l.pushes).toHaveLength(1);
});

// Finding B: the editor was opened from the menu and Home clicked; while the menu moves the
// user traverses Back, Back, Forward, Forward. The browser stands on the last "/" and nothing is
// pending: no exit request, no go, no editor under "/".
test('lab B: Back, Back, Forward, Forward while the menu moves ends on the menu, nothing pending', () => {
  const l = lab();
  l.openEditor();
  l.quiesce();
  l.goHome();
  l.commit(); // the menu shows (moving) and its address is pushed
  expect(l.busy).toBe(true);
  expect(l.browser.entries.map((e) => e.address)).toEqual(['/', '/editor', '/']);
  l.commands.length = 0;
  l.back();
  l.back();
  l.forward();
  l.forward();
  while (l.browser.execute());
  expect(l.browser.position).toBe(2);
  l.quiesce();
  l.check();
  expect(l.screen).toBe('menu');
  expect(l.editorDialog).toBe(false);
  expect(l.commands).toEqual([]); // no exit request, no go, no apply, no push
  expect(l.browser.position).toBe(2);
});

// Finding A: each fallback push used to number its entry after the newest one, so after the
// jump back the undo was go(+3) with two entries ahead. Now the entry `#a` has a position, the
// exit request is undone with a plain go, and nothing is ever pushed.
test('lab A2: cancelling the exit dialog twice, then a jump back two entries, undoes with the right go', () => {
  const l = lab();
  l.openLibrary();
  l.quiesce();
  l.goHome();
  l.quiesce();
  l.browser.addHash(); // the user adds #a to "/"
  l.quiesce();
  l.openEditor();
  l.quiesce();
  expect(l.browser.entries.map((e) => e.key)).toEqual([0, 1, 2, 3, 4]);
  for (let i = 0; i < 2; i++) {
    l.back();
    l.quiesce();
    expect(l.editorDialog).toBe(true);
    l.cancelExit();
    l.quiesce();
    l.check();
  }
  l.browser.jump(l.browser.entries[2]!); // two entries back
  l.quiesce();
  expect(l.editorDialog).toBe(true);
  expect(l.commands.at(-1)).toEqual({ type: 'go', delta: 2 });
  l.cancelExit();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('creator');
  expect(l.browser.entries.map((e) => e.key)).toEqual([0, 1, 2, 3, 4]);
  expect(l.pushes.map((p) => p.index)).toEqual([1, 2, 4]); // only the player's own area changes
});

// The same stack after an unknown entry: the first entry never got an index, so the entry made
// after it cannot be told from it. Nothing is computed from the unknown positions.
test('lab A3: an entry of unknown position never gives a go, and the undo cannot strand the frame', () => {
  const l = lab();
  l.browser.addHash(); // #a: entry 1 (position known: the first entry is where we are)
  l.quiesce();
  l.openEditor(); // entry 2
  l.quiesce();
  l.browser.addHash(); // #b on /editor: entry 3 (position known)
  l.quiesce();
  l.browser.jump(l.browser.entries[0]!); // the first entry: it has no state, position unknown
  l.quiesce();
  expect(l.editorDialog).toBe(true);
  expect(l.commands.filter((c) => c.type === 'go')).toEqual([]);
  l.cancelExit();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('creator');
});

test('lab R2: an undo whose popstate never comes ends through the timer, and the area is pushed', () => {
  const l = lab();
  l.openLibrary();
  l.quiesce();
  l.goHome();
  l.quiesce();
  l.startRun(); // a run on "/": no push
  l.quiesce();
  expect(l.browser.entries.map((e) => e.address)).toEqual(['/', '/library', '/']);
  // The stack loses its newest entry behind the sequencer's back: the sequencer still believes
  // the run's entry is index 2, and Back to My tanks is refused with go(+1), which goes nowhere.
  l.browser.entries.pop();
  l.browser.position = 1;
  l.feed({ type: 'pop', address: '/library', index: 1 });
  expect(l.commands.at(-1)).toEqual({ type: 'go', delta: 1 });
  expect(l.state.phase).toBe('undoing');
  l.quiesce(); // the timer expires
  l.check();
  expect(l.screen).toBe('game');
  expect(l.browser.entries.map((e) => e.address)).toEqual(['/', '/library', '/']);
});

// The invariant over a random walk of user actions, on the fake browser. The seeds are fixed.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function walk(seed: number, steps: number) {
  const random = mulberry32(seed);
  const below = (n: number) => Math.floor(random() * n);
  const first = (['/', '/', '/library', '/editor'] as const)[below(4)]!;
  const l = new FrameLab(first);
  // Before Play: the header link, Back, Forward and `#a` only move the address.
  for (let i = below(6); i > 0; i--) {
    [() => l.homeBeforePlay(), () => l.back(), () => l.forward(), () => l.browser.addHash()][
      below(4)
    ]!();
    while (l.browser.execute());
  }
  l.play();
  l.quiesce();
  l.check();
  const actions: Record<string, () => void> = {
    openLibrary: () => l.openLibrary(),
    openEditor: () => l.openEditor(),
    startRun: () => l.startRun(),
    toggleDialog: () => l.toggleDialog(),
    toMenu: () => l.show('menu', null),
    openPicker: () => l.openPicker(),
    closePicker: () => l.show('creator', l.returnTo),
    pressExit: () => l.pressExit(),
    confirmExit: () => l.confirmExit(),
    cancelExit: () => l.cancelExit(),
    toggleInert: () => (l.inert = !l.inert),
    goHome: () => l.goHome(),
    back: () => l.back(),
    forward: () => l.forward(),
    back2: () => (l.back(), l.back()),
    jump: () => l.browser.jump(l.browser.entries[below(l.browser.entries.length)]!),
    addHash: () => l.browser.addHash(),
  };
  const names = Object.keys(actions);
  const weight = (name: string) =>
    ({ back: 4, forward: 3, back2: 2, jump: 2, addHash: 1, toggleInert: 1 })[name] ?? 3;
  const bag = names.flatMap((name) => Array<string>(weight(name)).fill(name));
  const done: string[] = [];
  for (let i = 0; i < steps; i++) {
    // Only what the committed screen offers.
    const name = bag[below(bag.length)]!;
    const menuActs = l.screen === 'menu' && !l.busy && !l.dialogOpen;
    const allowed: Record<string, boolean> = {
      openLibrary: menuActs,
      openEditor: menuActs || l.screen === 'library' || l.screen === 'game',
      startRun: menuActs,
      toggleDialog: l.screen === 'menu',
      toMenu: l.screen === 'library' || l.screen === 'game',
      openPicker: l.screen === 'creator',
      closePicker: l.screen === 'viewer',
      pressExit: l.screen === 'creator',
      confirmExit: l.editorDialog,
      cancelExit: l.editorDialog,
    };
    if (allowed[name] === false) continue;
    done.push(name);
    actions[name]!();
    // Time passes unevenly: a few things happen, the rest stays in flight.
    for (let t = below(4); t > 0; t--) {
      const kind = below(5);
      if (kind === 0) l.browser.execute();
      else if (kind === 1) l.commit();
      else if (kind === 2 && l.busy) l.settleMenu();
      else if (kind === 3 && l.timer && l.browser.queue.length === 0) l.expire();
      else l.feed({ type: 'settled' });
    }
    if (random() < 0.2) {
      l.quiesce();
      try {
        l.check();
      } catch (error) {
        throw new Error(`seed ${seed}, step ${i}: ${done.slice(-12).join(', ')}\n${error}`);
      }
    }
  }
  l.quiesce();
  l.check();
  return l;
}

test('a random walk of user actions keeps the address and the frame in step (seed 20261203)', () => {
  const l = walk(20261203, 3000);
  const count = (type: string) => l.commands.filter((c) => c.type === type).length;
  // The walk is not idle: it pushes, undoes, asks the editor and loses undos.
  expect(count('push')).toBeGreaterThan(50);
  expect(count('go')).toBeGreaterThan(50);
  expect(count('ask-exit')).toBeGreaterThan(20);
  expect(l.expired).toBeGreaterThan(5);
});

test('random walks from other seeds keep the invariant too', () => {
  for (const seed of [1, 2, 3, 4, 5, 7, 8, 9, 10]) walk(seed, 600);
});

// Seeds the walk found failing, kept by name. Two of our own gos on their way at once (each moves
// the browser from wherever it is when it runs) kept undoing each other for ever.
test('walk seed 6: a second undo is not issued while two of our own gos may be on their way', () => {
  walk(6, 600);
});

test('walk seeds 33, 225 and 352: the redo counts through the editor’s own question too', () => {
  for (const seed of [33, 225, 352]) walk(seed, 1500);
});
