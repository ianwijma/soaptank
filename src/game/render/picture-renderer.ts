/*
 * What the game asks of whatever draws its picture: `GameRenderer`, or the light renderer of the
 * test build (`tools/test-look/renderer.ts`). Written out by hand and types only, so that naming
 * it loads nothing.
 */
import type { AssetPack } from '../assets/asset-pack';
import type { HudLayout } from '../core/hud-layout';
import type { Settings, Vec } from '../core/types';
import type { ViewGeometry } from '../core/view-geometry';
import type { World } from '../simulation/world';
import type { RenderScale } from './sharpness';

/**
 * What one `draw` came to. `ok`: nothing is wrong (a picture went through, or was left as it is).
 * `waiting`: nothing to show yet (context lost, a new layer still loading). `failed`: the draw threw.
 * `layer-failed`: the photoreal layer will not come.
 */
export type DrawOutcome = 'ok' | 'waiting' | 'failed' | 'layer-failed';

/** What a held picture leaves out of the HUD on the canvas. */
export type HudHidden = 'none' | 'map' | 'all';

/** What the owner of the picture (`services/game-picture`) asks of a renderer. */
export interface PictureRenderer {
  app: { canvas: HTMLCanvasElement };
  init(host: HTMLElement, settings: Settings): Promise<void>;
  /** Also while `init` is on the way. */
  destroy(): void;
  /** `alpha` in [0, 1) is the part of a step that has passed since the latest one. */
  draw(world: World, settings: Settings, alpha?: number): DrawOutcome;
  /** Call once after every `World.step` and `World.artworkFrame`: draws blend from these. */
  frame(world: World): void;
  /** Makes the canvas readable in this same task; false when there is no picture to read. */
  present(): boolean;
  /** How far a draw at `alpha` holds the camera back. */
  cameraLag(world: World, alpha: number): Vec;
  setView(view: ViewGeometry): void;
  setRenderScale(scale: RenderScale): void;
  setHudLayout(layout: HudLayout): void;
  /** How far the first picture is, 0 to 1. */
  loadProgress(world: World): number;
  /** What the latest failed draw threw. */
  failure?: unknown;
  /** Shows the canvas that `init` held. */
  showPhotoreal(): void;
  /** The picture counts as lost until `draw` has made a whole one again. */
  unsee(): void;
  /** The layers again, new, on the same context. Throws if it cannot. */
  reattach(): void;
  readonly pictureLost: boolean;
  readonly contextLost: boolean;
  /** Whether the fields' lettering is in the picture as last drawn. */
  readonly captionsShown: boolean;
  /** Whether the player's tank is in the picture as last drawn. */
  readonly avatarShown: boolean;
  captionsHidden: boolean;
  avatarHidden: boolean;
  hudHidden: HudHidden;
  /** Whether the picture holds behind the screens that cover it. */
  holdBehindScreens: boolean;
  /** Whether an upgrade or edit menu is up. */
  menuOpen: () => boolean;
  /** Told of the context's loss and return; with it failures are reported, not handled. */
  onContext?: (event: 'lost' | 'restored') => void;
  /** What the latest `draw` put on the canvas, to be copied in the same task; null: nothing. */
  rendered: 'live' | 'held' | null;
}

/** A renderer as the viewport uses it: the picture, and what the viewport itself reads and sets. */
export interface StageRenderer extends PictureRenderer {
  /** The developer's test mode, set before `init`. */
  photorealTest: boolean;
  app: { canvas: HTMLCanvasElement; renderer: { readonly resolution: number } };
}

export type StageRendererClass = new (
  assets: AssetPack,
  externalMainEffects?: boolean,
) => StageRenderer;
