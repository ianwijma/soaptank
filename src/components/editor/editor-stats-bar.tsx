'use client';
import { meterShare, type EditorMeter, type EditorStatsBar } from '@/game/core/editor-stats-bar';
import { Panel } from '../kit/kit';

/** One used-of-allowed bar: a number, what it is of, and a fill that turns warm when over. */
function Meter({ label, unit, value }: { label: string; unit: string; value: EditorMeter }) {
  return (
    <div className={`editor-meter${value.over ? ' over' : ''}`}>
      <div className="editor-meter-head">
        <span>{label}</span>
        <span>
          <strong>{value.used}</strong> / {value.allowed} {unit}
        </span>
      </div>
      <div
        className="editor-meter-bar"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        // A build over its limit still reads as a valid value; the text says it is over.
        aria-valuemax={Math.max(value.allowed, value.used)}
        aria-valuenow={value.used}
        aria-valuetext={`${value.used} of ${value.allowed} ${unit}${value.over ? ', over the limit' : ''}`}
      >
        <i style={{ width: `${meterShare(value) * 100}%` }} />
      </div>
    </div>
  );
}

/** The gun points and complexity bars (two grid cells of the footer, or a strip on the phone). */
export function EditorMeters({ stats }: { stats: EditorStatsBar }) {
  return (
    <>
      <Meter label="Gun points" unit="GP" value={stats.gp} />
      <Meter label="Complexity" unit="BP" value={stats.bp} />
    </>
  );
}

/** The other numbers of the overview: tier, health, speed and the rest. */
export function EditorFacts({ stats }: { stats: EditorStatsBar }) {
  const facts: [string, string][] = [
    ['Tier', stats.tier],
    ['Health', stats.health],
    ['Speed', stats.speed],
    ['Turn rate', stats.turnRate],
    ['Size / next tier', stats.size],
    ['Usable from level', stats.usableFrom],
    ['Difficulty', stats.difficulty],
  ];
  return (
    <dl className="editor-facts">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The bottom dock: the tank's overview, updating as the build changes. */
export function EditorStatsBar({ stats }: { stats: EditorStatsBar }) {
  return (
    <footer className="editor-stats" aria-label="Tank statistics">
      <Panel className="editor-stats-panel">
        <EditorMeters stats={stats} />
        <EditorFacts stats={stats} />
      </Panel>
    </footer>
  );
}
