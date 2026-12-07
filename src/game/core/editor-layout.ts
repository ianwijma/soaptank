// The development switch of the new editor (plan, workstream E): until it replaces the old one,
// the page's address asks for it as `/editor?layout=new`. Nothing in the game links to it. Pure
// data, no browser.

import { NEW_EDITOR_SWITCH, parseAddress } from './app-frame';

const [SWITCH_NAME, SWITCH_VALUE] = NEW_EDITOR_SWITCH.split('=');

/**
 * Whether an address (`location.pathname` and `location.search`) asks for the new editor. The
 * frame keeps the switch in the editor's address while the new editor is shown (`addressText`).
 */
export function newEditorRequested(pathname: string, search: string): boolean {
  return (
    parseAddress(pathname) === '/editor' &&
    new URLSearchParams(search).get(SWITCH_NAME) === SWITCH_VALUE
  );
}
