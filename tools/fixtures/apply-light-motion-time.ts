/**
 * Applies the page's `?light=`, `?reducedMotion=` and `?renderTime=` to every fixture: the world
 * light and the render clock are pinned for every consumer, and reduced motion is set in
 * DEFAULT_SETTINGS, from which each fixture builds its renderer settings. It must be the first
 * import of the fixtures page, so that it runs before any fixture module. Fixture bundle only; the
 * game never imports it.
 */
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { pinRenderTime } from '../../src/game/render/render-clock';
import { pinWorldLight } from '../../src/game/render/world-light-source';
import { parseFixtureQuery } from './query';

const query = parseFixtureQuery(location.search);
if (query.reducedMotion !== undefined)
  (DEFAULT_SETTINGS as { reducedMotion: boolean | null }).reducedMotion = query.reducedMotion;
if (query.light !== undefined) pinWorldLight(query.light);
if (query.renderTime !== undefined) pinRenderTime(query.renderTime);
