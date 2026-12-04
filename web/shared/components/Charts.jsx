// Small SVG/CSS charts in the dashboard's own style (no chart library): smooth "wavy" trend lines, columns of rounded
// squares, a half-circle tick gauge and decorative interlaced waves. Colours follow the business's theme.
import { useId, useState } from "react";

const shortMonth = (ym) => new Date(`${ym}-01T12:00:00`).toLocaleString("en-GB", { month: "short" });

/** A round number just above `n`, so the chart's top line reads cleanly (e.g. 327,965,000 → 400,000,000). */
function niceTop(n) {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  return steps.find((s) => s * p >= n) * p;
}

/**
 * Smooth lines across months, the first one with a soft fill under it.
 * series: [{ name, values, color }] (values line up with months); format(n) writes a value for the axis and tooltip.
 */
export function TrendLines({ months, series, format, label, height = 170 }) {
  const W = 600;
  const H = height;
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState(null);
  const top = niceTop(Math.max(0, ...series.flatMap((s) => s.values)));
  const n = months.length;
  const x = (i) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v) => H - 6 - (v / top) * (H - 14);
  const path = (vals) => vals.map((v, i) => {
    if (i === 0) return `M${x(0)},${y(v)}`;
    const dx = (x(i) - x(i - 1)) / 2;
    return `C${x(i - 1) + dx},${y(vals[i - 1])} ${x(i) - dx},${y(v)} ${x(i)},${y(v)}`;
  }).join(" ");
  const first = series[0];
  return (
    <div className="trend" role="img" aria-label={label}>
      <div className="trend-y">{[top, top / 2, 0].map((t) => <span key={t}>{format(t)}</span>)}</div>
      <div className="trend-plot" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" style={{ height }}>
          <defs>
            <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style={{ stopColor: first.color, stopOpacity: 0.32 }} />
              <stop offset="100%" style={{ stopColor: first.color, stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {[0, 0.5, 1].map((t) => <line key={t} x1="0" x2={W} y1={y(top * t)} y2={y(top * t)} className="grid" vectorEffect="non-scaling-stroke" />)}
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} className="guide" vectorEffect="non-scaling-stroke" /> : null}
          <path d={`${path(first.values)} L${x(n - 1)},${H} L${x(0)},${H} Z`} fill={`url(#fill-${id})`} />
          {series.map((s) => (
            <path key={s.name} d={path(s.values)} fill="none" style={{ stroke: s.color }} strokeWidth="2.6" strokeLinecap="round"
              vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {/* dots and hover columns are HTML, so they stay round however wide the chart is */}
        {series.map((s) => s.values.map((v, i) => (i === n - 1 || i === hover ? (
          <i key={`${s.name}-${i}`} className="trend-dot" style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(v) / H) * height}px`, background: s.color }} />
        ) : null)))}
        <div className="trend-cols">
          {months.map((m, i) => (
            <span key={m} className="trend-col" onMouseEnter={() => setHover(i)} />
          ))}
        </div>
        {hover !== null ? (
          <div className={`trend-tip${hover > n / 2 ? " left" : ""}`} style={{ left: `${(x(hover) / W) * 100}%` }}>
            <b>{new Date(`${months[hover]}-01T12:00:00`).toLocaleString("en-GB", { month: "long", year: "numeric" })}</b>
            {series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}<b>{format(s.values[hover], true)}</b></span>)}
          </div>
        ) : null}
        <div className="trend-x">
          {months.map((m, i) => <span key={m} style={{ left: `${(x(i) / W) * 100}%` }} className={i === n - 1 ? "now" : ""}>{shortMonth(m)}</span>)}
        </div>
      </div>
    </div>
  );
}

/** Columns of rounded squares filled from the bottom: { label, filled, highlight?, title? }. */
export function SquareColumns({ columns, slots = 5, label }) {
  return (
    <div className="squares" role="img" aria-label={label}>
      {columns.map((c, i) => (
        <div key={i} className={`sq-col${c.highlight ? " today" : ""}`} title={c.title}>
          <div className="sq-stack">
            {Array.from({ length: slots }, (_, j) => <i key={j} className={j < c.filled ? (c.highlight ? "on accent" : "on") : ""} />)}
          </div>
          <span>{c.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Half-circle gauge made of tick marks. */
export function Gauge({ value, label, ticks = 60 }) {
  const cx = 160;
  const cy = 160;
  const pct = Math.max(0, Math.min(100, Math.round(value || 0)));
  const marks = Array.from({ length: ticks }, (_, i) => {
    const t = i / (ticks - 1);
    const a = Math.PI - t * Math.PI;
    const r1 = i % 5 === 0 ? 122 : 128;
    const r2 = 146;
    return { x1: cx + r1 * Math.cos(a), y1: cy - r1 * Math.sin(a), x2: cx + r2 * Math.cos(a), y2: cy - r2 * Math.sin(a), on: t * 100 <= pct };
  });
  const a = Math.PI - (pct / 100) * Math.PI;
  const tip = { x: cx + 108 * Math.cos(a), y: cy - 108 * Math.sin(a) };
  const base = { x: cx + 92 * Math.cos(a), y: cy - 92 * Math.sin(a) };
  return (
    <div className="gauge" role="img" aria-label={`${label}: ${pct}%`}>
      <svg viewBox="0 0 320 170" aria-hidden="true">
        {marks.map((m, i) => <line key={i} x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} className={m.on ? "on" : ""} strokeLinecap="round" />)}
        <line x1={base.x} y1={base.y} x2={tip.x} y2={tip.y} className="needle" strokeLinecap="round" />
        <circle cx={tip.x} cy={tip.y} r="4" className="needle-dot" />
      </svg>
      <span className="gauge-label">{label}</span>
      <div className="gauge-center"><b>{pct}%</b></div>
    </div>
  );
}

/** Decorative interlaced waves in the business's colours. */
export function Waves({ className = "", height = 110 }) {
  const W = 600;
  const H = height;
  const wave = (amp, cycles, phase) => {
    let d = "";
    for (let px = 0; px <= W; px += 8) {
      const t = px / W;
      const env = Math.sin(Math.PI * t) * 0.85 + 0.15;
      const yy = H / 2 + amp * env * Math.sin(cycles * 2 * Math.PI * t + phase);
      d += `${px === 0 ? "M" : "L"}${px},${yy.toFixed(1)} `;
    }
    return d;
  };
  return (
    <svg className={`waves ${className}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" style={{ height }}>
      <path d={wave(H * 0.32, 1.6, 0.4)} className="w1" />
      <path d={wave(H * 0.38, 1.4, 2.2)} className="w2" />
      <path d={wave(H * 0.3, 1.8, 4.1)} className="w3" />
    </svg>
  );
}
