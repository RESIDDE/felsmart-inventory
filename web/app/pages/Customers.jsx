// Customers: everyone the business sells to or quotes, what they've bought, and what they owe.
// Shared by any business that lists "customers" in its pages (Felsmart and Felsunny). A customer can be shared with
// another business in the group: it gets its own copy, so it can sell to them and put them on its documents.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, dateTime, initials, naira, nairaShort, plural } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../business.jsx";
import { BUSINESS_LIST } from "../../businesses/index.js";
import { api } from "../../shared/lib/api.js";
import { useToast } from "../../shared/components/Toast.jsx";
import { ExportMenu, Filters, ActionButton, Loaded, PageHeader, SearchInput, Segmented, StatusChip, Tile, rowProps, useSave, Pager, usePager, Section, PagedList } from "../components/common.jsx";
import { BLANK_CUSTOMER, CustomerFields, recordOf } from "../components/CustomerPicker.jsx";
import Dialog from "../components/Dialog.jsx";
import { exportCustomer, exportCustomers } from "./customerExport.js";
import { canDo, useStaff } from "../session.jsx";

const BIZ_NAME = Object.fromEntries(BUSINESS_LIST.map((b) => [b.key, b.name]));
/** "sunny:12" → "Felsunny Technology Ltd" */
const fromName = (link) => BIZ_NAME[String(link).split(":")[0]] || "another business";

const FILTERS = [
  ["all", "All", () => true],
  ["buyers", "Have bought", (c) => c.invoices > 0],
  ["owing", "Owing", (c) => c.owing > 0],
  ["prospects", "Quoted, not bought", (c) => !c.invoices && c.open_proformas > 0],
  ["companies", "Companies", (c) => c.kind === "company"],
];

export default function Customers() {
  const biz = useBiz();
  usePageTitle(`Customers · ${biz.name}`);
  const state = usePolling(biz.api("/customers"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // {} new, or the customer being edited

  useEffect(() => {
    const id = params.get("customer");
    if (id) {
      setOpenId(Number(id));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };
  return (
    <>
      <PageHeader title="Customers">
        <Can page="customers" action="add"><button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" size={18} />Add customer</button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 460]}>{(data) => <CustomerBook data={data} onOpen={setOpenId} />}</Loaded>
      {openId ? <CustomerDialog id={openId} onClose={() => setOpenId(null)} onChanged={changed} onEdit={(c) => { setOpenId(null); setForm(c); }} /> : null}
      {form && state.data ? <CustomerForm customer={form.id ? form : null} data={state.data} onClose={() => setForm(null)}
        onDone={(c) => { setForm(null); changed(); setOpenId(c.id); }} onOpen={(c) => { setForm(null); setOpenId(c.id); }} /> : null}
    </>
  );
}

function CustomerBook({ data, onOpen }) {
  const biz = useBiz();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const { customers, summary } = data;
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => customers.filter((c) => FILTERS.find((f) => f[0] === filter)[2](c)
    && (!q || [c.name, c.customer_no, c.phone, c.alt_phone, c.email, c.city, c.id_number, c.rc_number, c.contact_person]
      .some((x) => x && x.toLowerCase().includes(q)))), [customers, filter, q]);

  const pager = usePager(rows);
  return (
    <>
      <div className="tiles">
        <Tile label="Customers" value={summary.count} hint={`${summary.count - summary.companies} people · ${summary.companies} companies`} />
        <Tile label="Bought in the last year" value={summary.bought_year} hint="customers" />
        <Tile label="Owing" value={nairaShort(summary.owing)} title={naira(summary.owing)} hint={plural(summary.owing_count, "customer")} />
        <Tile label="Overdue" value={nairaShort(summary.overdue)} title={naira(summary.overdue)} tone={summary.overdue ? "warn" : ""}
          hint={summary.overdue ? "past due dates" : "nothing late"} />
      </div>
      <section className="card flush">
        <div className="toolbar">
          <Filters groups={[{ key: "show", label: "Show", value: filter, onChange: setFilter, initial: "all",
            options: FILTERS.map(([value, label, test]) => ({ value, label, count: customers.filter(test).length })) }]} />
          <div className="toolbar-filters">
            <SearchInput value={query} onChange={setQuery} placeholder="Name, phone, email, CUS no, ID" />
            <Can page="customers" action="print">
              <ExportMenu disabled={!rows.length}
                hint={rows.length === customers.length ? `All ${rows.length} customers` : `The ${rows.length} customers shown (filters and search apply)`}
                run={(format) => exportCustomers(format, { biz, rows, fromName,
                  label: [filter === "all" ? "" : FILTERS.find((f) => f[0] === filter)[1], q ? `matching "${query.trim()}"` : ""].filter(Boolean).join(", ") || "All customers" })} />
            </Can>
          </div>
        </div>
        {rows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Customer</th><th className="hide-sm">Contact</th><th className="right hide-md">Bought</th>
                  <th className="right">Spent</th><th className="right">Owing</th><th className="hide-lg">Last purchase</th></tr>
              </thead>
              <tbody>
                {pager.rows.map((c) => (
                  <tr key={c.id} {...rowProps(() => onOpen(c.id))}>
                    <td>
                      <button type="button" className="cell-btn person-cell" onClick={() => onOpen(c.id)}>
                        <Avatar initials={initials(c.name)} size={34} tone={c.kind === "company" ? "ink" : ""} />
                        <span className="stack-sm"><b>{c.name}</b><span>{c.customer_no} · {c.kind === "company" ? "Company" : "Individual"}{c.shared_from ? ` · from ${fromName(c.shared_from)}` : ""}</span></span>
                      </button>
                    </td>
                    <td className="hide-sm small">{c.phone || "—"}{c.email ? <span className="cell-sub">{c.email}</span> : null}</td>
                    <td className="right num hide-md">{c.items ? plural(c.items, biz.key === "felsmart" ? "vehicle" : "item") : c.open_proformas ? <span className="muted small">quoted</span> : "—"}</td>
                    <td className="right num">{c.spent ? naira(c.spent) : <span className="muted">—</span>}</td>
                    <td className={`right num${c.overdue ? " bad-text" : ""}`}>{c.owing ? naira(c.owing) : <span className="muted">Nil</span>}
                      {c.overdue ? <span className="cell-sub bad-text">{naira(c.overdue)} late</span> : null}</td>
                    <td className="hide-lg small">{c.last ? date(c.last) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={pager} label="customers" /></>
        ) : <EmptyState icon="users" title={customers.length ? "No customers match" : "No customers yet"}>
          {customers.length ? "Try another filter or search." : "Customers are added when you record a sale or proforma, or here."}
        </EmptyState>}
      </section>
    </>
  );
}

function CustomerDialog({ id, onClose, onChanged, onEdit }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const state = usePolling(biz.api(`/customers/${id}`), 60000);
  const changed = () => { state.reload(); onChanged(); };
  const [sharing, setSharing] = useState(false);
  return (
    <Dialog title={state.data?.name || "Customer"} onClose={onClose} width={780} closeOnOutside={!sharing}>
      <Loaded state={state} blocks={[60, 160, 200]}>
        {(c) => (
          <>
            <div className="row wrap" style={{ gap: 10, marginTop: -8 }}>
              <span className="chip chip-neutral">{c.kind_label}</span>
              <span className="muted small">{c.customer_no} · customer since {date(c.created_at)}</span>
            </div>
            <div className="row wrap">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(biz.to(`/sales?customer=${c.id}`))}><Icon name="tag" size={16} />New sale</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate(biz.to(`/proformas?customer=${c.id}`))}><Icon name="clipboard" size={16} />New proforma</button>
              <Can page="customers" action="edit"><button type="button" className="btn btn-sm" onClick={() => onEdit(c)}><Icon name="edit" size={16} />Edit</button></Can>
              <Can page="customers" action="edit"><button type="button" className="btn btn-sm" onClick={() => setSharing(true)} disabled={sharing}><Icon name="link" size={16} />Share with…</button></Can>
              <Can page="customers" action="print"><ExportMenu hint="This customer, with their purchases and proformas" run={(format) => exportCustomer(format, { biz, customer: c, fromName })} /></Can>
            </div>
            {sharing ? <ShareBox c={c} onClose={() => setSharing(false)} onDone={() => { setSharing(false); changed(); }} /> : null}
            {c.shared?.length ? (
              <div className="shared-note">
                <Icon name="link" size={16} />
                <span className="small">
                  {c.shared.filter((x) => x.from).map((x) => <span key={x.business}>Shared from <b>{x.name}</b>{x.customer_no ? ` (${x.customer_no})` : ""}. </span>)}
                  {c.shared.some((x) => !x.from) ? <>Also a customer of {c.shared.filter((x) => !x.from).map((x, i, a) => (
                    <span key={x.business}><b>{x.name}</b> ({x.customer_no}){i < a.length - 2 ? ", " : i === a.length - 2 ? " and " : ""}</span>))}.</> : null}
                  {" "}Each business keeps its own copy: an edit here doesn't change theirs.
                </span>
              </div>
            ) : null}
            <div className="money-grid">
              <div><span>Bought</span><b className="num">{naira(c.spent)}</b></div>
              <div><span>Paid</span><b className="num">{naira(c.paid)}</b></div>
              <div className={c.owing ? "" : "good"}><span>Owing</span><b className="num">{naira(c.owing)}</b></div>
              <div className={c.overdue ? "bad" : ""}><span>Overdue</span><b className="num">{naira(c.overdue)}</b></div>
            </div>
            <Section label="Contact">
              <dl className="kv kv-2">
                <dt>Phone</dt><dd>{[c.phone, c.alt_phone].filter(Boolean).join(" · ") || "—"}</dd>
                <dt>Email</dt><dd>{c.email || "—"}</dd>
                <dt>Address</dt><dd>{[c.address, c.city].filter(Boolean).join(", ") || "—"}</dd>
                {c.kind === "company" ? (
                  <><dt>RC number</dt><dd>{c.rc_number || "—"}</dd><dt>Contact person</dt><dd>{c.contact_person || "—"}</dd></>
                ) : (
                  <><dt>ID</dt><dd>{c.id_type ? `${c.id_type}${c.id_number ? ` · ${c.id_number}` : ""}` : "—"}</dd></>
                )}
              </dl>
              {c.notes ? <p className="small ink-2 pre-line">{c.notes}</p> : null}
            </Section>
            <Section label="Purchases">
              {c.sales.length ? (
                <PagedList items={c.sales} label="purchases" render={(s) => (
                  <li key={s.id} className={s.state === "void" ? "is-void" : ""}>
                    <Link className="small nowrap" to={biz.to(`/sales?sale=${s.id}`)}>{s.invoice_no}</Link>
                    <span className="grow small">{date(s.sold_on)} · {s.summary}</span>
                    <b className="num small">{naira(s.total)}</b>
                    <StatusChip state={s.state} />
                  </li>
                )} />
              ) : <span className="muted small">Hasn't bought anything yet.</span>}
            </Section>
            {c.proformas.length ? (
              <Section label="Proformas">
                <ul className="mini-list">
                  {c.proformas.map((p) => (
                    <li key={p.id}>
                      <Link className="small nowrap" to={biz.to(`/proformas?proforma=${p.id}`)}>{p.proforma_no}</Link>
                      <span className="grow small">{date(p.issued_on)} · valid until {date(p.valid_until)}</span>
                      <b className="num small">{naira(p.total)}</b>
                      <StatusChip state={p.state} />
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
            {c.history.length ? (
              <Section label="History">
                <ul className="history">{c.history.map((h, i) => <li key={i}><span className="muted xsmall nowrap">{dateTime(h.at)}</span><span className="small">{h.summary}</span><span className="muted xsmall">{h.actor}</span></li>)}</ul>
              </Section>
            ) : null}
            {!c.sales.length && !c.proformas.length ? (
              <div className="dialog-section">
                <Can page="customers" action="delete"><ActionButton post={biz.api(`/customers/${c.id}/delete`)} className="btn btn-sm btn-danger-outline" confirm="Yes, remove"
                  success="Customer removed." onDone={() => { onChanged(); onClose(); }}><Icon name="trash" size={16} />Remove customer</ActionButton></Can>
                <span className="muted xsmall">Only customers without sales or proformas can be removed.</span>
              </div>
            ) : null}
          </>
        )}
      </Loaded>
    </Dialog>
  );
}

/** Pick the other businesses to share this customer with: only those where this person may add customers. */
function ShareBox({ c, onClose, onDone }) {
  const biz = useBiz();
  const staff = useStaff();
  const toast = useToast();
  const already = new Set((c.shared || []).map((x) => x.business));
  const targets = BUSINESS_LIST.filter((b) => b.key !== biz.key && staff.businesses.some((x) => x.key === b.key)
    && canDo(staff, b.key, b.nav.some((n) => n.to === "customers") ? "customers" : "sales", "add"));
  const [picked, setPicked] = useState(() => targets.filter((b) => !already.has(b.key)).slice(0, 1).map((b) => b.key));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const flip = (key) => setPicked(picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key]);

  async function share(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api.post(biz.api(`/customers/${c.id}/share`), { to: picked });
      const said = r.results.map((x) => (x.already ? `already with ${x.name} (${x.customer_no})` : `shared with ${x.name} as ${x.customer_no}`));
      toast.success(`${c.name}: ${said.join("; ")}.`);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inset-form" onSubmit={share}>
      <span className="field-label">Share {c.name} with</span>
      {targets.length ? (
        <div className="share-targets">
          {targets.map((b) => (
            <label key={b.key} className={`share-target${picked.includes(b.key) ? " on" : ""}`} style={{ "--biz": b.color }}>
              <input type="checkbox" checked={picked.includes(b.key)} onChange={() => flip(b.key)} />
              <span className="biz-dot" aria-hidden="true" />
              <span className="stack-sm grow"><b>{b.name}</b><span className="muted xsmall">{already.has(b.key) ? "Already a customer there" : b.tagline}</span></span>
            </label>
          ))}
        </div>
      ) : <span className="muted small">You can't add customers in the other businesses. Ask your admin.</span>}
      <p className="muted xsmall" style={{ margin: 0 }}>They get their own copy of these details, with their own customer number, so they can sell to {c.name} and
        put them on their invoices and receipts. Someone already on their list (same phone or email) isn't added twice.</p>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !picked.length}>{busy ? <Spinner /> : <Icon name="link" size={16} />}Share</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function CustomerForm({ customer, data, onClose, onDone, onOpen }) {
  const biz = useBiz();
  const [f, setF] = useState(() => (customer ? recordOf(customer) : { ...BLANK_CUSTOMER }));
  const [notes, setNotes] = useState(customer?.notes || "");
  const { busy, error, save } = useSave();
  async function submit(e) {
    e.preventDefault();
    const r = await save(biz.api(customer ? `/customers/${customer.id}` : "/customers"), { ...f, notes },
      customer ? "Customer saved." : (res) => `${res.customer.name} added as ${res.customer.customer_no}.`);
    if (r) onDone(r.customer);
  }
  return (
    <Dialog title={customer ? `Edit ${customer.customer_no}` : "Add customer"} onClose={onClose} width={680} closeOnOutside={false}>
      <form className="form" onSubmit={submit}>
        <CustomerFields value={f} onChange={setF} kinds={data.kinds} idTypes={data.id_types} customers={data.customers}
          exceptId={customer?.id} onUse={onOpen} useLabel="Open their record" autoFocus />
        <label className="field"><span className="field-label">Notes <span className="field-hint">(optional)</span></span>
          <textarea className="input textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={600} /></label>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}{customer ? "Save" : "Add customer"}</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
