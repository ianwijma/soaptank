/**
 * Sets the look of every fixture from the page's `?look=`: each fixture builds its renderer settings
 * from DEFAULT_SETTINGS, so the one value here reaches them all. It must be the first import of the
 * fixtures page, so that it runs before any fixture module. Fixture bundle only; the game never
 * imports it.
 */
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Look } from '../../src/game/core/types';
import { parseFixtureQuery } from './look';

(DEFAULT_SETTINGS as { look: Look }).look = parseFixtureQuery(location.search).look;
