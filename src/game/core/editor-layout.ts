// The development switch of the new editor (plan, workstream E): until it replaces the old one,
// the page's address asks for it as `/editor?layout=new`. Nothing in the game links to it. Pure
// data, no browser.

import { parseAddress } from './app-frame';

/** Whether an address (`location.pathname` and `location.search`) asks for the new editor. */
export function newEditorRequested(pathname: string, search: string): boolean {
  return (
    parseAddress(pathname) === '/editor' && new URLSearchParams(search).get('layout') === 'new'
  );
}
