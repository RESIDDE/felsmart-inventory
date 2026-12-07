// Building blocks shared by every business's pages.
import { useContext, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { ErrorState, FormError, PageLoader, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { digits } from "../../shared/lib/format.js";
import { useBiz } from "../business.jsx";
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

/** Shows a loader or an error until `state.data` arrives, then renders children(data). */
export function Loaded({ state, blocks, children }) {
  if (state.data) return children(state.data);
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  return <PageLoader blocks={blocks} />;
}

/** POST helper: a busy flag, an inline error and a toast on success. Returns the response, or null on error. */
export function useSave(onDone) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(url, body, message) {
    setBusy(true);
    setError("");
    try {
      const r = await api.post(url, body);
      const text = typeof message === "function" ? message(r) : message;
      if (text) toast.success(text);
      await onDone?.(r);
      return r;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save, setError };
}

/**
 * A button that POSTs to the API, shows a toast, then calls onDone (usually the page's reload).
 * With `confirm`, the first click asks for confirmation and a second click within 4 s does it.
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

export function Panel({ title, icon, tone, aside, children, flush = false, className = "", id, collapsible = false }) {
  const [collapsed, toggle] = useCollapsed(collapsible ? id : null);
  const bodyId = useId();
  return (
    <section className={`card${flush ? " flush" : ""}${collapsed ? " is-collapsed" : ""} ${className}`}
      aria-labelledby={id && title ? `${id}-h` : undefined} id={id}>
      {title ? (
        <div className="card-head">
          <div className="card-title">
            {icon ? <span className={`icon-tile sm ${tone || ""}`}><Icon name={icon} size={20} /></span> : null}
            <h2 id={id ? `${id}-h` : undefined}>{title}</h2>
          </div>
          <div className="row wrap small muted">
            {aside && !collapsed ? aside : null}
            {collapsible ? <CollapseButton collapsed={collapsed} onClick={toggle} controls={bodyId} what={title} /> : null}
          </div>
        </div>
      ) : null}
      {collapsible ? <Collapsing id={bodyId} collapsed={collapsed}>{children}</Collapsing> : children}
    </section>
  );
}

// ---------------------------------------------------------------- collapsing cards and sections

const COLLAPSED_KEY = "felsmart.collapsed";

function readCollapsed() {
  try { return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "[]")); } catch { return new Set(); }
}

/** Whether the card with this id is collapsed, remembered in this browser (null id: never collapsed). */
export function useCollapsed(id) {
  const [collapsed, setCollapsed] = useState(() => (id ? readCollapsed().has(id) : false));
  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      const all = readCollapsed();
      if (next) all.add(id); else all.delete(id);
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...all]));
    } catch { /* private mode: it just isn't remembered */ }
  }
  return [collapsed, toggle];
}

/** The small arrow that folds a card or section away and opens it again. */
export function CollapseButton({ collapsed, onClick, controls, what }) {
  return (
    <button type="button" className={`collapse-btn${collapsed ? " is-collapsed" : ""}`} onClick={onClick}
      aria-expanded={!collapsed} aria-controls={controls} aria-label={`${collapsed ? "Show" : "Hide"} ${what}`}
      title={collapsed ? "Show" : "Hide"}>
      <Icon name="chevronDown" size={18} />
    </button>
  );
}

/** Folds its children away smoothly; folded content can't be tabbed into. */
export function Collapsing({ id, collapsed, children }) {
  return (
    <div id={id} className={`collapsing${collapsed ? " is-collapsed" : ""}`} inert={collapsed || undefined}>
      <div className="collapsing-inner">{children}</div>
    </div>
  );
}

/** A labelled section of a detail window (Contact, Purchases, History…) that folds away with its arrow. */
export function Section({ label, children, className = "" }) {
  const [collapsed, setCollapsed] = useState(false);
  const bodyId = useId();
  return (
    <div className={`dialog-section${collapsed ? " is-collapsed" : ""} ${className}`}>
      <button type="button" className="section-toggle" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed} aria-controls={bodyId}>
        <span className="dialog-label">{label}</span>
        <Icon name="chevronDown" size={16} />
      </button>
      <Collapsing id={bodyId} collapsed={collapsed}>{children}</Collapsing>
    </div>
  );
}

// ---------------------------------------------------------------- pages of a long list

const PAGE_SIZES = [10, 25, 50, 100];
const SIZE_KEY = "felsmart.pageSize";

function savedSize() {
  try {
    const n = Number(localStorage.getItem(SIZE_KEY));
    return PAGE_SIZES.includes(n) ? n : 25;
  } catch { return 25; }
}

/**
 * Splits a long list into pages. Goes back to page 1 when the list itself changes (a new filter or search);
 * the number per page is remembered in this browser.
 */
export function usePager(rows) {
  const [size, setSizeState] = useState(savedSize);
  const [page, setPage] = useState(1);
  const first = rows[0];
  const signature = `${rows.length}:${first?.id ?? first?.key ?? first?.entry?.key ?? ""}`;
  const [seen, setSeen] = useState(signature);
  if (seen !== signature) {   // a different list: start again from its first page
    setSeen(signature);
    setPage(1);
  }
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages);
  const start = (current - 1) * size;
  function setSize(n) {
    setSizeState(n);
    setPage(1);
    try { localStorage.setItem(SIZE_KEY, String(n)); } catch { /* not remembered */ }
  }
  return { rows: rows.slice(start, start + size), page: current, pages, size, total: rows.length, start, setPage, setSize };
}

/** A list inside a window that pages itself once it gets long: render(item) gives each <li>. */
export function PagedList({ items, label, render, className = "mini-list" }) {
  const pager = usePager(items);
  return (
    <>
      <ul className={className}>{pager.rows.map(render)}</ul>
      <Pager pager={pager} label={label} />
    </>
  );
}

/** 1 … 4 5 6 … 12: the page buttons to show around the current page. */
function pageList(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = [1];
  const from = Math.max(2, Math.min(page - 1, pages - 4));
  const to = Math.min(pages - 1, Math.max(page + 1, 5));
  if (from > 2) out.push("gap-a");
  for (let p = from; p <= to; p += 1) out.push(p);
  if (to < pages - 1) out.push("gap-b");
  out.push(pages);
  return out;
}

/** The page controls under a long list: where you are, the pages, and how many to show per page. */
export function Pager({ pager, label = "items" }) {
  const ref = useRef(null);
  const { page, pages, total, start, size } = pager;
  if (total <= PAGE_SIZES[0]) return null;
  function go(p) {
    pager.setPage(p);
    const card = ref.current?.closest(".card") || ref.current;
    if (card && card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: "start" });
  }
  return (
    <nav className="pager" aria-label={`Pages of ${label}`} ref={ref}>
      <span className="pager-info">
        {total <= size ? `All ${total.toLocaleString("en-NG")} ${label}` : `${(start + 1).toLocaleString("en-NG")}–${Math.min(start + size, total).toLocaleString("en-NG")} of ${total.toLocaleString("en-NG")} ${label}`}
      </span>
      {pages > 1 ? (
        <div className="pager-pages">
          <button type="button" className="pager-btn" onClick={() => go(page - 1)} disabled={page === 1} aria-label="Previous page">
            <Icon name="chevronRight" size={16} className="flip" />
          </button>
          {pageList(page, pages).map((p) => (typeof p === "number" ? (
            <button key={p} type="button" className={`pager-btn${p === page ? " on" : ""}`} onClick={() => go(p)}
              aria-current={p === page ? "page" : undefined} aria-label={`Page ${p}`}>{p}</button>
          ) : <span key={p} className="pager-gap" aria-hidden="true">…</span>))}
          <button type="button" className="pager-btn" onClick={() => go(page + 1)} disabled={page === pages} aria-label="Next page">
            <Icon name="chevronRight" size={16} />
          </button>
        </div>
      ) : null}
      <label className="pager-size">
        <span>Show</span>
        <select className="select sm" value={size} onChange={(e) => pager.setSize(Number(e.target.value))} aria-label="How many per page">
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <span>per page</span>
      </label>
    </nav>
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

/** A figure at the top of a page. `value` is the big number, `hint` the line under it. */
export function Tile({ label, value, hint, tone, title }) {
  return (
    <div className={`tile${tone ? ` ${tone}` : ""}`} title={title}>
      <span>{label}</span>
      <b className="num">{value}</b>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

/** An on/off switch with its label. */
export function Toggle({ checked, onChange, label, small = false }) {
  return (
    <label className={`toggle${small ? " sm" : ""}`}>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true"><span className="toggle-thumb" /></span>
      <span className="toggle-label">{label}</span>
    </label>
  );
}

/** Pill buttons for picking one option: [["value", "Label"], ...] */
export function Choices({ value, onChange, options, label }) {
  return (
    <div className="choice-row" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" className={`choice${value === v ? " on" : ""}`} aria-pressed={value === v}
          onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/** A naira amount. Shows commas while typing; `value` and onChange use plain digits ("25000000"). */
export function MoneyInput({ value, onChange, className = "", id, ...rest }) {
  const shown = value === "" || value == null ? "" : Number(value).toLocaleString("en-NG");
  return (
    <div className={`money-input ${className}`}>
      <span className="money-prefix" aria-hidden="true">₦</span>
      <input id={id} className="input num" inputMode="numeric" autoComplete="off" value={shown}
        onChange={(e) => onChange(digits(e.target.value))} {...rest} />
    </div>
  );
}

/** Status labels and colours for sales, proformas, vehicles, receipts and archived documents. */
const STATES = {
  // auto repair jobs (Felsmart)
  booked: ["Booked in", "neutral"],
  in_progress: ["Being worked on", "warn"],
  waiting_parts: ["Waiting for parts", "bad"],
  ready: ["Ready for collection", "good"],
  collected: ["Collected", "outline"],
  cancelled: ["Cancelled", "outline"],
  paid: ["Paid", "good"],
  part_paid: ["Part paid", "warn"],
  unpaid: ["Unpaid", "neutral"],
  overdue: ["Overdue", "bad"],
  void: ["Void", "outline"],
  open: ["Open", "good"],
  expired: ["Expired", "warn"],
  converted: ["Sold", "neutral"],
  available: ["Available", "good"],
  reserved: ["Reserved", "warn"],
  sold: ["Sold", "neutral"],
  active: ["Valid", "good"],
  issued: ["Issued", "neutral"],
  // stock (FEL Sunny, FEL Agro)
  ok: ["In stock", "good"],
  low: ["Low", "warn"],
  out: ["Out of stock", "bad"],
  retired: ["Not sold", "outline"],
  // farm batches (FEL Agro)
  growing: ["Growing", "good"],
  closed: ["Closed", "outline"],
  // properties and leases (FEL Properties)
  let: ["Let", "neutral"],
  vacant: ["Vacant", "warn"],
  ending: ["Ending soon", "warn"],
  ended: ["Ended", "outline"],
  part: ["Part paid", "warn"],
};

export function StatusChip({ state, label }) {
  const [text, tone] = STATES[state] || [state, "neutral"];
  return <span className={`chip chip-${tone}`}>{label || text}</span>;
}

export const KIND_LABEL = { invoice: "Invoice", receipt: "Receipt", proforma: "Proforma" };

/** Asks why something is being voided, then POSTs { reason } to `post`. */
export function VoidForm({ what, post, warning, onCancel, onDone }) {
  const [reason, setReason] = useState("");
  const { busy, error, save } = useSave(onDone);
  return (
    <form className="confirm-box" onSubmit={(e) => { e.preventDefault(); save(post, { reason }, `${what} voided.`); }}>
      <p><b>Void {what.toLowerCase()}?</b> {warning}</p>
      <FormError>{error}</FormError>
      <label className="field">
        <span className="field-label">Reason (kept on record)</span>
        <input className="input sm" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={240} autoFocus
          placeholder="e.g. Customer's bank reversed the transfer" />
      </label>
      <div className="row wrap">
        <button className="btn btn-danger btn-sm" type="submit" disabled={busy || !reason.trim()}>
          {busy ? <Spinner /> : <Icon name="ban" size={16} />}Void {what.toLowerCase()}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel} disabled={busy}>Keep it</button>
      </div>
    </form>
  );
}

/** "Invoice INV-0015 issued" with a link to view and print each new document. */
export function IssuedNotice({ title, docs, children }) {
  const biz = useBiz();
  return (
    <div className="issued">
      <span className="issued-icon"><Icon name="check" size={30} strokeWidth={2.4} /></span>
      <h3>{title}</h3>
      <div className="issued-docs">
        {docs.filter((d) => d && d.id).map((d) => (
          <Link key={d.id} className="issued-doc" to={biz.to(`/documents/${d.id}`)}>
            <span className="icon-tile sm"><Icon name={d.icon || "file"} size={20} /></span>
            <span className="stack-sm grow">
              <b>{d.label}</b>
              <span className="muted small">{d.note}</span>
            </span>
            <span className="row small accent nowrap"><Icon name="printer" size={16} />View & print</span>
          </Link>
        ))}
      </div>
      {children}
    </div>
  );
}

/** Table row that opens something when clicked. The first cell should hold a real button for keyboard users. */
export function rowProps(onOpen) {
  return { className: "clickable", onClick: (e) => { if (!e.target.closest("button, a, input, select")) onOpen(); } };
}
