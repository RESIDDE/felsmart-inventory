// Choosing who a sale or proforma is for: search the customers on record by name, phone, email or CUS number, or add
// a new customer right there. Typing a phone number (or a name) that's already on record suggests that customer, so
// the same person isn't added twice. CustomerFields is also the Add/Edit customer form on the Customers page.
import { useMemo, useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar } from "../../shared/components/ui.jsx";
import { initials } from "../../shared/lib/format.js";
import { Choices } from "./common.jsx";

export const BLANK_CUSTOMER = { kind: "individual", name: "", phone: "", alt_phone: "", email: "", address: "", city: "",
  id_type: "", id_number: "", rc_number: "", contact_person: "" };

/** A phone number reduced to its digits without the country code or leading 0, so 0803…, +234 803… and 803… match. */
export function phoneKey(phone) {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.startsWith("234") && d.length > 10) d = d.slice(3);
  return d.replace(/^0+/, "");
}

const isNumber = (q) => /^[\d\s+()-]+$/.test(q) && /\d/.test(q);   // typed a phone number, not a name
const looksLikePhone = (q) => isNumber(q) && phoneKey(q).length >= 3;
const phonesOf = (c) => [c.phone, c.alt_phone].filter(Boolean);

/** The customers a search matches, best first: CUS number, then phone, then name, then the other details. */
export function searchCustomers(customers, query, limit = 8) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const digits = looksLikePhone(q) ? phoneKey(q) : "";
  const scored = [];
  for (const c of customers) {
    let score = 0;
    let why = "";
    const name = c.name.toLowerCase();
    if (c.customer_no.toLowerCase() === q) score = 100;
    else if (digits) {
      const keys = phonesOf(c).map(phoneKey);
      if (keys.some((k) => k === digits)) { score = 95; why = "phone"; }
      else if (keys.some((k) => k.startsWith(digits))) { score = 70; why = "phone"; }
      else if (keys.some((k) => k.includes(digits))) { score = 50; why = "phone"; }
    }
    if (!score) {
      if (name === q) score = 90;
      else if (name.startsWith(q)) score = 80;
      else if (name.split(/[\s.,&-]+/).some((w) => w.startsWith(q))) score = 70;
      else if (name.includes(q)) score = 45;
      else if (c.customer_no.toLowerCase().includes(q)) score = 40;
      else {
        const other = [["email", c.email], ["contact", c.contact_person], ["ID", c.id_number], ["RC", c.rc_number], ["city", c.city]]
          .find(([, v]) => v && v.toLowerCase().includes(q));
        if (other) { score = 30; why = other[0]; }
      }
    }
    if (score) scored.push({ c, score, why });
  }
  return scored.sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name)).slice(0, limit);
}

/** Customers on record that a new (or edited) customer's phone, email or name already belongs to. */
function matchesFor(customers, value, exceptId, dismissed) {
  const out = [];
  const seen = new Set(dismissed);
  if (exceptId) seen.add(exceptId);
  const add = (c, kind, exact) => { if (!seen.has(c.id)) { seen.add(c.id); out.push({ c, kind, exact }); } };
  for (const typed of [value.phone, value.alt_phone]) {
    const key = phoneKey(typed);
    if (key.length < 6) continue;
    const exact = customers.filter((c) => phonesOf(c).some((p) => phoneKey(p) === key));
    exact.forEach((c) => add(c, "phone", true));
    if (!exact.length) {
      customers.filter((c) => phonesOf(c).some((p) => phoneKey(p).startsWith(key))).slice(0, 3).forEach((c) => add(c, "phone", false));
    }
  }
  const email = value.email.trim().toLowerCase();
  if (email.includes("@")) customers.filter((c) => c.email && c.email.toLowerCase() === email).forEach((c) => add(c, "email", true));
  const name = value.name.trim().toLowerCase();
  if (name.length >= 3) customers.filter((c) => c.name.toLowerCase() === name).forEach((c) => add(c, "name", true));
  return out.slice(0, 4);
}

function contactLine(c) {
  return [phonesOf(c).join(" / "), c.email, [c.address, c.city].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
}

/** Shows the matched part of a name or number. */
function Marked({ text, query }) {
  const q = query.trim();
  const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0) return text;
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + q.length)}</mark>{text.slice(at + q.length)}</>;
}

/**
 * All of a customer's details. value is a record like BLANK_CUSTOMER; onChange gets the whole record back.
 * customers: those on record, to suggest one when a phone, email or name typed here is already theirs.
 * onUse(customer): what the suggestion's button does (link this sale to them, or open them on the Customers page).
 */
export function CustomerFields({ value, onChange, kinds, idTypes, customers, exceptId, onUse, useLabel = "Use this customer", autoFocus }) {
  const [dismissed, setDismissed] = useState([]);
  const matches = useMemo(() => matchesFor(customers, value, exceptId, dismissed), [customers, value, exceptId, dismissed]);
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const company = value.kind === "company";
  const exact = matches.some((m) => m.exact);

  return (
    <div className="customer-fields">
      <Choices value={value.kind} onChange={(kind) => onChange({ ...value, kind })} label="Kind of customer" options={Object.entries(kinds)} />
      <div className="form-grid">
        <label className="field"><span className="field-label">{company ? "Company name" : "Full name"}</span>
          <input className="input sm" value={value.name} onChange={set("name")} maxLength={120} required autoFocus={autoFocus} autoComplete="off" /></label>
        <label className="field"><span className="field-label">Phone</span>
          <input className="input sm" value={value.phone} onChange={set("phone")} maxLength={40} inputMode="tel" autoComplete="off"
            aria-describedby={matches.length ? "customer-matches" : undefined} /></label>
        {company ? (
          <label className="field"><span className="field-label">Contact person</span>
            <input className="input sm" value={value.contact_person} onChange={set("contact_person")} maxLength={120} /></label>
        ) : null}
      </div>

      {matches.length ? (
        <div className={`match-box${exact ? "" : " soft"}`} id="customer-matches" role="status">
          <span className="match-title">
            <Icon name="users" size={16} />
            {exact ? "Already a customer?" : "Customers with a number like this"}
          </span>
          <ul className="match-list">
            {matches.map(({ c, kind, exact: same }) => (
              <li key={c.id}>
                <Avatar initials={initials(c.name)} size={32} tone={c.kind === "company" ? "ink" : ""} />
                <span className="grow stack-sm">
                  <b>{c.name} <span className="muted small">{c.customer_no}</span></b>
                  <span className="small ink-2">
                    {same ? (kind === "phone" ? "This number is theirs" : kind === "email" ? "This email is theirs" : "Same name")
                      : "Number starts the same"}{contactLine(c) ? ` · ${contactLine(c)}` : ""}
                  </span>
                </span>
                <span className="row">
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => onUse(c)}>{useLabel}</button>
                  <button type="button" className="btn btn-sm btn-ghost" title="It's a different person"
                    onClick={() => { setDismissed([...dismissed, c.id]); if (kind === "name") onChange({ ...value, allow_same_name: true }); }}>
                    Not them
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="form-grid">
        <label className="field"><span className="field-label">Second phone <span className="field-hint">(optional)</span></span>
          <input className="input sm" value={value.alt_phone} onChange={set("alt_phone")} maxLength={40} inputMode="tel" autoComplete="off" /></label>
        <label className="field"><span className="field-label">Email <span className="field-hint">(optional)</span></span>
          <input className="input sm" type="email" value={value.email} onChange={set("email")} maxLength={120} autoComplete="off" /></label>
      </div>
      <div className="form-grid">
        <label className="field"><span className="field-label">Address</span>
          <input className="input sm" value={value.address} onChange={set("address")} maxLength={240} /></label>
        <label className="field"><span className="field-label">City</span>
          <input className="input sm" value={value.city} onChange={set("city")} maxLength={80} /></label>
      </div>
      {company ? (
        <label className="field"><span className="field-label">RC number <span className="field-hint">(CAC registration, optional)</span></span>
          <input className="input sm" value={value.rc_number} onChange={set("rc_number")} maxLength={40} /></label>
      ) : (
        <div className="form-grid">
          <label className="field"><span className="field-label">ID type <span className="field-hint">(optional)</span></span>
            <select className="select sm" value={value.id_type} onChange={set("id_type")}>
              <option value="">Not recorded</option>
              {idTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select></label>
          <label className="field"><span className="field-label">ID number</span>
            <input className="input sm" value={value.id_number} onChange={set("id_number")} maxLength={40} /></label>
        </div>
      )}
    </div>
  );
}

/** A customer record from the form options, as the editable record CustomerFields works on. */
export const recordOf = (c) => Object.fromEntries(Object.keys(BLANK_CUSTOMER).map((k) => [k, c[k] ?? ""]));

/** What the sale/proforma form sends as `customer` for each state of the picker; null while nobody is chosen yet. */
export function customerBody(pick) {
  if (pick.mode === "linked") return { id: pick.id };
  if (pick.mode === "walkin") return { name: "Walk-in customer" };
  if ((pick.mode === "new" || pick.mode === "edit") && pick.record.name.trim()) {
    return pick.mode === "edit" ? { id: pick.id, record: pick.record } : { record: pick.record };
  }
  return null;
}

/**
 * The Customer section of the sale and proforma forms. pick is the picker's state:
 *   { mode: "search" } · { mode: "linked", id } · { mode: "new", record } · { mode: "edit", id, record } · { mode: "walkin" }
 */
export default function CustomerPicker({ pick, onPick, options, walkin, saleWord }) {
  const customers = options.customers;
  const byId = useMemo(() => Object.fromEntries(customers.map((c) => [c.id, c])), [customers]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(pick.mode === "search");   // the search box starts focused, showing recent customers
  const input = useRef(null);
  const results = useMemo(() => searchCustomers(customers, query), [customers, query]);
  const recent = customers.slice(0, 5);
  const shown = query.trim() ? results : open ? recent.map((c) => ({ c })) : [];
  const typed = query.trim();
  const rowsCount = shown.length + (typed ? 1 : 0);   // the last row adds the search as a new customer

  const use = (c) => { onPick({ mode: "linked", id: c.id }); setQuery(""); setOpen(false); };
  const addNew = () => {
    const record = { ...BLANK_CUSTOMER };
    if (isNumber(typed)) record.phone = typed;
    else if (typed) { record.name = typed; if (/\b(ltd|limited|plc|enterprises?|ventures|company|group|inc)\b/i.test(typed)) record.kind = "company"; }
    onPick({ mode: "new", record });
    setQuery("");
    setOpen(false);
  };
  const backToSearch = () => { onPick({ mode: "search" }); setOpen(true); setTimeout(() => input.current?.focus(), 0); };

  function onKey(e) {
    if (e.key === "ArrowDown" && rowsCount) { e.preventDefault(); setOpen(true); setActive((active + 1) % rowsCount); }
    else if (e.key === "ArrowUp" && rowsCount) { e.preventDefault(); setActive((active - 1 + rowsCount) % rowsCount); }
    else if (e.key === "Enter") {
      e.preventDefault();   // never submits the sale from here
      if (active < shown.length) { if (shown[active]) use(shown[active].c); }
      else if (typed) addNew();
    } else if (e.key === "Escape" && (query || open)) { e.stopPropagation(); setQuery(""); setOpen(false); }
  }

  const head = (title, actions) => (
    <div className="between wrap">
      <h3>{title}</h3>
      <div className="row wrap">{actions}</div>
    </div>
  );

  if (pick.mode === "linked" && byId[pick.id]) {
    const c = byId[pick.id];
    return (
      <>
        {head("Customer", null)}
        <div className="cust-card">
          <Avatar initials={initials(c.name)} size={42} tone={c.kind === "company" ? "ink" : ""} />
          <span className="grow stack-sm">
            <b>{c.name}</b>
            <span className="small ink-2">{c.customer_no} · {c.kind === "company" ? "Company" : "Individual"}{c.contact_person ? ` · contact ${c.contact_person}` : ""}</span>
            <span className="small muted">{contactLine(c) || "No phone, email or address on record"}</span>
          </span>
          <span className="row wrap">
            <button type="button" className="btn btn-sm" onClick={() => onPick({ mode: "edit", id: c.id, record: recordOf(c) })}>
              <Icon name="edit" size={16} />Edit details
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={backToSearch}>Change</button>
          </span>
        </div>
      </>
    );
  }

  if (pick.mode === "walkin") {
    return (
      <>
        {head("Customer", null)}
        <div className="cust-card">
          <Avatar initials="WI" size={42} tone="ink" />
          <span className="grow stack-sm"><b>Walk-in customer</b><span className="small muted">Counter sale: no customer details needed</span></span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={backToSearch}>Change</button>
        </div>
      </>
    );
  }

  if (pick.mode === "new" || pick.mode === "edit") {
    const editing = pick.mode === "edit";
    const c = editing ? byId[pick.id] : null;
    return (
      <>
        {head(editing ? `Customer · editing ${c?.customer_no || ""}` : "New customer", (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => (editing ? onPick({ mode: "linked", id: pick.id }) : backToSearch())}>
            {editing ? "Cancel edit" : <><Icon name="search" size={16} />Search customers instead</>}
          </button>
        ))}
        <p className="small muted" style={{ marginTop: -6 }}>
          {editing ? `Your changes are saved to ${c ? `${c.name}'s` : "their"} customer record when you ${saleWord}.`
            : `Added to your customers when you ${saleWord}.`}
        </p>
        <CustomerFields value={pick.record} onChange={(record) => onPick({ ...pick, record })} kinds={options.customer_kinds}
          idTypes={options.id_types} customers={customers} exceptId={editing ? pick.id : null} autoFocus={!editing && !pick.record.name}
          onUse={(m) => onPick({ mode: "linked", id: m.id })} useLabel={editing ? "Switch to them" : "Use this customer"} />
      </>
    );
  }

  return (
    <>
      {head("Customer", (
        <>
          {walkin ? <button type="button" className="choice sm" onClick={() => onPick({ mode: "walkin" })}>Walk-in customer</button> : null}
          <button type="button" className="btn btn-sm" onClick={addNew}><Icon name="plus" size={16} />New customer</button>
        </>
      ))}
      <div className="cust-search">
        <Icon name="search" size={18} />
        <input ref={input} className="input sm" type="search" value={query} autoFocus autoComplete="off"
          placeholder="Search customers by name, phone, email or CUS number" aria-label="Search customers"
          role="combobox" aria-expanded={rowsCount > 0} aria-autocomplete="list" aria-controls="cust-results"
          aria-activedescendant={rowsCount ? `cust-opt-${active}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKey} />
      </div>
      {rowsCount ? (
        <ul className="cust-results" id="cust-results" role="listbox" aria-label="Customers">
          {!typed ? <li className="cust-results-head" role="presentation">Recent customers</li> : null}
          {shown.map(({ c, why }, i) => (
            <li key={c.id} id={`cust-opt-${i}`} role="option" aria-selected={i === active}
              className={`cust-result${i === active ? " on" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onClick={() => use(c)} onMouseEnter={() => setActive(i)}>
              <Avatar initials={initials(c.name)} size={34} tone={c.kind === "company" ? "ink" : ""} />
              <span className="grow stack-sm">
                <b><Marked text={c.name} query={why ? "" : typed} /> <span className="muted small">{c.customer_no}</span></b>
                <span className="small ink-2">
                  {phonesOf(c).length ? phonesOf(c).map((p, k) => <span key={k}>{k ? " / " : ""}{why === "phone" ? <Marked text={p} query={typed} /> : p}</span>) : "No phone"}
                  {c.email ? <> · {why === "email" ? <Marked text={c.email} query={typed} /> : c.email}</> : null}
                  {why && why !== "phone" && why !== "email" ? <span className="muted"> · matches {why}</span> : null}
                </span>
              </span>
              <Icon name="chevronRight" size={16} />
            </li>
          ))}
          {typed ? (
            <li id={`cust-opt-${shown.length}`} role="option" aria-selected={active === shown.length}
              className={`cust-result add${active === shown.length ? " on" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onClick={addNew} onMouseEnter={() => setActive(shown.length)}>
              <span className="cust-add-icon"><Icon name="plus" size={18} /></span>
              <span className="grow stack-sm">
                <b>Add {isNumber(typed) ? `a new customer with ${typed}` : `“${typed}” as a new customer`}</b>
                <span className="small muted">{shown.length ? "Not one of these? Add their details." : "No customer on record matches. Add their details."}</span>
              </span>
            </li>
          ) : null}
        </ul>
      ) : null}
    </>
  );
}
