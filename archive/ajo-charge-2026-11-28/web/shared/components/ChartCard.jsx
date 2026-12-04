import Icon from "./Icon.jsx";

/** Card with an icon tile, a title and a period label (the dashboard's Activity / Sleep / Heart card style). */
export function ChartCard({ icon, tone = "", title, period, className = "", children }) {
  return (
    <section className={`card chart-card ${className}`} aria-label={title}>
      <div className="chart-head">
        <div className="card-title">
          <span className={`icon-tile ${tone}`}><Icon name={icon} size={24} /></span>
          <h2>{title}</h2>
        </div>
        {period ? <span className="period">{period}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** A big number with a small label under it. */
export function Metric({ value, unit, label, icon, tone }) {
  return (
    <div className="metric">
      <span className="big">{value}{unit ? <small>{unit}</small> : null}</span>
      <span className={`metric-label${tone ? ` ${tone}` : ""}`}>{icon ? <Icon name={icon} size={15} /> : null}{label}</span>
    </div>
  );
}
