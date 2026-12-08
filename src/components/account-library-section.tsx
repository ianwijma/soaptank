'use client';
import type { LibrarySyncView } from './use-library-sync';

/**
 * The account in the library screen, under the tanks of this device (decision 168). The two
 * libraries are kept in step by themselves while a player is logged in, so the tanks of the account
 * are the tanks above: there is no second list to copy from or to. What is left is to say how the
 * sync is doing, and to let the player ask for a pass when it says it could not reach the account.
 */

/** The line under the heading: what the last pass did, in words. */
export function syncWords(view: LibrarySyncView): string {
  switch (view.status) {
    case 'idle':
    case 'syncing':
      return 'Syncing with your account…';
    case 'offline':
      return 'The account cannot be reached right now. Your tanks are safe here, and changes are sent when it is back.';
    case 'logged-out':
      return 'You are not logged in any more. Your tanks stay on this device.';
    case 'skipped':
      return 'Syncing with your account…';
    case 'done': {
      const { pushed = 0, pulled = 0, deleted = 0, both = 0 } = view.last ?? {};
      const parts = [
        pushed ? `${pushed} sent` : '',
        pulled ? `${pulled} received` : '',
        deleted ? `${deleted} removed` : '',
        both ? `${both} kept as two copies (changed on two devices)` : '',
      ].filter(Boolean);
      return parts.length
        ? `Your tanks are kept in step with your account: ${parts.join(', ')}.`
        : 'Your tanks are kept in step with your account.';
    }
  }
}

export function LibrarySyncSection({
  view,
  onSyncNow,
}: {
  view: LibrarySyncView;
  onSyncNow: () => void;
}) {
  const trouble = view.status === 'offline' || view.status === 'logged-out';
  return (
    <>
      <h3 className="saved-heading">ACCOUNT</h3>
      <p
        className="library-notice account-library-note"
        role="status"
        data-testid="library-sync"
        data-sync={view.status}
      >
        {syncWords(view)}{' '}
        {trouble && view.status === 'offline' ? (
          <button type="button" className="library-pill" onClick={onSyncNow}>
            Try again
          </button>
        ) : null}
      </p>
      {view.notes.map((note) => (
        <p key={note} className="library-notice account-library-note" role="status">
          {note}
        </p>
      ))}
    </>
  );
}
