// Small building blocks shared by the website, driver app and admin dashboard.
import { useState } from "react";
import Icon from "./Icon.jsx";
import { pct } from "../lib/format.js";

/**
 * The Felsmart wordmark with the product name under it ("Ajo Charge · Admin dashboard").
 * size: "sm" | "md" | "lg". Pass href for a plain link, or as={Link} to="/" inside an app.
 */
export function Logo({ subtitle, product = "Ajo Charge", size = "md", href, as: As = "span", onDark, ...rest }) {
  const Tag = href ? "a" : As;
  return (
    <Tag className={`logo logo-${size}`} href={href} aria-label={href || rest.to ? `Felsmart ${product} home` : undefined} {...rest}>
      <img className="logo-img" src="/brand/felsmart-logo.png" alt="Felsmart" width="1600" height="197" />
      {product ? (
        <span className="logo-product">
          {product}{subtitle ? <span className="logo-sub"> · {subtitle}</span> : null}
        </span>
      ) : null}
    </Tag>
  );
}

/** The three slanted bars from the Felsmart logo, for small square spots (icon rail, favicon). */
export function BrandMark({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="-12 -8 184 192" aria-hidden="true">
      <g fill="#FF3A20">
        <polygon points="40,0 62,0 21,176 0,176" />
        <polygon points="75,0 96,0 56,176 34,176" />
        <polygon points="110,0 158,0 118,176 70,176" />
      </g>
    </svg>
  );
}

export function Chip({ tone = "neutral", children, className = "" }) {
  return <span className={`chip chip-${tone} ${className}`}>{children}</span>;
}

export function Avatar({ initials, size = 36, tone = "", label }) {
  return (
    <span className={`avatar ${tone}`} style={{ "--size": `${size}px` }} aria-label={label} role={label ? "img" : undefined}>
      {initials}
    </span>
  );
}

export function ProgressBar({ value, max, tone, thin = false, label }) {
  const p = pct(value, max);
  return (
    <div className={`bar${tone === "warn" ? " warn" : ""}${thin ? " thin" : ""}`} role="progressbar"
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-label={label}>
      <span style={{ width: `${p}%` }} />
    </div>
  );
}

/** The crew pot: one box per free charge, filled boxes are saved free charges. */
export function PotBoxes({ filled, total, mini = false }) {
  const n = Math.max(total, filled);
  return (
    <div className={`pot${mini ? " mini" : ""}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < filled ? "full" : ""}>
          {!mini && i < filled ? <Icon name="bolt" size={16} strokeWidth={2.4} /> : null}
        </i>
      ))}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

/** A password/PIN field with a show/hide button. */
export function SecretInput({ id, value, onChange, reveal = "password", ...rest }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="input-wrap">
      <input id={id} className="input" type={shown ? "text" : "password"} value={value}
        onChange={(e) => onChange(e.target.value)} {...rest} />
      <button type="button" className="reveal" onClick={() => setShown((s) => !s)}
        aria-label={shown ? `Hide ${reveal}` : `Show ${reveal}`} aria-pressed={shown}>
        <Icon name={shown ? "eyeOff" : "eye"} size={18} />
      </button>
    </div>
  );
}

export function FormError({ children }) {
  if (!children) return null;
  return (
    <div className="form-error" role="alert">
      <Icon name="alert" size={18} />
      <span>{children}</span>
    </div>
  );
}

export function EmptyState({ icon = "info", title, children }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon name={icon} size={22} /></span>
      {title ? <b>{title}</b> : null}
      {children ? <span className="small">{children}</span> : null}
    </div>
  );
}

export function PageLoader({ blocks = [120, 220, 180] }) {
  return (
    <div className="page-loader" aria-busy="true" aria-label="Loading">
      {blocks.map((h, i) => <div key={i} className="skeleton" style={{ height: h }} />)}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="card">
      <EmptyState icon="alert" title="This page didn't load">
        {error?.message || "Something went wrong."}
      </EmptyState>
      {onRetry ? (
        <div className="row" style={{ justifyContent: "center" }}>
          <button className="btn btn-sm" type="button" onClick={onRetry}><Icon name="refresh" size={16} />Try again</button>
        </div>
      ) : null}
    </div>
  );
}

export function FullPageLoader() {
  return (
    <div className="full-center" aria-busy="true">
      <div className="row muted"><Spinner /> Loading…</div>
    </div>
  );
}
