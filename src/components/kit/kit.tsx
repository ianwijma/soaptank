'use client';
import {
  createContext,
  useContext,
  type ComponentProps,
  type CSSProperties,
  type ElementType,
  type ReactNode,
} from 'react';
import type { KitWater } from '@/game/render/kit/tones';
import { useSkin, type SkinState } from './skins';
import './kit.css';

/**
 * The UI kit (decision 294): every part is one soap bubble, stretched to the shape it needs. Panels are
 * for reading, pills do things. Inside `<Water kind="clear">` (the game) the parts are see-through;
 * everywhere else they are smoked.
 */
const WaterContext = createContext<KitWater>('smoked');
export function Water({ kind, children }: { kind: KitWater; children: ReactNode }) {
  return <WaterContext value={kind}>{children}</WaterContext>;
}

function Skin(state: Omit<SkinState, 'water'>) {
  const ref = useSkin({ ...state, water: useContext(WaterContext) });
  return <canvas ref={ref} className="kit-canvas" aria-hidden="true" />;
}
const classes = (...names: (string | undefined)[]) => names.filter(Boolean).join(' ');

/**
 * For reading. Content that can be too long scrolls inside, in a `kit-scroll`. `floating` for a window
 * over the screen: it is rounder, and needs more room round its text.
 */
export function Panel<T extends ElementType = 'div'>({
  as,
  floating = false,
  className,
  children,
  ...props
}: { as?: T; floating?: boolean } & Omit<ComponentProps<T>, 'as' | 'floating'>) {
  const water = useContext(WaterContext),
    Tag: ElementType = as ?? 'div';
  return (
    <Tag
      {...props}
      className={classes('kit-part kit-panel', className as string | undefined)}
      data-water={water}
      data-floating={floating || undefined}
    >
      <Skin tone={floating ? 'window' : 'panel'} />
      {children as ReactNode}
    </Tag>
  );
}

/** A hollow in a panel: a list, a picture, numbers, or a choice with its tick (`as="label"`). */
export function Well<T extends ElementType = 'div'>({
  as,
  className,
  children,
  ...props
}: { as?: T } & Omit<ComponentProps<T>, 'as'>) {
  const Tag: ElementType = as ?? 'div';
  return (
    <Tag {...props} className={classes('kit-part kit-well', className as string | undefined)}>
      <Skin tone="well" />
      {children as ReactNode}
    </Tag>
  );
}

export type PillTone = 'water' | 'sun' | 'danger';
/**
 * A button. `sun` is the one main action of a screen, `danger` cannot be undone. A link looks the
 * same (`as="a"`, `PillLink`), and so does the label of a file field (`as="label"`). `calm`: its film
 * does not react, only its size (`kit.css`). For a button over a fight: painting it again would first
 * have to make a graphics context, which can cost a frame.
 */
export function Pill<T extends ElementType = 'button'>({
  as,
  tone = 'water',
  calm = false,
  className,
  children,
  ...props
}: { as?: T; tone?: PillTone; calm?: boolean } & Omit<ComponentProps<T>, 'as' | 'tone' | 'calm'>) {
  const Tag: ElementType = as ?? 'button',
    // A press that is refused with a reason (`aria-disabled`) still feels like a press.
    { disabled } = props as { disabled?: boolean };
  return (
    <Tag
      type={as ? undefined : 'button'}
      {...props}
      className={classes('kit-part kit-pill', className as string | undefined)}
      data-tone={tone}
    >
      <Skin tone={tone} pressable={!disabled && !calm} />
      {children as ReactNode}
    </Tag>
  );
}

/**
 * A small choice of its own, as in a row of filters: full of sun while it is on. It says so with
 * `aria-pressed`; in a group of radio buttons or tabs, pass `role` and it uses that role's word.
 */
export function Chip({
  on,
  className,
  role,
  ...props
}: Omit<ComponentProps<'button'>, 'aria-pressed'> & { on: boolean }) {
  const said =
    role === 'radio'
      ? { 'aria-checked': on }
      : role === 'tab'
        ? { 'aria-selected': on }
        : { 'aria-pressed': on };
  return (
    <Pill
      {...props}
      {...said}
      role={role}
      tone={on ? 'sun' : 'water'}
      className={classes('kit-chip', className)}
    />
  );
}

/** A switch with its name before it; the whole row can be pressed. */
export function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="kit-toggle"
      onClick={() => onChange(!on)}
    >
      {label}
      <span className="kit-part kit-switch">
        <Skin tone="tube" on={on} />
      </span>
    </button>
  );
}

/** One of a few choices, all in sight. */
export function Segments<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  /** `name` says it in full where the label is a sign ("½": "Half speed"). */
  options: readonly { value: T; label: string; name?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="kit-part kit-segments" role="group" aria-label={label}>
      <Skin tone="tube" choice />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-label={option.name}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The tube round an `<input>` or a `<select>`, which keeps working as the browser made it. `tall`
 * for a `<textarea>`.
 */
export function Field({
  tall = false,
  className,
  children,
  ...props
}: ComponentProps<'span'> & { tall?: boolean }) {
  return (
    <span
      {...props}
      className={classes('kit-part kit-field', className)}
      data-tall={tall || undefined}
    >
      <Skin tone={tall ? 'well' : 'tube'} />
      {children}
    </span>
  );
}

/** A tube filled with sun up to the drop that is moved: the browser's own slider under it. */
export function Slider({
  className,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'value' | 'min' | 'max'> & {
  value: number;
  min: number;
  max: number;
}) {
  const { value, min, max } = props,
    full = { '--kit-full': `${((value - min) / (max - min)) * 100}%` } as CSSProperties;
  return (
    <input {...props} type="range" className={classes('kit-slider', className)} style={full} />
  );
}

/** A tick box or a radio button: a drop that fills with sun. The label is the caller's. */
export function Tick({
  type = 'checkbox',
  className,
  ...props
}: Omit<ComponentProps<'input'>, 'type'> & { type?: 'checkbox' | 'radio' }) {
  return <input {...props} type={type} className={classes('kit-tick', className)} />;
}
