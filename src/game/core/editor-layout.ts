// The development switch of the new editor (plan, workstream E): until it replaces the old one,
// the page's address asks for it as `/editor?layout=new`. Nothing in the game links to it. Pure
// data, no browser.

/** Whether an address's query (`location.search`) asks for the new editor. */
export function newEditorRequested(search: string): boolean {
  return new URLSearchParams(search).get('layout') === 'new';
}
