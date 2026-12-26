import { Container, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import { DROPLET_SECONDS, RING_SECONDS, type LooseBubbles } from '../loose-bubbles';
import { Foam } from '../menu-foam';
import { MenuFoamView } from './menu-foam-view';

/** The side of a baked bubble's picture and the radius of the bubble in it, pixels. */
const SIDE = 256,
  RADIUS = 112;

/** One bubble of the menu's foam as a picture; `unit` is the thickness of its lines in it. */
function bakeBubble(renderer: Renderer, unit: number): RenderTexture {
  const view = new MenuFoamView(),
    foam = new Foam([{ id: 'one', x: 0, y: 0, r: RADIUS }]),
    target = RenderTexture.create({
      width: SIDE,
      height: SIDE,
      autoGenerateMipmaps: true,
    });
  foam.settle();
  view.update({ foam, x: SIDE / 2, y: SIDE / 2, alpha: 1 }, 1, 1, 0, unit);
  renderer.render({ container: view.root, target, clear: true, clearColor: [0, 0, 0, 0] });
  target.source.updateMipmaps();
  view.destroy();
  return target;
}

/** A thin pale ring, for the moment something bursts. */
function bakeRing(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const c = canvas.getContext('2d')!;
  c.strokeStyle = 'rgb(235 252 255)';
  c.lineWidth = 9;
  c.beginPath();
  c.arc(SIDE / 2, SIDE / 2, RADIUS, 0, 7);
  c.stroke();
  return Texture.from(canvas);
}

/** Draws the loose bubbles, droplets and rings, for a stage with `scale` CSS pixels to its unit. */
export class LooseBubblesView {
  readonly root = new Container();
  private readonly bubble: Texture;
  private readonly droplet: Texture;
  private readonly ring = bakeRing();
  private readonly sprites: Sprite[] = [];

  constructor(renderer: Renderer) {
    // Drawn small: lines of about a pixel on a bubble of 30, and a droplet that is mostly rim.
    this.bubble = bakeBubble(renderer, 3.7);
    this.droplet = bakeBubble(renderer, 14);
  }
  update(bubbles: LooseBubbles | null, alpha: number, scale: number, seconds: number) {
    let used = 0;
    const put = (
      texture: Texture,
      at: { x: number; y: number },
      r: number,
      see: number,
      squash = 0,
    ) => {
      let sprite = this.sprites[used];
      if (!sprite) {
        sprite = new Sprite();
        sprite.anchor.set(0.5);
        this.sprites.push(sprite);
        this.root.addChild(sprite);
      }
      used++;
      sprite.visible = true;
      sprite.texture = texture;
      sprite.position.set(at.x / scale, at.y / scale);
      const size = r / RADIUS / scale;
      sprite.scale.set(size * (1 + squash), size * (1 - squash));
      sprite.alpha = see * alpha;
    };
    if (bubbles && alpha > 0) {
      for (const one of bubbles.loose)
        put(this.bubble, one, one.r, 1, Math.sin(seconds * 3 + one.beat) * 0.025);
      for (const one of bubbles.rings) {
        const k = one.age / RING_SECONDS;
        put(this.ring, one, one.r * (1 + k * 0.35), 0.75 * (1 - k));
      }
      for (const one of bubbles.droplets) {
        const k = one.age / DROPLET_SECONDS;
        put(this.droplet, one, one.r * (1 - k * k) + 0.4, 1);
      }
    }
    for (let i = used; i < this.sprites.length; i++) this.sprites[i]!.visible = false;
  }
  destroy() {
    this.root.destroy({ children: true });
    this.bubble.destroy(true);
    this.droplet.destroy(true);
    this.ring.destroy(true);
  }
}
