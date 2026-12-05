import type { Vec } from '../core/types';
import type { World } from '../simulation/world';
import { NO_SHAKE } from './drawn-shake';
import { isArtwork } from '../simulation/registered-effects';
import type { EffectPaint } from './combat-effects-view';
import { fieldPoint, plainTransforms, type TransformSource } from './field-transform';
import type { LowerEffectMaskPaint } from './field-lower-effects-view';

/** Mask and117 have separate retained ancestry and scale. No display mutation. */
export function projectLowerEffectMasks(
  world: World,
  transforms: TransformSource = plainTransforms(world),
): LowerEffectMaskPaint[] {
  return world.attachedFields().flatMap(({ field }) => {
    const layer = world.effectEngine.layer(field, 'bottom');
    return layer && world.effectEngine.layerAttached(layer)
      ? [
          {
            field,
            read: world.fieldDisplays.read(field),
            transform: transforms.field(field, 'underMask'),
          },
        ]
      : [];
  });
}

/** Physical children determine pose/alpha; completion context and request arrays are not parents. */
export function projectEffects(
  world: World,
  collapseCorrection: Readonly<Vec> = NO_SHAKE,
  transforms: TransformSource = plainTransforms(world),
): EffectPaint[] {
  const effects: EffectPaint[] = [];
  for (const { field } of world.attachedFields())
    for (const kind of ['bottom', 'top'] as const) {
      const layer = world.effectEngine.layer(field, kind);
      if (!layer || !world.effectEngine.layerAttached(layer)) continue;
      const transform =
        kind === 'bottom' ? transforms.bottom(field) : transforms.layer(field, 'top');
      for (const clip of world.effectEngine.owned(layer)) {
        if (!isArtwork(clip)) continue;
        effects.push({
          ...fieldPoint(clip, transform),
          clip,
          field,
          layer: kind,
          scale: (clip.scale ?? 1) * transform.scale,
          parentAlpha: transform.alpha,
        });
      }
    }
  if (world.effectEngine.layerAttached(world.effectEngine.screen))
    for (const clip of world.effectEngine.owned(world.effectEngine.screen))
      if (isArtwork(clip))
        effects.push({
          ...clip,
          clip,
          layer: 'screen',
          // Only the collapse ring has a shake offset baked into its position.
          ...(clip === world.collapse?.effect
            ? { x: clip.x + collapseCorrection.x, y: clip.y + collapseCorrection.y }
            : {}),
        });
  return effects;
}
