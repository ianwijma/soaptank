/** A small notice over the bottom of the window; it takes no room from the stage. */
export function UpdateNotice({ shown, onReload }: { shown: boolean; onReload: () => void }) {
  // The live region is always there, so that its text is announced when it appears.
  return (
    <div className="update-notice" role="status">
      {shown ? (
        <>
          <span>UPDATE READY</span>
          <button className="game-button primary" onClick={onReload}>
            RELOAD
          </button>
        </>
      ) : null}
    </div>
  );
}
