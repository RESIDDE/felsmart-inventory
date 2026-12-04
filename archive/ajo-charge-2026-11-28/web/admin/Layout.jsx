import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import Icon from "../shared/components/Icon.jsx";
import { Avatar, BrandMark, Logo } from "../shared/components/ui.jsx";
import Dialog from "./components/Dialog.jsx";
import { HeroSlot } from "./heroSlot.js";
import { useStaff } from "./session.jsx";

// `bar: true` items sit in the phone bottom bar; the rest are under "More" on phones.
const NAV = [
  { to: "/", label: "Overview", icon: "grid", end: true, bar: true },
  { to: "/scan", label: "Scan QR code", icon: "scan", primary: true, bar: true },
  { to: "/chargers", label: "Chargers", icon: "charger", count: "offline", bar: true },
  { to: "/crews", label: "Crews", icon: "users" },
  { to: "/drivers", label: "Drivers", icon: "idcard", count: "waiting", bar: true },
  { to: "/customers", label: "Customers", icon: "star" },
  { to: "/crew-tab", label: "Crew Tab", icon: "receipt", count: "overdue" },
  { to: "/reports", label: "Reports", icon: "chart" },
  { to: "/settings", label: "Settings", icon: "sliders" },
];

/** Today's date and the time, in digits, kept up to date. */
function DateChip() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  const date = now.toLocaleDateString("en-GB");
  const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const full = now.toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short" });
  return (
    <div className="date-chip" title={full} aria-label={full}>
      <span className="date-chip-part"><Icon name="calendar" size={17} />{date}</span>
      <span className="date-chip-sep" aria-hidden="true" />
      <span className="date-chip-part"><Icon name="clock" size={17} />{time}</span>
    </div>
  );
}

function initials(name) {
  return name.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

export default function Layout() {
  const staff = useStaff();
  const { refresh } = staff;
  const { pathname } = useLocation();
  const [heroNode, setHeroNode] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreItems = NAV.filter((n) => !n.bar);
  const moreActive = moreItems.some((n) => pathname.startsWith(n.to));
  const moreCount = moreItems.reduce((sum, n) => sum + (n.count ? staff.counts?.[n.count] || 0 : 0), 0);
  const current = NAV.find((n) => (n.end ? pathname === n.to : pathname.startsWith(n.to)));
  const pageName = current ? current.label.replace(" QR code", "") : "Admin";

  // New page: go to the top and refresh the badge counts.
  useEffect(() => {
    window.scrollTo(0, 0);
    refresh();
  }, [pathname, refresh]);

  const navItem = (n, extra = "") => {
    const count = n.count ? staff.counts?.[n.count] : 0;
    return (
      <NavLink key={n.to} to={n.to} end={n.end} className={`circle rail-btn ${n.primary ? "primary" : ""} ${extra}`} aria-label={n.label}>
        <Icon name={n.icon} size={21} />
        {count ? <span className={`rail-badge${n.count === "waiting" ? " neutral" : ""}`}>{count}</span> : null}
        <span className="rail-tip">{n.label}</span>
      </NavLink>
    );
  };

  return (
    <div className="a-shell">
      <aside className="a-rail" aria-label="Admin navigation">
        <Link to="/" className="logo-mark" aria-label="Felsmart Ajo Charge admin home"><BrandMark size={34} /></Link>
        <nav className="a-rail-nav">{NAV.map((n) => navItem(n))}</nav>
        <div className="a-rail-foot">
          <a className="circle rail-btn" href="/driver" target="_blank" rel="noreferrer" aria-label="Open driver app">
            <Icon name="car" size={20} /><span className="rail-tip">Open driver app</span>
          </a>
          <button className="circle rail-btn" type="button" onClick={staff.signOut} aria-label="Sign out">
            <Icon name="logout" size={20} /><span className="rail-tip">Sign out</span>
          </button>
        </div>
      </aside>

      <div className="a-content">
        <header className="a-header">
          <div className="a-brand">
            <Logo as={Link} to="/" subtitle={pageName} size="lg" />
          </div>
          <div className="a-actions" ref={setHeroNode} />
          <div className="a-user">
            <DateChip />
            <Link to="/settings" className="a-me" aria-label="Your account">
              <Avatar initials={initials(staff.name)} tone="ink" size={52} />
              <span className="a-me-text"><b>{staff.name}</b><small>{staff.email}</small></span>
            </Link>
          </div>
        </header>
        <main className="a-main" id="main">
          <HeroSlot.Provider value={heroNode}>
            <Outlet />
          </HeroSlot.Provider>
        </main>
      </div>

      <nav className="a-tabbar" aria-label="Admin navigation">
        {NAV.filter((n) => n.bar).map((n) => navItem(n, "sm"))}
        <button type="button" className={`circle rail-btn sm${moreActive ? " active" : ""}`} onClick={() => setMoreOpen(true)}
          aria-label="More pages">
          <Icon name="more" size={21} />
          {moreCount ? <span className="rail-badge">{moreCount}</span> : null}
        </button>
      </nav>
      {moreOpen ? (
        <Dialog title="More" onClose={() => setMoreOpen(false)} width={420}>
          <nav className="more-list" aria-label="More pages">
            {NAV.filter((n) => !n.bar).map((n) => {
              const count = n.count ? staff.counts?.[n.count] : 0;
              return (
                <NavLink key={n.to} to={n.to} end={n.end} className="more-item" onClick={() => setMoreOpen(false)}>
                  <span className="circle"><Icon name={n.icon} size={20} /></span>
                  <span className="grow">{n.label}</span>
                  {count ? <span className="rail-badge static">{count}</span> : <Icon name="chevronRight" size={18} />}
                </NavLink>
              );
            })}
          </nav>
        </Dialog>
      ) : null}
    </div>
  );
}
