/**
 * Sets the look of every fixture from the page's `?look=`: each fixture builds its renderer settings
 * from DEFAULT_SETTINGS, so the one value here reaches them all. It must be the first import of the
 * fixtures page, so that it runs before any fixture module. Fixture bundle only; the game never
 * imports it.
 */
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Look } from '../../src/game/core/types';
import { parseFixtureQuery } from './look';

const look: Look = parseFixtureQuery(location.search).look;
(DEFAULT_SETTINGS as { look: Look }).look = look;
// The DOM styles (`html[data-look='new']`) follow the same value.
document.documentElement.dataset.look = look;
