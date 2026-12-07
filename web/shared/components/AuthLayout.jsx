import Icon from "./Icon.jsx";
import { BrandMark, Logo } from "./ui.jsx";

/** Two-panel sign-in layout: a dark brand panel (wide screens only) and the form. */
export default function AuthLayout({ heading, text, points = [], topRight, children }) {
  return (
    <div className="auth">
      <aside className="auth-aside">
        <Logo href="/" size="lg" />
        <div className="stack" style={{ gap: 20, position: "relative", zIndex: 1 }}>
          <h2>{heading}</h2>
          <p>{text}</p>
          {points.length ? (
            <ul className="auth-points">
              {points.map((p) => (
                <li key={p}><Icon name="checkCircle" size={18} />{p}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <span className="xsmall" style={{ color: "var(--on-dark-muted)", position: "relative", zIndex: 1 }}>
          Felsmart · Felsunny Technology Ltd · FEL Agro · FEL Properties
        </span>
        <span className="auth-bolt"><BrandMark size={420} /></span>
      </aside>
      <main className="auth-main" id="main">
        <div className="auth-top">
          <Logo href="/" />
          {topRight}
        </div>
        <div className="auth-body">
          <div className="auth-card">{children}</div>
        </div>
      </main>
    </div>
  );
}
