// The form behind a new sale (invoice + optional receipt) and a new proforma, for any business: the customer (searched
// from the customers on record, or added new), items from stock (with quantities where stock is counted), extra
// charges, discount, VAT, dates, and for FEL Properties an instalment plan. On a proforma, a business with `typed` in its
// config (Felsmart) can also type in things that aren't in stock, e.g. a vehicle quoted to order.
import { useMemo, useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { FormError, Spinner } from "../../shared/components/ui.jsx";
import { addDays, addMonths, date, digits, naira, today, units } from "../../shared/lib/format.js";
import { useBiz } from "../business.jsx";
import { Choices, MoneyInput } from "./common.jsx";
import BankChooser, { defaultBanks } from "./BankChooser.jsx";
import CustomerPicker, { BLANK_CUSTOMER, customerBody } from "./CustomerPicker.jsx";
import Dialog from "./Dialog.jsx";

let lastKey = 0;
const newLine = (kind, extra = {}) => ({ key: ++lastKey, kind, item_id: "", qty: "1", description: "", unit_price: "", ...extra });

/** Same schedule the server makes: deposit today, the rest in equal parts (the last one takes the rounding). */
export function planSchedule(total, plan, soldOn) {
  const deposit = Number(plan.deposit) || 0;
  const count = Number(plan.count) || 0;
  const every = Number(plan.every) || 1;
  if (!total || !count || deposit >= total) return [];
  const first = plan.first_due || addMonths(soldOn, every);
  const rest = total - deposit;
  const each = Math.floor(rest / count);
  const rows = deposit ? [{ label: "Deposit", due_on: soldOn, amount: deposit }] : [];
  for (let k = 0; k < count; k += 1) {
    rows.push({ label: `Instalment ${k + 1} of ${count}`, due_on: addMonths(first, k * every),
      amount: each + (k === count - 1 ? rest - each * count : 0) });
  }
  return rows;
}

/** The lines of a sale or proforma being edited, as the form's lines. */
function linesOf(items) {
  return items.map((x) => (x.item_id ? newLine("item", { item_id: String(x.item_id), qty: String(x.qty), unit_price: String(x.unit_price) })
    : x.spec ? newLine("typed", { spec: x.spec, qty: String(x.qty), unit_price: String(x.unit_price) })
      : newLine("charge", { description: x.description, unit_price: String(x.unit_price) })));
}

/**
 * mode: "sale" | "proforma". options: /api/<business>/form-options. itemIds: things to start with (e.g. the vehicle
 * whose Sell button was pressed). onSubmit(body) receives what POST /sales or /proformas expects.
 * initial: a sale or proforma to edit (same number). Payments, the payment plan and bank accounts aren't changed here.
 */
export default function DocumentForm({ mode, options, itemIds = [], customerId, initial = null, busy, error, onSubmit, item: itemAs = null, extras: extrasAs = null }) {
  const biz = useBiz();
  // what the lines sell: the business's own items, or something else it sells from another list (Felsmart's EV chargers)
  const item = itemAs || biz.item;
  const extras = extrasAs || biz.extras;
  const isSale = mode === "sale";
  const isEdit = !!initial;
  // editing: what's already on it counts as available (a sold vehicle, or the fans this sale took out of stock)
  const stockList = useMemo(() => {
    if (!initial) return options.stock;
    const list = options.stock.map((v) => {
      const mine = initial.items.find((x) => x.item_id === v.id);
      return mine && isSale && v.available !== null ? { ...v, available: v.available + mine.qty } : v;
    });
    for (const x of initial.items) {
      if (x.item_id && !list.some((v) => v.id === x.item_id)) {
        const unique = ["felsmart", "properties"].includes(biz.key);
        list.push({ id: x.item_id, title: x.description, label: x.description, price: x.unit_price, status: "ok",
          hint: x.details || "On this sale", available: unique ? null : x.qty, unit: x.unit, decimals: x.unit ? 1 : 0 });
      }
    }
    return list;
  }, [options.stock, initial, isSale, biz.key]);
  const stock = useMemo(() => Object.fromEntries(stockList.map((v) => [String(v.id), v])), [stockList]);
  const [pick, setPick] = useState(() => {
    const id = initial ? initial.customer_id : customerId;
    if (id && options.customers.some((x) => x.id === Number(id))) return { mode: "linked", id: Number(id) };
    if (initial) return { mode: "new", record: { ...BLANK_CUSTOMER, name: initial.customer_name || "", phone: initial.customer_phone || "",
      email: initial.customer_email || "", address: initial.customer_address || "" } };
    return { mode: "search" };
  });
  const customer = customerBody(pick);
  const [lines, setLines] = useState(() => {
    if (initial) return linesOf(initial.items);
    const start = itemIds.map((id) => stock[String(id)]).filter(Boolean)
      .map((v) => newLine("item", { item_id: String(v.id), unit_price: v.price ? String(v.price) : "" }));
    return start.length ? start : [newLine("item")];
  });
  const [discount, setDiscount] = useState(initial?.discount ? String(initial.discount) : "");
  const [vat, setVat] = useState(!!initial?.vat);
  const vatRate = initial?.vat_rate > 0 ? initial.vat_rate : options.vat_rate;
  const [dates, setDates] = useState(isSale ? { sold_on: initial?.sold_on || today(), due_on: initial?.due_on || "" }
    : { issued_on: initial?.issued_on || today(), valid_until: initial?.valid_until || addDays(today(), options.proforma_valid_days) });
  const [notes, setNotes] = useState(initial?.notes || "");
  const [payment, setPayment] = useState({ amount: "", method: options.methods[0], reference: "" });
  const [plan, setPlan] = useState(null);   // { deposit, count, every, first_due } when paying in instalments
  const [banks, setBanks] = useState(() => defaultBanks(options.bank_accounts, isSale ? "invoice" : "proforma"));
  const [typing, setTyping] = useState(null); // the typed-in item being added or edited in its own window: { key?, spec, qty, unit_price }

  // things not in stock, typed in: on a proforma, and on a sale where the business allows it (Felsmart adds them to stock)
  const typed = !itemAs && biz.typed && options.typed && (!isSale || biz.typed.sale)
    ? (isSale ? { ...biz.typed, ...biz.typed.sale } : biz.typed) : null;
  const lineTotal = (l) => Math.round((Number(l.qty) || 0) * (Number(l.unit_price) || 0));
  const subtotal = lines.reduce((sum, l) => sum + lineTotal(l), 0);
  const off = Math.min(Number(discount) || 0, subtotal);
  const vatAmount = vat ? Math.round(((subtotal - off) * vatRate) / 100) : 0;
  const total = subtotal - off + vatAmount;
  const used = new Set(lines.map((l) => l.item_id).filter(Boolean));
  const filled = lines.filter((l) => (l.kind === "item" ? l.item_id
    : l.kind === "typed" ? typed.started(l.spec) || l.unit_price : l.description.trim() || l.unit_price));
  const hasItem = filled.some((l) => l.kind === "item" || l.kind === "typed");
  const paying = Number(payment.amount) || 0;
  const short = isSale ? filled.filter((l) => {
    const v = stock[l.item_id];
    return l.kind === "item" && v && v.available !== null && Number(l.qty) > v.available;
  }) : [];
  const badQty = filled.some((l) => (l.kind === "item" || l.kind === "typed") && !(Number(l.qty) > 0));
  const schedule = plan ? planSchedule(total, plan, dates.sold_on) : [];
  const planBad = plan && !schedule.length;

  function setLine(key, patch) {
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  // The typed-in item's window was saved: update its line, or add it (in place of an empty "choose from stock" line).
  function saveTyped({ key, ...line }) {
    if (key) setLine(key, line);
    else setLines((all) => [...all.filter((l) => l.kind !== "item" || l.item_id), newLine("typed", line)]);
    setTyping(null);
  }

  function submit(e) {
    e.preventDefault();
    const items = filled.map((l) => (l.kind === "item" ? { item_id: Number(l.item_id), qty: l.qty, unit_price: l.unit_price }
      : l.kind === "typed" ? { spec: l.spec, qty: l.qty, unit_price: l.unit_price }
        : { description: l.description, unit_price: l.unit_price }));
    const body = { customer, items, discount, vat, notes, ...dates };
    if (isEdit) return onSubmit(body);   // banks, payments and the plan stay as they are
    body.bank_accounts = banks;
    if (isSale && plan) body.plan = plan;
    if (isSale && paying) body.payment = payment;
    onSubmit(body);
  }

  return (
    <form className="form doc-form" onSubmit={submit}>
      <section className="form-section first">
        <CustomerPicker pick={pick} onPick={setPick} options={options} walkin={biz.walkin}
          saleWord={isSale ? "record the sale" : "issue the proforma"} />
      </section>

      <section className="form-section">
        <h3>{item.many[0].toUpperCase() + item.many.slice(1)} and charges</h3>
        <ul className="lines">
          {lines.map((l, i) => {
            if (l.kind === "typed") {
              const n = Number(l.qty) || 0;
              const details = typed.details(l.spec, options.typed.conditions);
              const edit = () => setTyping({ key: l.key, spec: l.spec, qty: l.qty, unit_price: l.unit_price });
              return (
                <li key={l.key} className="line typed">
                  <span className="line-icon accent" aria-hidden="true"><Icon name={item.icon} size={18} /></span>
                  <div className="line-main">
                    <button type="button" className="typed-title" onClick={edit}>{typed.title(l.spec)}</button>
                    <span className="line-hint"><span className="line-tag">{typed.tag}</span>{details ? ` · ${details}` : ""}</span>
                    <button type="button" className="link-btn small typed-edit" onClick={edit}><Icon name="edit" size={14} />Edit</button>
                  </div>
                  <span className="typed-qty num">{n} {n === 1 ? typed.unit[0] : typed.unit[1]}</span>
                  <div className="line-price typed-price">
                    <b className="num">{naira(lineTotal(l))}</b>
                    {n > 1 ? <span className="muted xsmall num">{n} × {naira(Number(l.unit_price))}</span> : null}
                  </div>
                  <button type="button" className="btn btn-ghost btn-icon btn-sm line-remove" aria-label={`Remove line ${i + 1}`}
                    onClick={() => setLines((all) => (all.length > 1 ? all.filter((x) => x.key !== l.key) : [newLine("item")]))}>
                    <Icon name="x" size={16} />
                  </button>
                </li>
              );
            }
            const v = stock[l.item_id];
            const counted = v && v.available !== null;
            const over = isSale && counted && Number(l.qty) > v.available;
            return (
              <li key={l.key} className="line">
                <span className="line-icon" aria-hidden="true"><Icon name={l.kind === "item" ? item.icon : "plus"} size={18} /></span>
                <div className="line-main">
                  {l.kind === "item" ? (
                    <>
                      <select className="select sm" value={l.item_id} aria-label={`Line ${i + 1}: ${item.one}`}
                        onChange={(e) => { const s = stock[e.target.value]; setLine(l.key, { item_id: e.target.value, unit_price: s?.price ? String(s.price) : "", qty: "1" }); }}>
                        <option value="">{item.pick}</option>
                        {stockList.filter((s) => !used.has(String(s.id)) || String(s.id) === l.item_id).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}{s.status === "reserved" ? " (reserved)" : s.status === "out" ? " (none in stock)" : ""}
                          </option>
                        ))}
                      </select>
                      {v ? (
                        <span className={`line-hint${over ? " bad-text" : ""}`}>
                          {over ? `Only ${units(v.available, v.unit)} in stock` : v.hint} · {v.price ? naira(v.price) : "no list price"}{v.price && v.unit ? ` per ${v.unit}` : ""}
                          {v.price && Number(l.unit_price) && Number(l.unit_price) !== v.price
                            ? ` · ${Number(l.unit_price) < v.price ? `${naira(v.price - Number(l.unit_price))} below` : `${naira(Number(l.unit_price) - v.price)} above`} list price`
                            : ""}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <input className="input sm" list="extra-charges" value={l.description} maxLength={160}
                      placeholder={`e.g. ${extras[0]}`} aria-label={`Line ${i + 1}: description`}
                      onChange={(e) => setLine(l.key, { description: e.target.value })} />
                  )}
                </div>
                {counted ? (
                  <label className={`line-qty${over ? " invalid" : ""}`}>
                    <span className="sr-only">Line {i + 1}: quantity</span>
                    <input className="input sm num" inputMode={v.decimals ? "decimal" : "numeric"} value={l.qty}
                      onChange={(e) => setLine(l.key, { qty: e.target.value.replace(v.decimals ? /[^\d.]/g : /\D/g, "").slice(0, 9) })} />
                    <span className="line-qty-unit">{v.unit ? `${v.unit}${Number(l.qty) === 1 ? "" : "s"}`.replace(/(kg|tonne|litre)s$/, "$1") : "×"}</span>
                  </label>
                ) : <span className="line-qty-gap" />}
                <div className="line-price">
                  <MoneyInput value={l.unit_price} onChange={(unit_price) => setLine(l.key, { unit_price })}
                    aria-label={`Line ${i + 1}: ${counted ? "price each" : "amount"}`} placeholder="0" />
                  {counted && Number(l.qty) !== 1 && lineTotal(l) ? <span className="line-total num">= {naira(lineTotal(l))}</span> : null}
                </div>
                <button type="button" className="btn btn-ghost btn-icon btn-sm line-remove" aria-label={`Remove line ${i + 1}`}
                  onClick={() => setLines((all) => (all.length > 1 ? all.filter((x) => x.key !== l.key) : [newLine("item")]))}>
                  <Icon name="x" size={16} />
                </button>
              </li>
            );
          })}
        </ul>
        <datalist id="extra-charges">{extras.map((x) => <option key={x} value={x} />)}</datalist>
        <div className="row wrap">
          <button type="button" className="btn btn-sm" onClick={() => setLines([...lines, newLine("item")])}
            disabled={used.size >= stockList.length}>
            <Icon name={item.icon} size={16} />Add {item.one}
          </button>
          {typed ? (
            <button type="button" className="btn btn-sm" onClick={() => setTyping({ spec: { ...typed.blank }, qty: "1", unit_price: "" })}>
              <Icon name="edit" size={16} />{typed.button}
            </button>
          ) : null}
          <button type="button" className="btn btn-sm" onClick={() => setLines([...lines, newLine("charge")])}>
            <Icon name="plus" size={16} />Add charge
          </button>
          {!stockList.length ? <span className="muted small">Nothing in stock to choose from yet{typed ? `: type one in with “${typed.button}”` : ""}.</span> : null}
        </div>

        <dl className="totals">
          <div><dt>Subtotal</dt><dd className="num">{naira(subtotal)}</dd></div>
          <div>
            <dt><label htmlFor="doc-discount">Discount</label></dt>
            <dd><MoneyInput id="doc-discount" className="sm" value={discount} onChange={setDiscount} placeholder="0" /></dd>
          </div>
          <div>
            <dt>
              <label className="check">
                <input type="checkbox" checked={vat} onChange={(e) => setVat(e.target.checked)} />
                Add VAT ({vatRate}%)
              </label>
            </dt>
            <dd className="num">{vat ? naira(vatAmount) : "—"}</dd>
          </div>
          <div className="total"><dt>Total</dt><dd className="num">{naira(total)}</dd></div>
        </dl>
      </section>

      {isSale && options.plans && !isEdit ? (
        <section className="form-section">
          <h3>How the customer pays</h3>
          <Choices value={plan ? "plan" : "outright"} label="Payment terms"
            onChange={(v) => setPlan(v === "plan" ? { deposit: String(Math.round(total * 0.3 / 1000) * 1000 || ""), count: "6", every: "1", first_due: "" } : null)}
            options={[["outright", "Outright"], ["plan", "Instalment plan"]]} />
          {plan ? (
            <>
              <div className="form-grid">
                <div className="field">
                  <label className="field-label" htmlFor="plan-deposit">Deposit today</label>
                  <MoneyInput id="plan-deposit" className="sm" value={plan.deposit} onChange={(deposit) => setPlan({ ...plan, deposit })} />
                </div>
                <label className="field"><span className="field-label">Number of instalments</span>
                  <input className="input sm num" inputMode="numeric" value={plan.count}
                    onChange={(e) => setPlan({ ...plan, count: digits(e.target.value).slice(0, 2) })} /></label>
                <label className="field"><span className="field-label">First instalment due</span>
                  <input className="input sm" type="date" value={plan.first_due || addMonths(dates.sold_on, Number(plan.every) || 1)}
                    min={dates.sold_on} onChange={(e) => setPlan({ ...plan, first_due: e.target.value })} /></label>
              </div>
              <Choices value={plan.every} onChange={(every) => setPlan({ ...plan, every })} label="How often"
                options={[["1", "Monthly"], ["3", "Every 3 months"], ["6", "Every 6 months"]]} />
              {schedule.length ? (
                <ol className="plan-preview">
                  {schedule.map((r) => (
                    <li key={r.label}><span>{r.label}</span><span className="muted">{date(r.due_on)}</span><b className="num">{naira(r.amount)}</b></li>
                  ))}
                </ol>
              ) : <span className="field-hint bad">Set a deposit below the total and at least one instalment.</span>}
            </>
          ) : null}
        </section>
      ) : null}

      {!isEdit ? (
        <section className="form-section">
          <h3>Bank account on the {isSale ? "invoice" : "proforma"}</h3>
          <BankChooser accounts={options.bank_accounts || []} kinds={options.doc_kinds || {}} kind={isSale ? "invoice" : "proforma"}
            value={banks} onChange={setBanks} />
        </section>
      ) : null}

      <section className="form-section">
        <h3>{isSale ? "Dates" : "Validity"}</h3>
        <div className="form-grid">
          {isSale ? (
            <>
              <label className="field"><span className="field-label">Sale date</span>
                <input className="input sm" type="date" value={dates.sold_on} max={today()} required
                  onChange={(e) => setDates({ ...dates, sold_on: e.target.value })} /></label>
              {!plan ? (
                <label className="field"><span className="field-label">Payment due by <span className="field-hint">(optional)</span></span>
                  <input className="input sm" type="date" value={dates.due_on} min={dates.sold_on}
                    onChange={(e) => setDates({ ...dates, due_on: e.target.value })} /></label>
              ) : null}
            </>
          ) : (
            <>
              <label className="field"><span className="field-label">Issue date</span>
                <input className="input sm" type="date" value={dates.issued_on} required
                  onChange={(e) => setDates({ ...dates, issued_on: e.target.value })} /></label>
              <label className="field"><span className="field-label">Valid until</span>
                <input className="input sm" type="date" value={dates.valid_until} min={dates.issued_on} required
                  onChange={(e) => setDates({ ...dates, valid_until: e.target.value })} /></label>
            </>
          )}
        </div>
        <label className="field"><span className="field-label">Notes printed on the {isSale ? "invoice" : "proforma"} <span className="field-hint">(optional)</span></span>
          <textarea className="input textarea" rows={2} value={notes} maxLength={600} onChange={(e) => setNotes(e.target.value)} /></label>
      </section>

      {isSale && isEdit && initial.paid ? (
        <p className="notice small">{naira(initial.paid)} has been paid on this sale. Its receipts stay as issued; the new total can't be less than that.</p>
      ) : null}
      {isSale && !isEdit ? (
        <section className="form-section">
          <h3>Payment received today</h3>
          <p className="muted small">Leave the amount empty if the customer hasn't paid yet. You can record payments later.</p>
          <div className="form-grid">
            <div className="field">
              <label className="field-label" htmlFor="pay-now">Amount received</label>
              <MoneyInput id="pay-now" className="sm" value={payment.amount} onChange={(amount) => setPayment({ ...payment, amount })} placeholder="0" />
              <div className="row wrap">
                {plan && schedule[0]?.label === "Deposit" ? (
                  <button type="button" className="choice sm" onClick={() => setPayment({ ...payment, amount: String(schedule[0].amount) })}>
                    Deposit {naira(schedule[0].amount)}
                  </button>
                ) : null}
                <button type="button" className="choice sm" onClick={() => setPayment({ ...payment, amount: String(total) })} disabled={!total}>
                  Full amount {naira(total)}
                </button>
              </div>
              {paying > total ? <span className="field-hint bad">That's more than the total of {naira(total)}.</span> : null}
            </div>
            <label className="field"><span className="field-label">Reference <span className="field-hint">(optional)</span></span>
              <input className="input sm" value={payment.reference} maxLength={80} placeholder="Transfer or teller number"
                onChange={(e) => setPayment({ ...payment, reference: e.target.value })} /></label>
          </div>
          {paying ? (
            <div className="field">
              <span className="field-label">Paid by</span>
              <Choices value={payment.method} onChange={(method) => setPayment({ ...payment, method })} label="Payment method"
                options={options.methods.map((m) => [m, m])} />
            </div>
          ) : null}
        </section>
      ) : null}

      {typing ? <TypedDialog typed={typed} sale={isSale} start={typing} options={options.typed} onClose={() => setTyping(null)} onSave={saveTyped} /> : null}

      <div className="doc-form-foot">
        <FormError>{error}</FormError>
        <div className="between wrap">
          <span className="small ink-2">
            {!customer ? <span className="muted">Choose or add the customer · </span> : null}
            Total <b className="num accent">{naira(total)}</b>
            {isSale && paying ? <> · receipt for {naira(paying)} · balance {naira(Math.max(0, total - paying))}</> : null}
            {short.length ? <span className="bad-text"> · not enough in stock for {short.length === 1 ? "one line" : `${short.length} lines`}</span> : null}
          </span>
          <button className="btn btn-primary" type="submit"
            disabled={busy || !customer || !filled.length || (isSale && biz.requiresItem && !hasItem) || paying > total || (isEdit && isSale && total < (initial.paid || 0))
              || short.length > 0 || badQty || planBad}>
            {busy ? <Spinner /> : <Icon name={isSale ? "file" : "clipboard"} size={18} />}
            {isEdit ? `Save changes to ${initial.invoice_no || initial.proforma_no}`
              : isSale ? (paying ? "Record sale · issue invoice and receipt" : "Record sale · issue invoice") : "Issue proforma"}
          </button>
        </div>
      </div>
    </form>
  );
}

/** Its own window for typing in something that isn't in stock (a vehicle quoted to order); Add puts it on the proforma. */
function TypedDialog({ typed, sale, start, options, onClose, onSave }) {
  const [t, setT] = useState(start);
  const beforeScan = useRef(null);   // the window as it was before a VIN photo filled it, for Undo
  const [error, setError] = useState("");
  const n = Number(t.qty) || 0;
  const price = Number(t.unit_price) || 0;
  const editing = Boolean(start.key);

  function submit(e) {
    e.preventDefault();
    e.stopPropagation();   // this form sits inside the proforma's form in React's tree: don't submit that one too
    if (!(n > 0)) return setError(`Enter the number of ${typed.unit[1]}.`);
    if (!(price > 0)) return setError(`Enter the price${n > 1 ? " each" : ""}.`);
    onSave(t);
  }

  return (
    <Dialog title={editing ? `Edit ${typed.title(start.spec) || typed.unit[0]}` : typed.button} onClose={onClose} width={760} closeOnOutside={false}>
      <form className="form" onSubmit={submit}>
        <p className="muted small" style={{ marginTop: -8 }}>{typed.intro}</p>
        {typed.Scan ? (
          <typed.Scan
            fill={(found) => setT((cur) => {
              beforeScan.current ??= cur;
              const spec = { ...cur.spec };
              for (const k of Object.keys(cur.spec)) if (found[k]) spec[k] = found[k];
              return { ...cur, spec };
            })}
            undo={() => { if (beforeScan.current) setT(beforeScan.current); beforeScan.current = null; }} />
        ) : null}
        <typed.Fields spec={t.spec} onChange={(spec) => setT({ ...t, spec })} options={options} index="dlg" autoFocus={!editing} sale={sale} />
        <div className="typed-money">
          <label className="field"><span className="field-label">Number of {typed.unit[1]}</span>
            <span className={`line-qty${n > 0 ? "" : " invalid"}`}>
              <input className="input num" inputMode="numeric" value={t.qty}
                onChange={(e) => setT({ ...t, qty: e.target.value.replace(/\D/g, "").slice(0, 2) })} />
              <span className="line-qty-unit">{n === 1 ? typed.unit[0] : typed.unit[1]}</span>
            </span></label>
          <div className="field">
            <label className="field-label" htmlFor="typed-dlg-price">Price {n === 1 ? "" : "each"}</label>
            <MoneyInput id="typed-dlg-price" value={t.unit_price} onChange={(unit_price) => setT({ ...t, unit_price })} placeholder="0" />
          </div>
          {n > 1 && price ? <span className="line-total num">{n} × {naira(price)} = <b>{naira(n * price)}</b></span> : null}
        </div>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit"><Icon name={editing ? "check" : "plus"} size={18} />{editing ? "Save changes" : typed.add || "Add to proforma"}</button>
          <button className="btn btn-ghost" type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
