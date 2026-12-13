// Style 17: Deep Glow: Tinted body. Shells get a deeper, more saturated translucent body in the team / tier colour
// that reads on both the light centre and the dark edge; the iridescence stays on the rim.
import { makeFilm } from './_film-kit.js';
import { DEEP } from './_deep-glow.js';

export default makeFilm({
  ...DEEP,
  id: '17-deep-glow-c',
  name: 'Deep Glow: Tinted body',
  blurb: 'Deeper translucent body tint in the team and tier colour; iridescence stays on the rim.',
  solid: { a: [0.3, 0.5, 0.74], pearl: 0.12, deepen: '#0c2a78', deepK: 0.38 },
  tintK: 0.5, shellDark: 0.9,
});
