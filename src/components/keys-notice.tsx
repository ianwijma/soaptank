/**
 * The pointer to actions that have no key, in the update notice's look. It stays on the main menu
 * until the player dismisses it or every action has a key.
 */
export function KeysNotice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  // The live region is always there, so that its text is announced when it appears.
  return (
    <div className="keys-notice" aria-live="polite">
      {text ? (
        <>
          <span>{text}</span>
          <button className="game-button primary" onClick={onDismiss}>
            DISMISS
          </button>
        </>
      ) : null}
    </div>
  );
}
