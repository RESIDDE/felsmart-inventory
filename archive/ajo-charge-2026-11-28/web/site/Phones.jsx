// Phone mock-ups of the driver app for the public website. Decorative (hidden from screen
// readers) and filled with sample data; prices and rules come from the live settings.
import Icon from "../shared/components/Icon.jsx";
import { naira } from "../shared/lib/format.js";

export function Phone({ children, className = "", tab = "home" }) {
  return (
    <div className={`lp-phone ${className}`} aria-hidden="true">
      <div className="lp-phone-screen">
        <div className="lp-status">
          <span>9:41</span>
          <span className="lp-status-icons"><i /><i /><i /><i /><b /></span>
        </div>
        <span className="lp-island" />
        <div className="lp-screen">{children}</div>
        <TabBar active={tab} />
      </div>
    </div>
  );
}

function TabBar({ active }) {
  const items = [["home", "home"], ["crew", "users"], ["tab", "card"], ["me", "user"]];
  return (
    <div className="lp-tabbar">
      {items.map(([key, icon]) => (
        <span key={key} className={key === active ? "on" : ""}><Icon name={icon} size={17} /></span>
      ))}
    </div>
  );
}

const CREW = [
  ["AB", "Abdullahi B.", "Next up", "next"],
  ["KO", "Kelechi O.", "15 of 15", ""],
  ["MU", "Musa U.", "You · 13 of 15", "me"],
  ["CO", "Chinedu O.", "16 of 15", ""],
  ["IB", "Ibrahim B.", "Below target", "skip"],
  ["TA", "Tunde A.", "15 of 15", ""],
];

export function ScreenHome({ s }) {
  return (
    <>
      <div className="lp-scr-head">
        <div><small>Good morning</small><b>Musa</b></div>
        <span className="lp-avatar me">MU</span>
      </div>
      <div className="lp-scr-hero">
        <small>Free Charge Day ready</small>
        <b>{s.free_day_charges} free charges</b>
        <span>Use them on any one day within {s.free_day_valid_days} days.</span>
        <div className="lp-scr-dots">
          {CREW.map(([i, , , cls]) => <i key={i} className={cls === "me" ? "on" : ""}>{i}</i>)}
        </div>
      </div>
      <div className="lp-scr-card">
        <div className="lp-row"><b>Weekly target</b><span className="lp-mut">13 of {s.weekly_target}</span></div>
        <div className="lp-bar"><i style={{ width: `${Math.min(100, (13 / s.weekly_target) * 100)}%` }} /></div>
        <span className="lp-mut">{Math.max(0, s.weekly_target - 13)} more paid charges keep your turn</span>
      </div>
    </>
  );
}

export function ScreenPass() {
  return (
    <>
      <div className="lp-scr-head"><div><small>Show the attendant</small><b>Charge pass</b></div><Icon name="qr" size={18} /></div>
      <div className="lp-scr-pass">
        <span className="lp-qr"><DecorativeQr /></span>
        <b>Musa Umar</b>
        <span>Wuse Kings · ABJ-214KC</span>
      </div>
      <div className="lp-scr-card lp-row"><span className="lp-mut">New code in</span><b className="lp-num">0:24</b></div>
    </>
  );
}

export function ScreenPot({ s }) {
  return (
    <>
      <div className="lp-scr-head"><div><small>Your crew</small><b>Wuse Kings</b></div><span className="lp-chip">6 of {s.crew_size}</span></div>
      <div className="lp-scr-card">
        <div className="lp-row"><b>Crew pot</b><span className="lp-mut">2 of {s.free_day_charges}</span></div>
        <div className="lp-pot">
          {Array.from({ length: s.free_day_charges }, (_, i) => <i key={i} className={i < 2 ? "full" : ""}>{i < 2 ? <Icon name="bolt" size={12} strokeWidth={2.6} /> : null}</i>)}
        </div>
        <span className="lp-mut">4 of {s.launch_rate} crew charges to the next free charge</span>
      </div>
      <div className="lp-scr-list">
        <small>Turn order</small>
        {CREW.slice(0, 5).map(([i, name, note, cls], n) => (
          <div key={i} className={`lp-li ${cls}`}>
            <span className="lp-pos">{n + 1}</span><span className={`lp-avatar ${cls}`}>{i}</span>
            <b>{name}</b><span className="lp-mut">{note}</span>
          </div>
        ))}
      </div>
    </>
  );
}

export function ScreenTarget({ s }) {
  const days = [3, 2, 1, 3, 2, 2, 0];
  return (
    <>
      <div className="lp-scr-head"><div><small>This week</small><b>Your turn</b></div><span className="lp-chip good">3rd in line</span></div>
      <div className="lp-scr-ring">
        <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" /><circle cx="60" cy="60" r="50" className="on"
          strokeDasharray={`${(13 / s.weekly_target) * 314} 314`} /></svg>
        <div><b>13</b><span>of {s.weekly_target} paid</span></div>
      </div>
      <div className="lp-scr-card">
        <div className="lp-days">
          {days.map((n, i) => <span key={i}><i style={{ height: `${0.7 + n * 1.1}em` }} className={i === 6 ? "today" : ""} /><small>{"MTWTFSS"[i]}</small></span>)}
        </div>
        <span className="lp-mut">{Math.max(0, s.weekly_target - 13)} more paid charges and you stay in line.</span>
      </div>
    </>
  );
}

export function ScreenJoin({ s }) {
  return (
    <>
      <div className="lp-scr-head"><div><small>Welcome to</small><b>Wuse Kings</b></div><Icon name="users" size={18} /></div>
      <div className="lp-scr-card lp-good-card"><Icon name="checkCircle" size={18} /><span><b>You're in.</b> A crew of {s.crew_size} drivers who charge at Felsmart.</span></div>
      <div className="lp-scr-list">
        <small>Your crew</small>
        {CREW.map(([i, name, , cls]) => (
          <div key={i} className={`lp-li ${cls === "me" ? "me" : ""}`}>
            <span className={`lp-avatar ${cls === "me" ? "me" : ""}`}>{i}</span><b>{name}</b>
            {cls === "me" ? <span className="lp-chip">You</span> : null}
          </div>
        ))}
      </div>
    </>
  );
}

export function ScreenTab({ price }) {
  const amount = 61 * price;
  return (
    <>
      <div className="lp-scr-head"><div><small>Crew Tab</small><b>Due tonight</b></div><Icon name="card" size={18} /></div>
      <div className="lp-scr-due">
        <small>On your tab</small>
        <b>{naira(amount)}</b>
        <span>24% → 85% · {naira(price)} per 1%</span>
        <div className="lp-row"><span>Left to 11:59 pm</span><b className="lp-num">7h 42m</b></div>
      </div>
      <span className="lp-scr-btn">Repay {naira(amount)}</span>
      <div className="lp-scr-card">
        <div className="lp-row"><b>Daily limit</b><span className="lp-mut">1 a day</span></div>
        <div className="lp-bar"><i style={{ width: "40%" }} /></div>
        <span className="lp-mut">12 of 30 on-time repayments to 2 a day</span>
      </div>
    </>
  );
}

export function ScreenCharges({ price }) {
  const rows = [["Mon 23", 3, 24, 85, "Paid"], ["Sun 22", 7, 31, 78, "Crew Tab"], ["Sat 21", 1, 18, 90, "Free"], ["Fri 20", 5, 40, 96, "Paid"]];
  return (
    <>
      <div className="lp-scr-head"><div><small>History</small><b>Your charges</b></div><Icon name="receipt" size={18} /></div>
      <div className="lp-scr-live"><i />Charging now on Bay 2 · from 22%</div>
      <div className="lp-scr-list">
        {rows.map(([day, bay, a, b, kind]) => (
          <div key={day} className="lp-li charge">
            <span className="lp-ic"><Icon name="charger" size={14} /></span>
            <div><b>{day} · Bay {bay}</b><span className="lp-mut">{a}% → {b}% (+{b - a}%)</span></div>
            <div className="lp-end"><b>{kind === "Free" ? "Free" : naira((b - a) * price)}</b><span className="lp-mut">{kind}</span></div>
          </div>
        ))}
      </div>
    </>
  );
}

/** A QR-like pattern (not a real code) for the charge pass mock-up. */
function DecorativeQr() {
  const n = 21;
  let seed = 7;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const finder = (x, y) => [[0, 0], [n - 7, 0], [0, n - 7]].some(([fx, fy]) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7);
  const cells = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!finder(x, y) && rnd() > 0.52) cells.push(<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />);
  const eye = (x, y) => (
    <g key={`e${x}${y}`}>
      <rect x={x + 0.5} y={y + 0.5} width="6" height="6" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1" />
      <rect x={x + 2} y={y + 2} width="3" height="3" rx="0.8" />
    </g>
  );
  return (
    <svg viewBox={`0 0 ${n} ${n}`} fill="currentColor">
      {cells}{eye(0, 0)}{eye(n - 7, 0)}{eye(0, n - 7)}
    </svg>
  );
}

/** What the attendant sees for a regular customer: the phone number is the loyalty card. */
export function StampCard({ s, price }) {
  const every = s.customer_reward_every;
  const stamps = Math.min(3, every - 1);
  return (
    <div className="lp-stampcard" aria-hidden="true">
      <div className="lp-row"><small>What the attendant sees</small><Icon name="scan" size={16} /></div>
      <div className="lp-stamp-who">
        <span className="lp-avatar">AO</span>
        <div><b>Amaka O.</b><span>0805 ••• 4567 · 11 visits</span></div>
      </div>
      <div className="lp-stamps">
        {Array.from({ length: every }, (_, i) => <i key={i} className={i < stamps ? "on" : ""}>{i < stamps ? <Icon name="bolt" size={14} strokeWidth={2.4} /> : null}</i>)}
        <i className="gift"><Icon name="gift" size={15} /></i>
      </div>
      <span className="lp-mut">{stamps} of {every} · {every - stamps} more paid charges to a free one</span>
      <span className="lp-scr-btn">Start paid charge · {naira(price)} per 1%</span>
    </div>
  );
}
