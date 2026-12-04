import { Link } from "react-router-dom";
import { useMediaQuery, usePageTitle } from "../../shared/lib/hooks.js";
import Icon from "../../shared/components/Icon.jsx";
import {
  ChargeList, ChargingNow, CrewPotCard, DaysCard, FreeDayHero, TabTeaser, WaitingCard, WeekGauge,
} from "../components/Cards.jsx";
import { PassCard } from "../components/ChargePass.jsx";
import { useDriver } from "../session.jsx";

export default function Home() {
  usePageTitle("Home", "Ajo Charge Driver");
  const d = useDriver();
  // Desktop shows the QR code as a card; phones use the QR button in the header instead.
  const wide = useMediaQuery("(min-width: 900px)");
  const seeAll = <Link className="card-link" to="/account">All charges<Icon name="chevronRight" size={14} /></Link>;

  if (!d.crew) {
    return (
      <>
        <h1 className="sr-only">Home</h1>
        <div className="d-grid">
          <div className="d-col">
            <WaitingCard driver={d.driver} days={d.waiting_days} />
            <ChargeList charges={d.charges} limit={5} more={seeAll} />
          </div>
          <div className="d-col">
            {wide ? <PassCard driver={d.driver} /> : null}
            <HowItWorks settings={d.settings} />
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className="sr-only">Home</h1>
      <ChargingNow charges={d.charges} />
      <div className="d-grid">
        <div className="d-col">
          <FreeDayHero crew={d.crew} week={d.week} freeDay={d.free_day} crewSize={d.settings.crew_size} />
          <DaysCard days={d.days} week={d.week} />
          <ChargeList charges={d.charges} limit={4} more={seeAll} />
        </div>
        <div className="d-col">
          {wide ? <PassCard driver={d.driver} /> : null}
          <WeekGauge week={d.week} />
          <CrewPotCard crew={d.crew} settings={d.settings} week={d.week} season={d.season} />
          <TabTeaser tab={d.tab} />
          <HowItWorks settings={d.settings} rate={d.crew.rate} />
        </div>
      </div>
    </>
  );
}

function HowItWorks({ settings, rate }) {
  const steps = [
    ["users", "Charge with your crew", `Every ${rate || settings.launch_rate} paid charges by anyone in your crew add 1 free charge to the pot.`],
    ["gift", "Pot pays a Free Day", `${settings.free_day_charges} free charges make a Free Charge Day for the next driver in line.`],
    ["calendar", "Stay on target", `Make ${settings.weekly_target} paid charges in 7 days to keep your turn.`],
  ];
  return (
    <section className="card" aria-labelledby="how-h">
      <div className="card-head"><h2 id="how-h">How Ajo works</h2></div>
      <ol className="how-list">
        {steps.map(([icon, title, text]) => (
          <li key={title}>
            <span className="how-icon"><Icon name={icon} size={18} /></span>
            <div className="stack-sm">
              <b className="small" style={{ fontWeight: 500 }}>{title}</b>
              <span className="muted small">{text}</span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
