// Small SVG/CSS charts in the dashboard's visual style. No chart library needed.

/** Rows of rounded capsules, one per hour that had activity (brighter = more). */
export function CapsuleRows({ rows, from = 5, to = 23, ticks = [6, 10, 14, 18, 22], label }) {
  const bins = to - from;
  const counts = rows.map((r) => {
    const c = Array(bins).fill(0);
    r.marks.forEach((h) => {
      const i = Math.floor(h) - from;
      if (i >= 0 && i < bins) c[i] += 1;
    });
    return c;
  });
  const max = Math.max(1, ...counts.flat());
  const pos = (h) => `${((h - from) / bins) * 100}%`;
  return (
    <div className="capsules" role="img" aria-label={label}>
      {rows.map((r, ri) => (
        <div className="capsule-row" key={r.label}>
          <span className="capsule-label">{r.label}</span>
          <div className="capsule-track">
            {ticks.map((t) => <i key={t} className="capsule-tick" style={{ left: pos(t) }} />)}
            {counts[ri].map((n, i) => n ? (
              <b key={i} className="capsule" title={`${r.label}: ${n} at ${String(from + i).padStart(2, "0")}:00`}
                style={{ left: `calc(${pos(from + i)} + 1px)`, width: `calc(${100 / bins}% - 3px)`, opacity: 0.35 + 0.65 * (n / max) }} />
            ) : null)}
          </div>
        </div>
      ))}
      <div className="capsule-row axis">
        <span className="capsule-label" />
        <div className="capsule-track">
          {ticks.map((t) => <span key={t} className="capsule-axis" style={{ left: pos(t) }}>{String(t).padStart(2, "0")}</span>)}
        </div>
      </div>
    </div>
  );
}

/** Smooth lines across the day (one value per hour), like the reference's sleep chart. */
export function SmoothLines({ series, max, points = 24, yTicks, xTicks = [0, 6, 12, 18, 23], label }) {
  const W = 300;
  const H = 110;
  const top = Math.max(1, max);
  const x = (i) => (i / (points - 1)) * W;
  const y = (v) => H - 4 - (v / top) * (H - 8);
  const path = (vals) => vals.map((v, i) => {
    if (i === 0) return `M${x(0)},${y(v)}`;
    const dx = (x(i) - x(i - 1)) / 2;
    return `C${x(i - 1) + dx},${y(vals[i - 1])} ${x(i) - dx},${y(v)} ${x(i)},${y(v)}`;
  }).join(" ");
  const ys = yTicks || [top, Math.round(top / 2), 0];
  return (
    <div className="lines" role="img" aria-label={label}>
      <div className="lines-y">{ys.map((t) => <span key={t}>{t}</span>)}</div>
      <div className="lines-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {xTicks.map((t) => <line key={t} x1={x(t)} x2={x(t)} y1="0" y2={H} className="grid" vectorEffect="non-scaling-stroke" />)}
          {series.map((s) => s.values.length > 1 ? (
            <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2.5"
              strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ) : null)}
        </svg>
        <div className="lines-x">
          {xTicks.map((t) => <span key={t} style={{ left: `${(t / (points - 1)) * 100}%` }}>{String(t === 23 ? 24 : t).padStart(2, "0")}</span>)}
        </div>
      </div>
    </div>
  );
}

/**
 * Columns of rounded squares filled from the bottom, like the reference's heart chart.
 * Each column: { label, filled, extra?, highlight?, title? }. `extra` squares sit on top in lime.
 */
export function SquareColumns({ columns, slots = 5, label }) {
  return (
    <div className="squares" role="img" aria-label={label}>
      {columns.map((c, i) => (
        <div key={i} className={`sq-col${c.highlight ? " today" : ""}`} title={c.title}>
          <div className="sq-stack">
            {Array.from({ length: slots }, (_, j) => {
              const extra = c.extra || 0;
              const cls = j < c.filled ? (c.tone ? `on ${c.tone}` : "on") : j < c.filled + extra ? "on lime" : "";
              return <i key={j} className={cls} />;
            })}
          </div>
          <span>{c.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Half-circle gauge made of tick marks, like the reference's speed gauge. */
export function Gauge({ value, label, ticks = 60 }) {
  const cx = 160;
  const cy = 160;
  const pct = Math.max(0, Math.min(100, value));
  const marks = Array.from({ length: ticks }, (_, i) => {
    const t = i / (ticks - 1);
    const a = Math.PI - t * Math.PI;
    const long = i % 5 === 0;
    const r1 = long ? 122 : 128;
    const r2 = 146;
    return {
      x1: cx + r1 * Math.cos(a), y1: cy - r1 * Math.sin(a),
      x2: cx + r2 * Math.cos(a), y2: cy - r2 * Math.sin(a),
      on: t * 100 <= pct,
    };
  });
  const a = Math.PI - (pct / 100) * Math.PI;
  const tip = { x: cx + 108 * Math.cos(a), y: cy - 108 * Math.sin(a) };
  const base = { x: cx + 92 * Math.cos(a), y: cy - 92 * Math.sin(a) };
  return (
    <div className="gauge" role="img" aria-label={`${label}: ${pct}%`}>
      <svg viewBox="0 0 320 170" aria-hidden="true">
        {marks.map((m, i) => (
          <line key={i} x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} className={m.on ? "on" : ""} strokeLinecap="round" />
        ))}
        <line x1={base.x} y1={base.y} x2={tip.x} y2={tip.y} className="needle" strokeLinecap="round" />
        <circle cx={tip.x} cy={tip.y} r="4" className="needle-dot" />
      </svg>
      <span className="gauge-label">{label}</span>
      <div className="gauge-center">
        <b>{pct}%</b>
      </div>
    </div>
  );
}

/** Decorative interlaced waves (orange, amber, grey). */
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
    <svg className={`waves ${className}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={wave(H * 0.32, 1.6, 0.4)} stroke="rgba(255,255,255,0.28)" />
      <path d={wave(H * 0.38, 1.4, 2.2)} stroke="#F0703F" />
      <path d={wave(H * 0.30, 1.8, 4.1)} stroke="#F5B843" />
    </svg>
  );
}
