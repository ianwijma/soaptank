'use client';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { SelectionSummary } from '@/game/simulation/editor-selection-summary';
import {
  HIT_MAX_PERCENT,
  HIT_MIN_PERCENT,
  MAX_COUNTS,
  SCALE_MAX_PERCENT,
  SCALE_MIN_PERCENT,
  type NudgeStep,
} from '@/game/simulation/editor-transform';
import { partById } from '@/game/data/catalog';
import { Field, Panel } from '../kit/kit';
import { EditorNudgePad } from './editor-nudge-pad';
import { EditorPartDetails } from './editor-part-details';

/** A whole number, as typed: an optional minus sign and digits. */
const WHOLE = /^-?\d+$/;

/**
 * A number field for whole values. It shows `value` (empty and "mixed" when the selection has
 * none in common), and takes what is typed on Enter or when the field is left; anything that is
 * not a whole number goes back to the value shown.
 */
function WholeField({
  label,
  value,
  onCommit,
  unit,
  className,
}: {
  label: string;
  value: number | undefined;
  onCommit: (value: number) => void;
  unit?: string;
  className?: string;
}) {
  const shown = value === undefined ? '' : String(value),
    [draft, setDraft] = useState(shown),
    editing = useRef(false),
    cancelled = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(shown);
  }, [shown]);
  function finish() {
    editing.current = false;
    const text = draft.trim();
    // Escape, and a field left without a change, take nothing (a shown value can be finer than
    // the field: it must not be rounded by a visit).
    if (!cancelled.current && text !== shown && WHOLE.test(text)) {
      const number = Number(text);
      if (Number.isSafeInteger(number)) onCommit(number);
    }
    cancelled.current = false;
    setDraft(shown);
  }
  return (
    <Field className={`editor-field ${className ?? ''}`}>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        value={draft}
        placeholder={value === undefined ? 'mixed' : undefined}
        size={1}
        onFocus={() => (editing.current = true)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={finish}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          else if (event.key === 'Escape') {
            cancelled.current = true;
            event.currentTarget.blur();
          }
        }}
      />
      {unit ? <span aria-hidden="true">{unit}</span> : null}
    </Field>
  );
}

/** A slider and its whole-number field side by side: the same form for rotation and scale. */
function SliderRow({
  label,
  field,
  min,
  max,
  value,
  unit,
  onLive,
  onCommit,
  onType,
}: {
  label: string;
  field: string;
  min: number;
  max: number;
  /** undefined: the selected parts differ ("mixed"). */
  value: number | undefined;
  unit: string;
  /** While the slider moves. */
  onLive: (value: number) => void;
  /** When it is let go: the one undo step of the whole drag. */
  onCommit: () => void;
  onType: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="editor-slider-row">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        value={value ?? Math.round((min + max) / 2)}
        data-mixed={value === undefined ? '' : undefined}
        aria-valuetext={value === undefined ? 'mixed' : `${value}${unit}`}
        onChange={(event) => onLive(Number(event.target.value))}
        onPointerUp={onCommit}
        onPointerCancel={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
      />
      <WholeField label={field} value={value} unit={unit} onCommit={onType} />
    </div>
  );
}

/** The dock as a kit panel; what does not fit scrolls inside it. */
function Dock({ children }: { children: ReactNode }) {
  return (
    <aside className="editor-dock editor-right-dock" aria-label="Selected part">
      <Panel className="editor-dock-panel">
        <div className="kit-scroll editor-dock-scroll">{children}</div>
      </Panel>
    </aside>
  );
}

/**
 * The right dock (E1): what the selection is and where it stands. X and Y are whole numbers in
 * hundredths (12.35 is 1235), rotation is a slider and whole degrees, scale a slider and whole
 * percent below it, and the hit size (100 to 500 % of the art) the same below that. Several selected parts show their count and cost together, X and Y only
 * where they are equal (decision 35), rotation and scale "mixed" when they differ. Every edit
 * acts on whole mirror groups (`editor-transform.ts`); this component only reads and asks.
 */
export function EditorRightDock({
  summary,
  armed,
  icon,
  onMove,
  onRotation,
  onScale,
  onHit,
  onCommit,
  step,
  held,
  onNudge,
  onCycleStep,
}: {
  summary: SelectionSummary | undefined;
  /** The part picked in the tray and not yet placed: with nothing selected, its details show. */
  armed?: number;
  /** The nudge step with no Ctrl or Shift held (the pad's centre button cycles it). */
  step: NudgeStep;
  /** Which of Ctrl and Shift are held on the keyboard now. */
  held: { ctrl: boolean; shift: boolean };
  /** The pad's arrows: move the selection by counts, not yet an undo step. */
  onNudge: (dx: number, dy: number) => void;
  onCycleStep: () => void;
  /** The picture of the part, for one selected group. */
  icon?: ReactNode;
  /** Typed X or Y, in counts. */
  onMove: (axis: 'x' | 'y', counts: number) => void;
  /** Rotation in whole degrees: `commit` false while a slider moves. */
  onRotation: (degrees: number, commit: boolean) => void;
  /** Scale in whole percent: `commit` false while a slider moves. */
  onScale: (percent: number, commit: boolean) => void;
  /** Hit size in whole percent of the art, 100 to 500: `commit` false while a slider moves. */
  onHit: (percent: number, commit: boolean) => void;
  /** A slider or an arrow was let go: records what it changed as one step. */
  onCommit: () => void;
}) {
  if (!summary) {
    // A part picked in the tray, not placed yet: what it is, before it is on the tank.
    const picked = armed === undefined ? undefined : partById(armed);
    if (picked)
      return (
        <Dock>
          <header className="editor-selected">
            <div>
              <strong>{picked.name}</strong>
              <span>
                {picked.classCost > 0 ? `Tier ${picked.classCost} · ` : ''}
                <b>{picked.gp} GP</b> · <b>{picked.bp} BP</b>
              </span>
              <small>Picked, not placed yet</small>
            </div>
          </header>
          <EditorPartDetails type={picked.id} />
        </Dock>
      );
    return (
      <Dock>
        <p className="editor-empty">Select a part to see it here.</p>
      </Dock>
    );
  }
  const { readout, one } = summary;
  return (
    <Dock>
      <header className="editor-selected">
        {one ? (
          <>
            {icon}
            <div>
              <strong>{one.name}</strong>
              <span>
                {one.tier > 0 ? `Tier ${one.tier} · ` : ''}
                <b>{summary.gp} GP</b> · <b>{summary.bp} BP</b>
              </span>
              {one.copies > 0 ? (
                <small>
                  with {one.copies} mirror {one.copies === 1 ? 'copy' : 'copies'}
                </small>
              ) : null}
            </div>
          </>
        ) : (
          <div>
            <strong>{summary.parts} parts selected</strong>
            <span>
              together <b>{summary.gp} GP</b> · <b>{summary.bp} BP</b>
            </span>
          </div>
        )}
      </header>
      <div className="editor-xy">
        <label>
          <span>X</span>
          <WholeField
            label="X"
            value={readout.x}
            onCommit={(n) => onMove('x', Math.max(-MAX_COUNTS, Math.min(MAX_COUNTS, n)))}
          />
        </label>
        <label>
          <span>Y</span>
          <WholeField
            label="Y"
            value={readout.y}
            onCommit={(n) => onMove('y', Math.max(-MAX_COUNTS, Math.min(MAX_COUNTS, n)))}
          />
        </label>
      </div>
      <EditorNudgePad
        base={step}
        held={held}
        onNudge={onNudge}
        onEnd={onCommit}
        onCycle={onCycleStep}
      />
      <SliderRow
        label="Rotation"
        field="Rotation in degrees"
        min={-179}
        max={180}
        value={readout.rotation}
        unit="°"
        onLive={(value) => onRotation(value, false)}
        onCommit={onCommit}
        onType={(value) => onRotation(value, true)}
      />
      <SliderRow
        label="Scale"
        field="Scale in percent"
        min={SCALE_MIN_PERCENT}
        max={SCALE_MAX_PERCENT}
        value={readout.scale}
        unit="%"
        onLive={(value) => onScale(value, false)}
        onCommit={onCommit}
        onType={(value) => onScale(value, true)}
      />
      <SliderRow
        label="Hit size"
        field="Hit size in percent"
        min={HIT_MIN_PERCENT}
        max={HIT_MAX_PERCENT}
        value={readout.hit}
        unit="%"
        onLive={(value) => onHit(value, false)}
        onCommit={onCommit}
        onType={(value) => onHit(value, true)}
      />
      {summary.invalid ? (
        <p className="editor-invalid-note" role="note">
          Past the edge: move it inside to save
        </p>
      ) : null}
      {one ? <EditorPartDetails type={one.type} /> : null}
    </Dock>
  );
}
