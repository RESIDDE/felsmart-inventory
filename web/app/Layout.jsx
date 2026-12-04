import { useEffect, useLayoutEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import Icon from "../shared/components/Icon.jsx";
import BizMark from "./components/BizMark.jsx";
import { Avatar } from "../shared/components/ui.jsx";
import { api } from "../shared/lib/api.js";
import { watchPrinting } from "../shared/lib/audit.js";
import { initials } from "../shared/lib/format.js";
import { rememberBusiness, useBiz } from "./business.jsx";
import Dialog from "./components/Dialog.jsx";
import Switcher from "./components/Switcher.jsx";
import { HeroSlot } from "./heroSlot.js";
import { useStaff } from "./session.jsx";

/** Today's date and the time, kept up to date. */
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

/** Badge numbers for the side bar buttons, refreshed on every page change, after saves, and every 30 seconds. */
function useBadges(biz, pathname, version) {
  const [badges, setBadges] = useState({});
  useEffect(() => {
    let alive = true;
    const load = () => api.get(biz.api("/badges")).then((b) => alive && setBadges(b)).catch(() => {});
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 30000);
    return () => { alive = false; clearInterval(t); };
  }, [biz, pathname, version]);
  return badges;
}

export default function Layout({ children }) {
  const staff = useStaff();
  const biz = useBiz();
  const { pathname } = useLocation();
  const [heroNode, setHeroNode] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const badges = useBadges(biz, pathname, staff.version);
  const page = pathname.split("/")[2] || "";
  const current = biz.nav.find((n) => n.to === page);
  const pageName = current ? current.short || current.label : page === "documents" ? "Document" : "";
  // Phones: Dashboard, the business's main page, Sales and Proforma in the bar; the rest under More.
  const barKeys = [biz.nav[0]?.to, biz.nav[1]?.to, "sales", "proformas"];
  const barItems = biz.nav.filter((n) => barKeys.includes(n.to));
  const moreItems = biz.nav.filter((n) => !barKeys.includes(n.to));

  // Each business has its own accent colour: the whole design reads it from data-biz on <html>.
  useLayoutEffect(() => {
    document.documentElement.dataset.biz = biz.key;
    // the browser tab shows the business's own icon where it has one
    const icon = document.querySelector('link[rel="icon"]');
    if (icon) {
      icon.href = biz.mark ? biz.mark.src : "/favicon.svg";
      icon.type = biz.mark ? "image/png" : "image/svg+xml";
    }
    rememberBusiness(biz.key);
  }, [biz.key]);

  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  // every print goes in the audit log; pages showing a document say which one (see setPrintSubject)
  useEffect(() => watchPrinting(() => {
    const [, business, page] = window.location.pathname.split("/");
    return { business, what: `the ${page || "dashboard"} page` };
  }), []);

  const navItem = (n, extra = "") => {
    const count = n.count ? badges[n.count] : 0;
    const label = count ? `${n.label}, ${count} ${n.countLabel}` : n.label;
    return (
      <NavLink key={n.to} to={biz.to(`/${n.to}`)} className={`circle rail-btn ${extra}`} aria-label={label}>
        <Icon name={n.icon} size={21} />
        {count ? <span className={`rail-badge${n.neutral ? " neutral" : ""}`}>{count}</span> : null}
        <span className="rail-tip">{label}</span>
      </NavLink>
    );
  };

  return (
    <div className="a-shell">
      <aside className="a-rail" aria-label="Main navigation">
        <button type="button" className="logo-mark rail-btn" onClick={() => setSwitching(true)} aria-label={`${biz.name}: switch business`}>
          <BizMark biz={biz} size={biz.mark ? 44 : 41} />
          <span className="rail-tip">Switch business</span>
        </button>
        <nav className="a-rail-nav">{biz.nav.map((n) => navItem(n))}</nav>
        <div className="a-rail-foot">
          <button className="circle rail-btn" type="button" onClick={staff.signOut} aria-label="Sign out">
            <Icon name="logout" size={20} /><span className="rail-tip">Sign out</span>
          </button>
        </div>
      </aside>

      <div className="a-content">
        <header className="a-header">
          <div className="a-brand">
            <button type="button" className="biz-switch" onClick={() => setSwitching(true)} aria-label={`${biz.name}. Switch business`}>
              <span className="biz-switch-name">{biz.mark ? <BizMark biz={biz} size={34} /> : <span className="biz-dot" aria-hidden="true" />}{biz.name}<Icon name="chevronDown" size={20} /></span>
              <span className="biz-switch-sub">{biz.tagline}{pageName ? <span className="logo-sub"> · {pageName}</span> : null}</span>
            </button>
          </div>
          <div className="a-actions" ref={setHeroNode} />
          <div className="a-user">
            <DateChip />
            <Link to={biz.to("/settings")} className="a-me" aria-label="Your account">
              <Avatar initials={initials(staff.name)} tone="ink" size={52} />
              <span className="a-me-text"><b>{staff.name}</b><small>{staff.email || staff.username}</small></span>
            </Link>
          </div>
        </header>
        <main className="a-main" id="main">
          <HeroSlot.Provider value={heroNode}>{children}</HeroSlot.Provider>
        </main>
      </div>

      <nav className="a-tabbar" aria-label="Main navigation">
        {barItems.map((n) => navItem(n, "sm"))}
        <button type="button" className={`circle rail-btn sm${moreItems.some((n) => n.to === page) || page === "documents" ? " active" : ""}`}
          onClick={() => setMoreOpen(true)} aria-label="More pages">
          <Icon name="more" size={21} />
        </button>
      </nav>
      {moreOpen ? (
        <Dialog title="More" onClose={() => setMoreOpen(false)} width={420}>
          <nav className="more-list" aria-label="More pages">
            {moreItems.map((n) => {
              const count = n.count ? badges[n.count] : 0;
              return (
                <NavLink key={n.to} to={biz.to(`/${n.to}`)} className="more-item" onClick={() => setMoreOpen(false)}>
                  <span className="circle"><Icon name={n.icon} size={20} /></span>
                  <span className="grow">{n.label}</span>
                  {count ? <span className="rail-badge static">{count}</span> : <Icon name="chevronRight" size={18} />}
                </NavLink>
              );
            })}
            <button type="button" className="more-item" onClick={() => { setMoreOpen(false); setSwitching(true); }}>
              <span className="circle"><Icon name="switch" size={20} /></span>
              <span className="grow">Switch business</span>
            </button>
            <button type="button" className="more-item" onClick={staff.signOut}>
              <span className="circle"><Icon name="logout" size={20} /></span>
              <span className="grow">Sign out</span>
            </button>
          </nav>
        </Dialog>
      ) : null}
      {switching ? <Switcher onClose={() => setSwitching(false)} /> : null}
    </div>
  );
}
