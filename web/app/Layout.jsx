import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

// the side rail's buttons: 60 px each, 12 px apart (measured from the page when it's drawn)
const RAIL_STEP = 72;

/** How many of the side rail's page buttons fit in its height; the rest go behind a More button at the bottom. */
function useRailFit(ref, total) {
  const [fit, setFit] = useState(total);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      // the real button size and gap (they're smaller on short screens), else the usual 60 + 12
      const first = el.querySelector(".rail-btn");
      const css = getComputedStyle(el);
      const gap = parseFloat(css.rowGap) || 12;
      const step = first ? first.offsetHeight + gap : RAIL_STEP;
      const room = el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
      const n = Math.floor((room + gap) / step);
      // all of them, or all but the More button's place (keep at least a few, the rail scrolls below that)
      setFit(n >= total ? total : Math.max(3, n - 1));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, total]);
  return fit;
}

/** The rail's name labels sit outside the rail, so they're placed on the screen (the rail itself can scroll and would
 *  cut them off): put the hovered or focused button's label beside it. */
function placeTip(e) {
  const btn = e.target.closest?.(".rail-btn");
  if (!btn) return;
  const r = btn.getBoundingClientRect();
  btn.style.setProperty("--tip-x", `${r.right + 14}px`);
  btn.style.setProperty("--tip-y", `${r.top + r.height / 2}px`);
}

export default function Layout({ children }) {
  const staff = useStaff();
  const biz = useBiz();
  const { pathname } = useLocation();
  const [heroNode, setHeroNode] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const badges = useBadges(biz, pathname, staff.version);
  const railNav = useRef(null);
  const railFit = useRailFit(railNav, biz.nav.length);
  const railShown = biz.nav.slice(0, railFit);
  const railRest = biz.nav.slice(railFit);
  const [railMore, setRailMore] = useState(false);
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
    // and "Add to Home Screen" on an iPhone or iPad uses the business's own icon and short name
    const touch = document.querySelector('link[rel="apple-touch-icon"]');
    if (touch) touch.href = biz.touchIcon || "/brand/felsmart-touch.png";
    const appTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appTitle) appTitle.content = biz.short || biz.name;
    rememberBusiness(biz.key);
  }, [biz.key]);

  useEffect(() => { window.scrollTo(0, 0); setRailMore(false); }, [pathname]);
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
      <aside className="a-rail" aria-label="Main navigation" onPointerOver={placeTip} onFocus={placeTip}>
        <button type="button" className="logo-mark rail-btn" onClick={() => setSwitching(true)} aria-label={`${biz.name}: switch business`}>
          <BizMark biz={biz} size={biz.mark ? 44 : 41} />
          <span className="rail-tip">Switch business</span>
        </button>
        <nav className="a-rail-nav" ref={railNav}>
          {railShown.map((n) => navItem(n))}
          {railRest.length ? (
            <RailMore items={railRest} badges={badges} page={page} open={railMore} onOpen={setRailMore} />
          ) : null}
        </nav>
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

/** The side rail's last button when not every page fits: opens the other pages in a panel beside the rail. */
function RailMore({ items, badges, page, open, onOpen }) {
  const biz = useBiz();
  const btn = useRef(null);
  const panel = useRef(null);
  const [pos, setPos] = useState(null);
  const here = items.some((n) => n.to === page);
  const waiting = items.reduce((t, n) => t + (n.count ? badges[n.count] || 0 : 0), 0);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    // beside the button, its bottom level with the button's (and never off the top of the screen)
    setPos({ left: r.right + 16, bottom: Math.max(16, window.innerHeight - r.bottom) });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!panel.current?.contains(e.target) && !btn.current?.contains(e.target)) onOpen(false); };
    const esc = (e) => { if (e.key === "Escape") { onOpen(false); btn.current?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open, onOpen]);

  return (
    <>
      <button ref={btn} type="button" className={`circle rail-btn${here || open ? " active" : ""}`} aria-expanded={open}
        aria-haspopup="true" onClick={() => onOpen(!open)} aria-label={`More pages (${items.length})`}>
        <Icon name={open ? "x" : "menu"} size={21} />
        {waiting && !open ? <span className="rail-badge">{waiting}</span> : null}
        {open ? null : <span className="rail-tip">More pages</span>}
      </button>
      {open && pos ? (
        <nav ref={panel} className="rail-flyout" style={{ left: pos.left, bottom: pos.bottom }} aria-label="More pages">
          {items.map((n) => {
            const count = n.count ? badges[n.count] : 0;
            return (
              <NavLink key={n.to} to={biz.to(`/${n.to}`)} className="more-item" onClick={() => onOpen(false)}>
                <span className="circle"><Icon name={n.icon} size={20} /></span>
                <span className="grow">{n.label}</span>
                {count ? <span className="rail-badge static">{count}</span> : null}
              </NavLink>
            );
          })}
        </nav>
      ) : null}
    </>
  );
}
