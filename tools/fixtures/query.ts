/** `?field=col,row`: a field of the map, for the `world-light` fixture. Anything else is null. */
export function parseFixtureField(search: string): { col: number; row: number } | null {
  const match = /^\s*(-?\d+)\s*,\s*(-?\d+)\s*$/.exec(
    new URLSearchParams(search).get('field') ?? '',
  );
  return match ? { col: Number(match[1]), row: Number(match[2]) } : null;
}

/**
 * The fixtures page reads `?fixture=<name>` from its address. `&light=0..1` pins the world light
 * (a number outside 0..1 or not a number is ignored), so a frame does not depend on the map.
 * `&reducedMotion=1|0` forces reduced motion on or off; absent, it follows the device.
 * `&renderTime=ms` pins the render clock, so that no picture moves with the wall clock.
 */
export function parseFixtureQuery(search: string): {
  fixture?: string;
  light?: number;
  reducedMotion?: boolean;
  renderTime?: number;
} {
  const query = new URLSearchParams(search);
  const fixture = query.get('fixture');
  const raw = query.get('light');
  const motion = query.get('reducedMotion');
  const light = raw === null || raw.trim() === '' ? NaN : Number(raw);
  const time = Number(query.get('renderTime') || NaN);
  return {
    ...(time >= 0 ? { renderTime: time } : {}),
    ...(fixture ? { fixture } : {}),
    ...(light >= 0 && light <= 1 ? { light } : {}),
    ...(motion === '1' || motion === '0' ? { reducedMotion: motion === '1' } : {}),
  };
}
