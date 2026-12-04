// Building blocks shared by the admin pages.
import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../../shared/components/Icon.jsx";
import { ErrorState, PageLoader, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { HeroSlot } from "../heroSlot.js";

/**
 * Page header. The page's buttons go up into the top bar next to the date and profile;
 * the title is announced to screen readers (the page name also shows under the logo).
 */
export function PageHeader({ title, children }) {
  const slot = useContext(HeroSlot);
  return (
    <>
      <h1 className="sr-only">{title}</h1>
      {slot && children ? createPortal(<div className="header-actions">{children}</div>, slot) : null}
    </>
  );
}

export { ChartCard, Metric } from "../../shared/components/ChartCard.jsx";

/** Shows a loader or an error until `state.data` arrives, then renders children(data). */
export function Loaded({ state, blocks, children }) {
  if (state.data) return children(state.data);
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  return <PageLoader blocks={blocks} />;
}

/**
 * A button that POSTs to the API, shows a toast, then calls onDone (usually the page's reload).
 * With `confirm`, the first click asks "Sure?" and a second click within 4 s does it.
 */
export function ActionButton({ post, body, onDone, success = "Done.", confirm, className = "btn btn-sm", children }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!asking) return undefined;
    const t = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(t);
  }, [asking]);

  async function run() {
    if (confirm && !asking) return setAsking(true);
    setAsking(false);
    setBusy(true);
    try {
      const result = await api.post(post, body);
      const msg = typeof success === "function" ? success(result) : success;
      if (msg) toast.success(msg);
      if (onDone) await onDone(result);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" className={`${className}${asking ? " btn-confirm" : ""}`} onClick={run} disabled={busy}>
      {busy ? <Spinner /> : null}
      {asking ? confirm : children}
    </button>
  );
}

export function Panel({ title, aside, children, flush = false, className = "", id }) {
  return (
    <section className={`card${flush ? " flush" : ""} ${className}`} aria-labelledby={id ? `${id}-h` : undefined} id={id}>
      {title ? (
        <div className="card-head">
          <h2 id={id ? `${id}-h` : undefined}>{title}</h2>
          {aside ? <div className="row wrap small muted">{aside}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count != null ? <span className="count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = "Search" }) {
  return (
    <label className="search">
      <Icon name="search" size={18} />
      <span className="sr-only">{placeholder}</span>
      <input className="input sm" type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** A one-time PIN to hand to a driver. Shown until dismissed, never stored in the browser. */
export function PinNotice({ notice, onClose }) {
  if (!notice) return null;
  return (
    <div className="pin-notice" role="status">
      <span className="pin-notice-icon"><Icon name="key" size={22} /></span>
      <div className="stack" style={{ gap: 6, flex: "1 1 220px" }}>
        <b>{notice.title}</b>
        <span className="small ink-2">
          Give this PIN to <b>{notice.name}</b> ({notice.phone}). It is shown only once; they can change it in the driver app.
        </span>
      </div>
      <span className="pin-code num" aria-label={`PIN ${notice.pin.split("").join(" ")}`}>{notice.pin}</span>
      <button type="button" className="btn btn-sm" onClick={onClose}>Done</button>
    </div>
  );
}

export const STATUS_TONE = { good: "good", warn: "warn", neutral: "neutral", bad: "bad" };
export const MEMBER_TONE = { "On track": "good", New: "neutral", Close: "warn", "At risk": "warn", Waiting: "neutral" };
export const TAB_STATUS = {
  open: ["Open", "neutral"],
  repaid: ["Repaid", "good"],
  overdue: ["Overdue", "bad"],
  deducted: ["Taken from pot", "warn"],
  paid_late: ["Paid late", "warn"],
};
export const MODE_LABEL = { paid: "Paid", free: "Free Day", tab: "On tab", walkin: "Customer", reward: "Reward" };
