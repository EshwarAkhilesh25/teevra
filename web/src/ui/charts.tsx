import { useState } from "react";

type Series = { name: string; values: number[]; className: string };

/** Lines over the last five minutes, with the exact values where the pointer is. */
export function Lines({ title, series, format = String, seconds = 10 }: { title: string; series: Series[]; format?: (value: number) => string; seconds?: number }) {
  const [at, setAt] = useState<number | null>(null);
  const count = series[0].values.length;
  const top = Math.max(1, ...series.flatMap((line) => line.values));
  const [width, height] = [300, 84];
  const x = (i: number) => (i / (count - 1)) * width;
  const y = (value: number) => height - 4 - (value / top) * (height - 14);
  const shown = at ?? count - 2;
  const ago = (count - 1 - shown) * seconds;
  return (
    <figure className="lines">
      <figcaption>
        <h3>{title}</h3>
        <span className="reading">{ago < 60 ? `${ago} seconds ago` : `${Math.round((ago / 60) * 10) / 10} minutes ago`}</span>
        {series.map((line) => <span key={line.name} className={`key ${line.className}`}>{series.length > 1 && `${line.name} `}<b>{format(line.values[shown])}</b></span>)}
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`${title}: ${series.map((line) => `${line.name} ${format(line.values[count - 2])}`).join(", ")}`}
        onPointerMove={(event) => { const box = event.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(count - 1, Math.round(((event.clientX - box.left) / box.width) * (count - 1))))); }} onPointerLeave={() => setAt(null)}>
        <line x1={0} x2={width} y1={y(top)} y2={y(top)} className="grid" /><line x1={0} x2={width} y1={height - 4} y2={height - 4} className="axis" />
        {at !== null && <line x1={x(at)} x2={x(at)} y1={0} y2={height} className="cross" />}
        {/* The last slot is still filling up, so the line stops before it. */}
        {series.map((line) => <polyline key={line.name} className={line.className} points={line.values.slice(0, -1).map((value, i) => `${x(i).toFixed(1)},${y(value).toFixed(1)}`).join(" ")} />)}
      </svg>
    </figure>
  );
}
