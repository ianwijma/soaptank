/**
 * What a link to a tank said when it could not open it (`?tank=local:<id>`, or a workshop tank
 * that is gone), in the keys notice's look. It stays until the player dismisses it. A tank that is
 * removed or not on this device also offers the workshop (plan, "Removed or missing tanks").
 */
export function AddressNotice({
  text,
  onDismiss,
  onWorkshop,
}: {
  text: string;
  onDismiss: () => void;
  /** Goes to the workshop; absent when the notice has nothing to do with a missing tank. */
  onWorkshop?: () => void;
}) {
  // The live region is always there, so that its text is announced when it appears.
  return (
    <div className="address-notice" aria-live="polite" data-workshop={onWorkshop ? '' : undefined}>
      {text ? (
        <>
          <span>{text}</span>
          {onWorkshop ? (
            <button className="game-button" onClick={onWorkshop}>
              WORKSHOP
            </button>
          ) : null}
          <button className="game-button primary" onClick={onDismiss}>
            DISMISS
          </button>
        </>
      ) : null}
    </div>
  );
}
