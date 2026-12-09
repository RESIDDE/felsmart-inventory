// Felsmart: the companies and individuals vehicles are bought from, and every car that came from each.
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, initials, naira, nairaShort } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import { Filters, ActionButton, Choices, Loaded, PageHeader, SearchInput, Segmented, StatusChip, Tile, rowProps, useSave, Pager, usePager, PagedList } from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";

export default function Sources() {
  const biz = useBiz();
  usePageTitle(`Sources · ${biz.name}`);
  const state = usePolling(biz.api("/sources"), 60000);
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null);

  useEffect(() => {
    const id = params.get("source");
    if (id) {
      setOpenId(Number(id));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  return (
    <>
      <PageHeader title="Sources">
        <Can page="sources" action="add"><button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" size={18} />Add source</button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 420]}>{(data) => <SourceBook data={data} onOpen={setOpenId} />}</Loaded>
      {openId ? <SourceDialog id={openId} onClose={() => setOpenId(null)} onChanged={state.reload} onEdit={(s) => { setOpenId(null); setForm(s); }} /> : null}
      {form && state.data ? <SourceForm source={form.id ? form : null} data={state.data} onClose={() => setForm(null)}
        onDone={(id) => { setForm(null); state.reload(); setOpenId(id); }} /> : null}
    </>
  );
}

function SourceBook({ data, onOpen }) {
  const [kind, setKind] = useState("all");
  const [query, setQuery] = useState("");
  const { sources, summary } = data;
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => sources.filter((s) => (kind === "all" || s.kind === kind)
    && (!q || [s.name, s.source_no, s.country, s.phone, s.email, s.contact_person, ...s.makes].some((x) => x && x.toLowerCase().includes(q)))),
  [sources, kind, q]);
  const pager = usePager(rows);
  return (
    <>
      <p className="page-intro">Where Felsmart's vehicles come from: exporters, auctions and dealers, and people selling or trading in.
        Open one to see every car bought from them. On the Vehicles page, searching a source's name finds its cars too.</p>
      <div className="tiles">
        <Tile label="Sources" value={summary.count} hint={`${summary.companies} companies · ${summary.count - summary.companies} individuals`} />
        <Tile label="Vehicles bought" value={summary.vehicles} hint={summary.unsourced ? `${summary.unsourced} with no source recorded` : "all with a source"} />
        <Tile label="Paid to sources" value={nairaShort(summary.bought_for)} title={naira(summary.bought_for)} hint="cost of those vehicles" />
        <Tile label="Profit on what's sold" value={nairaShort(summary.profit)} title={naira(summary.profit)} hint="after costs and expenses" />
      </div>
      <section className="card flush">
        <div className="toolbar">
          <Filters groups={[{ key: "show", label: "Show", value: kind, onChange: setKind, initial: "all", options: [
            { value: "all", label: "All", count: sources.length },
            { value: "company", label: "Companies", count: sources.filter((s) => s.kind === "company").length },
            { value: "individual", label: "Individuals", count: sources.filter((s) => s.kind === "individual").length },
          ] }]} />
          <div className="toolbar-filters"><SearchInput value={query} onChange={setQuery} placeholder="Name, country, make, phone" /></div>
        </div>
        {rows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead><tr><th>Source</th><th className="hide-sm">Country</th><th className="right">Vehicles</th><th className="right hide-md">Paid</th><th className="right hide-md">Profit</th><th className="hide-lg">Makes</th></tr></thead>
              <tbody>
                {pager.rows.map((s) => (
                  <tr key={s.id} {...rowProps(() => onOpen(s.id))}>
                    <td>
                      <button type="button" className="cell-btn person-cell" onClick={() => onOpen(s.id)}>
                        <Avatar initials={initials(s.name)} size={34} tone={s.kind === "company" ? "ink" : ""} />
                        <span className="stack-sm"><b>{s.name}</b><span>{s.source_no} · {s.kind === "company" ? "Company" : "Individual"}</span></span>
                      </button>
                    </td>
                    <td className="hide-sm small">{s.country || "—"}</td>
                    <td className="right num">{s.vehicles}<span className="cell-sub">{s.in_stock} in stock · {s.sold} sold</span></td>
                    <td className="right num hide-md">{naira(s.bought_for)}</td>
                    <td className={`right num hide-md${s.profit < 0 ? " bad-text" : ""}`}>{s.sold ? naira(s.profit) : <span className="muted">—</span>}</td>
                    <td className="hide-lg small ink-2">{s.makes.join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={pager} label="sources" /></>
        ) : <EmptyState icon="truck" title={sources.length ? "No sources match" : "No sources yet"}>
          {sources.length ? "Try another search." : "Add the exporters, dealers and people you buy vehicles from."}
        </EmptyState>}
      </section>
    </>
  );
}

function SourceDialog({ id, onClose, onChanged, onEdit }) {
  const biz = useBiz();
  const state = usePolling(biz.api(`/sources/${id}`), 60000);
  const [view, setView] = useState("all");
  return (
    <Dialog title={state.data?.name || "Source"} onClose={onClose} width={860}>
      <Loaded state={state} blocks={[60, 160, 240]}>
        {(s) => {
          const cars = s.vehicle_list.filter((v) => view === "all" || (view === "stock" ? v.status !== "sold" : v.status === "sold"));
          return (
            <>
              <div className="row wrap" style={{ gap: 10, marginTop: -8 }}>
                <span className="chip chip-neutral">{s.kind_label}</span>
                <span className="muted small">{[s.source_no, s.country, s.contact_person && `contact: ${s.contact_person}`].filter(Boolean).join(" · ")}</span>
              </div>
              <div className="row wrap">
                <Can page="vehicles" action="add"><Link className="btn btn-primary btn-sm" to={biz.to(`/vehicles?add=1&source=${s.id}`)}><Icon name="plus" size={16} />Add a vehicle from them</Link></Can>
                <Can page="sources" action="edit"><button type="button" className="btn btn-sm" onClick={() => onEdit(s)}><Icon name="edit" size={16} />Edit</button></Can>
              </div>
              <div className="money-grid">
                <div><span>Vehicles</span><b className="num">{s.vehicles}</b></div>
                <div><span>Paid to them</span><b className="num">{naira(s.bought_for)}</b></div>
                <div><span>Sold for</span><b className="num">{naira(s.sold_for)}</b></div>
                <div className={s.profit < 0 ? "bad" : "good"}><span>Profit on sold</span><b className="num">{naira(s.profit)}</b></div>
              </div>
              <dl className="kv kv-2">
                <dt>Phone</dt><dd>{s.phone || "—"}</dd>
                <dt>Email</dt><dd>{s.email || "—"}</dd>
                <dt>Address</dt><dd>{s.address || "—"}</dd>
                <dt>Last bought</dt><dd>{s.last_bought ? date(s.last_bought) : "—"}</dd>
              </dl>
              {s.notes ? <p className="small ink-2 pre-line">{s.notes}</p> : null}
              <div className="dialog-section">
                <div className="between wrap" style={{ width: "100%" }}>
                  <span className="dialog-label">Vehicles from {s.name}</span>
                  <Segmented value={view} onChange={setView} label="Which vehicles" options={[
                    { value: "all", label: "All", count: s.vehicle_list.length },
                    { value: "stock", label: "In stock", count: s.in_stock },
                    { value: "sold", label: "Sold", count: s.sold },
                  ]} />
                </div>
                {cars.length ? (
                  <PagedList items={cars} label="vehicles" render={(v) => (
                    <li key={v.id}>
                      <Link className="small grow" to={biz.to(`/vehicles?vehicle=${v.id}`)}><b className="normal">{v.title}</b></Link>
                      <span className="muted xsmall nowrap">{v.stock_no}{v.vin ? ` · ${v.vin}` : ""}</span>
                      <span className="num small">{naira(v.sold ? v.sold.amount : v.price)}</span>
                      <StatusChip state={v.status} />
                    </li>
                  )} />
                ) : <span className="muted small">None here.</span>}
              </div>
              {!s.vehicles ? (
                <div className="dialog-section">
                  <Can page="sources" action="delete"><ActionButton post={biz.api(`/sources/${s.id}/delete`)} className="btn btn-sm btn-danger-outline" confirm="Yes, remove"
                    success="Source removed." onDone={() => { onChanged(); onClose(); }}><Icon name="trash" size={16} />Remove source</ActionButton></Can>
                </div>
              ) : null}
            </>
          );
        }}
      </Loaded>
    </Dialog>
  );
}

const BLANK = { kind: "company", name: "", phone: "", email: "", address: "", country: "", contact_person: "", notes: "" };

function SourceForm({ source, data, onClose, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState(() => (source ? Object.fromEntries(Object.keys(BLANK).map((k) => [k, source[k] ?? ""])) : BLANK));
  const { busy, error, save } = useSave();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    const r = await save(biz.api(source ? `/sources/${source.id}` : "/sources"), f, "Source saved.");
    if (r) onDone(r.id);
  }
  return (
    <Dialog title={source ? `Edit ${source.source_no}` : "Add source"} onClose={onClose} width={640} closeOnOutside={false}>
      <form className="form" onSubmit={submit}>
        <Choices value={f.kind} onChange={(kind) => setF({ ...f, kind })} label="Kind" options={Object.entries(data.kinds)} />
        <div className="form-grid">
          <label className="field"><span className="field-label">{f.kind === "company" ? "Company name" : "Full name"}</span>
            <input className="input sm" value={f.name} onChange={set("name")} maxLength={120} required autoFocus placeholder={f.kind === "company" ? "e.g. Atlantic Auto Exports LLC" : "e.g. Mrs. Bisi Lawal"} /></label>
          <label className="field"><span className="field-label">Country</span>
            <input className="input sm" list="countries" value={f.country} onChange={set("country")} maxLength={60} />
            <datalist id="countries">{data.countries.map((c) => <option key={c} value={c} />)}</datalist></label>
        </div>
        <div className="form-grid">
          <label className="field"><span className="field-label">Phone</span><input className="input sm" value={f.phone} onChange={set("phone")} maxLength={40} /></label>
          <label className="field"><span className="field-label">Email</span><input className="input sm" type="email" value={f.email} onChange={set("email")} maxLength={120} /></label>
          {f.kind === "company" ? <label className="field"><span className="field-label">Contact person</span><input className="input sm" value={f.contact_person} onChange={set("contact_person")} maxLength={120} /></label> : null}
        </div>
        <label className="field"><span className="field-label">Address</span><input className="input sm" value={f.address} onChange={set("address")} maxLength={240} /></label>
        <label className="field"><span className="field-label">Notes <span className="field-hint">(optional)</span></span>
          <textarea className="input textarea" rows={2} value={f.notes} onChange={set("notes")} maxLength={600} placeholder="Terms, how you pay them, reliability…" /></label>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save source</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

