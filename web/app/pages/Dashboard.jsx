// The Dashboard: everything going on in one business at a glance, in the dashboard's own style: headline cards, the
// sales trend as smooth lines, money in by week as square columns, the business's stock on a sage feature card with a
// gauge, this month's money in and out, what needs attention, the latest sales and a top list.
// Every card opens the page it summarises.
import { Link, useNavigate } from "react-router-dom";
import { Gauge, SquareColumns, TrendLines, Waves } from "../../shared/components/Charts.jsx";
import Icon from "../../shared/components/Icon.jsx";
import { date, naira, nairaShort, plural } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../business.jsx";
import { Loaded, PageHeader, StatusChip } from "../components/common.jsx";
import { useStaff } from "../session.jsx";

const monthName = (ym) => new Date(`${ym}-01T12:00:00`).toLocaleString("en-GB", { month: "long" });

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** "+24% vs last month" (or nothing to compare with). */
function change(now, before) {
  if (!before) return now ? "first sales in this window" : "nothing yet";
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct >= 0 ? "+" : ""}${pct}% vs last month`;
}

export default function Dashboard() {
  const biz = useBiz();
  const staff = useStaff();
  usePageTitle(`Dashboard · ${biz.name}`);
  const state = usePolling(biz.api("/dashboard"), 60000);
  return (
    <>
      <PageHeader title="Dashboard">
        <Link className="btn" to={biz.to("/proformas?new=1")}><Icon name="clipboard" size={18} />New proforma</Link>
        <Can page="sales" action="add"><Link className="btn btn-primary" to={biz.to("/sales?new=1")}><Icon name="plus" size={18} />New sale</Link></Can>
      </PageHeader>
      <Loaded state={state} blocks={[130, 360, 320]}>
        {(d) => (
          <>
            <p className="page-intro dash-hello">
              {greeting()}{staff?.name ? `, ${staff.name.split(" ")[0]}` : ""}. Here's <b>{biz.name}</b> today, {date(d.today)}.
              Open any card to go to its page.
            </p>
            <DashboardGrid d={d} />
          </>
        )}
      </Loaded>
    </>
  );
}

function DashboardGrid({ d }) {
  const biz = useBiz();
  const to = (l) => biz.to(`/${l.page}${l.query ? `?${l.query}` : ""}`);
  return (
    <>
      <div className="dash-stats">
        {d.tiles.map((t, i) => <StatCard key={t.key} tile={t} to={to(t.link)} lead={i === 0} />)}
      </div>
      <div className="dash-grid">
        <SalesCard d={d} to={to({ page: "sales" })} />
        {d.feature ? <FeatureCard f={d.feature} to={to} /> : null}
        <MoneyInCard d={d} to={to({ page: "sales" })} />
        <MonthCard d={d} to={to({ page: "expenses" })} />
        <AttentionCard items={d.attention} to={to} />
        <RecentCard recent={d.recent} to={to} />
        {d.top ? <TopCard top={d.top} to={to} /> : null}
      </div>
    </>
  );
}

/** A whole card that opens a page: clicks anywhere on it go there, except on its own links and buttons. */
function useCardLink(path) {
  const navigate = useNavigate();
  return {
    className: "dash-link",
    onClick: (e) => { if (!e.target.closest("a, button")) navigate(path); },
  };
}

function CardHead({ icon, tone, title, period, to }) {
  return (
    <div className="chart-head">
      <Link to={to} className="card-title dash-title">
        <span className={`icon-tile ${tone || ""}`}><Icon name={icon} size={24} /></span>
        <h2>{title}</h2>
        <Icon name="chevronRight" size={18} className="dash-go" />
      </Link>
      {period ? <span className="period">{period}</span> : null}
    </div>
  );
}

function Metric({ value, label, icon, tone }) {
  return (
    <div className="metric">
      <span className="big">{value}</span>
      <span className={`metric-label${tone ? ` ${tone}` : ""}`}>{icon ? <Icon name={icon} size={15} /> : null}{label}</span>
    </div>
  );
}

// ---------------------------------------------------------------- headline cards

function StatCard({ tile: t, to, lead }) {
  const value = t.format === "money" ? nairaShort(t.value) : t.format === "pct" ? `${t.value}%` : Number(t.value).toLocaleString("en-NG");
  return (
    <Link to={to} className={`card dash-stat${lead ? " lead" : ""}${t.tone ? ` ${t.tone}` : ""}`} title={t.format === "money" ? naira(t.value) : undefined}>
      <div className="between">
        <span className={`icon-tile sm ${lead ? "accent" : ""}`}><Icon name={t.icon} size={20} /></span>
        <span className="dash-arrow"><Icon name="arrowRight" size={16} /></span>
      </div>
      <span className="dash-stat-label">{t.label}</span>
      <b className="dash-stat-value">{value}</b>
      <small>{t.sub}</small>
    </Link>
  );
}

// ---------------------------------------------------------------- charts

function SalesCard({ d, to }) {
  const card = useCardLink(to);
  const m = d.money;
  const up = m.invoiced_month >= m.invoiced_last;
  return (
    <section className={`card chart-card dash-sales ${card.className}`} onClick={card.onClick} aria-label="Sales">
      <CardHead icon="tag" tone="accent" title="Sales" period={`Last ${d.trend.months.length} months`} to={to} />
      <TrendLines months={d.trend.months} label="Sales invoiced and money collected each month"
        format={(n, full) => (full ? naira(n) : nairaShort(n))}
        series={[{ name: "Invoiced", values: d.trend.invoiced, color: "var(--accent)" },
          { name: "Collected", values: d.trend.collected, color: "var(--lime)" }]} />
      <div className="chart-foot">
        <Metric value={nairaShort(m.invoiced_month)} icon={up ? "trendUp" : "trendDown"}
          label={`${plural(m.count_month, "sale")} in ${monthName(d.trend.months.at(-1))} · ${change(m.invoiced_month, m.invoiced_last)}`} />
        <div className="legend">
          <span><i style={{ background: "var(--accent)" }} />Invoiced</span>
          <span><i style={{ background: "var(--lime)" }} />Collected</span>
        </div>
      </div>
    </section>
  );
}

function MoneyInCard({ d, to }) {
  const card = useCardLink(to);
  const max = Math.max(1, ...d.weeks.map((w) => w.amount));
  const m = d.money;
  return (
    <section className={`card chart-card dash-money ${card.className}`} onClick={card.onClick} aria-label="Money in">
      <CardHead icon="banknote" tone="amber" title="Money in" period={`Last ${d.weeks.length} weeks`} to={to} />
      <SquareColumns label="Payments received each week"
        columns={d.weeks.map((w) => ({
          label: new Date(`${w.start}T12:00:00`).toLocaleString("en-GB", { day: "numeric", month: "short" }),
          filled: w.amount ? Math.max(1, Math.round((w.amount / max) * 5)) : 0,
          highlight: w.current,
          title: `Week of ${date(w.start)}: ${naira(w.amount)}`,
        }))} />
      <div className="chart-foot">
        <Metric value={nairaShort(m.collected_month)} icon="checkCircle" label={`collected in ${monthName(d.trend.months.at(-1))}`} />
        {m.collection_rate !== null ? <span className="period">{m.collection_rate}% of the last 90 days' sales paid</span> : null}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- the business's stock: sage feature card

function FeatureCard({ f, to }) {
  const card = useCardLink(to({ page: f.page }));
  return (
    <section className={`card sage feature-card dash-feature ${card.className}`} onClick={card.onClick} aria-label={f.title}>
      <div className="between">
        <Link to={to({ page: f.page })} className="feature-title">{f.title}<Icon name="chevronRight" size={16} /></Link>
        <span className="feature-count">{plural(f.dots.length, "item")}</span>
      </div>
      <div className="feature-body">
      {f.dots.length ? (
        <div className="feature-dots">
          {f.dots.map((x) => (
            <Link key={x.id} to={to(x.link)} className={`feature-dot dot-${x.state}`} title={x.title} aria-label={x.title}>{x.label}</Link>
          ))}
        </div>
      ) : <p className="feature-empty">Nothing here yet.</p>}
      <div className="feature-legend">
        {f.legend.map(([state, label]) => <span key={state}><i className={`dot-${state}`} />{label}</span>)}
      </div>
      </div>
      <div className="station-mid">
        <Gauge value={f.gauge.value} label={f.gauge.label} />
        <Waves height={46} />
      </div>
      <div className="station-foot">
        <h2>{f.headline}</h2>
        <p>{f.sub}</p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- this month's money in and out

function MonthCard({ d, to }) {
  const card = useCardLink(to);
  const m = d.money;
  const net = m.collected_month - m.spent_month;
  const before = m.collected_last - m.spent_last;
  const month = monthName(d.trend.months.at(-1));
  return (
    <section className={`card health-card dash-month ${card.className}`} onClick={card.onClick} aria-label={`${month} so far`}>
      <div className="health-top">
        <h2>{month} so far</h2>
        <div className="health-score">
          <b className={`score${net < 0 ? " neg" : ""}`} title={naira(net)}>{net < 0 ? "−" : ""}{nairaShort(Math.abs(net))}</b>
          <span className="score-title">{net >= 0 ? "More in than out" : "More out than in"}</span>
          <span className="score-sub">{before || net ? `${net - before >= 0 ? "+" : "−"}${nairaShort(Math.abs(net - before))} vs ${monthName(d.trend.months.at(-2))}` : "Nothing yet this month"}</span>
        </div>
      </div>
      <Waves height={80} />
      {m.categories.length ? (
        <p className="month-cats small muted">Biggest costs: {m.categories.map((c) => `${c.category} ${nairaShort(c.amount)}`).join(" · ")}</p>
      ) : null}
      <div className="health-foot">
        <div className="stat"><span>Money in</span><b>{nairaShort(m.collected_month)}</b></div>
        <Link className="insights" to={to}><span className="circle"><Icon name="wallet" size={18} /></span>Expenses</Link>
        <div className="stat right"><span>Money out</span><b>{nairaShort(m.spent_month)}</b></div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- lists

function AttentionCard({ items, to }) {
  return (
    <section className="card dash-attention" aria-labelledby="att-h">
      <div className="card-head">
        <div className="card-title"><span className="icon-tile sm rose"><Icon name="alert" size={20} /></span><h2 id="att-h">Needs attention</h2></div>
        <span className="period">{items.length ? plural(items.length, "item") : "all clear"}</span>
      </div>
      {items.length ? (
        <ul className="att-list">
          {items.map((a, i) => (
            <li key={i}>
              <Link to={to(a.link)} className={`att-item ${a.tone}`}>
                <span className="att-mark"><Icon name={a.tone === "bad" ? "alert" : "clock"} size={16} /></span>
                <span className="grow stack-sm"><b>{a.title}</b>{a.detail ? <span className="small muted">{a.detail}</span> : null}</span>
                <Icon name="chevronRight" size={16} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="att-clear"><Icon name="checkCircle" size={22} /><span>Nothing overdue or running out. All clear.</span></div>
      )}
    </section>
  );
}

function RecentCard({ recent, to }) {
  return (
    <section className="card flush dash-recent" aria-labelledby="recent-h">
      <div className="card-head">
        <div className="card-title"><span className="icon-tile sm"><Icon name="receipt" size={20} /></span><h2 id="recent-h">Latest sales</h2></div>
        <Link className="card-link" to={to({ page: "sales" })}>All sales<Icon name="chevronRight" size={14} /></Link>
      </div>
      {recent.length ? (
        <ul className="recent-list">
          {recent.map((s) => (
            <li key={s.id}>
              <Link to={to({ page: "sales", query: `sale=${s.id}` })} className="recent-item">
                <span className="grow stack-sm">
                  <b>{s.customer_name}</b>
                  <span className="small muted">{s.invoice_no} · {date(s.sold_on)} · {s.summary}</span>
                </span>
                <span className="stack-sm right">
                  <b className="num">{naira(s.total)}</b>
                  <StatusChip state={s.state} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="muted small" style={{ padding: "0 24px 24px" }}>No sales yet.</p>}
    </section>
  );
}

function TopCard({ top, to }) {
  const max = Math.max(1, ...top.rows.map((r) => r.value));
  return (
    <section className="card dash-top" aria-labelledby="top-h">
      <div className="card-head">
        <div className="card-title"><span className="icon-tile sm accent"><Icon name="star" size={20} /></span><h2 id="top-h">{top.title}</h2></div>
        <span className="period">{top.period}</span>
      </div>
      {top.rows.length ? (
        <ul className="cat-bars">
          {top.rows.map((r) => (
            <li key={r.label}>
              <Link to={to(top.link)} className="cat-bar">
                <span className="between"><span className="small">{r.label}</span><b className="num small">{nairaShort(r.value)}</b></span>
                <span className="cat-track"><span style={{ width: `${Math.max(3, (100 * r.value) / max)}%` }} /></span>
                <span className="xsmall muted">{r.sub}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <span className="muted small">Nothing yet for {top.period.toLowerCase()}.</span>}
    </section>
  );
}
