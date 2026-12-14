import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MainBackground } from '../../src/components/main-background';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { worldLight } from '../../src/game/core/world-light';
import { backgroundLightOverride } from '../../src/game/render/background-light';
import { StageRuntime } from '../../src/game/services/stage-runtime';
import { parseFixtureField } from './look';

/**
 * The main background alone, at a world light: `light=0..1` (default 1), or `field=col,row` for the
 * light of that field (`field=60,0` is light 0). `light=` wins when both are given. The look is the
 * page's `look=`.
 */
export function showWorldLight(host: HTMLElement) {
  const stage = new StageRuntime(),
    field = parseFixtureField(location.search),
    light = backgroundLightOverride.value ?? (field ? worldLight(field.col, field.row) : 1);
  stage.look = () => DEFAULT_SETTINGS.look;
  stage.backgroundLight = () => light;
  host.dataset.worldLight = String(light);
  const root = createRoot(host);
  flushSync(() => root.render(<MainBackground stage={stage} />));
  return () => root.unmount();
}
