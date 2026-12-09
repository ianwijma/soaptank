import { expect, test } from 'bun:test';
import {
  addressText,
  parseAddressTank,
  workshopTankKey,
  type FrameAddress,
  type FrameScreen,
} from '../src/game/core/app-frame';
import {
  advance,
  createHistory,
  type FrameCommand,
  type FrameEvent,
  type FrameHistory,
  type FrameView,
} from '../src/game/core/app-history';
import { FrameLab, type Entry } from './support/frame-lab';

// The sequencer is pure, so the races that Playwright cannot force are replayed here as event
// sequences. `Run` plays them and records every command. An `answered` event stands for the
// shell having run `ask-exit`: the editor has answered, whatever it said.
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
  constructor(
    address: FrameAddress,
    public current: FrameView = view('menu'),
    tank: string | null = null,
  ) {
    this.state = createHistory(address, tank);
  }
  send(event: FrameEvent, shows: FrameView = this.current) {
    this.current = shows;
    const step = advance(this.state, event, shows);
    this.state = step.state;
    if (step.command) this.commands.push(step.command);
    return step.command;
  }
  pop(address: FrameAddress | null, tank: string | null = null) {
    return this.send({ type: 'pop', address, tank });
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

/** A frame that is started on the menu and then shows My tanks (entries `/`, `/library`). */
function onLibrary() {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commands.length = 0;
  run.commit(view('library')); // in-app: My tanks opens
  expect(run.commands).toEqual([{ type: 'push', address: '/library' }]);
  run.commands.length = 0;
  return run;
}

/** A frame in the editor, opened from the menu (entries `/`, `/editor`). */
function inEditor() {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commit(view('creator', { returnTo: 'menu' }));
  run.commands.length = 0;
  return run;
}

test('an area change made while idle pushes its address once', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  expect(run.commands).toEqual([{ type: 'apply', action: 'open-menu' }]);
  run.commit(view('creator', { returnTo: 'menu' }));
  expect(run.commands.at(-1)).toEqual({ type: 'push', address: '/editor' });
  expect(run.state.phase).toBe('idle');
});

test('the arena is an area like the others: pushed, left by Back, opened again by Forward', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commands.length = 0;
  run.commit(view('arena'));
  expect(run.commands).toEqual([{ type: 'push', address: '/arena' }]);
  expect(run.pop('/')).toEqual({ type: 'apply', action: 'open-menu' });
  run.commit(view('menu'));
  expect(run.pop('/arena')).toEqual({ type: 'apply', action: 'open-arena' });
  expect(run.commit(view('arena'))).toBeNull();
  expect(run.state).toMatchObject({ phase: 'idle', frame: '/arena', browser: '/arena' });
});

test('a page loaded on /arena opens the arena after Play', () => {
  const run = new Run('/arena');
  expect(run.start()).toEqual({ type: 'apply', action: 'open-arena' });
});

// A: the old effect pushed whatever address differed from the screen, also for a screen that a
// traversal caused, so Back-then-Forward before the menu commit pushed "/" and cut the stack.
test('A: Back then Forward before the menu commits never pushes; the stack stays [/, /library]', () => {
  const run = onLibrary();
  // Back: the browser is on "/" while the library is still shown.
  expect(run.pop('/')).toEqual({ type: 'apply', action: 'open-menu' });
  // Forward arrives before React commits the menu: the browser is on "/library" again.
  expect(run.pop('/library')).toBeNull();
  expect(run.state.pending).toEqual({ address: '/library' });
  // The menu commits; the browser's address is "/library" now. Old code pushed "/" here.
  expect(run.commit(view('menu', { busy: true }))).toBeNull(); // the menu still moves: waits
  expect(run.state.phase).toBe('settling');
  expect(run.send({ type: 'settled' }, view('menu'))).toEqual({
    type: 'apply',
    action: 'open-library',
  });
  expect(run.commit(view('library'))).toBeNull();
  expect(run.pushes()).toEqual([]);
  expect(run.state).toMatchObject({ phase: 'idle', frame: '/library', browser: '/library' });
});

test('A: a screen change that a traversal caused is never pushed, even with nothing queued', () => {
  const run = onLibrary();
  expect(run.pop('/')).toEqual({ type: 'apply', action: 'open-menu' });
  expect(run.commit(view('menu'))).toBeNull();
  expect(run.pushes()).toEqual([]);
  expect(run.state).toMatchObject({ phase: 'idle', frame: '/', browser: '/' });
});

// The one rule: a traversal the frame does not follow gets the shown area's address pushed.
test('a Forward the screen cannot enter pushes the address of the area it shows', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commit(view('game')); // a run on "/": no push
  run.commands.length = 0;
  expect(run.pop('/editor')).toEqual({ type: 'push', address: '/' });
  expect(run.state).toMatchObject({ phase: 'idle', browser: '/' });
  // The player opens the editor from the run afterwards: an ordinary push.
  expect(run.commit(view('creator', { returnTo: 'game' }))).toEqual({
    type: 'push',
    address: '/editor',
  });
  expect(run.pushes()).toHaveLength(2);
});

test('an unknown path is refused with the same push', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commands.length = 0;
  expect(run.pop(null)).toEqual({ type: 'push', address: '/' });
  expect(run.state).toMatchObject({ phase: 'idle', browser: '/' });
});

test('a dialog on the menu refuses the traversal: the menu address is pushed', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commands.length = 0;
  run.current = view('menu', { dialogOpen: true });
  expect(run.pop('/library')).toEqual({ type: 'push', address: '/' });
});

test('of the traversals that arrive while one is applied only the latest is handled, once', () => {
  const run = new Run('/library');
  run.start();
  run.commit(view('library'));
  run.commands.length = 0;
  expect(run.pop('/')).toEqual({ type: 'apply', action: 'open-menu' });
  // Two more arrive while the commit is awaited: the browser stands on the last one, and the
  // earlier one is history (it is not replayed, nothing is applied for it).
  run.pop('/library');
  expect(run.state.pending).toEqual({ address: '/library' });
  run.pop('/');
  expect(run.state.pending).toEqual({ address: '/' });
  // The menu commits; the one traversal is judged from the menu to "/": nothing to do.
  expect(run.commit(view('menu'))).toBeNull();
  expect(run.commands.map((c) => c.type)).toEqual(['apply']);
  expect(run.state).toMatchObject({ phase: 'idle', pending: null });
});

test('traversals that arrive while the menu moves collapse into the latest one', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu', { busy: true }));
  run.commands.length = 0;
  run.pop('/editor');
  run.pop('/library');
  run.pop('/editor');
  run.pop('/');
  expect(run.state.pending).toEqual({ address: '/' });
  expect(run.send({ type: 'settled' }, view('menu'))).toBeNull();
  expect(run.commands).toEqual([]);
  expect(run.state).toMatchObject({ phase: 'idle', pending: null });
});

// The editor: Back asks, the answer puts the editor's address back, and nothing else happens.
test('Back from the editor asks once; the editor’s own address goes on top', () => {
  const run = inEditor();
  expect(run.pop('/')).toEqual({ type: 'ask-exit' });
  expect(run.state.phase).toBe('handling');
  expect(run.send({ type: 'answered' })).toEqual({ type: 'push', address: '/editor' });
  expect(run.state).toMatchObject({ phase: 'idle', browser: '/editor' });
  expect(run.commands.map((c) => c.type)).toEqual(['ask-exit', 'push']);
});

test('confirming the exit is an ordinary area change: the destination is pushed', () => {
  const run = inEditor();
  run.pop('/');
  run.send({ type: 'answered' });
  expect(run.commit(view('menu'))).toEqual({ type: 'push', address: '/' });
  expect(run.commands.map((c) => c.type)).toEqual(['ask-exit', 'push', 'push']);
});

test('a refused or repeated exit request leaves the same push and nothing else', () => {
  // Whether the editor opened its dialog, kept it, or stayed inert, the sequencer cannot tell
  // and needs not: the editor's address goes back on top.
  const run = inEditor();
  for (let i = 0; i < 3; i++) {
    expect(run.pop('/')).toEqual({ type: 'ask-exit' });
    expect(run.send({ type: 'answered' })).toEqual({ type: 'push', address: '/editor' });
  }
  expect(run.state.phase).toBe('idle');
});

test('a traversal that arrives before the editor has answered is handled from the editor', () => {
  const run = inEditor();
  run.pop('/');
  expect(run.pop('/library')).toBeNull();
  expect(run.state.pending).toEqual({ address: '/library' });
  // The editor can only return to where it was opened from: the address is refused.
  expect(run.send({ type: 'answered' })).toEqual({ type: 'push', address: '/editor' });
  expect(run.state).toMatchObject({ phase: 'idle', pending: null });
});

// The new editor has no dialog to ask first: its answer to an exit request is to leave at once.
test('an editor that leaves at once pushes nothing: the browser already stands on its destination', () => {
  const run = inEditor();
  expect(run.pop('/')).toEqual({ type: 'ask-exit' });
  expect(run.send({ type: 'answered', left: true })).toBeNull();
  expect(run.state).toMatchObject({ phase: 'settling', applied: true, browser: '/' });
  // The commit of the screen it returned to: the entry is the frame's own place.
  expect(run.commit(view('menu'))).toBeNull();
  expect(run.state).toMatchObject({ phase: 'idle', written: true, frame: '/', browser: '/' });
  expect(run.commands.map((c) => c.type)).toEqual(['ask-exit']);
});

test('a traversal that overtook an editor that left at once is handled once its screen is committed', () => {
  const run = inEditor();
  run.pop('/');
  expect(run.pop('/library')).toBeNull();
  expect(run.send({ type: 'answered', left: true })).toBeNull();
  expect(run.state.pending).toEqual({ address: '/library', tank: undefined });
  // Judged from the menu it returned to, not from the editor it has left.
  expect(run.commit(view('menu'))).toEqual({ type: 'apply', action: 'open-library' });
});

test('from the menu or My tanks Back/Forward to /editor opens a new tank', () => {
  const menu = new Run('/');
  menu.start();
  menu.commit(view('menu'));
  expect(menu.pop('/editor')).toEqual({ type: 'apply', action: 'open-editor' });
  const library = onLibrary();
  expect(library.pop('/editor')).toEqual({ type: 'apply', action: 'open-editor' });
  expect(library.commit(view('creator', { returnTo: 'library' }))).toBeNull();
  expect(library.pushes()).toEqual([]);
});

// D: the old frame queued the Back that arrived on the start screen and ran it after Play.
test('D: before Play Home and Back only move the address; Play shows the area it names then', () => {
  // Loaded on /editor: Home, Back, Home again.
  const run = new Run('/editor');
  expect(run.send({ type: 'navigate', address: '/' })).toEqual({ type: 'push', address: '/' });
  expect(run.pop('/editor')).toBeNull(); // nothing queued, nothing applied
  expect(run.state.pending).toBeNull();
  expect(run.send({ type: 'navigate', address: '/' })).toEqual({ type: 'push', address: '/' });
  // Play at "/": the menu, not the editor the stale Back would have opened.
  expect(run.start()).toEqual({ type: 'apply', action: 'open-menu' });
  expect(run.commit(view('menu'))).toBeNull();
  expect(run.commands.filter((c) => c.type === 'apply')).toEqual([
    { type: 'apply', action: 'open-menu' },
  ]);
  expect(run.state).toMatchObject({ phase: 'idle', started: true, pending: null });
});

test('D: Play at /editor or /library opens that area, and a traversal before Play is not queued', () => {
  const editor = new Run('/editor');
  editor.pop('/');
  editor.pop('/editor');
  expect(editor.state.pending).toBeNull();
  expect(editor.start()).toEqual({ type: 'apply', action: 'open-editor' });
  const library = new Run('/library');
  expect(library.start()).toEqual({ type: 'apply', action: 'open-library' });
});

test('Home clicked on the menu before Play at "/" pushes nothing', () => {
  const run = new Run('/');
  expect(run.send({ type: 'navigate', address: '/' })).toBeNull();
});

// The fake browser: every sequence ends with the invariant checked.
function lab(address: FrameAddress = '/', older: Entry[] = []) {
  const l = new FrameLab(address, older);
  l.play();
  l.quiesce();
  return l;
}
const addresses = (l: FrameLab) => l.browser.entries.map((e) => e.address);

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
  expect(addresses(l)).toEqual(['/', '/library']);
  expect(l.pushes).toHaveLength(1);
});

// The editor was opened from the menu and Home clicked; while the menu moves the user traverses
// Back, Back, Forward, Forward. The browser stands on the last "/" and nothing is pending: no
// exit request, no editor under "/".
test('lab B: Back, Back, Forward, Forward while the menu moves ends on the menu, nothing pending', () => {
  const l = lab();
  l.openEditor();
  l.quiesce();
  l.goHome();
  l.commit(); // the menu shows (moving) and its address is pushed
  expect(l.busy).toBe(true);
  expect(addresses(l)).toEqual(['/', '/editor', '/']);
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
  expect(l.commands).toEqual([]); // no exit request, no apply, no push
  expect(l.browser.position).toBe(2);
});

test('lab: Back from the editor asks; the address reads /editor at once; Forward is gone; cancel keeps the draft', () => {
  const l = lab();
  l.openEditor();
  l.quiesce();
  l.back();
  l.quiesce();
  expect(l.editorDialog).toBe(true);
  expect(addresses(l)).toEqual(['/', '/editor']);
  expect(l.browser.position).toBe(1);
  l.check();
  l.forward(); // nothing ahead any more
  l.quiesce();
  expect(l.browser.position).toBe(1);
  l.cancelExit();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('creator');
  expect(l.commands.map((c) => c.type)).toEqual(['apply', 'push', 'ask-exit', 'push']);
});

test('lab: Back then confirm leaves the editor with an ordinary push of the destination', () => {
  const l = lab();
  l.openEditor();
  l.quiesce();
  l.back();
  l.quiesce();
  l.confirmExit();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('menu');
  expect(addresses(l)).toEqual(['/', '/editor', '/']);
  expect(l.browser.position).toBe(2);
});

test('lab: Back while the exit dialog is open pushes /editor and nothing else; no second dialog', () => {
  const l = lab();
  l.openEditor();
  l.quiesce();
  l.back();
  l.quiesce();
  expect(l.editorDialog).toBe(true);
  l.back(); // the editor answers "not now": its dialog has it inert
  l.quiesce();
  l.check();
  expect(l.editorDialog).toBe(true);
  expect(l.screen).toBe('creator');
  expect(addresses(l)).toEqual(['/', '/editor']);
  expect(l.commands.slice(-2).map((c) => c.type)).toEqual(['ask-exit', 'push']);
});

test('lab: Back while a guide or alert has the editor inert pushes /editor and opens no dialog', () => {
  const l = lab();
  l.openEditor();
  l.quiesce();
  l.inert = true;
  l.back();
  l.quiesce();
  l.check();
  expect(l.editorDialog).toBe(false);
  expect(l.screen).toBe('creator');
  expect(addresses(l)).toEqual(['/', '/editor']);
});

test('lab: a refused Back during a run puts the address back at once and keeps the run', () => {
  const l = lab();
  l.openLibrary();
  l.quiesce();
  l.goHome();
  l.quiesce();
  l.startRun(); // a run on "/": no push
  l.quiesce();
  expect(addresses(l)).toEqual(['/', '/library', '/']);
  l.back(); // "/library" cannot be entered from a run
  l.quiesce();
  l.check();
  expect(l.screen).toBe('game');
  expect(addresses(l)).toEqual(['/', '/library', '/']);
  expect(l.browser.position).toBe(2);
  expect(l.commands.at(-1)).toEqual({ type: 'push', address: '/' });
});

test('lab: a refused Forward during a run drops the entry ahead; Forward is gone afterwards', () => {
  const l = lab();
  l.openEditor();
  l.quiesce();
  l.pressExit();
  l.confirmExit();
  l.quiesce();
  l.startRun();
  l.quiesce();
  expect(addresses(l)).toEqual(['/', '/editor', '/']);
  l.back();
  l.quiesce(); // refused: "/" pushed after "/editor"
  l.back();
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('game');
  l.forward();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('game');
  expect(l.browser.position).toBe(l.browser.entries.length - 1);
});

// Older entries: the site may be entered with a stack from this site or from another one. The
// frame never moves the browser, so it never leaves the site and never loses the editor's work.
test('lab: a jump to an older entry asks the editor to exit and keeps it; the foreign entry stays', () => {
  const l = lab('/', [{ address: null }, { address: '/' }]);
  l.openEditor();
  l.quiesce();
  expect(addresses(l)).toEqual([null, '/', '/', '/editor']);
  l.browser.jump(l.browser.entries[1]!); // the older "/" before the page's own entry
  l.quiesce();
  l.check();
  expect(l.editorDialog).toBe(true);
  expect(l.screen).toBe('creator');
  expect(l.browser.current.address).toBe('/editor');
  expect(l.browser.entries[0]!.address).toBeNull();
  // Back all the way: the foreign entry is not entered (the page would unload), the rest asks.
  l.back();
  l.back();
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('creator');
  l.cancelExit();
  l.pressExit();
  l.confirmExit();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('menu');
});

test('lab: an older entry with a foreign neighbour and an address added with #a behave like any other', () => {
  const l = lab('/', [{ address: null }]);
  l.browser.addHash(); // #a on "/"
  l.quiesce();
  l.openEditor();
  l.quiesce();
  l.browser.jump(l.browser.entries[1]!); // the page's first entry
  l.quiesce();
  l.check();
  expect(l.editorDialog).toBe(true);
  l.cancelExit();
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('creator');
  expect(l.editorDialog).toBe(true);
});

// The tank in the address (`?tank=local:<id>`): the editor and the arena name a tank of the library,
// the sequencer writes it into the address of what is shown and hands it on when it opens an area.
test('a page loaded on an editor address with a tank opens that tank and pushes nothing', () => {
  const run = new Run('/editor', view('menu'), 'L1');
  expect(run.start()).toEqual({ type: 'apply', action: 'open-editor', tank: 'L1' });
  run.commit(view('creator', { returnTo: 'menu', tank: 'L1' }));
  expect(run.pushes()).toEqual([]);
  expect(run.state).toMatchObject({ phase: 'idle', browserTank: 'L1', frameTank: 'L1' });
});

test('a page loaded on the arena with a tank opens the arena on that tank', () => {
  const run = new Run('/arena', view('menu'), 'L2');
  expect(run.start()).toEqual({ type: 'apply', action: 'open-arena', tank: 'L2' });
  run.commit(view('arena', { tank: 'L2' }));
  expect(run.pushes()).toEqual([]);
});

test('a tank the library does not have: the address of what is shown replaces the link', () => {
  const run = new Run('/editor', view('menu'), 'gone');
  expect(run.start()).toEqual({ type: 'apply', action: 'open-editor', tank: 'gone' });
  // The shell opened a new tank instead, which names no tank. The entry is rewritten, not pushed
  // on: Back would stop on the link and the frame would answer it again.
  run.commit(view('creator', { returnTo: 'menu', tank: null }));
  expect(run.commands.at(-1)).toEqual({ type: 'replace', address: '/editor' });
  expect(run.pushes()).toEqual([]);
  expect(run.state).toMatchObject({ browser: '/editor', browserTank: null, frameTank: null });
});

test('an entry the frame wrote that the shown tank has left is a new place: it is pushed', () => {
  const run = new Run('/arena', view('menu'), 'L1');
  run.start();
  run.commit(view('arena', { tank: 'L1' }));
  run.commands.length = 0;
  // Try It in the arena drives another tank: the screen stays, the tank changes.
  run.commit(view('arena', { tank: 'L2' }));
  expect(run.commands).toEqual([{ type: 'push', address: '/arena', tank: 'L2' }]);
  // The entry the push wrote is the frame's: a later change of tank pushes again.
  run.commit(view('arena', { tank: 'L1' }));
  expect(run.commands.at(-1)).toEqual({ type: 'push', address: '/arena', tank: 'L1' });
});

test('what the arena names changing in place (a spawned opponent) rewrites the entry, and pushes no step', () => {
  const run = new Run('/arena', view('menu'), 'L1');
  run.start();
  run.commit(view('arena', { tank: 'L1' }));
  run.commands.length = 0;
  // "Spawn enemy": the same area and driven tank, the address now names an opponent too.
  run.commit(view('arena', { tank: 'L1+E1', moved: true }));
  run.commit(view('arena', { tank: 'L1+E2', moved: true }));
  expect(run.pushes()).toEqual([]);
  expect(run.commands).toEqual([
    { type: 'replace', address: '/arena', tank: 'L1+E1' },
    { type: 'replace', address: '/arena', tank: 'L1+E2' },
  ]);
  expect(run.state).toMatchObject({ browser: '/arena', browserTank: 'L1+E2' });
  // Another tank opened in the area (not `moved`) is still a new place.
  run.commit(view('arena', { tank: 'L2' }));
  expect(run.commands.at(-1)).toEqual({ type: 'push', address: '/arena', tank: 'L2' });
});

test('a moved view never rewrites the entry of another area', () => {
  const run = new Run('/arena', view('menu'), 'L1');
  run.start();
  run.commit(view('arena', { tank: 'L1' }));
  run.commands.length = 0;
  run.commit(view('library', { moved: true }));
  expect(run.commands.at(-1)).toEqual({ type: 'push', address: '/library', tank: undefined });
});

test('the menu never takes a tank from an address, and opens without one', () => {
  const run = new Run('/', view('menu'), 'L1');
  expect(run.start()).toEqual({ type: 'apply', action: 'open-menu' });
  run.commit(view('menu'));
  // The address named a tank the menu cannot show: the menu's own address replaces it.
  expect(run.commands.at(-1)).toEqual({ type: 'replace', address: '/' });
});

test('an editor opened in the app on a tank pushes its address with the tank', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commands.length = 0;
  run.commit(view('creator', { returnTo: 'menu', tank: 'L1' }));
  expect(run.commands).toEqual([{ type: 'push', address: '/editor', tank: 'L1' }]);
  expect(run.state).toMatchObject({ browser: '/editor', browserTank: 'L1', frameTank: 'L1' });
});

test('Back or Forward onto an editor or arena address hands the tank on, onto others it does not', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commit(view('library'));
  run.commands.length = 0;
  expect(run.pop('/arena', 'L2')).toEqual({ type: 'apply', action: 'open-arena', tank: 'L2' });
  run.commit(view('arena', { tank: 'L2' }));
  expect(run.pop('/editor', 'L1')).toEqual({ type: 'apply', action: 'open-editor', tank: 'L1' });
  run.commit(view('creator', { returnTo: 'arena', tank: 'L1' }));
  expect(run.pushes()).toEqual([]);
  // The editor opened on a tank is left for the address it came from through its exit request.
  expect(run.pop('/arena', 'L2')).toEqual({ type: 'ask-exit' });
});

test('Back from one tank of the arena to another keeps the arena on the tank it shows', () => {
  const run = new Run('/arena', view('menu'), 'L1');
  run.start();
  run.commit(view('arena', { tank: 'L1' }));
  run.commands.length = 0;
  // The same area, another tank: nothing opens, the entry gets the shown tank's address. (A push
  // would leave Back stopping on that entry.)
  run.pop('/arena', 'L2');
  expect(run.commands).toEqual([{ type: 'replace', address: '/arena', tank: 'L1' }]);
});

test('a refused traversal pushes the address of what is shown, its tank included', () => {
  const run = new Run('/arena', view('menu'), 'L1');
  run.start();
  run.commit(view('arena', { tank: 'L1' }));
  run.commit(view('game'));
  run.commands.length = 0;
  run.pop('/editor', 'L1'); // a run in progress refuses it
  expect(run.commands).toEqual([{ type: 'push', address: '/' }]);
});

test('lab: reloading on a tank, Back and Forward between tanks keep the invariant', () => {
  const l = new FrameLab('/editor', [{ address: '/' }], 'L1');
  l.library = new Set(['L1', 'L2']);
  l.play();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('creator');
  expect(l.tank).toBe('L1');
  // The editor's exit goes to the menu (the entry before the page's own), then the arena opens on
  // another tank, and Back and Forward return to each.
  l.pressExit();
  l.confirmExit();
  l.quiesce();
  l.openArena('L2');
  l.quiesce();
  l.check();
  expect(l.browser.current).toEqual({ address: '/arena', tank: 'L2' });
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('menu');
  l.forward();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('arena');
  expect(l.tank).toBe('L2');
});

test('lab: Back from an editor with no dialog leaves no entry of the editor behind', () => {
  const l = lab();
  l.exitsAtOnce = true;
  l.library = new Set(['L1']);
  l.openLibrary();
  l.quiesce();
  l.openEditor('L1');
  l.quiesce();
  expect(addresses(l)).toEqual(['/', '/library', '/editor']);
  const pushed = l.pushes.length;
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('library');
  // Nothing was pushed: the next Back is the menu (not the editor again), Forward goes on to the
  // editor's own entry, with its tank.
  expect(l.pushes).toHaveLength(pushed);
  expect(l.browser.entries).toEqual([
    { address: '/', tank: null },
    { address: '/library', tank: null },
    { address: '/editor', tank: 'L1' },
  ]);
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('menu');
  l.forward();
  l.forward();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('creator');
  expect(l.tank).toBe('L1');
});

test('lab: the exit button of an editor with no dialog is an ordinary area change', () => {
  const l = lab();
  l.exitsAtOnce = true;
  l.openEditor();
  l.quiesce();
  l.pressExit();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('menu');
  expect(addresses(l)).toEqual(['/', '/editor', '/']);
});

test('lab: a link to a tank that is gone opens a new tank and the address says so', () => {
  const l = new FrameLab('/arena', [], 'gone');
  l.library = new Set(['L1']);
  l.play();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('arena');
  expect(l.tank).toBeNull();
  expect(l.browser.current).toEqual({ address: '/arena', tank: null });
  // The link was rewritten, so the page has one entry and Back goes out of it, not into a loop.
  expect(l.browser.entries).toHaveLength(1);
});

test('lab: Back from a link to a tank that is gone leaves it and does not answer it again', () => {
  const l = new FrameLab('/arena', [{ address: '/' }], 'gone');
  l.play();
  l.quiesce();
  l.check();
  expect(l.browser.entries).toEqual([{ address: '/' }, { address: '/arena', tank: null }]);
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('menu');
  expect(l.browser.position).toBe(0);
  expect(l.browser.entries).toHaveLength(2);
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

const SETS_SCREEN = [
  'openLibrary',
  'openArena',
  'openEditor',
  'openArenaOnTank',
  'openEditorOnTank',
  'startRun',
  'toMenu',
  'confirmExit',
  'goHome',
];

function walk(seed: number, steps: number, exitsAtOnce = false) {
  const random = mulberry32(seed);
  const below = (n: number) => Math.floor(random() * n);
  const first = (['/', '/', '/library', '/editor', '/arena'] as const)[below(5)]!;
  // 0 to 3 older entries: another site's, or this site's at any address.
  // The editor and the arena may name a tank of the library, or one it does not have ('gone').
  const tankOf = () => [null, null, 'L1', 'L2', 'gone'][below(5)]!;
  const older: Entry[] = Array.from({ length: below(4) }, () => ({
    address: [null, '/', '/', '/library', '/editor', '/arena'][below(6)] as FrameAddress | null,
    tank: tankOf(),
  }));
  const l = new FrameLab(first, older, first === '/editor' || first === '/arena' ? tankOf() : null);
  l.library = new Set(['L1', 'L2']);
  l.exitsAtOnce = exitsAtOnce;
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
    openArena: () => l.openArena(),
    openEditor: () => l.openEditor(),
    openArenaOnTank: () => l.openArena(below(2) ? 'L1' : 'L2'),
    openEditorOnTank: () => l.openEditor(below(2) ? 'L1' : 'L2'),
    startRun: () => l.startRun(),
    toggleDialog: () => l.toggleDialog(),
    toMenu: () => l.show('menu', null),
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
      openArena: menuActs,
      openEditor: menuActs || l.screen === 'library' || l.screen === 'game',
      openArenaOnTank: menuActs,
      openEditorOnTank: menuActs || l.screen === 'library' || l.screen === 'game',
      startRun: menuActs,
      toggleDialog: l.screen === 'menu',
      toMenu: l.screen === 'library' || l.screen === 'game' || l.screen === 'arena',
      pressExit: l.screen === 'creator',
      confirmExit: l.editorDialog,
      cancelExit: l.editorDialog,
    };
    if (allowed[name] === false) continue;
    // A click comes after React has committed what the one before set.
    if (SETS_SCREEN.includes(name) && l.committing) continue;
    done.push(name);
    actions[name]!();
    // Time passes unevenly: a few things happen, the rest stays in flight.
    for (let t = below(4); t > 0; t--) {
      const kind = below(4);
      if (kind === 0) l.browser.execute();
      else if (kind === 1) l.commit();
      else if (kind === 2 && l.busy) l.settleMenu();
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
  const l = walk(20261203, 4000);
  const count = (type: string) => l.commands.filter((c) => c.type === type).length;
  // The walk is not idle: it pushes, asks the editor, applies areas.
  expect(count('push')).toBeGreaterThan(100);
  expect(count('ask-exit')).toBeGreaterThan(20);
  expect(count('apply')).toBeGreaterThan(20);
  expect(l.browser.popstates).toBeGreaterThan(100);
  // The arena is in the walk: Back and Forward open it too.
  expect(
    l.commands.filter((c) => c.type === 'apply' && c.action === 'open-arena').length,
  ).toBeGreaterThan(5);
});

test('random walks from 300 other seeds keep the invariant too', () => {
  for (let seed = 1; seed <= 300; seed++) walk(seed, 500);
});

// A workshop tank in the address (`?tank=<id>[&version=<n>]`, plan G8) is one more kind of tank key:
// the sequencer treats it like a library tank's, and the address it writes reads back as the same.
test('a workshop tank key is opened and kept in the address like a library id', () => {
  const key = workshopTankKey({ id: 'pops', version: 3 });
  const run = new Run('/editor', view('menu'), key);
  expect(run.start()).toEqual({ type: 'apply', action: 'open-editor', tank: key });
  run.commit(view('creator', { returnTo: 'menu', tank: key }));
  expect(run.pushes()).toEqual([]);
  expect(run.state).toMatchObject({ browserTank: key, frameTank: key });
  // Another tank opened in the same area is a new place, with its own address text.
  run.commit(view('creator', { returnTo: 'menu', tank: 'L1' }));
  const push = run.commands.at(-1);
  expect(push).toEqual({ type: 'push', address: '/editor', tank: 'L1' });
});

test('a link to a workshop tank the frame could not open is rewritten, not pushed on', () => {
  const key = workshopTankKey({ id: 'gone' });
  const run = new Run('/arena', view('menu'), key);
  expect(run.start()).toEqual({ type: 'apply', action: 'open-arena', tank: key });
  run.commit(view('arena', { tank: null }));
  expect(run.commands.at(-1)).toEqual({ type: 'replace', address: '/arena' });
  expect(run.pushes()).toEqual([]);
});

test('a workshop tank key reaches the address as the workshop spelling and reads back', () => {
  const key = workshopTankKey({ id: 'pops' });
  const run = new Run('/arena', view('menu'), 'L1');
  run.start();
  run.commit(view('arena', { tank: 'L1' }));
  run.commands.length = 0;
  run.commit(view('arena', { tank: key }));
  const push = run.commands.at(-1);
  if (push?.type !== 'push' || !push.tank) throw new Error('no push');
  const text = addressText(push.address, push.tank);
  expect(text).toBe('/arena?tank=pops');
  expect(parseAddressTank(text.slice(text.indexOf('?')))).toBe(key);
});

test('random walks with an editor that leaves at once (the new editor) keep the invariant', () => {
  for (let seed = 1; seed <= 300; seed++) walk(seed, 500, true);
  const l = walk(20261207, 4000, true);
  expect(l.commands.filter((c) => c.type === 'ask-exit').length).toBeGreaterThan(20);
  // The walk really leaves editors at once, not only asks.
  expect(l.lefts).toBeGreaterThan(20);
});

// ---- The workshop: one area, many places ---------------------------------------------------------
// The workshop is one area (`/workshop`). Where in it the frame stands (the list with its filters, a
// tank, a publisher) is the tail of the address, which the sequencer carries beside the address as it
// does the tank of the editor. Unlike the editor, a traversal inside the area changes the place.

const LIST = '?tier=3&type=both';
const TANK = '/tank/abc';

test('a page loaded on a workshop place opens it after Play and pushes nothing', () => {
  const l = new FrameLab('/workshop', [], TANK);
  l.play();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('workshop');
  expect(l.tank).toBe(TANK);
  expect(l.pushes).toEqual([]);
  expect(l.commands.find((c) => c.type === 'apply')).toEqual({
    type: 'apply',
    action: 'open-workshop',
    tank: TANK,
  });
});

test('opening the workshop and moving about in it pushes each place once', () => {
  const l = new FrameLab('/');
  l.play();
  l.quiesce();
  l.openWorkshop();
  l.quiesce();
  l.openWorkshop(LIST);
  l.quiesce();
  l.openWorkshop(TANK);
  l.quiesce();
  l.check();
  expect(l.pushes.map((c) => c.type === 'push' && [c.address, c.tank ?? null])).toEqual([
    ['/workshop', null],
    ['/workshop', LIST],
    ['/workshop', TANK],
  ]);
  expect(l.browser.entries.map((e) => [e.address, e.tank ?? null])).toEqual([
    ['/', null],
    ['/workshop', null],
    ['/workshop', LIST],
    ['/workshop', TANK],
  ]);
});

test('Back and Forward move between the places of the workshop, and out of it and in again', () => {
  const l = new FrameLab('/');
  l.play();
  l.quiesce();
  l.openWorkshop(LIST);
  l.quiesce();
  l.openWorkshop(TANK);
  l.quiesce();
  l.back();
  l.quiesce();
  l.check();
  expect([l.screen, l.tank]).toEqual(['workshop', LIST]);
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('menu');
  l.forward();
  l.quiesce();
  l.check();
  expect([l.screen, l.tank]).toEqual(['workshop', LIST]);
  l.forward();
  l.quiesce();
  l.check();
  expect([l.screen, l.tank]).toEqual(['workshop', TANK]);
  // Going back to the list with no filters: the tail is empty, never a stale one.
  l.openWorkshop(null);
  l.quiesce();
  l.back();
  l.quiesce();
  l.back();
  l.quiesce();
  l.check();
  expect([l.screen, l.tank]).toEqual(['workshop', LIST]);
});

test('a traversal onto the entry the workshop already shows changes nothing', () => {
  const l = new FrameLab('/');
  l.play();
  l.quiesce();
  l.openWorkshop(TANK);
  l.quiesce();
  const before = l.commands.length;
  l.browser.addHash();
  l.quiesce();
  l.check();
  expect(l.commands.slice(before).filter((c) => c.type === 'apply')).toEqual([]);
});

test('a run in progress refuses a traversal onto the workshop and puts its own address back', () => {
  const l = new FrameLab('/');
  l.play();
  l.quiesce();
  l.openWorkshop(TANK);
  l.quiesce();
  l.show('menu', null);
  l.quiesce();
  l.startRun();
  l.quiesce();
  l.back();
  l.quiesce();
  l.check();
  expect(l.screen).toBe('game');
  expect(l.state.frame).toBe('/');
});

/** The invariant over a random walk that moves about the workshop. The seeds are fixed. */
function workshopWalk(seed: number, steps: number) {
  const random = mulberry32(seed),
    below = (n: number) => Math.floor(random() * n);
  const tails = [null, LIST, TANK, '/tank/abc/version/2', '/user/p1?name=Ann', '?sort=updated'];
  const first = (['/', '/workshop', '/workshop', '/library'] as const)[below(4)]!;
  const older: Entry[] = Array.from({ length: below(4) }, () => ({
    address: [null, '/', '/workshop', '/library'][below(4)] as FrameAddress | null,
    tank: tails[below(tails.length)],
  }));
  const l = new FrameLab(first, older, first === '/workshop' ? tails[below(tails.length)]! : null);
  l.play();
  l.quiesce();
  l.check();
  const actions: Record<string, () => void> = {
    openWorkshop: () => l.openWorkshop(null),
    openPlace: () => l.openWorkshop(tails[below(tails.length)]!),
    openLibrary: () => l.openLibrary(),
    openArena: () => l.openArena(),
    startRun: () => l.startRun(),
    toMenu: () => l.show('menu', null),
    toggleDialog: () => l.toggleDialog(),
    goHome: () => l.goHome(),
    back: () => l.back(),
    forward: () => l.forward(),
    back2: () => (l.back(), l.back()),
    jump: () => l.browser.jump(l.browser.entries[below(l.browser.entries.length)]!),
    addHash: () => l.browser.addHash(),
  };
  const names = Object.keys(actions);
  const weight = (name: string) =>
    ({ back: 4, forward: 3, back2: 2, jump: 2, addHash: 1, openPlace: 5 })[name] ?? 2;
  const bag = names.flatMap((name) => Array<string>(weight(name)).fill(name));
  const done: string[] = [];
  for (let i = 0; i < steps; i++) {
    const name = bag[below(bag.length)]!;
    const menuActs = l.screen === 'menu' && !l.busy && !l.dialogOpen;
    const allowed: Record<string, boolean> = {
      openWorkshop: menuActs,
      openPlace: l.screen === 'workshop',
      openLibrary: menuActs,
      openArena: menuActs,
      startRun: menuActs,
      toggleDialog: l.screen === 'menu',
      toMenu: l.screen === 'workshop' || l.screen === 'library' || l.screen === 'game',
    };
    if (allowed[name] === false) continue;
    if (
      [
        'openWorkshop',
        'openPlace',
        'openLibrary',
        'openArena',
        'startRun',
        'toMenu',
        'goHome',
      ].includes(name) &&
      l.committing
    )
      continue;
    done.push(name);
    actions[name]!();
    for (let t = below(4); t > 0; t--) {
      const kind = below(4);
      if (kind === 0) l.browser.execute();
      else if (kind === 1) l.commit();
      else if (kind === 2 && l.busy) l.settleMenu();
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

test('a random walk about the workshop keeps the address and the frame in step (seed 20261208)', () => {
  const l = workshopWalk(20261208, 20000);
  const applies = l.commands.filter((c) => c.type === 'apply' && c.action === 'open-workshop');
  // The walk really moves between places by Back and Forward, not only by pushing.
  expect(applies.length).toBeGreaterThan(20);
  expect(l.pushes.length).toBeGreaterThan(100);
});

test('random walks about the workshop from 300 other seeds keep the invariant too', () => {
  for (let seed = 1; seed <= 300; seed++) workshopWalk(seed, 500);
});

test('a Save that moves the editor to the tank it wrote rewrites the entry, and a tank opened pushes', () => {
  const run = new Run('/');
  run.start();
  run.commit(view('menu'));
  run.commit(view('creator', { returnTo: 'menu', tank: 'L1' }));
  expect(run.commands.at(-1)).toEqual({ type: 'push', address: '/editor', tank: 'L1' });
  run.commands.length = 0;
  // The Save wrote L2 and the editor now shows it: the same editing place.
  run.commit(view('creator', { returnTo: 'menu', tank: 'L2', moved: true }));
  expect(run.commands).toEqual([{ type: 'replace', address: '/editor', tank: 'L2' }]);
  // A second Save rewrites again.
  run.commands.length = 0;
  run.commit(view('creator', { returnTo: 'menu', tank: 'L3', moved: true }));
  expect(run.commands).toEqual([{ type: 'replace', address: '/editor', tank: 'L3' }]);
  // Another tank opened in the editor (no move) is still a new place.
  run.commands.length = 0;
  run.commit(view('creator', { returnTo: 'menu', tank: 'L9' }));
  expect(run.commands).toEqual([{ type: 'push', address: '/editor', tank: 'L9' }]);
});
