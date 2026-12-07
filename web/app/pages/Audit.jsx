// Audit log (admins only): everything every staff member did, in every business, newest first. Sign-ins (and failed
// ones), every add, edit, void and delete, prints and downloads, signing links made, copied and sent on WhatsApp,
// signatures received, documents opened, and every change to staff logins and settings.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { date } from "../../shared/lib/format.js";
import { usePageTitle } from "../../shared/lib/hooks.js";
import { BUSINESS_LIST, BUSINESSES } from "../../businesses/index.js";
import { useBiz } from "../business.jsx";
import { Loaded, PageHeader, Panel, SearchInput } from "../components/common.jsx";

// Kinds of action for the filter: the start of the recorded action name
const KINDS = [
  { value: "", label: "Everything" },
  { value: "staff.signin", label: "Sign-ins (and failed ones)" },
  { value: "document.opened", label: "Opened a document" },
  { value: "client.print", label: "Printed" },
  { value: "client.download", label: "Downloaded" },
  { value: "client.", label: "Printed, downloaded or shared" },
  { value: "sale", label: "Sales and payments" },
  { value: "proforma", label: "Proformas" },
  { value: "agreement", label: "Agreements" },
  { value: "charger", label: "EV chargers" },
  { value: "repair", label: "Auto repairs" },
  { value: "receipt", label: "Receipt signing links" },
  { value: "expense", label: "Expenses" },
  { value: "customer", label: "Customers" },
  { value: "staff.", label: "Staff logins and access" },
  { value: "settings", label: "Settings" },
];

/** An icon and tone for a line, from its action name and summary. */
function look(r) {
  const a = r.action;
  if (a === "staff.signin_failed") return ["lock", "bad"];
  if (a === "staff.signin" || a === "staff.signout") return ["logout", ""];
  if (a.startsWith("staff.")) return ["users", "warn"];
  if (a === "document.opened") return ["eye", ""];
  if (a === "client.print") return ["printer", ""];
  if (a === "client.download") return ["download", ""];
  if (a.startsWith("client.")) return ["link", ""];
  if (/signed/.test(a) || / signed /.test(r.summary)) return ["checkCircle", "good"];
  if (/void|delete|remove|unsign/.test(a) || /^(Voided|Deleted|Removed)/.test(r.summary)) return ["trash", "bad"];
  if (/settings/.test(a)) return ["sliders", "warn"];
  return ["edit", ""];
}

/** Where a line leads, when it's about a document or an agreement in a business. */
function linkOf(r) {
  if (!r.business || !r.ref_id) return null;
  if (r.ref_type === "document") return `/${r.business}/documents/${r.ref_id}`;
  if (r.ref_type === "agreement") return `/${r.business}/agreements/${r.ref_id}`;
  return null;
}

export default function Audit() {
  const biz = useBiz();
  usePageTitle(`Audit log · ${biz.name}`);
  const [f, setF] = useState({ staff: "", business: "", action: "", from: "", to: "", q: "" });
  const [q, setQ] = useState("");
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [more, setMore] = useState(false);

  // search as they type, a moment after they stop
  useEffect(() => {
    const t = setTimeout(() => setF((x) => ({ ...x, q })), 350);
    return () => clearTimeout(t);
  }, [q]);

  const query = useMemo(() => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString(), [f]);
  const load = async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await api.get(`/api/audit?${query}`), error: null, loading: false });
    } catch (error) {
      setState({ data: null, error, loading: false });
    }
  };
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 30000);
    return () => clearInterval(t);
  }, [query]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function loadMore() {
    const rows = state.data.rows;
    setMore(true);
    try {
      const next = await api.get(`/api/audit?${query}${query ? "&" : ""}before=${rows[rows.length - 1].id}`);
      setState((s) => ({ ...s, data: { ...next, rows: [...rows, ...next.rows] } }));
    } finally {
      setMore(false);
    }
  }

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const filtered = Object.entries(f).some(([k, v]) => v && k !== "q") || q;

  return (
    <>
      <PageHeader title="Audit log" />
      <p className="page-intro">Everything everyone does, in every business, with their name: sign-ins, changes, voids and deletes,
        prints, downloads, signing links, signatures and documents opened. Only admins see this page.</p>
      <Panel>
        <div className="audit-filters">
          <SearchInput value={q} onChange={setQ} placeholder="Search, e.g. INV-0042 or a name" />
          <select className="input sm" value={f.staff} onChange={set("staff")} aria-label="Person">
            <option value="">Everyone</option>
            {(state.data?.staff || []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.username ? ` (${s.username})` : ""}</option>)}
            <option value="public">People signing links</option>
          </select>
          <select className="input sm" value={f.business} onChange={set("business")} aria-label="Business">
            <option value="">Every business</option>
            {BUSINESS_LIST.map((b) => <option key={b.key} value={b.key}>{b.name}</option>)}
            <option value="group">Sign-ins and staff logins</option>
          </select>
          <select className="input sm" value={f.action} onChange={set("action")} aria-label="What">
            {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
          <input className="input sm" type="date" value={f.from} onChange={set("from")} aria-label="From" title="From" />
          <input className="input sm" type="date" value={f.to} onChange={set("to")} aria-label="To" title="To" />
        </div>
        {filtered ? (
          <button type="button" className="link-btn small" style={{ marginBottom: 8 }}
            onClick={() => { setQ(""); setF({ staff: "", business: "", action: "", from: "", to: "", q: "" }); }}>Clear filters</button>
        ) : null}
        <Loaded state={{ ...state, reload: load }} blocks={[60, 60, 60, 60]}>
          {(data) => data.rows.length ? (
            <>
              <AuditList rows={data.rows} />
              {data.more ? (
                <div className="row" style={{ justifyContent: "center", marginTop: 16 }}>
                  <button type="button" className="btn btn-sm" onClick={loadMore} disabled={more}>{more ? <Spinner /> : null}Show older</button>
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState icon="shield" title={filtered ? "Nothing matches" : "Nothing yet"}>
              {filtered ? "Try other filters." : "What staff do will show here."}
            </EmptyState>
          )}
        </Loaded>
      </Panel>
    </>
  );
}

function AuditList({ rows }) {
  let day = null;
  const out = [];
  for (const r of rows) {
    const d = r.at.slice(0, 10);
    if (d !== day) {
      day = d;
      out.push(<li key={`d${d}`} className="audit-day">{date(d)}</li>);
    }
    const [icon, tone] = look(r);
    const b = r.business ? BUSINESSES[r.business] : null;
    const to = linkOf(r);
    out.push(
      <li key={r.id} className="audit-row">
        <span className="audit-time">{r.at.slice(11, 16)}</span>
        <span className={`audit-ico ${tone}`}><Icon name={icon} size={16} /></span>
        <span className="audit-what">
          <b>{r.staff_name}</b>{r.staff_id ? null : <span className="muted small"> (not staff)</span>}
          <span className="ink-2"> · {to ? <Link to={to}>{r.summary}</Link> : r.summary}</span>
        </span>
        {b ? <span className="audit-biz" style={{ "--biz": b.color }}><i />{b.name}</span> : <span className="audit-biz muted">Group</span>}
      </li>,
    );
  }
  return <ul className="audit-list">{out}</ul>;
}
