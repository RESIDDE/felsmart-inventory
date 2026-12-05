// Felsmart: EV chargers for sale (wall boxes and DC units), their stock, and selling them with an invoice and receipt.
// A charger sale is an ordinary Felsmart sale: it also shows on the Sales page and in the archive, and voiding it there
// puts the chargers back in stock.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, digits, naira, nairaShort, plural, today } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import {
  ActionButton, IssuedNotice, Loaded, MoneyInput, PageHeader, SearchInput, Segmented, StatusChip, Tile, rowProps, useSave, Pager, usePager, Section,
} from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import DocumentForm from "../../app/components/DocumentForm.jsx";
import { useStaff } from "../../app/session.jsx";

const MOVE_LABEL = { stock: "Received", sale: "Sold", return: "Returned (sale voided)", count: "Count correction" };
// what the sale form's lines are called here
const ITEM = { one: "charger", many: "chargers", page: "chargers", param: "charger", icon: "charger", pick: "Choose a charger…",
  gone: "Charger sold", goneLong: "is no longer in stock" };
const EXTRAS = ["Installation and commissioning", "Cabling and electrical work", "Site survey", "Delivery", "Mounting pedestal",
  "Extended warranty", "RFID cards"];

export default function Chargers() {
  const biz = useBiz();
  usePageTitle(`EV chargers · ${biz.name}`);
  const state = usePolling(biz.api("/chargers"), 30000);
  const staff = useStaff();
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null);     // {} to add, or the charger being edited
  const [selling, setSelling] = useState(null); // [] or [charger id] to start a sale with

  const changed = () => { state.reload(); staff.refresh(); };
  const open = state.data?.chargers.find((c) => c.id === openId);

  return (
    <>
      <PageHeader title="EV chargers">
        <Can page="chargers" action="add"><button type="button" className="btn" onClick={() => setForm({})}><Icon name="plus" size={18} />Add charger</button></Can>
        <Can page="chargers" action="add"><button type="button" className="btn btn-primary" onClick={() => setSelling([])}><Icon name="receipt" size={18} />Sell charger</button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 460]}>
        {(data) => <ChargerBook data={data} onOpen={setOpenId} onAdd={() => setForm({})} />}
      </Loaded>
      {open ? (
        <ChargerDialog charger={open} onClose={() => setOpenId(null)} onChanged={changed}
          onEdit={() => { setForm(open); setOpenId(null); }} onSell={() => { setSelling([open.id]); setOpenId(null); }} />
      ) : null}
      {form && state.data ? (
        <ChargerForm charger={form.id ? form : null} options={state.data.options} onClose={() => setForm(null)}
          onDone={(id) => { setForm(null); changed(); if (id) setOpenId(id); }} />
      ) : null}
      {selling && state.data ? <SellCharger stock={state.data.stock} itemIds={selling} onClose={() => setSelling(null)} onDone={changed} /> : null}
    </>
  );
}

function ChargerBook({ data, onOpen, onAdd }) {
  const biz = useBiz();
  const [view, setView] = useState("chargers");
  const [query, setQuery] = useState("");
  const { chargers, sales, summary } = data;
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => chargers.filter((c) => !q || [c.name, c.brand, c.model_no, c.sku, c.connector].some((x) => x && x.toLowerCase().includes(q))),
    [chargers, q]);
  const saleRows = useMemo(() => sales.filter((s) => !q || [s.invoice_no, s.customer_name, s.customer_phone, s.summary].some((x) => x && x.toLowerCase().includes(q))),
    [sales, q]);
  const pager = usePager(rows);
  const salePager = usePager(saleRows);
  return (
    <>
      <div className="tiles">
        <Tile label="Chargers in stock" value={summary.in_stock} hint={`${plural(chargers.length, "model")} · worth ${nairaShort(summary.stock_value)}`} />
        <Tile label="Sold this month" value={nairaShort(summary.month_total)} title={naira(summary.month_total)} hint={plural(summary.month_count, "sale")} />
        <Tile label="Owed by customers" value={nairaShort(summary.owed)} title={naira(summary.owed)} tone={summary.owed ? "warn" : ""} hint="on charger sales" />
        <Tile label="Low or out of stock" value={summary.low} tone={summary.low ? "warn" : ""} hint={summary.low ? "time to reorder" : "all stocked"} />
      </div>
      <section className="card flush">
        <div className="toolbar">
          <Segmented value={view} onChange={setView} label="Show"
            options={[{ value: "chargers", label: "Chargers", count: chargers.length }, { value: "sales", label: "Sales and receipts", count: sales.length }]} />
          <div className="toolbar-filters">
            <SearchInput value={query} onChange={setQuery} placeholder={view === "chargers" ? "Name, brand, model, EVC no." : "Customer, phone, invoice"} />
          </div>
        </div>
        {view === "chargers" ? (
          rows.length ? (
            <><div className="table-wrap">
              <table className="table">
                <thead><tr><th>Charger</th><th className="hide-md">Type</th><th className="right">In stock</th><th className="right hide-sm">Cost</th><th className="right">Price</th><th className="right hide-md">Sold</th></tr></thead>
                <tbody>
                  {pager.rows.map((c) => (
                    <tr key={c.id} {...rowProps(() => onOpen(c.id))} className="clickable">
                      <td><button type="button" className="cell-btn" onClick={() => onOpen(c.id)}>
                        <b>{c.name}</b><span>{[c.brand, c.model_no, c.sku].filter(Boolean).join(" · ")}</span></button></td>
                      <td className="hide-md small ink-2">{c.charger_type === "dc" ? "DC" : "AC"}{c.power_kw ? ` · ${c.power_kw} kW` : ""}{c.connector ? ` · ${c.connector}` : ""}</td>
                      <td className="right"><span className="num">{c.qty}</span>
                        {c.state !== "ok" ? <span className="cell-sub"><StatusChip state={c.state} /></span> : null}</td>
                      <td className="right num hide-sm ink-2">{naira(c.cost)}</td>
                      <td className="right num">{naira(c.price)}</td>
                      <td className="right num hide-md">{c.sold || <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
              <Pager pager={pager} label="chargers" /></>
          ) : (
            <EmptyState icon="charger" title={chargers.length ? "Nothing matches" : "No chargers yet"}>
              {chargers.length ? "Try another search." : <>Add each charger model you sell, with its price and how many you have.
                <Can page="chargers" action="add"><div style={{ marginTop: 12 }}><button type="button" className="btn btn-primary btn-sm" onClick={onAdd}><Icon name="plus" size={16} />Add charger</button></div></Can></>}
            </EmptyState>
          )
        ) : saleRows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead><tr><th>Invoice</th><th>Customer</th><th className="hide-md">Chargers</th><th className="right">Total</th><th className="right">Balance</th><th>Status</th></tr></thead>
              <tbody>
                {salePager.rows.map((s) => (
                  <tr key={s.id} className={s.status === "void" ? "row-void" : ""}>
                    <td><Link className="cell-btn" to={biz.to(`/sales?sale=${s.id}`)}><b>{s.invoice_no}</b><span>{date(s.sold_on)}</span></Link></td>
                    <td>{s.customer_name}{s.customer_phone ? <span className="cell-sub">{s.customer_phone}</span> : null}</td>
                    <td className="hide-md small ink-2 clip">{s.summary}</td>
                    <td className="right num">{naira(s.total)}</td>
                    <td className={`right num${s.balance ? "" : " muted"}`}>{s.balance ? naira(s.balance) : "Nil"}</td>
                    <td><StatusChip state={s.state} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={salePager} label="sales" />
            <p className="muted xsmall" style={{ padding: "0 16px 14px" }}>Open a sale to see its invoice and receipts, record a payment, send a signing link or void it.</p></>
        ) : <EmptyState icon="receipt" title={sales.length ? "Nothing matches" : "No charger sales yet"}>
          {sales.length ? "Try another search." : "Press Sell charger to record one. You get an invoice, and a receipt for what's paid."}
        </EmptyState>}
      </section>
    </>
  );
}

function ChargerDialog({ charger: c, onClose, onChanged, onEdit, onSell }) {
  const biz = useBiz();
  const [mode, setMode] = useState(null); // "receive" | "count"
  return (
    <Dialog title={c.name} onClose={onClose} width={760} closeOnOutside={!mode}>
      <div className="row wrap" style={{ gap: 10, marginTop: -8 }}>
        <StatusChip state={c.state} />
        <span className="muted small">{c.details}</span>
      </div>
      <div className="row wrap">
        <Can page="chargers" action="add">
          <button type="button" className="btn btn-primary btn-sm" onClick={onSell} disabled={!c.qty}><Icon name="receipt" size={16} />Sell</button>
          <button type="button" className="btn btn-sm" onClick={() => setMode("receive")} disabled={mode === "receive"}><Icon name="truck" size={16} />Receive stock</button>
        </Can>
        <Can page="chargers" action="edit">
          <button type="button" className="btn btn-sm" onClick={onEdit}><Icon name="edit" size={16} />Edit</button>
          <button type="button" className="btn btn-sm" onClick={() => setMode("count")} disabled={mode === "count"}><Icon name="refresh" size={16} />Count stock</button>
        </Can>
      </div>
      <div className="money-grid">
        <div><span>In stock</span><b className="num">{c.qty}</b></div>
        <div><span>Cost each</span><b className="num">{naira(c.cost)}</b></div>
        <div><span>Selling price</span><b className="num">{naira(c.price)}</b></div>
        <div className={c.price - c.cost < 0 ? "bad" : "good"}><span>Margin each</span><b className="num">{naira(c.price - c.cost)}</b></div>
      </div>
      {mode ? <StockForm charger={c} mode={mode} onCancel={() => setMode(null)} onDone={() => { setMode(null); onChanged(); }} /> : null}
      <Section label="Stock movements">
        {c.moves.length ? (
          <ul className="mini-list">
            {c.moves.map((m) => (
              <li key={m.id}>
                <span className="muted small nowrap">{date(m.moved_on)}</span>
                <span className="grow small">{MOVE_LABEL[m.kind] || m.kind}{m.note ? ` · ${m.note}` : ""}
                  {m.sale_id ? <> · <Link to={biz.to(`/sales?sale=${m.sale_id}`)}>open sale</Link></> : null}</span>
                <b className={`num small ${m.qty < 0 ? "bad-text" : "good-text"}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</b>
              </li>
            ))}
          </ul>
        ) : <span className="muted small">No stock has moved yet.</span>}
      </Section>
      {c.notes ? <Section label="Notes"><p className="small ink-2">{c.notes}</p></Section> : null}
    </Dialog>
  );
}

function StockForm({ charger: c, mode, onCancel, onDone }) {
  const biz = useBiz();
  const receiving = mode === "receive";
  const [f, setF] = useState(receiving ? { qty: "", unit_cost: String(c.cost || ""), received_on: today(), note: "" } : { qty: String(c.qty), note: "" });
  const { busy, error, save } = useSave(onDone);
  function submit(e) {
    e.preventDefault();
    save(biz.api(`/chargers/${c.id}/${receiving ? "receive" : "count"}`), f, receiving ? "Stock received." : "Stock count corrected.");
  }
  return (
    <form className="inset-form" onSubmit={submit}>
      <b>{receiving ? "Receive new stock" : "Correct the stock count"}</b>
      <div className="form-grid">
        <label className="field"><span className="field-label">{receiving ? "Number received" : "Number actually in stock"}</span>
          <input className="input sm num" inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: digits(e.target.value).slice(0, 6) })} required autoFocus /></label>
        {receiving ? (
          <>
            <div className="field"><label className="field-label" htmlFor="rc-cost">Cost each</label>
              <MoneyInput id="rc-cost" className="sm" value={f.unit_cost} onChange={(unit_cost) => setF({ ...f, unit_cost })} /></div>
            <label className="field"><span className="field-label">Date received</span>
              <input className="input sm" type="date" value={f.received_on} max={today()} onChange={(e) => setF({ ...f, received_on: e.target.value })} /></label>
          </>
        ) : null}
      </div>
      <label className="field"><span className="field-label">{receiving ? "Note" : "Why it changed"} {receiving ? <span className="field-hint">(optional, e.g. supplier or waybill)</span> : null}</span>
        <input className="input sm" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={200} required={!receiving}
          placeholder={receiving ? "" : "e.g. one damaged in transit"} /></label>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || f.qty === ""}>{busy ? <Spinner /> : null}{receiving ? "Add to stock" : "Save count"}</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

const BLANK = { name: "", brand: "", model_no: "", charger_type: "ac", power_kw: "", phase: "", connector: "", cost: "", price: "",
  reorder_level: "1", warranty_months: "", notes: "", opening_qty: "" };

function ChargerForm({ charger, options, onClose, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState(() => (charger ? Object.fromEntries(Object.keys(BLANK).map((k) => [k, charger[k] == null ? "" : String(charger[k])])) : BLANK));
  const { busy, error, save } = useSave();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    const r = await save(biz.api(charger ? `/chargers/${charger.id}` : "/chargers"), f,
      charger ? "Charger saved." : (res) => `Added ${res.charger.name} as ${res.charger.sku}.`);
    if (r) onDone(r.charger.id);
  }
  return (
    <Dialog title={charger ? `Edit ${charger.sku}` : "Add EV charger"} onClose={onClose} width={720} closeOnOutside={false}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span className="field-label">Name</span>
          <input className="input sm" value={f.name} onChange={set("name")} maxLength={120} required autoFocus placeholder="e.g. BYD 7 kW home wallbox" /></label>
        <div className="form-grid">
          <label className="field"><span className="field-label">Brand</span>
            <input className="input sm" list="charger-brands" value={f.brand} onChange={set("brand")} maxLength={40} />
            <datalist id="charger-brands">{options.brands.map((b) => <option key={b} value={b} />)}</datalist></label>
          <label className="field"><span className="field-label">Model number</span>
            <input className="input sm mono" value={f.model_no} onChange={set("model_no")} maxLength={60} /></label>
          <label className="field"><span className="field-label">Type</span>
            <select className="select sm" value={f.charger_type} onChange={set("charger_type")}>
              {Object.entries(options.types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>
        </div>
        <div className="form-grid">
          <label className="field"><span className="field-label">Power (kW)</span>
            <input className="input sm num" inputMode="decimal" value={f.power_kw} onChange={(e) => setF({ ...f, power_kw: e.target.value.replace(/[^\d.]/g, "").slice(0, 6) })} placeholder="e.g. 7.4" /></label>
          <label className="field"><span className="field-label">Supply</span>
            <select className="select sm" value={f.phase} onChange={set("phase")}>
              <option value="">—</option>
              {options.phases.map((p) => <option key={p} value={p}>{p}</option>)}
            </select></label>
          <label className="field"><span className="field-label">Connector</span>
            <input className="input sm" list="charger-connectors" value={f.connector} onChange={set("connector")} maxLength={40} />
            <datalist id="charger-connectors">{options.connectors.map((b) => <option key={b} value={b} />)}</datalist></label>
        </div>
        <div className="form-grid">
          <div className="field"><label className="field-label" htmlFor="ch-cost">Cost each</label>
            <MoneyInput id="ch-cost" className="sm" value={f.cost} onChange={(cost) => setF({ ...f, cost })} /></div>
          <div className="field"><label className="field-label" htmlFor="ch-price">Selling price</label>
            <MoneyInput id="ch-price" className="sm" value={f.price} onChange={(price) => setF({ ...f, price })} required /></div>
          <label className="field"><span className="field-label">Warranty (months)</span>
            <input className="input sm num" inputMode="numeric" value={f.warranty_months} onChange={(e) => setF({ ...f, warranty_months: digits(e.target.value).slice(0, 3) })} /></label>
          <label className="field"><span className="field-label">Reorder when down to</span>
            <input className="input sm num" inputMode="numeric" value={f.reorder_level} onChange={(e) => setF({ ...f, reorder_level: digits(e.target.value).slice(0, 4) })} /></label>
        </div>
        {!charger ? (
          <label className="field"><span className="field-label">How many you have now <span className="field-hint">(more can be added later with Receive stock)</span></span>
            <input className="input sm num" inputMode="numeric" value={f.opening_qty} onChange={(e) => setF({ ...f, opening_qty: digits(e.target.value).slice(0, 6) })} placeholder="0" /></label>
        ) : null}
        <label className="field"><span className="field-label">Notes <span className="field-hint">(optional)</span></span>
          <textarea className="input textarea" rows={2} value={f.notes} onChange={set("notes")} maxLength={600} /></label>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}{charger ? "Save changes" : "Add charger"}</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          {charger ? (
            <Can page="chargers" action="delete">
              <ActionButton post={biz.api(`/chargers/${charger.id}/delete`)} confirm="Delete for good?" success="Charger deleted."
                className="btn btn-sm btn-danger-outline" onDone={() => onDone(null)}><Icon name="trash" size={16} />Delete</ActionButton>
            </Can>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}

/** Sell chargers: customer, chargers, installation and other charges, payment. Issues the invoice, and a receipt for what's paid. */
function SellCharger({ stock, itemIds, onClose, onDone }) {
  const biz = useBiz();
  const options = usePolling(biz.api("/form-options"), 600000);
  const [result, setResult] = useState(null);
  const { busy, error, save } = useSave();
  async function submit(body) {
    const r = await save(biz.api("/chargers/sell"), body, (res) => `Invoice ${res.sale.invoice_no} issued.`);
    if (r) {
      setResult(r);
      onDone();
    }
  }
  return (
    <Dialog title={result ? "Charger sale recorded" : "Sell EV charger"} onClose={onClose} width={960} closeOnOutside={!!result}>
      {result ? (
        <IssuedNotice title={`${result.sale.invoice_no} issued to ${result.sale.customer_name}`} docs={[
          { id: result.sale.document_id, icon: "file", label: `Invoice ${result.sale.invoice_no}`, note: `${naira(result.sale.total)} · ${result.sale.summary}` },
          result.receipt && { id: result.receipt.document_id, icon: "receipt", label: `Receipt ${result.receipt.receipt_no}`,
            note: `${naira(result.receipt.amount)} received · ${result.sale.balance ? `balance ${naira(result.sale.balance)}` : "paid in full"}` },
        ]}>
          <Link className="btn" to={biz.to(`/sales?sale=${result.sale.id}`)}><Icon name="file" size={18} />Open the sale</Link>
          <button type="button" className="btn btn-dark" onClick={onClose}>Done</button>
        </IssuedNotice>
      ) : (
        <Loaded state={options} blocks={[140, 200, 120]}>
          {(o) => (stock.some((c) => c.available > 0) ? (
            <DocumentForm mode="sale" options={{ ...o, stock }} itemIds={itemIds} item={ITEM} extras={EXTRAS}
              busy={busy} error={error} onSubmit={submit} />
          ) : (
            <EmptyState icon="charger" title={stock.length ? "No chargers in stock" : "Add a charger first"}>
              {stock.length ? "Every charger on the list is out of stock. Open one and press Receive stock, then sell it."
                : "There's nothing to sell yet. Close this, press Add charger, and enter the charger with its price and how many you have. Then sell it here."}
              <div style={{ marginTop: 12 }}><button type="button" className="btn btn-sm" onClick={onClose}>Close</button></div>
            </EmptyState>
          ))}
        </Loaded>
      )}
    </Dialog>
  );
}
