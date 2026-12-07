/**
 * What a link to a tank said when the library did not have it (`?tank=local:<id>`), in the keys
 * notice's look. It stays until the player dismisses it.
 */
export function AddressNotice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  // The live region is always there, so that its text is announced when it appears.
  return (
    <div className="address-notice" aria-live="polite">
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
