/**
 * The shots of the new look (art plan step 6): every shot that is not heavy and not a beam is
 * drawn as Dewdrop drops that keep the classic silhouette. Each ellipse of the classic art (the
 * polygons of `projectilePolygons`) becomes one baked drop sprite stretched and turned to that
 * ellipse (#162, #163), with a round film sprite on top; a piece that is not a whole ellipse is
 * drawn as Graphics in the same body colour and outline. The colour is the team's, baked in
 * (#157, enemy orange #159). Shots that fly leave a trail of small drops along their past
 * positions. Plain Sprites in one pooled layer, no filters. Render only.
 */
import type { Container, Graphics, Texture } from 'pixi.js';
import { projectilePolygons } from '../core/art/projectile-art';
import { DEG } from '../core/math';
import type { Projectile, Vec } from '../core/types';
import { whipSamples } from '../simulation/whip';
import type { DewdropAtlas, DewdropFrames } from './dewdrop-atlas';
import {
  MIN_RING_PX,
  shotStyle,
  type DropAtlas,
  type DropFrames,
  type ShotStyle,
} from './dewdrop-drops';
import type { BubbleSide } from './dewdrop-palette';
import { DewdropSpriteLayer } from './dewdrop-sprites';
import {
  ShotTrails,
  fitEllipse,
  hasTrail,
  shotRadius,
  shotSide,
  type ShotDroplet,
} from './dewdrop-shots';
import { bubbleColor } from './dewdrop-tank';
import type { FieldTransform } from './field-transform';
import { blendProjectile, drawnAngle } from './motion-view';
import { shortestAngle, type Placement } from './motion-history';

/** Pieces fainter than this get no film: it would shine on nothing. */
const FILM_MIN_ALPHA = 0.25;

export class ShotDropView {
  /** The sprite layer; its owner adds `layer.container` to the shot container. */
  readonly layer = new DewdropSpriteLayer();
  private readonly trails = new ShotTrails();
  private readonly droplets: ShotDroplet[] = [];
  private light = 1;
  private resolution = 1;
  private readonly drops: Partial<Record<BubbleSide, DropFrames<Texture>>> = {};
  private readonly styles: Partial<Record<BubbleSide, ShotStyle>> = {};
  private film?: DewdropFrames<Texture>;

  constructor(
    private readonly atlases: { drops(): DropAtlas; film(): DewdropAtlas },
    parent: Container,
  ) {
    parent.addChild(this.layer.container);
  }

  /** Starts a drawn frame at this world light and stage resolution. */
  begin(light: number, resolution: number) {
    this.light = light;
    this.resolution = resolution;
    for (const side of ['player', 'enemy'] as const) {
      delete this.drops[side];
      delete this.styles[side];
    }
    this.film = undefined;
    this.layer.begin();
    this.trails.begin();
  }

  end() {
    this.layer.end();
    this.trails.end();
  }

  /** Hides every shot, as when the look goes back to classic. */
  clear() {
    this.layer.clear();
  }

  destroy() {
    this.layer.destroy();
  }

  /**
   * Draws shot `b` of `field`, at its blended placement `moved` when there is one. `drawing` is the
   * field's shot Graphics (in field units, under `transform`), for the pieces that are no ellipse;
   * `target` is what the classic art is given (an orbital's owner).
   */
  draw(
    b: Projectile,
    moved: Placement | undefined,
    transform: FieldTransform,
    field: object,
    drawing: Graphics,
    target: Vec | undefined,
  ) {
    const polygons = projectilePolygons(b, target);
    // Hidden art in classic is hidden here too.
    if (b.artPose && !b.artPose.placements.length) return;
    const side = shotSide(b),
      alpha = b.artAlpha ?? 1;
    const drops = (this.drops[side] ??= this.atlases
      .drops()
      .frames(this.light, 'shot', bubbleColor(side, this.light)));
    const style = (this.styles[side] ??= shotStyle(this.light, bubbleColor(side, this.light)));
    const film = (this.film ??= this.atlases
      .film()
      .frames(this.light, bubbleColor('player', this.light)));
    // The classic rigid blend: the shape turns about the shot's own place, then moves to `moved`.
    const turn = moved ? shortestAngle(drawnAngle(b), moved.angles[0]) * DEG : 0,
      cos = Math.cos(turn),
      sin = Math.sin(turn),
      ox = moved ? moved.x : b.x,
      oy = moved ? moved.y : b.y;
    const s = transform.scale;
    /** A field point of the classic art, on the stage. */
    const at = (px: number, py: number) => {
      const rx = px - b.x,
        ry = py - b.y;
      return {
        x: transform.x + s * (ox + rx * cos - ry * sin),
        y: transform.y + s * (oy + rx * sin + ry * cos),
      };
    };
    /** A half axis of the classic art, turned and scaled to the stage. */
    const axis = (vx: number, vy: number) => ({
      x: s * (vx * cos - vy * sin),
      y: s * (vx * sin + vy * cos),
    });
    const round = (x: number, y: number, r: number, pieceAlpha: number, withFilm = true) => {
      const p = at(x, y);
      this.layer.drop(
        drops,
        withFilm ? film : null,
        p.x,
        p.y,
        r * s,
        r * s,
        pieceAlpha * alpha,
        this.resolution,
      );
    };

    // The trail first, so the shot lies over its own tail.
    if (hasTrail(b)) {
      const r = shotRadius(b);
      this.trails.record(b.uid, field, ox, oy, r);
      const n = this.trails.droplets(b.uid, ox, oy, r, this.droplets);
      for (let i = 0; i < n; i++) {
        const d = this.droplets[i]!;
        this.layer.drop(
          drops,
          null,
          transform.x + s * d.x,
          transform.y + s * d.y,
          d.r * s,
          0,
          d.alpha * alpha,
          this.resolution,
        );
      }
    }

    if (polygons) {
      let blended = false;
      try {
        for (const polygon of polygons) {
          const pieceAlpha = Math.min(1, polygon.fillAlpha);
          const e = fitEllipse(polygon.points);
          if (e) {
            const c = at(e.cx, e.cy),
              u = axis(e.ux, e.uy),
              v = axis(e.vx, e.vy);
            this.layer.ellipse(
              drops,
              pieceAlpha >= FILM_MIN_ALPHA ? film : null,
              c.x,
              c.y,
              u.x,
              u.y,
              v.x,
              v.y,
              0,
              pieceAlpha * alpha,
              this.resolution,
            );
          } else {
            // A piece that is no whole ellipse: the same body and outline, as Graphics.
            if (moved && !blended) {
              blendProjectile(drawing, b, moved);
              blended = true;
            }
            drawing
              .poly(polygon.points)
              .fill({ color: style.fill, alpha: style.fillAlpha * pieceAlpha * alpha })
              .stroke({
                color: style.ring,
                alpha: style.ringAlpha * pieceAlpha * alpha,
                width: Math.max(MIN_RING_PX / 2, polygon.lineWidth),
                alignment: 1,
              });
          }
        }
      } finally {
        if (blended) drawing.restore();
      }
      return;
    }
    // No art: the classic fallback shapes, as drops.
    if (b.kind === 'whip') for (const p of whipSamples(b)) round(p.x, p.y, 5, 0.8);
    else if (b.kind === 'turret') {
      round(b.x, b.y, 8, 0.45);
      round(b.x, b.y, Math.max(1, (b.build ?? 1) * 1.4), 0.7, false);
    } else if (b.kind === 'mine' || b.kind === 'seekerMine') round(b.x, b.y, 4, 0.8);
    else round(b.x, b.y, shotRadius(b), 1);
  }
}
