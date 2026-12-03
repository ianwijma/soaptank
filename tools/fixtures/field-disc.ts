import { Application, CanvasSource, Sprite, Texture } from 'pixi.js';
import { FIELD_DISC_SIDE, FieldDisc } from '../../src/game/render/field-disc';

/** The disc as a picture: the 2D canvas recipe the game used before it was worked out per pixel. */
function referenceDisc(scale: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.ceil(FIELD_DISC_SIDE * scale);
  const c = canvas.getContext('2d')!;
  c.scale(scale, scale);
  const g = c.createLinearGradient(0, 0, 0, 860);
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
  return canvas;
}

/**
 * The field disc the renderer draws against the picture of it, pixel by pixel, on the stage's
 * antialiasing. The picture is drawn at exactly the pixels it covers, so neither side is resampled.
 */
export async function showFieldDiscProof(host: HTMLElement) {
  const disc = new FieldDisc(),
    results = [];
  for (const { resolution, scale, alpha } of [
    { resolution: 1, scale: 1, alpha: 1 },
    { resolution: 2, scale: 1, alpha: 1 },
    { resolution: 2, scale: 0.5, alpha: 0.5 },
  ]) {
    const side = FIELD_DISC_SIDE * scale,
      app = new Application();
    await app.init({
      width: side,
      height: side,
      resolution,
      background: '#0b3c5a',
      antialias: true,
      autoStart: false,
      preference: 'webgl',
    });
    const read = () => {
      app.render();
      const canvas = document.createElement('canvas');
      canvas.width = app.canvas.width;
      canvas.height = app.canvas.height;
      const c = canvas.getContext('2d')!;
      c.drawImage(app.canvas, 0, 0);
      return c.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const texture = new Texture({
      source: new CanvasSource({
        resource: referenceDisc(resolution * scale),
        resolution: resolution * scale,
      }),
    });
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    const mesh = disc.mesh();
    for (const node of [sprite, mesh]) {
      node.position.set(side / 2);
      node.scale.set(scale);
      node.alpha = alpha;
    }
    app.stage.addChild(sprite);
    const expected = read();
    app.stage.removeChild(sprite);
    app.stage.addChild(mesh);
    const actual = read();
    // The largest difference of any colour channel: inside the disc, and on its soft edge (the
    // pixels from just inside the radius outwards).
    const width = Math.round(side * resolution);
    let inside = 0,
      edge = 0,
      sum = 0;
    for (let i = 0; i < actual.length; i += 4) {
      let delta = 0;
      for (let k = 0; k < 3; k++)
        delta = Math.max(delta, Math.abs(actual[i + k] - expected[i + k]));
      const x = ((i / 4) % width) + 0.5 - width / 2,
        y = Math.floor(i / 4 / width) + 0.5 - width / 2;
      if (Math.hypot(x, y) < 423.75 * resolution * scale - 1) inside = Math.max(inside, delta);
      else edge = Math.max(edge, delta);
      sum += delta;
    }
    results.push({ resolution, scale, alpha, inside, edge, mean: sum / (actual.length / 4) });
    mesh.destroy();
    sprite.destroy();
    texture.destroy(true);
    if (results.length === 1) host.replaceChildren(app.canvas);
    else app.destroy(true);
  }
  return results;
}
