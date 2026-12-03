/** The field disc's side in stage pixels. */
export const FIELD_DISC_SIDE = 860;

/** The field's blue disc with its bright rim, drawn `scale` pixels per stage pixel. */
export function drawFieldDisc(scale: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.ceil(FIELD_DISC_SIDE * scale);
  const c = cv.getContext('2d')!;
  c.scale(scale, scale);
  const g = c.createLinearGradient(0, 0, 0, FIELD_DISC_SIDE);
  g.addColorStop(0, '#0ba5b5');
  g.addColorStop(1, '#084366');
  c.beginPath();
  c.arc(430, 430, 423.75, 0, Math.PI * 2);
  c.fillStyle = g;
  c.fill();
  const rim = c.createRadialGradient(430, 430, 400, 430, 430, 424);
  rim.addColorStop(0, 'rgba(180,245,255,0)');
  rim.addColorStop(0.8, 'rgba(180,245,255,.07)');
  rim.addColorStop(1, 'rgba(210,250,255,.45)');
  c.fillStyle = rim;
  c.fill();
  return cv;
}
