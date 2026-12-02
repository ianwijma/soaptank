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
  expect(run.state.queue).toHaveLength(1);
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
  expect(run.state).toMatchObject({ phase: 'idle', expect: null, shown: 2, queue: [] });
});

test('B: a traversal that arrives while one is undone waits, and is handled once, in order', () => {
  const run = new Run('/', 3);
  run.start();
  run.commit(view('library'));
  run.commands.length = 0;
  // Entries 0:/ 1:/editor 2:/ 3:/library. Back to "/" (2) is the menu's: applied.
  expect(run.pop('/', 2)).toEqual({ type: 'apply', action: 'open-menu' });
  // Two more arrive while the commit is awaited: queued in arrival order, none run yet.
  run.pop('/library', 3);
  run.pop('/', 2);
  expect(run.state.queue.map((t) => t.index)).toEqual([3, 2]);
  expect(run.commit(view('menu'))).toEqual({ type: 'apply', action: 'open-library' });
  expect(run.state.queue.map((t) => t.index)).toEqual([2]);
  expect(run.commit(view('library'))).toEqual({ type: 'apply', action: 'open-menu' });
  expect(run.commit(view('menu'))).toBeNull();
  expect(run.commands.map((c) => c.type)).toEqual(['apply', 'apply', 'apply']);
  expect(run.state).toMatchObject({ phase: 'idle', queue: [], shown: 2 });
});

test('B: an undo that never lands does not freeze the frame: the next popstate is handled', () => {
  const run = new Run('/', 1);
  run.start();
  run.commit(view('game'));
  run.pop('/editor', 0); // refused: go(+1), which never arrives (nothing in that direction)
  expect(run.state.phase).toBe('undoing');
  run.pop('/library', 5); // the user used the history menu: overtakes the lost undo
  expect(run.state.expect === 5).toBe(false);
  expect(run.state.queue).toEqual([]);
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
test('C: a popstate on an entry without an index is stamped and asks the editor to exit', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  run.commit(view('creator', { returnTo: 'menu' })); // entry 1
  run.commands.length = 0;
  expect(run.pop('/', null)).toEqual({ type: 'ask-exit' });
  expect(run.stamps).toEqual([-1]); // state only; the address is not part of a stamp
  // The direction is unknown, so nothing can be undone with go(): the current area's address
  // goes on top instead, and the dialog stays on the editor.
  expect(run.send({ type: 'answered', accepted: true })).toEqual({
    type: 'push',
    address: '/editor',
    index: 2,
  });
  expect(run.state).toMatchObject({ phase: 'idle', exit: null, browser: '/editor' });
  // Leaving the editor now is an ordinary push of "/".
  expect(run.commit(view('menu'))).toEqual({ type: 'push', address: '/', index: 3 });
});

test('C: an unindexed entry that the screen cannot enter is refused with the fallback push', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('game')); // a run
  run.commands.length = 0;
  expect(run.pop('/library', null)).toEqual({ type: 'push', address: '/', index: 1 });
  expect(run.stamps).toEqual([-1]);
});

test('C: an unindexed entry is a traversal like any other when the area can be entered', () => {
  const run = new Run('/', 0);
  run.start();
  run.commit(view('menu'));
  expect(run.pop('/library', null)).toEqual({ type: 'apply', action: 'open-library' });
  expect(run.stamps).toEqual([-1]);
  expect(run.commit(view('library'))).toBeNull();
  expect(run.pushes()).toEqual([]);
  // Another one after it gets its own stamp.
  run.pop('/', null);
  expect(run.stamps).toEqual([-1, -2]);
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
  expect(run.state.queue).toEqual([]);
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
  expect(run.state).toMatchObject({ phase: 'idle', started: true, queue: [] });
});

test('D: Play at /editor or /library opens that area, and a traversal before Play is not queued', () => {
  const editor = new Run('/editor', 0);
  editor.pop('/', 0);
  editor.pop('/editor', 1);
  expect(editor.state.queue).toEqual([]);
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
