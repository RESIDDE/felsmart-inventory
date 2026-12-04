// The public website: what Ajo Charge is, how it works and what it costs.
// Numbers (rules and prices) come from the live settings, so the page never disagrees with the app.
import { useEffect, useRef, useState } from "react";
import Icon from "../shared/components/Icon.jsx";
import { api } from "../shared/lib/api.js";
import { naira } from "../shared/lib/format.js";
import { Phone, ScreenCharges, ScreenHome, ScreenJoin, ScreenPass, ScreenPot, ScreenTab, ScreenTarget, StampCard } from "./Phones.jsx";
import { reducedMotion, useActiveStep, useNavTone, useReveal, useScrollProgress } from "./scroll.js";

// Used until the live numbers load (and if the API can't be reached).
const FALLBACK = {
  settings: {
    launch_rate: 6, standard_rate: 8, free_day_charges: 3, weekly_target: 15, crew_size: 6, tab_min_members: 4,
    tab_limit: 1, tab_trusted_limit: 2, trusted_after_days: 30, suspension_days: 30, max_defaults: 2,
    free_day_valid_days: 7, season_weeks: 13, customer_reward_every: 5, customer_reward_expiry_days: 90,
  },
  prices: { driver: 300, customer: 400 },
};

const NAV = [["#how", "How it works"], ["#station", "At the station"], ["#crew-tab", "Crew Tab"], ["#pricing", "Prices"],
  ["#customers", "Customers"], ["#faq", "FAQ"]];

export default function Landing() {
  const [info, setInfo] = useState(FALLBACK);
  useEffect(() => {
    api.get("/api/public/info")
      .then((d) => setInfo({ settings: { ...FALLBACK.settings, ...d.settings }, prices: d.prices || FALLBACK.prices }))
      .catch(() => {});
  }, []);
  useReveal();
  const s = info.settings;
  const p = info.prices;

  return (
    <div className="lp">
      <Nav />
      <main id="main">
        <Hero s={s} p={p} />
        <Statement />
        <Ways s={s} p={p} />
        <HowItWorks s={s} p={p} />
        <Station p={p} />
        <Fairness s={s} />
        <Seasons s={s} />
        <Customers s={s} p={p} />
        <Join s={s} p={p} />
        <Faq s={s} p={p} />
        <CrewCta />
      </main>
      <Footer />
    </div>
  );
}

// ---------------------------------------------------------------- nav

function Nav() {
  const tone = useNavTone();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className={`lp-nav-wrap ${tone}`}>
      <nav className="lp-nav" aria-label="Main">
        <a className="lp-nav-logo" href="/" aria-label="Felsmart Ajo Charge home">
          <img src="/brand/felsmart-logo.png" alt="" width="1600" height="197" />
          <span>Ajo Charge</span>
        </a>
        <div className="lp-nav-links">
          {NAV.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
        </div>
        <a className="lp-btn lp-btn-primary lp-btn-sm" href="/driver/signin">Driver sign in</a>
        <button type="button" className="lp-nav-menu" aria-expanded={open} aria-controls="lp-menu"
          aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
          <Icon name={open ? "x" : "menu"} size={20} />
        </button>
      </nav>
      {open ? (
        <div id="lp-menu" className="lp-menu">
          {NAV.map(([href, label]) => <a key={href} href={href} onClick={() => setOpen(false)}>{label}</a>)}
          <a href="/admin/signin" onClick={() => setOpen(false)}>Staff sign in</a>
        </div>
      ) : null}
    </header>
  );
}

// ---------------------------------------------------------------- hero

function Hero({ s, p }) {
  return (
    <section className="lp-sec lp-dark lp-hero" data-nav="dark" aria-labelledby="hero-title">
      <div className="lp-wrap lp-center">
        <p className="lp-eyebrow lp-reveal">Crew charging by Felsmart</p>
        <h1 id="hero-title" className="lp-h1 lp-reveal">Charge together.<br />Ride free.</h1>
        <p className="lp-sub lp-reveal">
          Join a crew of {s.crew_size} drivers at the Felsmart station. Every paid charge fills your crew's pot, the pot
          pays out Free Charge Days, and Crew Tab covers you when cash is short.
        </p>
        <div className="lp-actions lp-reveal">
          <a className="lp-btn lp-btn-primary" href="/driver/signin">Open the driver app</a>
          <a className="lp-link" href="#how">See how it works <span aria-hidden="true">›</span></a>
        </div>
      </div>
      <div className="lp-wrap">
        <div className="lp-stage lp-reveal">
          <span className="lp-toast lp-toast-top"><Icon name="checkCircle" size={16} />Free Charge Day ready · Musa U.</span>
          <Phone className="lp-stage-left" tab="crew"><ScreenPot s={s} /></Phone>
          <Phone className="lp-stage-mid"><ScreenHome s={s} /></Phone>
          <Phone className="lp-stage-right" tab="tab"><ScreenTab price={p.driver} /></Phone>
          <div className="lp-float-card" aria-hidden="true">
            <div className="lp-row"><span className="lp-live"><i />Bay 3 · charging</span><span>31 min</span></div>
            <b>Kelechi O. · from 24%</b>
            <div className="lp-row lp-float-bar"><span className="lp-bar"><i style={{ width: "71%" }} /></span><b>71%</b></div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- statement

const STATEMENT = [
  ["Charging an EV used to mean paying full price every time, on your own, even on a slow day. Now your crew charges together."],
  ["Every paid charge fills a shared pot,", true],
  ["the pot pays out free charging days, and when cash is short,"],
  ["Crew Tab keeps you on the road.", true],
];

function Statement() {
  const ref = useRef(null);
  const progress = useScrollProgress(ref);
  const words = STATEMENT.flatMap(([text, accent]) => text.split(" ").map((w) => [w, accent]));
  const lit = Math.round(progress * words.length);
  return (
    <section className="lp-sec lp-dark lp-statement" data-nav="dark" aria-label="Why Ajo Charge">
      <div className="lp-wrap lp-narrow">
        <p ref={ref} className="lp-statement-text">
          {words.map(([w, accent], i) => (
            <span key={i} className={`${accent ? "acc " : ""}${i < lit ? "lit" : ""}`}>{w} </span>
          ))}
        </p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- three ways to charge

function Ways({ s, p }) {
  const [view, setView] = useState("line");
  const cards = [
    {
      key: "paid", title: "Paid charge", text: "Pay only for the battery you add.", stat: naira(p.driver), unit: "per 1% of battery",
      ticks: ["Battery % read at the start and the end", `20% → 80% costs ${naira(60 * p.driver)}`, "Every paid charge fills your crew's pot"],
      foot: <><b>Crew drivers</b> · customers pay {naira(p.customer)} per 1%</>,
    },
    {
      key: "free", title: "Free Charge Day", badge: "Most loved", dark: true, text: "Your turn from the crew pot.",
      stat: String(s.free_day_charges), unit: "free charges on one day",
      ticks: ["Goes to whoever has waited longest", `Use it within ${s.free_day_valid_days} days`, `Keep ${s.weekly_target} paid charges in 7 days`],
      foot: <><b>₦0</b> · paid for by your crew's charging</>,
    },
    {
      key: "tab", title: "Crew Tab", badge: "Pay tonight", text: "Short on cash? Charge now.", stat: "₦0", unit: "interest or fees",
      ticks: ["Repay by 11:59 pm the same day", `${s.tab_limit} a day, rising to ${s.tab_trusted_limit}`, `Opens when your crew has ${s.tab_min_members} members`],
      foot: <><b>Same price</b> per 1% as a paid charge</>,
    },
  ];
  return (
    <section id="pricing" className="lp-sec lp-cloud" data-nav="light" aria-labelledby="ways-title">
      <div className="lp-wrap">
        <div className="lp-head lp-reveal">
          <p className="lp-eyebrow">For crew drivers</p>
          <h2 id="ways-title" className="lp-h2">Three ways to charge.<br />One crew.</h2>
          <p className="lp-sub">
            Pay as you go, take your Free Charge Day, or charge now and pay tonight. The attendant scans your QR code
            and the app works out which one applies.
          </p>
        </div>

        <div className="lp-tiers">
          {cards.map((c) => (
            <article key={c.key} className={`lp-tier lp-reveal${c.dark ? " dark" : ""}`}>
              <div className="lp-row lp-tier-top">
                <h3>{c.title}</h3>
                {c.badge ? <span className={`lp-badge${c.dark ? " acc" : ""}`}>{c.badge}</span> : null}
              </div>
              <p className="lp-tier-text">{c.text}</p>
              <div className="lp-tier-stat"><b>{c.stat}</b><span>{c.unit}</span></div>
              <ul className="lp-ticks">
                {c.ticks.map((t) => <li key={t}><Icon name="check" size={16} strokeWidth={2.4} />{t}</li>)}
              </ul>
              <p className="lp-tier-foot">{c.foot}</p>
            </article>
          ))}
        </div>

        <div className="lp-bento">
          <article className="lp-panel lp-reveal">
            <div className="lp-row lp-panel-top">
              <div>
                <p className="lp-eyebrow">Your place in line</p>
                <h3 className="lp-h3">Fair turns, every time.</h3>
              </div>
              <div className="lp-toggle" role="group" aria-label="Show">
                {[["line", "Turn order"], ["pot", "Crew pot"]].map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{l}</button>
                ))}
              </div>
            </div>
            <div className="lp-mini" aria-hidden="true">
              {view === "line" ? (
                <>
                  {[["AB", "Abdullahi B.", "Waited 12 days", "Next up", "next"], ["KO", "Kelechi O.", "Waited 9 days", "2nd", ""],
                    ["IB", "Ibrahim B.", "9 of " + s.weekly_target + " paid", "Skipped, place kept", "skip"],
                    ["MU", "Musa U.", "Waited 6 days", "3rd", "me"]].map(([i, n, sub, tag, cls]) => (
                    <div key={i} className={`lp-mini-row ${cls}`}>
                      <span className={`lp-avatar ${cls}`}>{i}</span>
                      <div><b>{n}</b><span>{sub}</span></div>
                      <span className={`lp-tag ${cls}`}>{tag}</span>
                    </div>
                  ))}
                </>
              ) : (
                <div className="lp-mini-pot">
                  <div className="lp-pot big">
                    {Array.from({ length: s.free_day_charges }, (_, i) => <i key={i} className={i < 2 ? "full" : ""}>{i < 2 ? <Icon name="bolt" size={18} strokeWidth={2.4} /> : null}</i>)}
                  </div>
                  <b>2 of {s.free_day_charges} free charges saved</b>
                  <span className="lp-bar"><i style={{ width: `${(4 / s.launch_rate) * 100}%` }} /></span>
                  <span>4 of {s.launch_rate} crew charges to the next free charge</span>
                </div>
              )}
            </div>
            <p className="lp-panel-note">
              The Free Day goes to whoever has waited longest. Miss the weekly target and the line skips you this
              time, but you keep your place.
            </p>
          </article>

          <article className="lp-panel dark lp-reveal">
            <p className="lp-eyebrow">The crew pot</p>
            <h3 className="lp-h3">Charge more.<br />Fill the pot.</h3>
            <p className="lp-panel-note">
              Nobody collects contributions and nobody holds the money. The pot fills itself as your crew charges.
            </p>
            <ul className="lp-icon-list">
              <li><span><Icon name="bolt" size={16} /></span>1 free charge for every {s.launch_rate} paid in Launch Season</li>
              <li><span><Icon name="gift" size={16} /></span>{s.free_day_charges} free charges make one Free Charge Day</li>
              <li><span><Icon name="users" size={16} /></span>An extra Free Day when all {s.crew_size} hit the target</li>
            </ul>
          </article>
        </div>

        <div className="lp-chips lp-reveal">
          <span className="lp-chips-label">In the driver app</span>
          {["Place in line", "Crew pot", "Weekly target", "QR charge pass", "Crew Tab", "Charge history"].map((c) => <span key={c} className="lp-chip-pill">{c}</span>)}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- how it works

function HowItWorks({ s, p }) {
  const [active, refFor] = useActiveStep();
  const steps = [
    ["Join", "Join a crew.", `Register at the Felsmart station with your phone number and plate. You get a PIN for the driver app and a place in a crew of ${s.crew_size}.`,
      <Phone key="1" tab="crew"><ScreenJoin s={s} /></Phone>],
    ["Charge", "Every charge fills the pot.", `Show your QR code, the attendant reads your battery level, and you pay ${naira(p.driver)} for every 1% you add. Each paid charge moves your crew's pot forward.`,
      <Phone key="2"><ScreenPass /></Phone>],
    ["Stay on target", "Keep your turn.", `Make ${s.weekly_target} paid charges in any 7 days and you stay in line for the next Free Day. The app shows exactly where you stand.`,
      <Phone key="3"><ScreenTarget s={s} /></Phone>],
    ["Ride free", "Take your Free Charge Day.", `When the pot holds ${s.free_day_charges} free charges, the driver who has waited longest gets ${s.free_day_charges} free charges to use on any one day within ${s.free_day_valid_days} days.`,
      <Phone key="4"><ScreenHome s={s} /></Phone>],
  ];
  return (
    <section id="how" className="lp-sec lp-white lp-how" data-nav="light" aria-labelledby="how-title">
      <div className="lp-wrap">
        <div className="lp-head lp-center lp-reveal">
          <p className="lp-eyebrow">How it works</p>
          <h2 id="how-title" className="lp-h2">From first charge<br />to free charging day.</h2>
          <p className="lp-sub">Four steps, one crew, and every charge counted.</p>
        </div>
        <div className="lp-steps">
          <ol className="lp-step-list">
            {steps.map(([tag, title, text, phone], i) => (
              <li key={tag} ref={refFor(i)} data-step={i} className={`lp-step${active === i ? " on" : ""}`}>
                <p className="lp-step-tag"><span>{i + 1}</span>{tag}</p>
                <h3 className="lp-h3">{title}</h3>
                <p className="lp-step-text">{text}</p>
                <div className="lp-step-phone">{phone}</div>
              </li>
            ))}
          </ol>
          <div className="lp-step-stage" aria-hidden="true">
            <div className="lp-step-sticky">
              {steps.map(([tag, , , phone], i) => <div key={tag} className={`lp-step-screen${active === i ? " on" : ""}`}>{phone}</div>)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- at the station

const BAYS = [
  [1, "charging", "Paid · 31 min"], [2, "charging", "Crew Tab · 12 min"], [3, "focus", "Kelechi O."], [4, "idle", "Ready"],
  [5, "free", "Free Day · 18 min"], [6, "idle", "Ready"], [7, "charging", "Customer · 40 min"], [8, "idle", "Ready"],
  [9, "offline", "Offline"], [10, "charging", "Paid · 6 min"],
];

function Station({ p }) {
  const amount = 61 * p.driver;
  return (
    <section id="station" className="lp-sec lp-dark" data-nav="dark" aria-labelledby="station-title">
      <div className="lp-wrap">
        <div className="lp-head lp-reveal">
          <p className="lp-eyebrow">At the station</p>
          <h2 id="station-title" className="lp-h2">Scan. Charge. Done.<br /><span className="lp-dim">Every percent counted.</span></h2>
          <p className="lp-sub">
            Your QR code tells the attendant whether this charge is paid, free or on Crew Tab. They type your battery level
            when you plug in and when you leave, and the app does the sum.
          </p>
        </div>

        <div className="lp-board lp-reveal" aria-hidden="true">
          <div className="lp-board-map">
            <div className="lp-row"><span className="lp-mut">Forecourt · 10 bays</span><span className="lp-mut">7 in use</span></div>
            <div className="lp-bays">
              {BAYS.map(([n, st, note]) => (
                <div key={n} className={`lp-bay ${st}`}><small>Bay {n}</small><b>{note}</b></div>
              ))}
            </div>
            <div className="lp-legend">
              <span><i className="charging" />Charging</span><span><i className="free" />Free Day</span>
              <span><i className="idle" />Ready</span><span><i className="offline" />Offline</span>
            </div>
          </div>
          <div className="lp-board-side">
            <span className="lp-live"><i />Live charge</span>
            <h3>Bay 3 · Kelechi O.</h3>
            <span className="lp-mut">Wuse Kings · paid charge</span>
            <div className="lp-board-card">
              <small>Battery</small>
              <b>24% → 85%</b>
              <span className="lp-bar"><i style={{ width: "85%" }} /></span>
            </div>
            <ol className="lp-timeline">
              <li className="done"><span>QR code scanned</span><small>10:58</small></li>
              <li className="done"><span>Plugged in at 24%</span><small>10:59</small></li>
              <li className="done"><span>Ended at 85% (+61%)</span><small>11:41</small></li>
              <li className="now"><span>Collect {naira(amount)}</span><small>Now</small></li>
            </ol>
            <div className="lp-board-chips"><span>+61%</span><span>{naira(p.driver)} per 1%</span><span className="acc">{naira(amount)}</span></div>
          </div>
        </div>

        <div className="lp-stats">
          {[["1 QR", "Free, paid or on Crew Tab: the attendant sees it in one scan."],
            ["Per 1%", "You pay for the battery you add. Nothing more."],
            ["30 sec", "Your code changes every 30 seconds, so a screenshot can't be reused."]].map(([n, t]) => (
            <div key={n} className="lp-stat lp-reveal"><b>{n}</b><p>{t}</p></div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- fair by design

function Fairness({ s }) {
  const track = useRef(null);
  const [index, setIndex] = useState(0);
  const cards = [
    ["Who goes next", "Longest wait goes first.", "The Free Day always goes to the crew member who has waited longest since their last one.",
      <MiniRows key="a" rows={[["AB", "Abdullahi B.", "12 days", "Next up"], ["KO", "Kelechi O.", "9 days", "2nd"], ["MU", "Musa U.", "6 days", "3rd"]]} />],
    ["Missed the target?", "Skipped, never sent back.", `Below ${s.weekly_target} paid charges in 7 days? The line skips you this time and you keep your place for next time.`,
      <MiniRows key="b" rows={[["IB", "Ibrahim B.", `9 of ${s.weekly_target} paid`, "Place kept"], ["TA", "Tunde A.", `15 of ${s.weekly_target} paid`, "Gets the Free Day"]]} />],
    ["Full Crew Bonus", "Everyone on target, everyone wins.", `If all ${s.crew_size} members reach the weekly target in a calendar week, the crew earns an extra Free Day.`,
      <div key="c" className="lp-mini-crew">{["AB", "KO", "MU", "CO", "IB", "TA"].slice(0, s.crew_size).map((i) => <span key={i}>{i}<Icon name="check" size={12} strokeWidth={3} /></span>)}</div>],
    ["Crew Tab trust", "Pay on time, your limit grows.", `${s.trusted_after_days} on-time repayments take you from ${s.tab_limit} to ${s.tab_trusted_limit} Crew Tab charges a day. Miss one and Crew Tab pauses for ${s.suspension_days} days.`,
      <div key="d" className="lp-mini-trust"><div className="lp-row"><b>On-time repayments</b><span>{s.trusted_after_days} of {s.trusted_after_days}</span></div><span className="lp-bar"><i style={{ width: "100%" }} /></span><span>Limit raised to {s.tab_trusted_limit} a day</span></div>],
    ["On record", "Every charge, written down.", "Bay, time, battery levels and price for every charge, in your app and in the station's reports.",
      <MiniRows key="e" rows={[["3", "Bay 3 · Mon", "24% → 85%", "Paid"], ["7", "Bay 7 · Sun", "31% → 78%", "Crew Tab"]]} />],
  ];

  // one slide plus the gap between slides
  const step = () => {
    const el = track.current;
    return el?.children[0] ? el.children[0].getBoundingClientRect().width + parseFloat(getComputedStyle(el).columnGap || 0) : 1;
  };
  const go = (i) => track.current?.scrollTo({ left: i * step(), behavior: reducedMotion() ? "auto" : "smooth" });
  const onScroll = () => {
    const el = track.current;
    if (!el) return;
    // at the far end the last slide may not reach the left edge, so treat "scrolled to the end" as the last slide
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    setIndex(atEnd ? cards.length - 1 : Math.max(0, Math.min(cards.length - 1, Math.round(el.scrollLeft / step()))));
  };

  return (
    <section className="lp-sec lp-cloud" data-nav="light" aria-labelledby="fair-title">
      <div className="lp-wrap lp-split-head lp-reveal">
        <div>
          <p className="lp-eyebrow">Fair by design</p>
          <h2 id="fair-title" className="lp-h2">Your crew, your turn.</h2>
        </div>
        <p className="lp-sub">Clear rules the app applies to everyone, with every charge and repayment on record.</p>
      </div>
      <div className="lp-carousel" ref={track} onScroll={onScroll} tabIndex={0} aria-label="Rules that keep it fair">
        {cards.map(([eyebrow, title, text, mock], i) => (
          <article key={title} className="lp-slide" aria-roledescription="slide" aria-label={`${i + 1} of ${cards.length}`}>
            <div className="lp-slide-copy">
              <p className="lp-eyebrow">{eyebrow}</p>
              <h3 className="lp-h3">{title}</h3>
              <p>{text}</p>
            </div>
            <div className="lp-slide-mock" aria-hidden="true">{mock}</div>
          </article>
        ))}
      </div>
      <div className="lp-wrap lp-row lp-carousel-ctrl">
        <div className="lp-dots" aria-hidden="true">{cards.map((c, i) => <i key={c[1]} className={i === index ? "on" : ""} />)}</div>
        <div className="lp-row" style={{ gap: 12 }}>
          <button type="button" className="lp-round" onClick={() => go(Math.max(0, index - 1))} disabled={index === 0} aria-label="Previous rule"><Icon name="arrowLeft" size={18} /></button>
          <button type="button" className="lp-round" onClick={() => go(Math.min(cards.length - 1, index + 1))} disabled={index === cards.length - 1} aria-label="Next rule"><Icon name="arrowRight" size={18} /></button>
        </div>
      </div>
    </section>
  );
}

function MiniRows({ rows }) {
  return (
    <div className="lp-mini dark">
      {rows.map(([i, name, sub, tag]) => (
        <div key={name} className="lp-mini-row">
          <span className="lp-avatar">{i}</span>
          <div><b>{name}</b><span>{sub}</span></div>
          <span className="lp-tag">{tag}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- launch season

function Seasons({ s }) {
  return (
    <section className="lp-sec lp-dark lp-seasons" data-nav="dark" aria-labelledby="season-title">
      <img className="lp-watermark" src="/brand/felsmart-mark.svg" alt="" aria-hidden="true" />
      <div className="lp-wrap">
        <span className="lp-pill-tag lp-reveal"><i />Launch Season</span>
        <h2 id="season-title" className="lp-mega lp-reveal">Charge more.<br />Ride free.</h2>
        <div className="lp-track lp-reveal" aria-hidden="true"><span>First charge</span><i /><b /><span>Free Charge Day</span></div>
        <p className="lp-big-copy lp-reveal">
          Esusu used to mean chasing contributions and trusting whoever held the money. Here <span className="acc">nobody
          holds the money.</span> The pot fills itself as your crew charges, and the app hands out every Free Day by the
          same rules.
        </p>
        <ol className="lp-numbered">
          {[["Launch Season", `For the first ${s.season_weeks} weeks, 1 in every ${s.launch_rate} paid charges goes back to your crew as a free charge.`],
            ["After launch", `The rate settles at 1 free charge for every ${s.standard_rate} paid charges.`],
            ["Full Crew Bonus", `An extra Free Day for any crew where all ${s.crew_size} members hit the weekly target.`]].map(([t, d], i) => (
            <li key={t} className="lp-reveal"><small>0{i + 1}</small><h3>{t}</h3><p>{d}</p></li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Crew Tab + regular customers

function Customers({ s, p }) {
  const expiry = s.customer_reward_expiry_days;
  return (
    <section id="customers" className="lp-sec lp-white" data-nav="light" aria-labelledby="cust-title">
      <div className="lp-wrap">
        <CrewTabBlock s={s} p={p} />

        <div className="lp-split-head lp-reveal">
          <div>
            <p className="lp-eyebrow">Not in a crew?</p>
            <h2 id="cust-title" className="lp-h2">Charge here<br />anyway.</h2>
          </div>
          <p className="lp-sub">
            Regular customers pay {naira(p.customer)} for every 1% of battery and earn a free charge after
            every {s.customer_reward_every} paid ones. No app, no sign-up.
          </p>
        </div>

        <div className="lp-feature lp-reveal">
          <div className="lp-feature-copy">
            <p className="lp-feature-tag"><Icon name="phone" size={16} />Your phone number is your loyalty card</p>
            <h3 className="lp-h3 big">Every {ordinalWord(s.customer_reward_every)} charge<br />is on us.</h3>
            <p>
              Give the attendant your phone number when you charge. Each paid charge adds a stamp, and a full card is a
              free charge{expiry ? ` to use within ${expiry} days` : " that never expires"}.
            </p>
            <a className="lp-link light" href="#faq">Customer questions <span aria-hidden="true">›</span></a>
          </div>
          <StampCard s={s} price={p.customer} />
        </div>

        <div className="lp-cards4">
          {[["phone", "No app needed", "Your phone number keeps your stamps. Nothing to download or remember."],
            ["star", `Free every ${s.customer_reward_every}`, `${s.customer_reward_every} paid charges earn one free charge, again and again.`],
            ["calendar", expiry ? `Lasts ${expiry} days` : "Never expires", expiry ? `Use your free charge within ${expiry} days of earning it.` : "Use your free charge whenever you like."],
            ["wallet", "Pay per 1%", `${naira(p.customer)} for every 1% of battery you add, read from your dashboard.`]].map(([icon, t, d]) => (
            <div key={t} className="lp-card4 lp-reveal"><Icon name={icon} size={22} /><h3>{t}</h3><p>{d}</p></div>
          ))}
        </div>
      </div>
    </section>
  );
}

function CrewTabBlock({ s, p }) {
  return (
    <div id="crew-tab" className="lp-tabblock">
      <div className="lp-split-head lp-reveal">
        <div>
          <p className="lp-eyebrow">Crew Tab</p>
          <h2 className="lp-h2">Short on cash?<br />Don't lose the day.</h2>
        </div>
        <p className="lp-sub">
          Charge on credit in the morning and pay it back before midnight. Your crew vouches for you, so there's no
          interest and no fees.
        </p>
      </div>
      <div className="lp-feature dark lp-reveal">
        <div className="lp-feature-copy">
          <p className="lp-feature-tag"><Icon name="clock" size={16} />Charge now, pay by 11:59 pm</p>
          <h3 className="lp-h3 big">You pay exactly<br />what it cost.</h3>
          <p>
            A Crew Tab charge costs the same {naira(p.driver)} per 1% as a paid charge. The amount is set when the
            charge ends, and you repay it from the app the same day.
          </p>
          <ul className="lp-icon-list">
            <li><span><Icon name="trendUp" size={16} /></span>{s.tab_limit} a day to start, {s.tab_trusted_limit} after {s.trusted_after_days} on-time repayments</li>
            <li><span><Icon name="shield" size={16} /></span>Opens when your crew has {s.tab_min_members} members</li>
            <li><span><Icon name="alert" size={16} /></span>Miss a repayment and it pauses for {s.suspension_days} days</li>
          </ul>
        </div>
        <Phone className="lp-feature-phone" tab="tab"><ScreenTab price={p.driver} /></Phone>
      </div>
    </div>
  );
}

function ordinalWord(n) {
  return { 2: "2nd", 3: "3rd" }[n] || `${n}th`;
}

// ---------------------------------------------------------------- join

function Join({ s, p }) {
  return (
    <section className="lp-sec lp-dark lp-join" data-nav="dark" aria-labelledby="join-title">
      <div className="lp-wrap lp-center">
        <span className="lp-app-icon lp-reveal"><img src="/brand/felsmart-mark.svg" alt="" /></span>
        <h2 id="join-title" className="lp-h1 lp-reveal">Your crew<br />is waiting.</h2>
        <p className="lp-sub lp-reveal">
          Visit the Felsmart station to register and join a crew of {s.crew_size}. Already in one? Sign in with your phone
          number and PIN.
        </p>
        <div className="lp-actions lp-reveal">
          <a className="lp-btn lp-btn-primary" href="/driver/signin">Driver sign in</a>
          <a className="lp-link" href="#faq">How to join <span aria-hidden="true">›</span></a>
        </div>
      </div>
      <div className="lp-fan">
        <Phone className="lp-fan-left"><ScreenPass /></Phone>
        <Phone className="lp-fan-mid"><ScreenHome s={s} /></Phone>
        <Phone className="lp-fan-right"><ScreenCharges price={p.driver} /></Phone>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- FAQ

function Faq({ s, p }) {
  const expiry = s.customer_reward_expiry_days;
  const qs = [
    ["join", "How do I join?", "Visit the Felsmart station and ask an attendant. They register your phone number and plate, give you a PIN for the driver app, and place you in a crew. If every crew is full, you join the waiting list until a spot opens."],
    ["price", "How much does a charge cost?", `You pay for the battery you add: ${naira(p.driver)} for every 1% for crew drivers, and ${naira(p.customer)} for every 1% for other customers. The attendant reads your battery level when you plug in and when you finish. Going from 20% to 80% adds 60%, so it costs ${naira(60 * p.driver)} for a crew driver.`],
    ["target", "What if I miss the weekly target?", `When the pot pays out, the line skips anyone below ${s.weekly_target} paid charges in the last 7 days. You keep your place, so you're first again as soon as you're back on target.`],
    ["freeday", "How long do I have to use a Free Day?", `Use it on any one day within ${s.free_day_valid_days} days, for up to ${s.free_day_charges} charges on that day. The attendant sees it when they scan your QR code.`],
    ["tab", "What happens if I don't repay my Crew Tab?", `At midnight the tab becomes overdue and Crew Tab pauses for ${s.suspension_days} days. Felsmart may take it from your crew's pot. A second miss closes Crew Tab for good.`],
    ["rate", "Does the pot rate change?", `During Launch Season (the first ${s.season_weeks} weeks) 1 in every ${s.launch_rate} paid charges goes to the pot. After that it's 1 in every ${s.standard_rate}.`],
    ["customer", "I'm not a crew driver. Can I still charge?", `Yes. Pay ${naira(p.customer)} for every 1% of battery, and give the attendant your phone number to collect stamps. Every ${s.customer_reward_every} paid charges earn a free one${expiry ? `, which you use within ${expiry} days` : ""}.`],
    ["phone", "I changed my phone. How do I sign in?", "Open the driver app on the new phone and sign in with your phone number and PIN. Forgot your PIN? An attendant can reset it for you at the station."],
  ];
  return (
    <section id="faq" className="lp-sec lp-white" data-nav="light" aria-labelledby="faq-title">
      <div className="lp-wrap lp-faq">
        <div className="lp-faq-head lp-reveal">
          <h2 id="faq-title" className="lp-h2">Questions?<br />Answers.</h2>
          <p className="lp-sub">Anything else? Ask an attendant at the Felsmart station.</p>
        </div>
        <div className="lp-faq-list">
          {qs.map(([id, q, a], i) => (
            <details key={id} id={`faq-${id}`} open={i === 0}>
              <summary>{q}<span className="lp-plus" aria-hidden="true"><Icon name="plus" size={16} /></span></summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- closing card + footer

function CrewCta() {
  return (
    <section className="lp-cloud lp-cta-sec" data-nav="light" aria-labelledby="cta-title">
      <div className="lp-wrap">
        <div className="lp-cta lp-reveal">
          <div>
            <h2 id="cta-title" className="lp-h3">Already driving with friends?</h2>
            <p>Drivers who charge together can join as one crew. Ask an attendant at the station and they'll set you up together.</p>
          </div>
          <a className="lp-btn lp-btn-dark" href="#faq-join"><Icon name="users" size={18} />How to join</a>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  const cols = [
    ["Drivers", [["/driver/signin", "Driver sign in"], ["#how", "How it works"], ["#crew-tab", "Crew Tab"], ["#pricing", "Prices"]]],
    ["Customers", [["#customers", "Customer rewards"], ["#faq-price", "What a charge costs"], ["#faq-customer", "Charging without a crew"]]],
    ["Station", [["#station", "At the station"], ["#faq", "FAQ"], ["/admin/signin", "Staff sign in"]]],
  ];
  return (
    <footer className="lp-cloud lp-footer" data-nav="light">
      <div className="lp-wrap">
        <div className="lp-footer-grid">
          <div className="lp-footer-brand">
            <img src="/brand/felsmart-logo.png" alt="Felsmart" width="1600" height="197" />
            <p>Ajo Charge: crew charging for EV drivers. Charge together, earn Free Charge Days, and use Crew Tab when cash is short.</p>
          </div>
          {cols.map(([title, links]) => (
            <nav key={title} aria-label={title}>
              <h3>{title}</h3>
              {links.map(([href, label]) => <a key={label} href={href}>{label}</a>)}
            </nav>
          ))}
        </div>
        <div className="lp-footer-base">
          <span>Copyright © {new Date().getFullYear()} Felsmart New Energy Mobility Ltd.</span>
          <span>App screens show sample data.</span>
        </div>
      </div>
    </footer>
  );
}
