/**
 * Share on a workshop page (decision 115): the page's link goes to the share sheet where a touch
 * device has one, and to the clipboard everywhere else. A link, never a code. It never throws.
 *
 * - `shared`: the share sheet took it.
 * - `copied`: the link is on the clipboard.
 * - `cancelled`: the player closed the share sheet; nothing to say.
 * - `failed`: neither worked (no permission, no clipboard): the page shows the link to copy by hand.
 */
export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

export async function shareLink(url: string, title: string): Promise<ShareResult> {
  try {
    const nav = globalThis.navigator;
    const touch =
      typeof nav?.share === 'function' && globalThis.matchMedia?.('(pointer: coarse)').matches;
    if (touch) {
      try {
        await nav.share({ title, url });
        return 'shared';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
        // The sheet is not there after all: the clipboard is tried.
      }
    }
    await nav.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
