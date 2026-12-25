/**
 * Sets the look of every fixture from the page's `?look=`: each fixture builds its renderer settings
 * from DEFAULT_SETTINGS, so the one value here reaches them all. It must be the first import of the
 * fixtures page, so that it runs before any fixture module. Fixture bundle only; the game never
 * imports it. `?light=` pins the world light of every consumer the same way, and `?renderTime=` the
 * render clock.
 */
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Look } from '../../src/game/core/types';
import { pinRenderTime } from '../../src/game/render/render-clock';
import { pinWorldLight } from '../../src/game/render/world-light-source';
import { parseFixtureQuery } from './look';

const query = parseFixtureQuery(location.search);
const look: Look = query.look;
(DEFAULT_SETTINGS as { look: Look }).look = look;
// The DOM styles (`html[data-look='new']`) follow the same value.
document.documentElement.dataset.look = look;
if (query.reducedMotion !== undefined)
  (DEFAULT_SETTINGS as { reducedMotion: boolean | null }).reducedMotion = query.reducedMotion;
if (query.light !== undefined) pinWorldLight(query.light);
if (query.renderTime !== undefined) pinRenderTime(query.renderTime);
