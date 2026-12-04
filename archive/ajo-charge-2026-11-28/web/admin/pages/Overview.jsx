import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { CapsuleRows, Gauge, SmoothLines, SquareColumns, Waves } from "../../shared/components/Charts.jsx";
import { Chip, PotBoxes } from "../../shared/components/ui.jsx";
import { plural } from "../../shared/lib/format.js";
import { useMediaQuery, usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { AlertList } from "../components/Alerts.jsx";
import { ChartCard, Loaded, Metric, PageHeader, Panel, STATUS_TONE } from "../components/common.jsx";

// rows of the Charges card; the last row is regular customers (paid and free)
const MODES = [["paid", "Paid", ["paid"]], ["tab", "Crew Tab", ["tab"]], ["free", "Free Day", ["free"]],
  ["customers", "Customers", ["walkin", "reward"]]];

export default function Overview() {
  usePageTitle("Overview", "Ajo Charge Admin");
  const state = usePolling("/api/admin/overview");
  const wide = useMediaQuery("(min-width: 1024px)");
  const d = state.data;

  return (
    <>
      <PageHeader title="Overview">
        {/* Phones and tablets already have the orange Scan button in the bottom bar. */}
        {wide ? <Link className="btn btn-primary" to="/scan"><Icon name="scan" size={18} />Scan QR code</Link> : null}
      </PageHeader>

      <Loaded state={state} blocks={[340, 340, 300]}>
        {(data) => <OverviewGrid data={data} reload={state.reload} />}
      </Loaded>
    </>
  );
}

function OverviewGrid({ data, reload }) {
  const c = data.charts;
  const kpi = (key) => data.kpis.find((k) => k.key === key);
  const maxTabs = Math.max(1, ...c.tabs.days.map((x) => x.taken));
  const loadDiff = c.load.in_use - c.load.same_time_yesterday;
  const onTime = kpi("ontime").value.replace("%", "");

  return (
    <div className="ov-grid">
      <ChartCard icon="bolt" tone="orange" title="Charges" period="Last 24 hours" className="ov-charges">
        <CapsuleRows
          label="Charges started in the last 24 hours, by payment type and hour"
          rows={MODES.map(([, label, modes]) => ({ label, marks: c.activity.marks.filter((m) => modes.includes(m.mode)).map((m) => m.hour) }))}
        />
        <div className="chart-foot">
          <Metric value={c.activity.total.toLocaleString()} label={`${c.activity.today} since midnight`} icon="bolt" />
          <span className="period">{kpi("busy").value} of bay time used today</span>
        </div>
      </ChartCard>

      <ChartCard icon="charger" tone="night" title="Bays in use" period="Today vs yesterday" className="ov-load">
        <SmoothLines
          label="Bays in use through the day, today and yesterday"
          max={c.load.total}
          yTicks={[c.load.total, Math.round(c.load.total / 2), 0]}
          series={[
            { name: "Yesterday", values: c.load.yesterday, color: "#D8E27C" },
            { name: "Today", values: c.load.today, color: "#F5B843" },
          ]}
        />
        <div className="chart-foot">
          <Metric value={c.load.in_use} unit={` / ${c.load.online}`}
            label={`${loadDiff >= 0 ? "+" : ""}${loadDiff} vs this time yesterday`} icon={loadDiff >= 0 ? "trendUp" : "trendDown"} />
          <div className="legend">
            <span><i style={{ background: "#F5B843" }} />Today</span>
            <span><i style={{ background: "#D8E27C" }} />Yesterday</span>
          </div>
        </div>
      </ChartCard>

      <ChartCard icon="receipt" tone="rose" title="Crew Tab" period="Last 7 days" className="ov-tabs">
        <SquareColumns
          label="Crew Tabs taken each day for the last 7 days"
          columns={c.tabs.days.map((x) => ({
            label: x.label,
            filled: x.taken ? Math.max(1, Math.round((x.taken / maxTabs) * 5)) : 0,
            highlight: x.today,
            title: `${x.day}: ${plural(x.taken, "tab")}, ${x.on_time} repaid on time`,
          }))}
        />
        <div className="chart-foot">
          <Metric value={onTime} unit="%" label="Repaid on time · 30 days" icon="checkCircle" tone="rose" />
          <span className="period">{kpi("tabs").sub} today</span>
        </div>
      </ChartCard>

      <StationCard bays={data.bays} station={c.station} />
      <HealthCard health={c.health} />

      <Panel title="Needs attention" id="alerts" className="ov-alerts" aside={<span>{plural(data.alerts.length, "item")}</span>}>
        <AlertList alerts={data.alerts} onDone={reload} initial={3} />
      </Panel>

      <Panel title="Crews at a glance" id="crews" flush className="ov-crews"
        aside={<Link className="card-link" to="/crews">All crews<Icon name="chevronRight" size={14} /></Link>}>
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 760 }}>
            <thead>
              <tr><th>Crew</th><th>Members</th><th>Paid this week</th><th>Pot</th><th>Next in line</th><th>Status</th></tr>
            </thead>
            <tbody>
              {data.crews.map((cr) => (
                <tr key={cr.id}>
                  <td className="nowrap" style={{ fontWeight: 500 }}>{cr.name}</td>
                  <td className="num">{cr.members} / {cr.size}</td>
                  <td className="num">{cr.paid_week}</td>
                  <td>
                    <div className="row" style={{ gap: 8 }}>
                      <PotBoxes filled={Math.max(0, cr.pot_free)} total={data.settings.free_day_charges} mini />
                      <span className="muted xsmall nowrap">{cr.pot_free < 0 ? `owes ${-cr.pot_free}` : `${cr.pot_free} saved`} · {cr.pot_progress}/{cr.rate}</span>
                    </div>
                  </td>
                  <td>{cr.next_up || <span className="muted">Nobody at target yet</span>}</td>
                  <td><Chip tone={STATUS_TONE[cr.level]}>{cr.status}</Chip></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

const BAY_STATE = { charging: "charging", idle: "idle", offline: "offline" };

/** Sage feature card: every bay as a chip, plus a gauge of how many online bays are charging. */
function StationCard({ bays, station }) {
  const load = station.pct >= 70 ? "Busy" : station.pct >= 30 ? "Steady" : "Quiet";
  return (
    <section className="card sage station-card ov-station" aria-label="Station load">
      <div className="bay-chips">
        {bays.map((b) => {
          const cls = b.status === "charging" && (b.mode === "free" || b.mode === "reward") ? "charging free" : BAY_STATE[b.status];
          return (
            <Link key={b.id} to="/chargers" className={`bay-dot ${cls}`}
              title={`Bay ${b.id}: ${b.status}${b.driver ? ` · ${b.driver}` : ""}`} aria-label={`Bay ${b.id}, ${b.status}`}>
              {b.id}
            </Link>
          );
        })}
      </div>
      <div className="station-mid">
        <Gauge value={station.pct} label="In use now" />
        <Waves height={60} />
      </div>
      <div className="station-foot">
        <h2>{load} load{station.offline ? ` · ${plural(station.offline, "bay")} offline` : ""}</h2>
        <p>{station.in_use} of {station.online} online bays charging</p>
      </div>
    </section>
  );
}

/** Wellness-style card: share of crew drivers at the weekly target. */
function HealthCard({ health }) {
  const status = health.score >= 80 ? "Strong week" : health.score >= 60 ? "Steady week" : "Needs a push";
  const delta = health.previous == null ? null : health.score - health.previous;
  return (
    <section className="card health-card ov-health" aria-label="Crew health">
      <div className="health-top">
        <h2>Crew health</h2>
        <div className="health-score">
          <b className="score">{health.score}</b>
          <span className="score-title">{status}</span>
          <span className="score-sub">
            {delta == null ? "Drivers at the weekly target" : `${delta >= 0 ? "+" : ""}${delta} vs last week`}
          </span>
        </div>
      </div>
      <Waves height={90} />
      <div className="health-foot">
        <div className="stat"><span>On target</span><b>{health.on_target}/{health.drivers}</b></div>
        <Link className="insights" to="/crews"><span className="circle"><Icon name="grid" size={18} /></span>Insights</Link>
        <div className="stat right"><span>Free Days this week</span><b>{health.free_days_week}</b></div>
      </div>
    </section>
  );
}
