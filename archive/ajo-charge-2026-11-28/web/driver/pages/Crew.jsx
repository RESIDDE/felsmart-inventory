import { Avatar, Chip, ProgressBar } from "../../shared/components/ui.jsx";
import Icon from "../../shared/components/Icon.jsx";
import { seasonText } from "../../shared/lib/format.js";
import { usePageTitle } from "../../shared/lib/hooks.js";
import { WaitingCard } from "../components/Cards.jsx";
import { useDriver } from "../session.jsx";

const STATUS = {
  "On track": "good",
  New: "neutral",
  Close: "warn",
  "At risk": "warn",
};

export default function Crew() {
  usePageTitle("My crew", "Ajo Charge Driver");
  const d = useDriver();

  if (!d.crew) {
    return (
      <>
        <h1 className="sr-only">My crew</h1>
        <WaitingCard driver={d.driver} days={d.waiting_days} />
      </>
    );
  }

  const c = d.crew;
  const s = d.settings;
  return (
    <>
      <section className="card crew-summary" aria-labelledby="crew-h">
        <div className="chart-head">
          <div className="card-title">
            <span className="icon-tile orange"><Icon name="users" size={24} /></span>
            <div className="stack-sm">
              <h1 id="crew-h">{c.name}</h1>
              <span className="period">{c.members} of {s.crew_size} drivers</span>
            </div>
          </div>
          <span className="chip chip-neutral season-chip"><Icon name="calendar" size={14} />{seasonText(d.season)}</span>
        </div>
        <div className="stat-row">
          <div className="stat"><b className="num">{c.charges_this_week}</b><span>Crew charges this week</span></div>
          <div className="stat"><b className="num">{c.free_days_this_week}</b><span>Free Days this week</span></div>
          <div className="stat"><b className="num">#{c.my_position}</b><span>Your place in line</span></div>
        </div>
      </section>

      <div className="d-grid">
        <div className="d-col">
          <section className="card flush" aria-labelledby="line-h">
            <div className="card-head">
              <h2 id="line-h">Line order and last 7 days</h2>
              <span className="muted small">Target {s.weekly_target} paid charges</span>
            </div>
            <ol className="list">
              {c.rotation.map((m) => (
                <li key={m.id} className={`list-row member-row${m.me ? " is-me" : ""}`}>
                  <span className="member-pos num">{m.position}</span>
                  <Avatar initials={m.initials} tone={m.has_free_day ? "mint" : m.me ? "ink" : ""} />
                  <div className="grow stack" style={{ gap: 6 }}>
                    <div className="between" style={{ gap: 8 }}>
                      <span className="strong small">{m.short}{m.me ? " (you)" : ""}</span>
                      <span className="xsmall ink-2 num">{m.rolling}/{s.weekly_target}</span>
                    </div>
                    <ProgressBar value={m.rolling} max={s.weekly_target} thin tone={m.status === "At risk" ? "warn" : ""}
                      label={`${m.short}: ${m.rolling} of ${s.weekly_target}`} />
                  </div>
                  {m.has_free_day
                    ? <Chip tone="strong">Free Day</Chip>
                    : <Chip tone={STATUS[m.status]}>{m.status}</Chip>}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="d-col">
          <section className="card" aria-labelledby="rules-h">
            <div className="card-head"><h2 id="rules-h">How your crew's pot works</h2></div>
            <ul className="how-list">
              <li>
                <span className="how-icon"><Icon name="bolt" size={18} /></span>
                <span className="small ink-2">Every <b>{c.rate} paid charges</b> by anyone in the crew adds 1 free charge to the pot.</span>
              </li>
              <li>
                <span className="how-icon"><Icon name="gift" size={18} /></span>
                <span className="small ink-2"><b>{s.free_day_charges} free charges</b> make a Free Charge Day. It goes to whoever has waited longest.</span>
              </li>
              <li>
                <span className="how-icon"><Icon name="calendar" size={18} /></span>
                <span className="small ink-2">You need <b>{s.weekly_target} paid charges</b> in the last 7 days to qualify. Below that, the line skips you but you keep your place.</span>
              </li>
              <li>
                <span className="how-icon"><Icon name="users" size={18} /></span>
                <span className="small ink-2">
                  {c.full
                    ? <>Full Crew Bonus is on: if all {s.crew_size} of you hit the target in a calendar week, the crew earns an extra Free Day.</>
                    : <>A full crew of {s.crew_size} earns a bonus Free Day in any week everyone hits the target.</>}
                </span>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
