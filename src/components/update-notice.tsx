import { Pill } from './kit/kit';

/** A small notice over the bottom of the window; it takes no room from the stage. */
export function UpdateNotice({ shown, onReload }: { shown: boolean; onReload: () => void }) {
  // The live region is always there, so that its text is announced when it appears. Like the save
  // notice it has no role: the creator's own status line is the page's one `status`.
  return (
    <div className="update-notice" aria-live="polite">
      {shown ? (
        <>
          <span>UPDATE READY</span>
          <Pill tone="sun" onClick={onReload}>
            RELOAD
          </Pill>
        </>
      ) : null}
    </div>
  );
}
