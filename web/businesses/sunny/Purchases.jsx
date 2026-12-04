// FEL Sunny: stock bought from suppliers, what's still owed to them, and the supplier list.
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, digits, naira, nairaShort, plural, today } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import {
  ActionButton, Choices, Loaded, MoneyInput, PageHeader, SearchInput, Segmented, StatusChip, Tile, VoidForm, rowProps, useSave, Pager, usePager, Section,
} from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { useStaff } from "../../app/session.jsx";

export default function Purchases() {
  const biz = useBiz();
  usePageTitle(`Purchases · ${biz.name}`);
  const state = usePolling(biz.api("/purchases"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [buying, setBuying] = useState(false); // true, or the product id to restock
  const [openId, setOpenId] = useState(null);
  const [editing, setEditing] = useState(null); // the purchase being corrected
  const [supplier, setSupplier] = useState(null); // {} new, or the supplier being edited

  useEffect(() => {
    if (params.get("buy")) {
      setBuying(params.get("product") || true);
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };
  const open = state.data?.purchases.find((p) => p.id === openId);

  return (
    <>
      <PageHeader title="Purchases">
        <Can page="purchases" action="add"><button type="button" className="btn" onClick={() => setSupplier({})}><Icon name="plus" size={18} />Add supplier</button></Can>
        <button type="button" className="btn btn-primary" onClick={() => setBuying(true)}><Icon name="truck" size={18} />Record purchase</button>
      </PageHeader>
      <Loaded state={state} blocks={[110, 460]}>
        {(data) => <PurchaseBook data={data} onOpen={setOpenId} onSupplier={setSupplier} />}
      </Loaded>
      {buying && state.data ? <NewPurchase data={state.data} restock={buying} onClose={() => setBuying(false)} onDone={() => { setBuying(false); changed(); }} /> : null}
      {editing && state.data ? <NewPurchase data={state.data} initial={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); changed(); }} /> : null}
      {open && !editing ? <PurchaseDialog purchase={open} methods={state.data.methods} onClose={() => setOpenId(null)} onChanged={changed}
        onEdit={() => setEditing(open)} /> : null}
      {supplier ? <SupplierForm supplier={supplier.id ? supplier : null} onClose={() => setSupplier(null)} onDone={() => { setSupplier(null); changed(); }} /> : null}
    </>
  );
}

function PurchaseBook({ data, onOpen, onSupplier }) {
  const [view, setView] = useState("purchases");
  const [query, setQuery] = useState("");
  const { purchases, suppliers, summary } = data;
  const q = query.trim().toLowerCase();
  const rows = purchases.filter((p) => !q || [p.purchase_no, p.supplier, p.reference, p.summary].some((x) => x && x.toLowerCase().includes(q)));
  const pager = usePager(rows);
  const supplierPager = usePager(suppliers);
  return (
    <>
      <div className="tiles">
        <Tile label="Bought this month" value={nairaShort(summary.month_total)} title={naira(summary.month_total)} hint={plural(summary.month_count, "purchase")} />
        <Tile label="Owed to suppliers" value={nairaShort(summary.owed)} title={naira(summary.owed)} hint={summary.owed_to ? `to ${plural(summary.owed_to, "supplier")}` : "all paid"} />
        <Tile label="Overdue to suppliers" value={summary.overdue} tone={summary.overdue ? "warn" : ""} hint={summary.overdue ? "past their payment date" : "nothing late"} />
        <Tile label="Suppliers" value={suppliers.length} hint="on record" />
      </div>
      <section className="card flush">
        <div className="toolbar">
          <Segmented value={view} onChange={setView} label="Show"
            options={[{ value: "purchases", label: "Purchases", count: purchases.length }, { value: "suppliers", label: "Suppliers", count: suppliers.length }]} />
          {view === "purchases" ? <div className="toolbar-filters"><SearchInput value={query} onChange={setQuery} placeholder="Supplier, number, product" /></div> : null}
        </div>
        {view === "purchases" ? (
          rows.length ? (
            <><div className="table-wrap">
              <table className="table">
                <thead><tr><th>Purchase</th><th>Supplier</th><th className="hide-md">Products</th><th className="right">Total</th><th className="right">Owed</th><th>Status</th></tr></thead>
                <tbody>
                  {pager.rows.map((p) => (
                    <tr key={p.id} {...rowProps(() => onOpen(p.id))} className={`clickable${p.status === "void" ? " row-void" : ""}`}>
                      <td><button type="button" className="cell-btn" onClick={() => onOpen(p.id)}><b>{p.purchase_no}</b><span>{date(p.bought_on)}</span></button></td>
                      <td>{p.supplier}{p.reference ? <span className="cell-sub">their ref {p.reference}</span> : null}</td>
                      <td className="hide-md small ink-2 clip">{p.summary}</td>
                      <td className="right num">{naira(p.total)}</td>
                      <td className="right num">{p.owed ? naira(p.owed) : <span className="good-text">Nil</span>}
                        {p.owed && p.due_on ? <span className={`cell-sub${p.state === "overdue" ? " bad-text" : ""}`}>due {date(p.due_on)}</span> : null}</td>
                      <td><StatusChip state={p.state} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager pager={pager} label="purchases" /></>
          ) : <EmptyState icon="truck" title={purchases.length ? "Nothing matches" : "No purchases yet"}>
            {purchases.length ? "Try another search." : "Record stock bought from suppliers. It's added to the products' stock straight away."}
          </EmptyState>
        ) : suppliers.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead><tr><th>Supplier</th><th className="hide-sm">Phone</th><th className="right hide-sm">Purchases</th><th className="right">Bought</th><th className="right">Owed</th></tr></thead>
              <tbody>
                {supplierPager.rows.map((s) => (
                  <tr key={s.id} {...rowProps(() => onSupplier(s))}>
                    <td><button type="button" className="cell-btn" onClick={() => onSupplier(s)}><b>{s.name}</b><span>{s.address || s.email || ""}</span></button></td>
                    <td className="hide-sm small">{s.phone || "—"}</td>
                    <td className="right num hide-sm">{s.purchases}</td>
                    <td className="right num">{naira(s.bought)}</td>
                    <td className={`right num${s.owed ? "" : " muted"}`}>{s.owed ? naira(s.owed) : "Nil"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={supplierPager} label="suppliers" /></>
        ) : <EmptyState icon="users" title="No suppliers yet">Add the companies you buy stock from.</EmptyState>}
      </section>
    </>
  );
}

let key = 0;
const blankLine = () => ({ key: ++key, product_id: "", qty: "1", unit_cost: "" });

function NewPurchase({ data, restock, initial, onClose, onDone }) {
  const biz = useBiz();
  const products = Object.fromEntries(data.products.map((p) => [String(p.id), p]));
  const [f, setF] = useState(initial
    ? { supplier_id: String(initial.supplier_id), supplier_name: "", bought_on: initial.bought_on, reference: initial.reference || "",
      due_on: initial.due_on || "", notes: initial.notes || "", paid: "", method: data.methods[0] }
    : { supplier_id: data.suppliers[0] ? String(data.suppliers[0].id) : "", supplier_name: "", bought_on: today(),
      reference: "", due_on: "", paid: "", method: data.methods[0] });
  const [lines, setLines] = useState(() => {
    if (initial) return initial.items.map((x) => ({ ...blankLine(), product_id: String(x.product_id), qty: String(x.qty), unit_cost: String(x.unit_cost) }));
    const p = restock === true ? null : products[String(restock)];
    return [p ? { ...blankLine(), product_id: String(p.id), unit_cost: String(p.cost) } : blankLine()];
  });
  const { busy, error, save } = useSave(onDone);
  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0);
  const setLine = (k, patch) => setLines((all) => all.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const filled = lines.filter((l) => l.product_id);

  function submit(e) {
    e.preventDefault();
    const body = { ...f, supplier_id: f.supplier_id === "new" ? "" : f.supplier_id,
      items: filled.map((l) => ({ product_id: l.product_id, qty: l.qty, unit_cost: l.unit_cost })) };
    if (initial) {
      delete body.paid; delete body.method;
      save(biz.api(`/purchases/${initial.id}/edit`), body, (r) => `${r.purchase_no} saved. Stock updated.`);
    } else {
      save(biz.api("/purchases"), body, (r) => `${r.purchase_no} recorded. Stock updated.`);
    }
  }

  return (
    <Dialog title={initial ? `Edit ${initial.purchase_no}` : "Record purchase"} onClose={onClose} width={860} closeOnOutside={false}>
      <form className="form" onSubmit={submit}>
        <div className="form-grid">
          <label className="field"><span className="field-label">Supplier</span>
            <select className="select sm" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}>
              {data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="new">A new supplier…</option>
            </select></label>
          {f.supplier_id === "new" || !data.suppliers.length ? (
            <label className="field"><span className="field-label">New supplier's name</span>
              <input className="input sm" value={f.supplier_name} onChange={(e) => setF({ ...f, supplier_name: e.target.value })} maxLength={120} autoFocus /></label>
          ) : null}
          <label className="field"><span className="field-label">Date bought</span>
            <input className="input sm" type="date" value={f.bought_on} max={today()} onChange={(e) => setF({ ...f, bought_on: e.target.value })} /></label>
          <label className="field"><span className="field-label">Their invoice number <span className="field-hint">(optional)</span></span>
            <input className="input sm" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} maxLength={60} /></label>
        </div>

        <ul className="lines">
          {lines.map((l, i) => (
            <li key={l.key} className="line">
              <span className="line-icon" aria-hidden="true"><Icon name="box" size={18} /></span>
              <div className="line-main">
                <select className="select sm" value={l.product_id} aria-label={`Line ${i + 1}: product`}
                  onChange={(e) => { const p = products[e.target.value]; setLine(l.key, { product_id: e.target.value, unit_cost: p ? String(p.cost) : "" }); }}>
                  <option value="">Choose a product…</option>
                  {data.products.filter((p) => !filled.some((x) => x.product_id === String(p.id) && x.key !== l.key)).map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
                {products[l.product_id] ? <span className="line-hint">{products[l.product_id].qty} in stock now · last cost {naira(products[l.product_id].cost)}</span> : null}
              </div>
              <label className="line-qty"><span className="sr-only">Quantity</span>
                <input className="input sm num" inputMode="numeric" value={l.qty} onChange={(e) => setLine(l.key, { qty: digits(e.target.value) })} />
                <span className="line-qty-unit">units</span></label>
              <div className="line-price">
                <MoneyInput value={l.unit_cost} onChange={(unit_cost) => setLine(l.key, { unit_cost })} aria-label={`Line ${i + 1}: cost each`} placeholder="Cost each" />
                {Number(l.qty) > 1 && Number(l.unit_cost) ? <span className="line-total num">= {naira(Number(l.qty) * Number(l.unit_cost))}</span> : null}
              </div>
              <button type="button" className="btn btn-ghost btn-icon btn-sm line-remove" aria-label={`Remove line ${i + 1}`}
                onClick={() => setLines((all) => (all.length > 1 ? all.filter((x) => x.key !== l.key) : [blankLine()]))}><Icon name="x" size={16} /></button>
            </li>
          ))}
        </ul>
        <div className="between wrap">
          <button type="button" className="btn btn-sm" onClick={() => setLines([...lines, blankLine()])}><Icon name="plus" size={16} />Add product</button>
          <span className="small ink-2">Total <b className="num accent">{naira(total)}</b></span>
        </div>

        {initial ? (
          <>
            <p className="small muted">{initial.paid ? `${naira(initial.paid)} has been paid on this purchase, so the total can't go below that. ` : ""}
              The stock counts change by the difference. Quantities already sold can't be taken back off.</p>
            <label className="field"><span className="field-label">Balance due by <span className="field-hint">(if not paid in full)</span></span>
              <input className="input sm" type="date" value={f.due_on} min={f.bought_on} onChange={(e) => setF({ ...f, due_on: e.target.value })} /></label>
          </>
        ) : <div className="form-grid">
          <div className="field"><label className="field-label" htmlFor="pur-paid">Paid to the supplier today</label>
            <MoneyInput id="pur-paid" className="sm" value={f.paid} onChange={(paid) => setF({ ...f, paid })} placeholder="0" />
            <button type="button" className="choice sm" style={{ alignSelf: "flex-start" }} onClick={() => setF({ ...f, paid: String(total) })} disabled={!total}>Paid in full</button></div>
          <label className="field"><span className="field-label">Balance due by <span className="field-hint">(if not paid in full)</span></span>
            <input className="input sm" type="date" value={f.due_on} min={f.bought_on} onChange={(e) => setF({ ...f, due_on: e.target.value })} /></label>
        </div>}
        {!initial && Number(f.paid) ? <Choices value={f.method} onChange={(method) => setF({ ...f, method })} label="Paid by" options={data.methods.map((m) => [m, m])} /> : null}
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy || !filled.length || Number(f.paid) > total || (initial && total < initial.paid)}>
            {busy ? <Spinner /> : <Icon name={initial ? "check" : "truck"} size={18} />}{initial ? `Save changes to ${initial.purchase_no}` : "Record purchase · add to stock"}
          </button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

function PurchaseDialog({ purchase: p, methods, onClose, onChanged, onEdit }) {
  const biz = useBiz();
  const [mode, setMode] = useState(null);
  const [pay, setPay] = useState({ amount: String(p.owed), method: methods[0], paid_on: today(), reference: "" });
  const { busy, error, save } = useSave(() => { setMode(null); onChanged(); });
  return (
    <Dialog title={`Purchase ${p.purchase_no}`} onClose={onClose} width={720} closeOnOutside={!mode}>
      <div className="between wrap" style={{ marginTop: -6 }}>
        <div className="stack-sm"><b className="title">{p.supplier}</b><span className="muted small">Bought {date(p.bought_on)}{p.reference ? ` · their ref ${p.reference}` : ""} · recorded by {p.created_by}</span></div>
        <StatusChip state={p.state} />
      </div>
      <ul className="doc-lines">
        {p.items.map((x) => (
          <li key={x.product_id}>
            <span className="line-icon" aria-hidden="true"><Icon name="box" size={16} /></span>
            <span className="grow stack-sm"><span>{x.name}</span><span className="muted xsmall">{x.qty} × {naira(x.unit_cost)}</span></span>
            <b className="num">{naira(x.amount)}</b>
          </li>
        ))}
      </ul>
      <dl className="totals readonly">
        <div><dt>Total</dt><dd className="num">{naira(p.total)}</dd></div>
        <div><dt>Paid</dt><dd className="num">{naira(p.paid)}</dd></div>
        <div className="total"><dt>Owed</dt><dd className="num">{naira(p.owed)}</dd></div>
      </dl>
      {p.payments.length ? (
        <Section label="Payments to the supplier">
          <ul className="mini-list">{p.payments.map((x) => <li key={x.id}><span className="small nowrap muted">{date(x.paid_on)}</span><span className="grow small">{x.method}{x.reference ? ` · ${x.reference}` : ""}</span><b className="num small">{naira(x.amount)}</b></li>)}</ul>
        </Section>
      ) : null}
      {p.status === "void" ? <div className="void-note"><Icon name="ban" size={18} /><span>Voided: {p.void_reason}</span></div> : (
        <div className="row wrap">
          {p.owed ? <Can page="purchases" action="add"><button type="button" className="btn btn-primary btn-sm" onClick={() => setMode("pay")} disabled={mode === "pay"}><Icon name="banknote" size={16} />Pay supplier</button></Can> : null}
          <Can page="purchases" action="edit"><button type="button" className="btn btn-sm" onClick={onEdit} disabled={!!mode}><Icon name="edit" size={16} />Edit purchase</button></Can>
          <Can page="purchases" action="delete"><button type="button" className="btn btn-sm btn-danger-outline" onClick={() => setMode("void")} disabled={mode === "void"}><Icon name="ban" size={16} />Void purchase</button></Can>
        </div>
      )}
      {mode === "pay" ? (
        <form className="inset-form" onSubmit={(e) => { e.preventDefault(); save(biz.api(`/purchases/${p.id}/pay`), pay, "Payment to supplier recorded."); }}>
          <b>Pay {p.supplier}</b>
          <div className="form-grid">
            <div className="field"><label className="field-label" htmlFor="sp-amount">Amount</label>
              <MoneyInput id="sp-amount" className="sm" value={pay.amount} onChange={(amount) => setPay({ ...pay, amount })} autoFocus /></div>
            <label className="field"><span className="field-label">Date paid</span>
              <input className="input sm" type="date" value={pay.paid_on} max={today()} onChange={(e) => setPay({ ...pay, paid_on: e.target.value })} /></label>
            <label className="field"><span className="field-label">Reference</span>
              <input className="input sm" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} maxLength={80} /></label>
          </div>
          <Choices value={pay.method} onChange={(method) => setPay({ ...pay, method })} label="Paid by" options={methods.map((m) => [m, m])} />
          <FormError>{error}</FormError>
          <div className="row wrap">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !Number(pay.amount) || Number(pay.amount) > p.owed}>{busy ? <Spinner /> : null}Record payment</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      {mode === "void" ? (
        <VoidForm what="Purchase" post={biz.api(`/purchases/${p.id}/void`)} onCancel={() => setMode(null)}
          warning="The stock it brought in is taken back out. Only possible while that stock hasn't been sold."
          onDone={() => { setMode(null); onChanged(); }} />
      ) : null}
    </Dialog>
  );
}

function SupplierForm({ supplier, onClose, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState({ name: supplier?.name || "", phone: supplier?.phone || "", email: supplier?.email || "", address: supplier?.address || "" });
  const { busy, error, save } = useSave(onDone);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog title={supplier ? "Edit supplier" : "Add supplier"} onClose={onClose} width={560} closeOnOutside={false}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api(supplier ? `/suppliers/${supplier.id}` : "/suppliers"), f, "Supplier saved."); }}>
        <label className="field"><span className="field-label">Name</span><input className="input sm" value={f.name} onChange={set("name")} maxLength={120} required autoFocus /></label>
        <div className="form-grid">
          <label className="field"><span className="field-label">Phone</span><input className="input sm" value={f.phone} onChange={set("phone")} maxLength={40} inputMode="tel" /></label>
          <label className="field"><span className="field-label">Email</span><input className="input sm" type="email" value={f.email} onChange={set("email")} maxLength={120} /></label>
        </div>
        <label className="field"><span className="field-label">Address</span><input className="input sm" value={f.address} onChange={set("address")} maxLength={240} /></label>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save supplier</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          {supplier && !supplier.purchases ? (
            <Can page="purchases" action="delete">
              <ActionButton post={biz.api(`/suppliers/${supplier.id}/delete`)} confirm="Delete for good?" success="Supplier deleted."
                className="btn btn-sm btn-danger-outline" onDone={onDone}><Icon name="trash" size={16} />Delete supplier</ActionButton>
            </Can>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
