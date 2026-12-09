// FEL Properties: estates and buildings, and every plot, house, flat, shop and office in them.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, dateTime, digits, naira, nairaShort } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import { Filters,
  ActionButton, Choices, Loaded, MoneyInput, PageHeader, SearchInput, Segmented, StatusChip, Tile, rowProps, useSave, Pager, usePager, Section,
} from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { useStaff } from "../../app/session.jsx";

const FILTERS = [
  ["sale", "For sale", (u) => u.purpose === "sale" && u.status !== "sold"],
  ["sold", "Sold", (u) => u.status === "sold"],
  ["rent", "For rent", (u) => u.purpose === "rent"],
  ["all", "All", () => true],
];

export default function Properties() {
  const biz = useBiz();
  usePageTitle(`Properties · ${biz.name}`);
  const state = usePolling(biz.api("/properties"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);
  const [unitForm, setUnitForm] = useState(null);
  const [estateForm, setEstateForm] = useState(null);

  useEffect(() => {
    const id = params.get("unit");
    if (id) {
      setOpenId(Number(id));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };
  return (
    <>
      <PageHeader title="Properties">
        <Can page="properties" action="add"><button type="button" className="btn" onClick={() => setEstateForm({})}><Icon name="plus" size={18} />Add estate or building</button></Can>
        <button type="button" className="btn btn-primary" onClick={() => setUnitForm({})}><Icon name="building" size={18} />Add property</button>
      </PageHeader>
      <Loaded state={state} blocks={[110, 120, 420]}>
        {(data) => <PropertyBook data={data} onOpen={setOpenId} onEstate={setEstateForm} />}
      </Loaded>
      {openId && state.data ? <UnitDialog id={openId} onClose={() => setOpenId(null)} onChanged={changed}
        onEdit={(u) => { setOpenId(null); setUnitForm(u); }} /> : null}
      {unitForm && state.data ? <UnitForm unit={unitForm.id ? unitForm : null} data={state.data} onClose={() => setUnitForm(null)}
        onDone={(id) => { setUnitForm(null); changed(); setOpenId(id); }} /> : null}
      {estateForm && state.data ? <EstateForm estate={estateForm.id ? estateForm : null} kinds={state.data.options.estate_kinds}
        onClose={() => setEstateForm(null)} onDone={() => { setEstateForm(null); changed(); }} /> : null}
    </>
  );
}

function PropertyBook({ data, onOpen, onEstate }) {
  const [filter, setFilter] = useState("sale");
  const [estate, setEstate] = useState("");
  const [query, setQuery] = useState("");
  const { units, estates, summary } = data;
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => units.filter((u) => FILTERS.find((f) => f[0] === filter)[2](u) && (!estate || u.estate_id === Number(estate))
    && (!q || [u.title, u.ref, u.title_doc, u.sold?.customer_name, u.tenant?.tenant_name].some((x) => x && x.toLowerCase().includes(q)))),
  [units, filter, estate, q]);

  const pager = usePager(rows);
  return (
    <>
      <div className="tiles">
        <Tile label="For sale" value={summary.for_sale} hint={`worth ${nairaShort(summary.for_sale_value)}`} />
        <Tile label="Sold in the last year" value={summary.sold_year} hint={summary.sold_year ? `for ${nairaShort(summary.sold_value_year)}` : "none yet"} />
        <Tile label="Rentals let" value={`${summary.let} of ${summary.rent_units}`} hint="flats, shops and offices" />
        <Tile label="Vacant" value={summary.vacant} tone={summary.vacant ? "warn" : ""} hint={summary.vacant ? "waiting for tenants" : "fully let"} />
      </div>
      <div className="estate-cards">
        {estates.map((e) => (
          <div key={e.id} className={`estate-card${Number(estate) === e.id ? " on" : ""}`}>
            <button type="button" className="estate-pick" onClick={() => setEstate(Number(estate) === e.id ? "" : String(e.id))} aria-pressed={Number(estate) === e.id}>
              <span className="icon-tile sm accent"><Icon name={e.kind === "estate" ? "home2" : "building"} size={18} /></span>
              <span className="stack-sm grow">
                <b>{e.name}</b>
                <span className="muted xsmall">{e.location}</span>
                <span className="small ink-2">
                  {e.kind === "estate" ? `${e.for_sale} for sale · ${e.sold} sold` : `${e.let} let · ${e.vacant} vacant`}
                </span>
              </span>
            </button>
            <Can page="properties" action="edit"><button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => onEstate(e)} aria-label={`Edit ${e.name}`}><Icon name="edit" size={15} /></button></Can>
          </div>
        ))}
      </div>
      <section className="card flush">
        <div className="toolbar">
          <Filters groups={[
            { key: "show", label: "Show", value: filter, onChange: setFilter, initial: "sale",
              options: FILTERS.map(([value, label, test]) => ({ value, label, count: units.filter(test).length })) },
            { key: "estate", label: "Estate or building", type: "select", value: String(estate), onChange: setEstate, initial: "",
              options: [{ value: "", label: "All estates and buildings" }, ...estates.map((e) => ({ value: String(e.id), label: e.name }))] },
          ]} />
          <div className="toolbar-filters">
            <SearchInput value={query} onChange={setQuery} placeholder="Plot, flat, buyer, tenant" />
          </div>
        </div>
        {rows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead><tr><th>Property</th><th className="hide-sm">Type</th><th className="right">Price</th><th>Status</th><th className="hide-md">Buyer or tenant</th></tr></thead>
              <tbody>
                {pager.rows.map((u) => (
                  <tr key={u.id} {...rowProps(() => onOpen(u.id))}>
                    <td><button type="button" className="cell-btn" onClick={() => onOpen(u.id)}><b>{u.label}</b><span>{u.estate} · {u.ref}</span></button></td>
                    <td className="hide-sm small ink-2">{[u.type_label, u.size_sqm && `${u.size_sqm.toLocaleString()} m²`, u.bedrooms && `${u.bedrooms}-bed`].filter(Boolean).join(" · ")}</td>
                    <td className="right num">{naira(u.sold ? u.sold.amount : u.price)}{u.purpose === "rent" ? <span className="cell-sub">a {u.period}</span> : u.title_doc ? <span className="cell-sub">{u.title_doc}</span> : null}</td>
                    <td><StatusChip state={u.state} /></td>
                    <td className="hide-md small">
                      {u.sold ? <>{u.sold.customer_name}{u.sold.balance ? <span className="cell-sub">{naira(u.sold.balance)} to pay</span> : <span className="cell-sub good-text">paid in full</span>}</>
                        : u.tenant ? <>{u.tenant.tenant_name}<span className="cell-sub">lease to {date(u.tenant.end_on)}</span></> : <span className="muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={pager} label="units" /></>
        ) : <EmptyState icon="building" title={units.length ? "Nothing here" : "No properties yet"}>
          {units.length ? "Try another filter or search." : "Add an estate or building first, then the plots, houses, flats and shops in it."}
        </EmptyState>}
      </section>
    </>
  );
}

function UnitDialog({ id, onClose, onChanged, onEdit }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const state = usePolling(biz.api(`/units/${id}`), 60000);
  const changed = () => { state.reload(); onChanged(); };
  return (
    <Dialog title={state.data?.title || "Property"} onClose={onClose} width={780}>
      <Loaded state={state} blocks={[60, 160, 200]}>
        {(u) => (
          <>
            <div className="row wrap" style={{ gap: 10, marginTop: -8 }}>
              <StatusChip state={u.state} />
              <span className="muted small">{[u.type_label, u.size_sqm && `${u.size_sqm.toLocaleString()} m²`, u.bedrooms && `${u.bedrooms}-bedroom`, u.title_doc, u.location, u.ref].filter(Boolean).join(" · ")}</span>
            </div>
            <div className="row wrap">
              {u.purpose === "sale" && u.status !== "sold" ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(biz.to(`/sales?sell=${u.id}`))}><Icon name="tag" size={16} />Sell</button>
                  <button type="button" className="btn btn-sm" onClick={() => navigate(biz.to(`/proformas?quote=${u.id}`))}><Icon name="clipboard" size={16} />Proforma</button>
                  <ActionButton post={biz.api(`/units/${u.id}/status`)} body={{ status: u.status === "reserved" ? "available" : "reserved" }}
                    success={u.status === "reserved" ? "Back on sale." : "Marked reserved."} onDone={changed}>{u.status === "reserved" ? "Mark available" : "Mark reserved"}</ActionButton>
                </>
              ) : null}
              {u.purpose === "rent" && u.state === "vacant" ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(biz.to(`/rentals?let=${u.id}`))}><Icon name="key" size={16} />Let to a tenant</button>
              ) : null}
              {u.sale ? <Link className="btn btn-sm" to={biz.to(`/sales?sale=${u.sale.id}`)}><Icon name="tag" size={16} />Open sale {u.sale.invoice_no}</Link> : null}
              <Can page="properties" action="edit"><button type="button" className="btn btn-sm" onClick={() => onEdit(u)}><Icon name="edit" size={16} />Edit</button></Can>
            </div>

            <div className="money-grid">
              {u.purpose === "sale" ? (
                <>
                  <div><span>{u.sale ? "Sold for" : "Price"}</span><b className="num">{naira(u.sale ? u.sale.total : u.price)}</b></div>
                  <div><span>Paid</span><b className="num">{u.sale ? naira(u.sale.paid) : "—"}</b></div>
                  <div className={u.sale?.arrears ? "bad" : ""}><span>{u.sale?.arrears ? "Late" : "Balance"}</span><b className="num">{u.sale ? naira(u.sale.arrears || u.sale.balance) : "—"}</b></div>
                  <div><span>Costs on it</span><b className="num">{naira(u.expenses)}</b></div>
                </>
              ) : (
                <>
                  <div><span>Rent</span><b className="num">{naira(u.price)}</b></div>
                  <div><span>Per</span><b>{u.period}</b></div>
                  <div><span>Service charge</span><b className="num">{naira(u.service_charge)}</b></div>
                  <div><span>Costs on it</span><b className="num">{naira(u.expenses)}</b></div>
                </>
              )}
            </div>
            {u.sale ? (
              <p className="small ink-2">
                Sold to <b>{u.sale.customer_name}</b> on {date(u.sale.sold_on)} ({u.sale.invoice_no}){u.sale.plan ? `, on a ${u.sale.plan}-part payment plan` : ""}.
                {u.sale.next_due ? ` Next payment ${naira(u.sale.next_due.amount)} due ${date(u.sale.next_due.due_on)}.` : ""}
              </p>
            ) : null}

            {u.leases.length ? (
              <Section label="Leases">
                <ul className="mini-list">
                  {u.leases.map((x) => (
                    <li key={x.id}>
                      <Link className="small nowrap" to={biz.to(`/rentals?lease=${x.id}`)}>{x.lease_no}</Link>
                      <span className="grow small">{x.tenant_name} · {date(x.start_on)} to {date(x.end_on)}</span>
                      {x.owing ? <b className="num small bad-text">{naira(x.owing)} owed</b> : null}
                      <StatusChip state={x.state} label={x.state === "active" ? "Active" : undefined} />
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            <div className="dialog-section">
              <div className="between" style={{ width: "100%" }}>
                <span className="dialog-label">Costs on this property</span>
                <Link className="card-link" to={biz.to(`/expenses?link=${u.id}`)}><Icon name="plus" size={14} />Add a cost</Link>
              </div>
              {u.expense_list.length ? (
                <ul className="mini-list">{u.expense_list.map((e) => <li key={e.id}><span className="muted small nowrap">{date(e.spent_on)}</span><span className="grow small">{e.description}</span><b className="num small">{naira(e.amount)}</b></li>)}</ul>
              ) : <span className="muted small">No costs recorded against it.</span>}
            </div>

            {u.proformas.length ? (
              <Section label="On proformas">
                <ul className="mini-list">{u.proformas.map((p) => <li key={p.id}><Link className="small" to={biz.to(`/proformas?proforma=${p.id}`)}>{p.proforma_no}</Link><span className="grow small">{p.customer_name} · {date(p.issued_on)}</span><b className="num small">{naira(p.amount)}</b></li>)}</ul>
              </Section>
            ) : null}

            <Section label="History">
              <ul className="history">{u.history.map((h, i) => <li key={i}><span className="muted xsmall nowrap">{dateTime(h.at)}</span><span className="small">{h.summary}</span><span className="muted xsmall">{h.actor}</span></li>)}</ul>
            </Section>
            {u.status !== "sold" && u.status !== "let" && !u.leases.length ? (
              <div className="dialog-section">
                <Can page="properties" action="delete"><ActionButton post={biz.api(`/units/${u.id}/delete`)} className="btn btn-sm btn-danger-outline" confirm="Yes, remove it"
                  success="Property removed." onDone={() => { onChanged(); onClose(); }}><Icon name="trash" size={16} />Remove property</ActionButton></Can>
                <span className="muted xsmall">For properties added by mistake.</span>
              </div>
            ) : null}
          </>
        )}
      </Loaded>
    </Dialog>
  );
}

function UnitForm({ unit, data, onClose, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState(() => ({
    estate_id: unit ? String(unit.estate_id) : data.estates[0] ? String(data.estates[0].id) : "",
    label: unit?.label || "", type: unit?.type || "plot", size_sqm: unit?.size_sqm ? String(unit.size_sqm) : "",
    bedrooms: unit?.bedrooms ? String(unit.bedrooms) : "", title_doc: unit?.title_doc || "", purpose: unit?.purpose || "sale",
    price: unit ? String(unit.price) : "", period: unit?.period || "year", service_charge: unit ? String(unit.service_charge || "") : "", notes: unit?.notes || "",
  }));
  const { busy, error, save } = useSave();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    const r = await save(biz.api(unit ? `/units/${unit.id}` : "/units"), f, unit ? "Property saved." : "Property added.");
    if (r) onDone(unit ? unit.id : r.id);
  }
  if (!data.estates.length) {
    return <Dialog title="Add property" onClose={onClose}><EmptyState icon="building" title="Add an estate or building first">Every property belongs to one.</EmptyState></Dialog>;
  }
  return (
    <Dialog title={unit ? `Edit ${unit.label}` : "Add property"} onClose={onClose} width={680} closeOnOutside={false}>
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <label className="field"><span className="field-label">Estate or building</span>
            <select className="select sm" value={f.estate_id} onChange={set("estate_id")}>{data.estates.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <label className="field"><span className="field-label">Label</span>
            <input className="input sm" value={f.label} onChange={set("label")} maxLength={60} required autoFocus placeholder="e.g. Plot 17 or Flat 4A" /></label>
        </div>
        <div className="field"><span className="field-label">Type</span>
          <Choices value={f.type} onChange={(type) => setF({ ...f, type })} label="Type" options={Object.entries(data.options.unit_types)} /></div>
        <div className="form-grid">
          <label className="field"><span className="field-label">Size (m²)</span><input className="input sm num" inputMode="numeric" value={f.size_sqm} onChange={(e) => setF({ ...f, size_sqm: digits(e.target.value) })} /></label>
          <label className="field"><span className="field-label">Bedrooms</span><input className="input sm num" inputMode="numeric" value={f.bedrooms} onChange={(e) => setF({ ...f, bedrooms: digits(e.target.value).slice(0, 2) })} /></label>
          <label className="field"><span className="field-label">Title document</span>
            <input className="input sm" list="titles" value={f.title_doc} onChange={set("title_doc")} maxLength={60} />
            <datalist id="titles">{data.options.titles.map((t) => <option key={t} value={t} />)}</datalist></label>
        </div>
        <div className="field"><span className="field-label">For</span>
          <Choices value={f.purpose} onChange={(purpose) => setF({ ...f, purpose })} label="For sale or rent" options={[["sale", "Sale"], ["rent", "Rent"]]} /></div>
        <div className="form-grid">
          <div className="field"><label className="field-label" htmlFor="u-price">{f.purpose === "sale" ? "Sale price" : "Rent"}</label>
            <MoneyInput id="u-price" className="sm" value={f.price} onChange={(price) => setF({ ...f, price })} required /></div>
          {f.purpose === "rent" ? (
            <>
              <div className="field"><span className="field-label">Per</span>
                <Choices value={f.period} onChange={(period) => setF({ ...f, period })} label="Rent period" options={[["year", "Year"], ["month", "Month"]]} /></div>
              <div className="field"><label className="field-label" htmlFor="u-svc">Service charge per {f.period}</label>
                <MoneyInput id="u-svc" className="sm" value={f.service_charge} onChange={(service_charge) => setF({ ...f, service_charge })} placeholder="0" /></div>
            </>
          ) : null}
        </div>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}{unit ? "Save" : "Add property"}</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

function EstateForm({ estate, kinds, onClose, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState({ name: estate?.name || "", kind: estate?.kind || "estate", location: estate?.location || "", notes: estate?.notes || "" });
  const { busy, error, save } = useSave(onDone);
  return (
    <Dialog title={estate ? `Edit ${estate.name}` : "Add estate or building"} onClose={onClose} width={560} closeOnOutside={false}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api(estate ? `/estates/${estate.id}` : "/estates"), f, "Saved."); }}>
        <div className="field"><span className="field-label">Kind</span><Choices value={f.kind} onChange={(kind) => setF({ ...f, kind })} label="Kind" options={Object.entries(kinds)} /></div>
        <label className="field"><span className="field-label">Name</span><input className="input sm" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} required autoFocus /></label>
        <label className="field"><span className="field-label">Location</span><input className="input sm" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} maxLength={120} placeholder="e.g. Lugbe, Abuja" /></label>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          {estate ? (
            <Can page="properties" action="delete">
              <ActionButton post={biz.api(`/estates/${estate.id}/delete`)} confirm="Delete for good?" success="Deleted."
                className="btn btn-sm btn-danger-outline" onDone={onDone}><Icon name="trash" size={16} />Delete</ActionButton>
            </Can>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}

