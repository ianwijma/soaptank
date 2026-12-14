# Open questions

## Open

## To be confirmed

1. Which colour do all enemies share (#151)? Needed before art plan step 5.
   - Proposed: the warm tier-6 orange, `#f0906c` in the dark and `#d85a28` in the light.
   - Why: it contrasts with the cyan player and matches the warm classic enemy tint.
2. Bubble colour in the Dewdrop atlas: runtime `tint` (plan section 3) or bake the colour in? Needed before art plan step 5.
   - Proposed: bake the colour in (2 colours: player, enemy; about 2x atlas memory).
   - Why: tint only multiplies, so the lens tone and the lightened dark-water rim come out darker and bluer; the `dewdrop-atlas` fixture shows "baked" next to "tint".
3. Light 0 rim: the mock at light exactly 0 draws the crisp edge and highlights additively (a blend leak in `looks()`), so its rim is brighter than the atlas. Copy that at light 0?
   - Proposed: yes, at bucket 0 only, because board 25 (approved, #143) shows that brighter rim.
   - Alternative: treat it as a mock bug and keep the atlas look.
