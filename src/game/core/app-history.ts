// The one owner of the app frame's history (docs/architecture.md, "App frame and addresses").
// Every history write and every traversal goes through `advance`: a pure step from the current
// state and one event to the next state and at most one command. The shell only feeds events and
// runs commands; it keeps no history flags of its own. No browser here.
//
// At any moment exactly one of these is in progress (`phase`):
//   idle      nothing; an in-app area change is turned into a pushed address
//   handling  a Back/Forward is being answered (the editor's exit request, the picker's back)
//   settling  waiting for the screen to settle: an area change that a traversal caused has not
//             been committed yet, or the moving menu keeps the next traversal waiting
//   undoing   a `history.go` of our own is in flight; its popstate is matched by entry index
//
// Entries carry an index that mirrors their physical position in the browser's stack. A push
// writes `at + 1` (`at`: the entry the browser stands on), so the stack's indexes stay consecutive
// and a forward entry that a push replaces keeps its slot's number. An entry the frame never wrote
// (the page's first entry, one the user made by adding `#a`) is stamped when a popstate reaches
// it: the position after the one the browser came from when that is certain, otherwise a negative
// number meaning "position unknown". No travel distance is ever computed from a negative number.
//
// Only the browser's latest position matters. A traversal that arrives while the sequencer is
// busy replaces the one waiting (the browser already stands on it; the earlier ones are history),
// and it is judged from the area the frame shows when the sequencer is free again.
//
// An undo is a `history.go(shown - at)`, issued only when both are real positions, and it always
// ends: by its own landing, by another popstate (handled at once, once), or by `undo-lost` (the
// shell's timer: the expected popstate did not come, or the browser has been quiet since another
// one overtook the redo), which handles what was recorded or falls back to pushing the address.

import {
  addressOf,
  popAction,
  undoDelta,
  type FrameAddress,
  type FrameScreen,
  type PopAction,
} from './app-frame';

/** What the shell shows right now, as far as traversals care. */
export interface FrameView {
  screen: FrameScreen;
  /** The screen the editor was opened from (null when no editor is open). */
  returnTo: FrameScreen | null;
  /** A settings or run-sources dialog is open on the menu. */
  dialogOpen: boolean;
  /** The menu's own motion is still running. */
  busy: boolean;
}

/** A Back or Forward that reached an entry. `index` is never null here: unknown ones are stamped. */
export interface Traversal {
  address: FrameAddress | null;
  index: number;
}

type AppliedAction = 'open-menu' | 'open-library' | 'open-editor';
type AskedAction = 'request-exit' | 'close-picker';

export interface FrameHistory {
  phase: 'idle' | 'handling' | 'settling' | 'undoing';
  /** False until the start screen is done: before Play nothing is queued or applied. */
  started: boolean;
  /** Index of the entry whose address the frame shows (negative: position unknown). */
  shown: number;
  /** Index of the entry the browser stands on, as of the latest popstate or push. */
  at: number;
  /** The index the page's first entry has (the one the page loaded on). */
  root: number;
  /** The page's first entry carries its index in `history.state` (a push from it stamps it). */
  rooted: boolean;
  /** The lowest stamp handed out for an unknown position (stamps count down from -1). */
  low: number;
  /** The address the browser is on, as of the latest popstate or push. */
  browser: FrameAddress | null;
  /** The address of the area the frame shows. */
  frame: FrameAddress;
  /** The latest traversal that arrived while another step was in progress. */
  pending: Traversal | null;
  /** The traversal being answered (phase `handling`). */
  current: (Traversal & { action: AskedAction }) | null;
  /** `settling` only: a screen change was applied and its commit is awaited. */
  applied: boolean;
  /** `undoing` only: the entry our own `history.go` lands on. */
  expect: number | null;
  /**
   * `undoing` only: 1 when this undo was issued because another popstate overtook the one before,
   * so that one may still be on its way (a `go` runs after the traversals queued before it).
   */
  chain: number;
  /** The editor's dialog is open on behalf of the Back that reached this entry. */
  exit: Traversal | null;
}

export type FrameEvent =
  /** The header link before Play: only the address moves. */
  | { type: 'navigate'; address: FrameAddress }
  /** Play was pressed: show the area the address names now. */
  | { type: 'start' }
  /** React committed a screen: the frame now shows `view.screen`. */
  | { type: 'screen' }
  /** The browser moved to another entry (`index` null: an entry the frame never wrote). */
  | { type: 'pop'; address: FrameAddress | null; index: number | null }
  /** Time passed (a push, a stage step): see whether a waiting traversal can go on. */
  | { type: 'settled' }
  /** The shell answered `ask-exit` (did the editor take the request?) or `close-picker`. */
  | { type: 'answered'; accepted: boolean }
  /** The editor's dialog was cancelled. */
  | { type: 'declined' }
  /** The popstate of our own `history.go` did not arrive in time. */
  | { type: 'undo-lost' };

export type FrameCommand =
  | { type: 'push'; address: FrameAddress; index: number }
  | { type: 'go'; delta: number }
  | { type: 'apply'; action: AppliedAction }
  | { type: 'ask-exit' }
  | { type: 'close-picker' };

export interface FrameStep {
  state: FrameHistory;
  command: FrameCommand | null;
  /** Stamp the entry the popstate is about with this index (state only, the address stays). */
  stamp: number | null;
}

/**
 * The state of a page that has just loaded on `address` at entry `index`. `stamped`: the entry
 * already carries that index (a reload keeps it); a fresh load's first entry gets it with the
 * first push from it.
 */
export function createHistory(
  address: FrameAddress | null,
  index: number,
  stamped = false,
): FrameHistory {
  return {
    phase: 'idle',
    started: false,
    shown: index,
    at: index,
    root: index,
    rooted: stamped,
    low: 0,
    browser: address,
    frame: '/',
    pending: null,
    current: null,
    applied: false,
    expect: null,
    chain: 0,
    exit: null,
  };
}

/** A menu that is still moving keeps its buttons from acting; a traversal waits for it too. */
function ready(view: FrameView): boolean {
  return !(view.screen === 'menu' && !view.dialogOpen && view.busy);
}

/** What Back/Forward does to this view: a dialog on the menu keeps the menu's buttons from acting. */
export function resolveTraversal(view: FrameView, address: FrameAddress | null): PopAction {
  const action = popAction(view.screen, view.returnTo, address);
  return action !== 'none' && view.screen === 'menu' && view.dialogOpen ? 'refuse' : action;
}

function step(state: FrameHistory, command: FrameCommand | null = null): FrameStep {
  return { state, command, stamp: null };
}

/** The state once a command is done and nothing else is in flight. */
function calm(state: FrameHistory): FrameHistory {
  return {
    ...state,
    phase: state.pending ? 'settling' : 'idle',
    applied: false,
    expect: null,
    chain: 0,
    current: null,
  };
}

/** A new entry for `address`: the only place a push is decided. */
function push(state: FrameHistory, address: FrameAddress): FrameStep {
  // The entry lands right after the one the browser stands on (a push cuts the entries ahead).
  // On an entry of unknown position the new one is unknown too.
  let { low } = state;
  let index = state.at + 1;
  if (state.at < 0) {
    low -= 1;
    index = low;
  }
  return step(
    calm({
      ...state,
      low,
      shown: index,
      at: index,
      rooted: state.rooted || state.at === state.root,
      browser: address,
    }),
    { type: 'push', address, index },
  );
}

/** Idle with nothing pending: an in-app area change the address does not show yet is pushed. */
function settleIdle(state: FrameHistory): FrameStep {
  const idle = { ...state, phase: 'idle' as const, applied: false, chain: 0 };
  if (idle.frame === idle.browser) return step(idle);
  // The editor was left after the browser's Back asked first: finish that Back, add nothing.
  if (idle.exit && idle.exit.address === idle.frame && idle.exit.index >= 0 && idle.at >= 0) {
    const { exit } = idle;
    return step(
      { ...idle, phase: 'undoing', expect: exit.index, shown: exit.index, exit: null },
      { type: 'go', delta: exit.index - idle.at },
    );
  }
  return push({ ...idle, exit: null }, idle.frame);
}

/** Put the browser back on the entry the frame shows, or push when a position is unknown. */
function undo(state: FrameHistory, view: FrameView): FrameStep {
  if (state.shown < 0 || state.at < 0) {
    // A position is unknown (an entry the frame never wrote, nowhere to measure from): the
    // current area's address goes on top instead, so the address reads what the frame shows.
    return push({ ...state, exit: null }, state.frame);
  }
  const delta = undoDelta(state.shown, state.at);
  if (delta === 0) return drain(state, view);
  return step(
    { ...state, phase: 'undoing', expect: state.shown, current: null },
    { type: 'go', delta },
  );
}

/** Handle the waiting traversal, judged from the area the frame shows now. */
function drain(state: FrameHistory, view: FrameView): FrameStep {
  const next = state.pending;
  if (!next) return settleIdle(state);
  if (!ready(view)) return step({ ...state, phase: 'settling', applied: false, chain: 0 });
  const s = { ...state, pending: null };
  const action = resolveTraversal(view, next.address);
  if (action === 'none') return settleIdle({ ...s, shown: next.index });
  if (action === 'open-menu' || action === 'open-library' || action === 'open-editor')
    return step(
      { ...s, shown: next.index, phase: 'settling', applied: true, chain: 0 },
      { type: 'apply', action },
    );
  if (action === 'request-exit' || action === 'close-picker')
    return step(
      { ...s, phase: 'handling', current: { ...next, action } },
      { type: action === 'request-exit' ? 'ask-exit' : 'close-picker' },
    );
  return undo(s, view); // refuse
}

function pop(
  state: FrameHistory,
  event: { address: FrameAddress | null; index: number | null },
  view: FrameView,
): FrameStep {
  let { index } = event;
  let stamp: number | null = null;
  let { low } = state;
  if (index === null) {
    // An entry the frame never wrote. When the browser stood on a known entry and the page's first
    // entry is stamped (so this cannot be it), it is a new entry made right after that one (the
    // user added `#a`). A position the browser may be moving to is no base: it stays unknown.
    const derived =
      state.phase !== 'undoing' && state.at >= 0 && (state.rooted || state.at === state.root);
    if (derived) index = state.at + 1;
    else {
      low -= 1;
      index = low;
    }
    stamp = index;
  }
  const traversal = { address: event.address, index };
  const base = {
    ...state,
    low,
    at: index,
    rooted: state.rooted || index === state.root,
    browser: event.address,
  };
  let result: FrameStep;
  if (!state.started) {
    // Before Play there is no queue: the address moves and nothing else.
    result = step({ ...base, shown: index });
  } else if (state.phase === 'undoing') {
    // Only the landing of our own undo (the entry we expect) is not a request. Any other popstate
    // overtakes it: the undo is over and this traversal is handled like any other.
    const landed = index === state.expect;
    if (!landed && state.chain > 0) {
      // That was already the second undo in a row, so two of our own `go`s may be on their way
      // (each moves the browser from wherever it is when it runs). Another one now would only add
      // to the confusion: record where the browser stands and wait until it is quiet (`undo-lost`).
      result = step({ ...base, pending: traversal });
    } else {
      result = drain(
        {
          ...base,
          phase: 'idle',
          expect: null,
          chain: 0,
          pending: landed ? state.pending : traversal,
        },
        view,
      );
      // The undo that follows (also through the editor's question) is a redo.
      if (!landed && (result.command?.type === 'go' || result.state.phase === 'handling'))
        result = { ...result, state: { ...result.state, chain: 1 } };
    }
  } else {
    // The latest position wins: a traversal still waiting is history now.
    const queued = { ...base, pending: traversal };
    const waiting = state.phase === 'settling' && !state.applied;
    result = state.phase === 'idle' || waiting ? drain(queued, view) : step(queued);
  }
  return { ...result, stamp };
}

function answered(state: FrameHistory, accepted: boolean, view: FrameView): FrameStep {
  const asked = state.current;
  if (state.phase !== 'handling' || !asked) return step(state);
  const done = { ...state, current: null };
  // A later traversal overtook the one that was answered: the browser stands there now, and
  // that one is handled from the area the frame shows.
  if (done.pending) return drain({ ...done, phase: 'idle' }, view);
  const known = done.shown >= 0 && asked.index >= 0;
  const exit =
    accepted && asked.action === 'request-exit' && known
      ? { address: asked.address, index: asked.index }
      : done.exit;
  return undo({ ...done, exit }, view);
}

/**
 * The expected popstate did not come, or the browser has been quiet since: stop waiting. A traversal
 * that was recorded meanwhile is handled from where the browser stands; otherwise the area's
 * address is pushed when it differs.
 */
function lost(state: FrameHistory, view: FrameView): FrameStep {
  if (state.phase !== 'undoing') return step(state);
  const idle = { ...state, phase: 'idle' as const, expect: null, chain: 0, applied: false };
  if (idle.pending) return drain(idle, view);
  return idle.frame === idle.browser
    ? step({ ...idle, exit: null })
    : push({ ...idle, exit: null }, idle.frame);
}

/** The next state and at most one command for `event`. `view` is what the shell shows right now. */
export function advance(state: FrameHistory, event: FrameEvent, view: FrameView): FrameStep {
  switch (event.type) {
    case 'navigate':
      return state.started || state.browser === event.address
        ? step(state)
        : push(state, event.address);
    case 'start': {
      if (state.started) return step(state);
      const action: AppliedAction =
        state.browser === '/editor'
          ? 'open-editor'
          : state.browser === '/library'
            ? 'open-library'
            : 'open-menu';
      return step(
        { ...state, started: true, phase: 'settling', applied: true },
        { type: 'apply', action },
      );
    }
    case 'screen': {
      if (!state.started) return step(state);
      const shown = { ...state, frame: addressOf(view.screen) };
      // The commit of a traversal's area change: the browser already moved, nothing is pushed.
      if (shown.phase === 'settling' && shown.applied)
        return drain({ ...shown, phase: 'idle', applied: false }, view);
      if (shown.phase === 'idle') return settleIdle(shown);
      return step(shown); // another step is in flight; it settles the address when it ends
    }
    case 'pop':
      return pop(state, event, view);
    case 'settled':
      return state.phase === 'settling' && !state.applied ? drain(state, view) : step(state);
    case 'answered':
      return answered(state, event.accepted, view);
    case 'declined':
      return step({ ...state, exit: null });
    case 'undo-lost':
      return lost(state, view);
  }
}
