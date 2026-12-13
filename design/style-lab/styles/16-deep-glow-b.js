// Style 16: Deep Glow: Dark rim. Same bubbles as 11/15, plus a fine darker rim on every shell, a soft contact shadow
// behind each bubble and a dark halo behind each tank, so shells separate from the light centre but stay airy.
import { makeFilm } from './_film-kit.js';
import { DEEP } from './_deep-glow.js';

export default makeFilm({
  ...DEEP,
  id: '16-deep-glow-b',
  name: 'Deep Glow: Dark rim',
  blurb: 'Fine dark rim, soft shadow per bubble, dark halo behind each tank.',
  darkRim: { ink: '3,16,34', rim: 0.85, shadow: 0.4, halo: 0.42 },
});
