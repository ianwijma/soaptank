// The development switch of the new editor (plan, workstream E): until it replaces the old one,
// the page's address asks for it with `?layout=new` (`/editor?layout=new`, or `/?layout=new` for an
// edit in a run, which has no editor address when the page loads). Nothing in the game links to
// it. Pure data, no browser.

import { NEW_EDITOR_SWITCH, parseAddress } from './app-frame';

const [SWITCH_NAME, SWITCH_VALUE] = NEW_EDITOR_SWITCH.split('=');

/**
 * Whether an address (`location.pathname` and `location.search`) asks for the new editor, on any
 * address of the frame. The frame keeps the switch in the editor's address while the new editor is
 * shown (`addressText`).
 */
export function newEditorRequested(pathname: string, search: string): boolean {
  return (
    parseAddress(pathname) !== null && new URLSearchParams(search).get(SWITCH_NAME) === SWITCH_VALUE
  );
}
