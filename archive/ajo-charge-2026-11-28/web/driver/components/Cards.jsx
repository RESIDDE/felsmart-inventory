// The cards that make up the driver home page.
import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { ChartCard, Metric } from "../../shared/components/ChartCard.jsx";
import { Gauge, SquareColumns, Waves } from "../../shared/components/Charts.jsx";
import { Chip, PotBoxes, ProgressBar } from "../../shared/components/ui.jsx";
import { batteryRange, naira, pct, perPct, plural, seasonText } from "../../shared/lib/format.js";

/** Free Charge Day if one is ready, otherwise the driver's place in the crew's line. */
export function FreeDayHero({ crew, week, freeDay, crewSize }) {
  const me = crew.rotation.find((r) => r.me);
  const short = week.target - week.rolling;
  const eligible = short <= 0;

  return (
    <section className="card hero-card" aria-label="Free Charge Day">
      <div className="chart-head">
        <div className="card-title">
          <span className="icon-tile orange"><Icon name={freeDay ? "gift" : "bolt"} size={24} /></span>
          <h2>{freeDay ? "Free Charge Day" : "Your place in line"}</h2>
        </div>
        <span className="period">{crew.name} · {crew.members} of {crewSize}</span>
      </div>

      <div className="hero-body">
        {freeDay ? (
          <>
            <span className="score">{freeDay.left}<small> free {freeDay.left === 1 ? "charge" : "charges"} left</small></span>
            <p className="hero-sub">
              {freeDay.in_use_today ? "Use the rest today." : `Use it on any one day before ${freeDay.expires}.`}{" "}
              Tell the attendant it's your Free Day.
            </p>
          </>
        ) : (
          <>
            <span className="score">#{me.position}<small> of {crew.members}</small></span>
            <p className="hero-sub">
              {eligible
                ? "You qualify. Each time the pot fills, the first qualifying driver in line gets the Free Day."
                : `${plural(short, "more paid charge", "more paid charges")} in 7 days to qualify. Until then the line skips you, but you keep your place.`}
            </p>
          </>
        )}
      </div>

      <div className="stack" style={{ gap: 12 }}>
        <span className="period">Line order</span>
        <ol className="line-chips">
          {crew.rotation.map((r) => {
            const cls = r.me ? "me" : r.has_free_day ? "ready" : r.rolling < week.target && r.status !== "New" ? "skip" : "";
            return (
              <li key={r.id} className={`line-chip ${cls}`} title={`${r.name}: ${r.rolling}/${week.target}`}>
                <span className="line-chip-circle">{r.initials}</span>
                <span>{r.has_free_day ? "Free Day" : r.me ? "You" : `#${r.position}`}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

/** Sage gauge card: progress toward the weekly target. */
export function WeekGauge({ week }) {
  const short = week.target - week.rolling;
  return (
    <section className="card sage gauge-card" aria-label="Weekly target">
      <div className="between">
        <span className="gauge-card-title">Weekly target</span>
        <span className="period" style={{ color: "rgba(255,255,255,0.7)" }}>Last 7 days</span>
      </div>
      <div className="gauge-wrap">
        <Gauge value={pct(week.rolling, week.target)} label="Paid charges" />
        <Waves height={46} />
      </div>
      <div className="gauge-card-foot">
        <h2>{week.rolling} of {week.target} paid charges</h2>
        <p>{short <= 0 ? "You're on target and keep your turn." : `${plural(short, "more charge")} to keep your turn for the Free Day.`}</p>
      </div>
    </section>
  );
}

/** Stacked squares: the driver's charges each day for the last 7 days. */
export function DaysCard({ days, week }) {
  return (
    <ChartCard icon="calendar" tone="night" title="My charges" period="Last 7 days" className="days-card">
      <SquareColumns
        label="Your charges each day for the last 7 days"
        columns={days.map((x) => ({
          label: x.label,
          filled: Math.min(5, x.paid),
          extra: Math.min(5 - Math.min(5, x.paid), x.free),
          highlight: x.today,
          title: `${x.day}: ${plural(x.paid, "paid charge")}${x.free ? `, ${x.free} free` : ""}`,
        }))}
      />
      <div className="chart-foot">
        <Metric value={week.rolling} label="paid charges in 7 days" icon="bolt" />
        <div className="legend">
          <span><i style={{ background: "#F5B843" }} />Paid</span>
          <span><i style={{ background: "#D8E27C" }} />Free Day</span>
        </div>
      </div>
    </ChartCard>
  );
}

export function CrewPotCard({ crew, settings, week, season }) {
  const { pot_free: free, pot_progress: progress, rate } = crew;
  let text;
  if (free < 0) text = <>The pot owes {plural(-free, "free charge")} after a missed Crew Tab.</>;
  else if (free >= settings.free_day_charges)
    text = <>{free} free charges saved. Waiting for a driver in line to reach {week.target} paid charges.</>;
  else text = <><b>{free} of {settings.free_day_charges}</b> free charges saved toward the next Free Day.</>;

  return (
    <ChartCard icon="users" tone="amber" title="Crew pot" period={`1 free per ${rate} paid`} className="pot-card">
      <div className="pot-row">
        <PotBoxes filled={Math.max(0, free)} total={settings.free_day_charges} />
        <p className="small ink-2">{text}</p>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <ProgressBar value={progress} max={rate} label="Progress to the next free charge" />
        <span className="muted xsmall">{progress} of {rate} crew charges toward the next free charge</span>
      </div>
      {season ? (
        <span className="chip chip-neutral season-chip">
          <Icon name="calendar" size={14} />{seasonText(season)}
        </span>
      ) : null}
    </ChartCard>
  );
}

/** Short Crew Tab summary for the home page, linking to the full Crew Tab page. */
export function TabTeaser({ tab }) {
  if (tab.open?.charging) {
    return (
      <section className="card tab-teaser due" aria-label="Crew Tab">
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">Crew Tab</span>
          <span className="big" style={{ fontSize: 30 }}>Charging now</span>
          <span className="small ink-2">
            {naira(tab.open.rate)} for every 1% your battery goes up. The amount is set when the charge ends.
          </span>
        </div>
        <Link className="btn btn-sm" to="/tab">Open<Icon name="chevronRight" size={16} /></Link>
      </section>
    );
  }
  if (tab.open) {
    const overdue = tab.open.status === "overdue";
    return (
      <section className={`card tab-teaser ${overdue ? "bad" : "due"}`} aria-label="Crew Tab">
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">{overdue ? "Crew Tab overdue" : "Crew Tab"}</span>
          <span className="big" style={{ fontSize: 30 }}>{naira(tab.open.amount)}</span>
          <span className="small ink-2">{overdue ? "Overdue. Pay now to clear it." : "Due tonight. Repay before 11:59 pm."}</span>
        </div>
        <Link className="btn btn-dark" to="/tab">Repay</Link>
      </section>
    );
  }
  return (
    <section className="card tab-teaser" aria-label="Crew Tab">
      <div className="card-title" style={{ alignItems: "flex-start" }}>
        <span className="icon-tile rose sm"><Icon name="card" size={20} /></span>
        <div className="stack" style={{ gap: 6 }}>
          <div className="row wrap">
            <h2 className="title" style={{ fontSize: 18 }}>Crew Tab</h2>
            <Chip tone={tab.allowed ? "good" : "neutral"}>{tab.allowed ? "Available" : "Not available"}</Chip>
          </div>
          <span className="small ink-2">{tab.allowed ? "Take a charge now and pay by midnight." : tab.reason}</span>
        </div>
      </div>
      <Link className="btn btn-sm" to="/tab">Open<Icon name="chevronRight" size={16} /></Link>
    </section>
  );
}

const MODE_TONE = { paid: "neutral", free: "good", tab: "warn", walkin: "neutral" };

export function ChargeList({ charges, limit, title = "Recent charges", more }) {
  const list = limit ? charges.slice(0, limit) : charges;
  return (
    <section className="card flush" aria-labelledby="charges-h">
      <div className="card-head">
        <h2 id="charges-h">{title}</h2>
        {more}
      </div>
      {list.length ? (
        <ul className="list">
          {list.map((c) => (
            <li key={c.id} className="list-row">
              <span className={`list-icon${c.live ? " live" : ""}`}><Icon name={c.live ? "bolt" : "charger"} size={18} /></span>
              <div className="grow stack-sm">
                <span className="small" style={{ fontWeight: 500 }}>{c.day} · {c.time}</span>
                <span className="muted xsmall">
                  Bay {c.bay}{c.start_pct != null ? ` · ${batteryRange(c.start_pct, c.end_pct)}` : ""}
                  {c.gained != null ? ` (+${c.gained}%)` : ""} · {c.live ? `charging now, ${c.minutes} min` : `${c.minutes} min`}
                </span>
              </div>
              <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                <span className="small num" style={{ fontWeight: 500 }}>
                  {c.mode === "free" ? "Free" : c.live ? perPct(c.rate) : naira(c.amount)}
                </span>
                <Chip tone={MODE_TONE[c.mode]}>{c.label}</Chip>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small" style={{ padding: "0 24px 24px" }}>No charges yet.</p>
      )}
    </section>
  );
}

export function ChargingNow({ charges }) {
  const live = charges.find((c) => c.live);
  if (!live) return null;
  return (
    <div className="charging-now" role="status">
      <span className="live-dot" aria-hidden="true" />
      <span>
        <b>Charging now on Bay {live.bay}</b>{live.start_pct != null ? ` · started at ${live.start_pct}%` : ""} · {live.minutes} min so far
        · {live.label}{live.mode === "free" ? "" : ` · ${perPct(live.rate)}`}
      </span>
    </div>
  );
}

export function WaitingCard({ driver, days }) {
  return (
    <section className="card waiting-card">
      <span className="icon-tile amber"><Icon name="clock" size={24} /></span>
      <div className="stack" style={{ gap: 8 }}>
        <h2 className="title">You're on the waiting list</h2>
        <p className="ink-2">
          Felsmart will place you in a crew soon{days ? ` (you've been waiting ${plural(days, "day")})` : ""}. Once you
          join, every paid charge you make fills your crew's pot, and you get your turn at a Free Charge Day.
        </p>
        <span className="muted small">Plate {driver.plate} · {driver.phone}</span>
      </div>
    </section>
  );
}
