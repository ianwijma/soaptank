'use client';
import { useLayoutEffect, useRef } from 'react';
import type { UpgradeMenu } from '@/game/services/upgrade-menu';
import { DimLayer, dimOpacity, SCREEN_DIM } from './dim-layer';

/**
 * The dim behind the upgrade menu, over the live game view. It outlives the menu's child screens
 * (creator, viewer) and follows the menu's own counter: in over 0 to 39, out as it closes.
 */
export function UpgradeBackdrop({ menu }: { menu: UpgradeMenu }) {
  const dim = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () =>
      menu.observe(() => {
        const { motion } = menu,
          target = dim.current;
        if (!target) return;
        target.style.opacity = String(dimOpacity(SCREEN_DIM, motion.progressFraction));
        target.dataset.dimProgress = String(motion.counter);
        target.dataset.upgradeClosing = String(motion.closing);
        target.dataset.upgradeChild = motion.child ?? '';
      }),
    [menu],
  );
  return (
    <DimLayer
      ref={dim}
      className="upgrade-dim"
      dim={SCREEN_DIM}
      progress={menu.motion.progressFraction}
    />
  );
}
