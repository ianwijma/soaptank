import { AlphaFilter, Application, CanvasSource, Container, Sprite, Texture } from 'pixi.js';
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
  for (const { resolution, scale, alpha, filtered = false } of [
    { resolution: 1, scale: 1, alpha: 1 },
    { resolution: 2, scale: 1, alpha: 1 },
    { resolution: 2, scale: 0.5, alpha: 0.5 },
    { resolution: 5, scale: 0.4, alpha: 1 },
    // Drawn into a render texture by a filter on an ancestor. 2064 pixels wide, so that the pooled
    // texture (a power of two, 4096) is far larger than the part drawn into.
    { resolution: 4, scale: 0.6, alpha: 1, filtered: true },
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
    const parent = new Container();
    parent.addChild(mesh);
    app.stage.addChild(parent);
    const direct = read(),
      filter = filtered ? new AlphaFilter({ alpha: 1, resolution: 'inherit' }) : undefined;
    if (filter) parent.filters = [filter];
    const actual = filter ? read() : direct;
    // How far the filter's render texture changes any pixel, edge included.
    let throughFilter = 0;
    for (let i = 0; i < actual.length; i++)
      throughFilter = Math.max(throughFilter, Math.abs(actual[i] - direct[i]));
    // The largest difference of any colour channel: inside the disc, and on its soft edge (the
    // pixels from just inside the radius outwards).
    const width = Math.round(side * resolution);
    // `outside` is how far any pixel wholly beyond the edge differs from the background.
    let inside = 0,
      edge = 0,
      outside = 0,
      sum = 0;
    const radius = 423.75 * resolution * scale;
    for (let i = 0; i < actual.length; i += 4) {
      let delta = 0;
      for (let k = 0; k < 3; k++)
        delta = Math.max(delta, Math.abs(actual[i + k] - expected[i + k]));
      const x = ((i / 4) % width) + 0.5 - width / 2,
        y = Math.floor(i / 4 / width) + 0.5 - width / 2;
      const distance = Math.hypot(x, y);
      if (distance < radius - 1) inside = Math.max(inside, delta);
      else edge = Math.max(edge, delta);
      if (distance > radius + 0.5)
        for (let k = 0; k < 3; k++)
          outside = Math.max(outside, Math.abs(actual[i + k] - actual[k]));
      sum += delta;
    }
    const mean = sum / (actual.length / 4);
    results.push({
      resolution,
      scale,
      alpha,
      filtered,
      inside,
      edge,
      outside,
      throughFilter,
      mean,
    });
    mesh.destroy();
    parent.destroy();
    filter?.destroy();
    sprite.destroy();
    texture.destroy(true);
    if (results.length === 1) host.replaceChildren(app.canvas);
    else app.destroy(true);
  }
  return results;
}
