'use client';

const WIDTH = 200;
const HEIGHT = 44;

/** The last 20 seconds of fps, one point per second (oldest first), with the 30 and 60 lines. */
export function PerfGraph({ series }: { series: readonly number[] }) {
  const top = Math.max(70, ...series);
  const y = (fps: number) => HEIGHT - (Math.min(fps, top) / top) * HEIGHT;
  const step = series.length > 1 ? WIDTH / (series.length - 1) : WIDTH;
  const points = series.map((fps, i) => `${(i * step).toFixed(1)},${y(fps).toFixed(1)}`).join(' ');
  return (
    <svg
      className="dev-graph"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Frames per second over the last 20 seconds"
    >
      {[30, 60].map((line) => (
        <line key={line} x1={0} x2={WIDTH} y1={y(line)} y2={y(line)} className="dev-graph-line" />
      ))}
      {series.length > 1 ? <polyline points={points} className="dev-graph-fps" /> : null}
    </svg>
  );
}
