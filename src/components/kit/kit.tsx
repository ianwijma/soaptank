'use client';
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';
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

/** For reading. Content that can be too long scrolls inside, in a `kit-scroll`. */
export function Panel({ className, children, ...props }: ComponentProps<'div'>) {
  const water = useContext(WaterContext);
  return (
    <div {...props} className={classes('kit-part kit-panel', className)} data-water={water}>
      <Skin tone="panel" />
      {children}
    </div>
  );
}

/** A button. `sun` is the one main action of a screen, `danger` cannot be undone. */
export function Pill({
  tone = 'water',
  className,
  children,
  ...props
}: ComponentProps<'button'> & { tone?: 'water' | 'sun' | 'danger' }) {
  return (
    <button
      type="button"
      {...props}
      className={classes('kit-part kit-pill', className)}
      data-tone={tone}
    >
      <Skin tone={tone} pressable={!props.disabled} />
      {children}
    </button>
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
  options: readonly { value: T; label: string }[];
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
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The tube round an `<input>` or a `<select>`, which keeps working as the browser made it. */
export function Field({ className, children, ...props }: ComponentProps<'span'>) {
  return (
    <span {...props} className={classes('kit-part kit-field', className)}>
      <Skin tone="tube" />
      {children}
    </span>
  );
}
