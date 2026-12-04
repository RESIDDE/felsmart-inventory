// Charts for the Reports page (SVG/CSS, dark theme). The exported documents draw their own versions.
export const TYPE_COLORS = { paid: "#F0703F", tab: "#F5B843", free: "#D8E27C", walkin: "#EE7D74", reward: "#B9A7E8" };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function compact(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}m`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/** Vertical bars, one per day. */
export function DayBars({ days, value, label, money = false }) {
  const values = days.map(value);
  const max = Math.max(1, ...values);
  const every = Math.ceil(days.length / 10);
  return (
    <div className="day-bars" role="img" aria-label={label}>
      <div className="day-bars-plot">
        {days.map((d, i) => (
          <div key={d.date} className="day-bar" title={`${d.date}: ${money ? "₦" : ""}${values[i].toLocaleString()}`}>
            <span style={{ height: `${(values[i] / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="day-bars-x">
        {days.map((d, i) => <span key={d.date}>{i % every === 0 ? d.label : ""}</span>)}
      </div>
      <span className="day-bars-max">{money ? "₦" : ""}{compact(max)}</span>
    </div>
  );
}

/** Horizontal bars: charges by type. */
export function TypeBars({ byType, labels }) {
  const max = Math.max(1, ...Object.values(byType));
  return (
    <ul className="type-bars">
      {Object.entries(byType).map(([type, n]) => (
        <li key={type}>
          <span className="type-bars-label"><i style={{ background: TYPE_COLORS[type] }} />{labels[type]}</span>
          <span className="type-bars-track"><span style={{ width: `${(n / max) * 100}%`, background: TYPE_COLORS[type] }} /></span>
          <b className="num">{n.toLocaleString()}</b>
        </li>
      ))}
    </ul>
  );
}

/** 7 x 24 grid: when people charge. */
export function HeatMap({ heat }) {
  const max = Math.max(1, ...heat.flat());
  return (
    <div className="heat" role="img" aria-label="Charges by day of the week and hour">
      {heat.map((row, d) => (
        <div key={DAYS[d]} className="heat-row">
          <span className="heat-day">{DAYS[d]}</span>
          {row.map((n, h) => (
            <i key={h} title={`${DAYS[d]} ${String(h).padStart(2, "0")}:00 · ${n} charges`}
              style={{ background: n ? `rgba(240, 112, 63, ${0.15 + 0.85 * (n / max)})` : undefined }} />
          ))}
        </div>
      ))}
      <div className="heat-row heat-axis">
        <span className="heat-day" />
        {Array.from({ length: 24 }, (_, h) => <span key={h}>{h % 3 === 0 ? String(h).padStart(2, "0") : ""}</span>)}
      </div>
    </div>
  );
}

/** Horizontal bars per bay. */
export function BayBars({ bays }) {
  const max = Math.max(1, ...bays.map((b) => b.charges));
  return (
    <ul className="type-bars">
      {bays.map((b) => (
        <li key={b.bay}>
          <span className="type-bars-label">Bay {b.bay}</span>
          <span className="type-bars-track"><span style={{ width: `${(b.charges / max) * 100}%` }} /></span>
          <b className="num">{b.charges}<small className="muted"> · {Math.round(b.minutes / 60)}h</small></b>
        </li>
      ))}
    </ul>
  );
}
