import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MainBackground } from '../../src/components/main-background';
import { worldLight } from '../../src/game/core/world-light';
import { fieldLight, pinWorldLight } from '../../src/game/render/world-light-source';
import { StageRuntime } from '../../src/game/services/stage-runtime';
import { parseFixtureField, parseFixtureQuery } from './look';

/**
 * The main background alone, at a world light: `light=0..1` (default 1), or `field=col,row` for the
 * light of that field (`field=60,0` is light 0). `light=` wins when both are given. The look is the
 * page's `look=`.
 */
export function showWorldLight(host: HTMLElement) {
  const stage = new StageRuntime(),
    field = parseFixtureField(location.search),
    given = parseFixtureQuery(location.search).light,
    light = given ?? (field ? worldLight(field.col, field.row) : 1);
  // `light=` is pinned by the fixtures page; a light from `field=` is pinned here, so every
  // consumer of `fieldLight` agrees with the picture.
  if (given === undefined) pinWorldLight(light);
  stage.backgroundLight = () => fieldLight(null);
  host.dataset.worldLight = String(light);
  const root = createRoot(host);
  flushSync(() => root.render(<MainBackground stage={stage} />));
  return () => root.unmount();
}
