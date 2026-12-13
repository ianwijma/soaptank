// Style 15: Deep Glow: As is. Exactly the 11 Film: Deep bubbles and effects, unchanged, on a background with a soft
// lighter teal glow in the centre falling off to deep ink at the edges. Shows whether the bubbles need any help.
import { makeFilm } from './_film-kit.js';
import { DEEP } from './_deep-glow.js';

export default makeFilm({
  ...DEEP,
  id: '15-deep-glow-a',
  name: 'Deep Glow: As is',
  blurb: 'The Film: Deep bubbles untouched, on a soft teal glow that falls off to deep ink.',
});
