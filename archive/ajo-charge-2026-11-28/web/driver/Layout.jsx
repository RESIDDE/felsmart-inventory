import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import Icon from "../shared/components/Icon.jsx";
import { Avatar, Logo } from "../shared/components/ui.jsx";
import { PassButton } from "./components/ChargePass.jsx";
import { useDriver } from "./session.jsx";

const NAV = [
  { to: "/", label: "Home", icon: "home", end: true },
  { to: "/crew", label: "My crew", icon: "users" },
  { to: "/tab", label: "Crew Tab", icon: "card" },
  { to: "/account", label: "Account", icon: "user" },
];

export default function Layout() {
  const d = useDriver();
  const { pathname } = useLocation();
  const tabDue = !!d.tab.open;

  // Block body on purpose: newer browsers return a Promise from scrollTo, and an effect must return nothing.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="d-shell">
      <header className="d-header">
        <div className="d-brand">
          <Logo as={Link} to="/" subtitle="Driver" size="lg" />
        </div>
        <nav className="d-topnav" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="d-pill">
              <Icon name={n.icon} size={18} />
              {n.label}
              {n.to === "/tab" && tabDue ? <span className="nav-dot" aria-label="Tab due" /> : null}
            </NavLink>
          ))}
        </nav>
        <div className="d-right">
          <PassButton driver={d.driver} />
          <Link to="/account" className="d-me" aria-label="Your account">
            <span className="d-me-text">
              <b>{d.driver.name}</b>
              <small>{d.driver.crew || "Waiting list"}</small>
            </span>
            <Avatar initials={d.driver.initials} tone="ink" size={52} />
          </Link>
        </div>
      </header>

      <main className="d-main" id="main">
        <Outlet />
      </main>

      <nav className="d-tabbar" aria-label="Main">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className="d-tab">
            <span className="d-tab-circle">
              <Icon name={n.icon} size={21} />
              {n.to === "/tab" && tabDue ? <span className="nav-dot" aria-label="Tab due" /> : null}
            </span>
            <span className="d-tab-label">{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
