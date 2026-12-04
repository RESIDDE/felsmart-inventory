// FEL Agro: produce in store (harvests in, sales out), prices, and losses.
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, naira, nairaShort, units } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import { ActionButton, Choices, Loaded, MoneyInput, PageHeader, Tile, rowProps, useSave, Pager, usePager, Section } from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { useStaff } from "../../app/session.jsx";

const MOVE_LABEL = { harvest: "Harvested", sale: "Sold", return: "Returned", loss: "Lost", count: "Count correction" };

export default function Produce() {
  const biz = useBiz();
  usePageTitle(`Produce · ${biz.name}`);
  const state = usePolling(biz.api("/produce"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null);

  useEffect(() => {
    const id = params.get("produce");
    if (id) {
      setOpenId(Number(id));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };
  const pager = usePager(state.data?.produce || []);
  return (
    <>
      <PageHeader title="Produce">
        <Can page="produce" action="add"><button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" size={18} />Add produce</button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 360]}>
        {(data) => (
          <>
            <div className="tiles">
              <Tile label="In store now" value={nairaShort(data.summary.value)} title={naira(data.summary.value)} hint="at today's prices" />
              <Tile label="Kinds of produce" value={data.summary.lines} hint={data.summary.empty ? `${data.summary.empty} with none in store` : "all in store"} />
              <Tile label="Harvested (30 days)" value={nairaShort(data.produce.reduce((s, p) => s + p.harvested_30 * p.price, 0))} hint="worth, at today's prices" />
              <Tile label="Sold (30 days)" value={nairaShort(data.produce.reduce((s, p) => s + p.sold_30 * p.price, 0))} hint="worth, at today's prices" />
            </div>
            <section className="card flush">
              {data.produce.length ? (
                <><div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>Produce</th><th className="right">In store</th><th className="right">Price</th><th className="right hide-sm">Worth</th>
                        <th className="right hide-md">Harvested</th><th className="right hide-md">Sold</th><th className="right hide-lg">Lost</th></tr>
                    </thead>
                    <tbody>
                      {pager.rows.map((p) => (
                        <tr key={p.id} {...rowProps(() => setOpenId(p.id))}>
                          <td><button type="button" className="cell-btn" onClick={() => setOpenId(p.id)}><b>{p.name}</b><span>sold by the {p.unit}</span></button></td>
                          <td className={`right num${p.qty > 0 ? "" : " muted"}`}>{p.in_store}</td>
                          <td className="right num">{naira(p.price)}<span className="cell-sub">per {p.unit}</span></td>
                          <td className="right num hide-sm">{naira(p.value)}</td>
                          <td className="right num hide-md">{p.harvested_30 ? units(p.harvested_30, p.unit) : "—"}<span className="cell-sub">30 days</span></td>
                          <td className="right num hide-md">{p.sold_30 ? units(p.sold_30, p.unit) : "—"}<span className="cell-sub">30 days</span></td>
                          <td className={`right num hide-lg${p.lost_30 ? " bad-text" : ""}`}>{p.lost_30 ? units(p.lost_30, p.unit) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
            <Pager pager={pager} label="kinds of produce" /></>
              ) : <EmptyState icon="basket" title="No produce yet">Add what the farm sells (maize by the bag, eggs by the crate…). Harvests on the Farm page fill the store.</EmptyState>}
            </section>
          </>
        )}
      </Loaded>
      {openId ? <ProduceDialog id={openId} onClose={() => setOpenId(null)} onChanged={changed} onEdit={(p) => { setOpenId(null); setForm(p); }} /> : null}
      {form && state.data ? <ProduceForm item={form.id ? form : null} units={state.data.units} onClose={() => setForm(null)} onDone={() => { setForm(null); changed(); }} /> : null}
    </>
  );
}

function ProduceDialog({ id, onClose, onChanged, onEdit }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const state = usePolling(biz.api(`/produce/${id}`), 60000);
  const [counting, setCounting] = useState(false);
  const changed = () => { state.reload(); onChanged(); };
  return (
    <Dialog title={state.data?.name || "Produce"} onClose={onClose} width={720} closeOnOutside={!counting}>
      <Loaded state={state} blocks={[80, 240]}>
        {(p) => (
          <>
            <div className="money-grid">
              <div><span>In store</span><b className="num">{units(p.qty, p.unit)}</b></div>
              <div><span>Price</span><b className="num">{naira(p.price)}</b></div>
              <div><span>Per</span><b>{p.unit}</b></div>
              <div className="good"><span>Worth</span><b className="num">{naira(Math.round(p.qty * p.price))}</b></div>
            </div>
            <div className="row wrap">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(biz.to(`/sales?sell=${p.id}`))} disabled={p.qty <= 0}><Icon name="tag" size={16} />Sell</button>
              <button type="button" className="btn btn-sm" onClick={() => navigate(biz.to(`/proformas?quote=${p.id}`))}><Icon name="clipboard" size={16} />Proforma</button>
              <Can page="produce" action="edit"><button type="button" className="btn btn-sm" onClick={() => onEdit(p)}><Icon name="edit" size={16} />Change price</button></Can>
              <Can page="produce" action="edit"><button type="button" className="btn btn-sm" onClick={() => setCounting(true)} disabled={counting}><Icon name="ban" size={16} />Record a loss</button></Can>
            </div>
            {counting ? <LossForm item={p} onCancel={() => setCounting(false)} onDone={() => { setCounting(false); changed(); }} /> : null}
            <Section label="In and out of the store">
              {p.moves.length ? (
                <ul className="mini-list">
                  {p.moves.map((m, i) => (
                    <li key={i}>
                      <span className="muted small nowrap">{date(m.on_day)}</span>
                      <span className="grow small">{MOVE_LABEL[m.kind]}{m.batch ? ` · ${m.batch}` : m.note ? ` · ${m.note}` : ""}</span>
                      <b className={`num small ${m.qty < 0 ? "bad-text" : "good-text"}`}>{m.qty > 0 ? "+" : "−"}{units(Math.abs(m.qty), p.unit)}</b>
                    </li>
                  ))}
                </ul>
              ) : <span className="muted small">Nothing has come in yet. Record a harvest on the Farm page.</span>}
            </Section>
          </>
        )}
      </Loaded>
    </Dialog>
  );
}

function LossForm({ item, onCancel, onDone }) {
  const biz = useBiz();
  const [lost, setLost] = useState("");
  const [reason, setReason] = useState("");
  const { busy, error, save } = useSave(onDone);
  const left = Math.round((item.qty - (Number(lost) || 0)) * 100) / 100;
  return (
    <form className="inset-form" onSubmit={(e) => { e.preventDefault(); save(biz.api(`/produce/${item.id}/adjust`), { counted: left, reason }, "Loss recorded."); }}>
      <b>Record a loss</b>
      <p className="muted small">Spoilt, cracked, died or eaten by pests. It comes out of the store.</p>
      <div className="form-grid">
        <label className="field"><span className="field-label">How much was lost ({item.unit}s)</span>
          <input className="input sm num" inputMode={item.decimals ? "decimal" : "numeric"} value={lost} autoFocus
            onChange={(e) => setLost(e.target.value.replace(item.decimals ? /[^\d.]/g : /\D/g, ""))} />
          <span className={`field-hint${left < 0 ? " bad" : ""}`}>{left < 0 ? "More than is in store." : `Leaves ${units(left, item.unit)}`}</span></label>
        <label className="field"><span className="field-label">Why</span>
          <input className="input sm" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Cracked in transit" /></label>
      </div>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !Number(lost) || left < 0 || !reason.trim()}>{busy ? <Spinner /> : null}Record loss</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function ProduceForm({ item, units: unitList, onClose, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState({ name: item?.name || "", unit: item?.unit || "bag", price: item ? String(item.price) : "", notes: item?.notes || "" });
  const { busy, error, save } = useSave(onDone);
  return (
    <Dialog title={item ? `Edit ${item.name}` : "Add produce"} onClose={onClose} width={560} closeOnOutside={false}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api(item ? `/produce/${item.id}` : "/produce"), f, "Saved."); }}>
        <label className="field"><span className="field-label">Name</span>
          <input className="input sm" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} required autoFocus placeholder="e.g. Maize, dry grain (100 kg bag)" /></label>
        <div className="field"><span className="field-label">Sold by the</span>
          <Choices value={f.unit} onChange={(unit) => setF({ ...f, unit })} label="Unit" options={unitList.map((u) => [u, u])} /></div>
        <div className="field"><label className="field-label" htmlFor="pr-price">Price per {f.unit}</label>
          <MoneyInput id="pr-price" className="sm" value={f.price} onChange={(price) => setF({ ...f, price })} required /></div>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          {item ? (
            <Can page="produce" action="delete">
              <ActionButton post={biz.api(`/produce/${item?.id}/delete`)} confirm="Delete for good?" success="Produce deleted."
                className="btn btn-sm btn-danger-outline" onDone={onDone}><Icon name="trash" size={16} />Delete</ActionButton>
            </Can>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
