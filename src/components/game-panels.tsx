'use client';
import { Dialog } from './ui';
import { HUD } from '@/game/core/hud';
import { hotkeyLabel } from '@/game/core/hotkeys';
import { DEFAULT_HUD_LAYOUT, type HudLayout } from '@/game/core/hud-layout';

export function SecondaryHelpPanel({
  onClose,
  layout = DEFAULT_HUD_LAYOUT,
  binding = 'Space',
}: {
  onClose: () => void;
  layout?: HudLayout;
  /** What secondary fire is bound to. */
  binding?: string;
}) {
  // Margins move the pieces from their places in the 550x450 layout to the view's centre.
  const { x, y } = layout.offsets.secondaryHelp,
    centred = { marginLeft: x, marginTop: y };
  const copy = (
    <>
      You have a secondary weapon
      <br />
      on your current tank!
      <br />
      <br />
      (Secondary weapons are used
      <br />
      by pressing{' '}
      {binding === 'Space'
        ? 'the spacebar'
        : hotkeyLabel(binding) || 'a key you set in HotKey Options'}
      )
    </>
  );
  return (
    <Dialog title="Secondary weapon help" className="stage-dialog secondary-help-screen">
      <p className="sr-only">{copy}</p>
      <div className="secondary-help-copy" aria-hidden="true" style={centred}>
        {copy}
      </div>
      {HUD.secondaryHelp.map((piece) =>
        piece.name === 'close_mc' ? (
          <button
            key={piece.symbol}
            className="secondary-help-close"
            aria-label="Close secondary weapon help"
            onClick={onClose}
            style={{
              ...centred,
              left: piece.x + piece.bounds.x,
              top: piece.y + piece.bounds.y,
              width: piece.bounds.width,
              height: piece.bounds.height,
            }}
          >
            Close
          </button>
        ) : (
          <span key={piece.symbol} aria-hidden="true" />
        ),
      )}
    </Dialog>
  );
}

export { UpgradePanel } from './upgrade-panel';
export { upgradeWeaponSummary as weaponSummary } from '@/game/core/upgrade-screen';
