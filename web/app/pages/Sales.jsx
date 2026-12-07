import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, ProgressBar, Spinner } from "../../shared/components/ui.jsx";
import { date, daysFromToday, naira, nairaShort, plural, today, units } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../business.jsx";
import {
  Choices, IssuedNotice, Loaded, MoneyInput, PageHeader, SearchInput, Segmented, StatusChip, Tile, VoidForm, rowProps, useSave, Pager, usePager, Section,
} from "../components/common.jsx";
import Dialog from "../components/Dialog.jsx";
import DocumentForm from "../components/DocumentForm.jsx";
import { LINE_ICON, lineOptions, searcher } from "../components/lines.js";
import { useStaff } from "../session.jsx";

const INVOICE_FILTERS = [
  ["all", "All invoices", () => true],
  ["owing", "Still owing", (s) => s.status === "active" && s.balance > 0],
  ["overdue", "Overdue", (s) => s.state === "overdue"],
  ["paid", "Paid in full", (s) => s.state === "paid"],
  ["void", "Void", (s) => s.status === "void"],
];

export default function Sales() {
  const biz = useBiz();
  usePageTitle(`Sales · ${biz.name}`);
  const state = usePolling(biz.api("/sales"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [selling, setSelling] = useState(null); // { itemIds, customerId } while the new-sale window is open
  const [openId, setOpenId] = useState(null);
  const [show, setShow] = useState("all");   // which invoices the list shows
  const [line, setLine] = useState("all");   // Felsmart: everything, vehicles or EV chargers

  // ?sell=12 starts a sale with item 12 (from a Sell button); ?customer=5 starts one for customer 5; ?sale=4 opens sale 4;
  // ?new=1 starts a blank sale; ?show=owing or ?show=overdue filters the list (links from the dashboard)
  useEffect(() => {
    const sell = params.get("sell");
    const sale = params.get("sale");
    const customer = params.get("customer");
    const fresh = params.get("new");
    const filter = params.get("show");
    if (params.get("line")) setLine(params.get("line"));
    if (sell || customer || fresh) setSelling({ itemIds: sell ? [Number(sell)] : [], customerId: customer ? Number(customer) : null });
    if (sale) setOpenId(Number(sale));
    if (filter && INVOICE_FILTERS.some((f) => f[0] === filter)) setShow(filter);
    if (sell || sale || customer || fresh || filter || params.get("line")) setParams({}, { replace: true });
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };
  const open = state.data?.sales.find((s) => s.id === openId);

  return (
    <>
      <PageHeader title="Sales">
        <Can page="sales" action="add"><button type="button" className="btn btn-primary" onClick={() => setSelling({ itemIds: [] })}>
          <Icon name="plus" size={18} />New sale
        </button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 460]}>
        {(data) => <SalesBody data={data} onOpen={setOpenId} onNew={() => setSelling({ itemIds: [] })} filter={show} setFilter={setShow}
          line={line} setLine={setLine} />}
      </Loaded>
      {selling ? <NewSale itemIds={selling.itemIds} customerId={selling.customerId} onClose={() => setSelling(null)} onDone={changed} /> : null}
      {open ? <SaleDialog sale={open} methods={state.data.methods} onClose={() => setOpenId(null)} onChanged={changed} /> : null}
    </>
  );
}

/** The four tiles for one line of business, worked out the same way as the server's summary for all of them. */
function summarize(sales) {
  const month = today().slice(0, 7);
  const active = sales.filter((s) => s.status === "active");
  const thisMonth = active.filter((s) => s.sold_on.startsWith(month));
  const add = (xs) => xs.reduce((t, x) => t + (x || 0), 0);
  return {
    month_count: thisMonth.length,
    month_value: add(thisMonth.map((s) => s.total)),
    collected_month: add(sales.flatMap((s) => s.payments).filter((p) => p.status === "active" && p.paid_on.startsWith(month)).map((p) => p.amount)),
    outstanding: add(active.map((s) => s.balance)),
    owing: active.filter((s) => s.balance > 0).length,
    overdue: active.filter((s) => s.state === "overdue").length,
    arrears: add(active.map((s) => s.arrears)),
  };
}

const STATE_WORDS = { paid: "paid", part_paid: "part paid", unpaid: "unpaid", overdue: "overdue late", void: "void cancelled" };

function SalesBody({ data, onOpen, onNew, filter, setFilter, line, setLine }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const [view, setView] = useState("invoices");
  const [query, setQuery] = useState("");
  const { sales } = data;
  const lines = lineOptions(biz, sales.map((s) => s.kind));
  const inLine = (s) => line === "all" || !lines.length || s.kind === line;
  const lineSales = sales.filter(inLine);
  const summary = line === "all" || !lines.length ? data.summary : summarize(lineSales);
  const matches = useMemo(() => searcher(query), [query]);
  const searching = !!query.trim();

  const receipts = useMemo(() => lineSales
    .flatMap((s) => s.payments.map((p) => ({ ...p, kind: s.kind, invoice_no: s.invoice_no, customer_name: s.customer_name,
      customer_phone: s.customer_phone, summary: s.summary, items: s.items })))
    .sort((a, b) => (b.paid_on.localeCompare(a.paid_on) || b.id - a.id)), [lineSales]);   // eslint-disable-line react-hooks/exhaustive-deps

  // everything about a sale that someone might type: names, numbers, what was sold (VIN, charger no.), amounts, dates
  const invoiceRows = lineSales.filter((s) => INVOICE_FILTERS.find((f) => f[0] === filter)[2](s)
    && matches(s.invoice_no, s.customer_name, s.customer_phone, s.customer_email, s.summary, s.notes, s.created_by,
      s.items.map((x) => [x.description, x.details]), s.payments.map((p) => [p.receipt_no, p.reference]),
      String(s.total), naira(s.total), s.sold_on, date(s.sold_on), STATE_WORDS[s.state], s.proforma_no));
  const receiptRows = receipts.filter((p) => matches(p.receipt_no, p.invoice_no, p.customer_name, p.customer_phone, p.reference,
    p.method, p.summary, p.items.map((x) => [x.description, x.details]), String(p.amount), naira(p.amount), p.paid_on, date(p.paid_on),
    p.status === "void" ? "void" : ""));
  const lineName = lines.find((o) => o.value === line)?.label;

  const invoicePager = usePager(invoiceRows);
  const receiptPager = usePager(receiptRows);
  return (
    <>
      <div className="tiles">
        <Tile label="Sales this month" value={summary.month_count}
          hint={summary.month_count ? `worth ${nairaShort(summary.month_value)}` : "none yet"} />
        <Tile label="Collected this month" value={nairaShort(summary.collected_month)} title={naira(summary.collected_month)} hint="all receipts this month" />
        <Tile label="Still owed" value={nairaShort(summary.outstanding)} title={naira(summary.outstanding)}
          hint={summary.owing ? `on ${plural(summary.owing, "invoice")}` : "nothing outstanding"} />
        <Tile label="Overdue" value={summary.overdue} tone={summary.overdue ? "warn" : ""}
          hint={summary.overdue ? `${nairaShort(summary.arrears)} late` : "all on time"} />
      </div>

      <section className="card flush">
        {lines.length ? (
          <div className="line-switch" role="group" aria-label="Which sales">
            {[{ value: "all", label: "Everything", icon: "grid" }, ...lines].map((o) => {
              const n = o.value === "all" ? sales.length : sales.filter((s) => s.kind === o.value).length;
              return (
                <button key={o.value} type="button" className={`line-tab${line === o.value ? " on" : ""}`} aria-pressed={line === o.value}
                  onClick={() => setLine(o.value)}>
                  <Icon name={o.icon} size={18} /><span>{o.label}</span><span className="line-count">{n}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="toolbar">
          <Segmented value={view} onChange={setView} label="Show"
            options={[{ value: "invoices", label: "Invoices", count: lineSales.length }, { value: "receipts", label: "Receipts", count: receipts.length }]} />
          <div className="toolbar-filters">
            {view === "invoices" ? (
              <select className="select sm" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Which invoices">
                {INVOICE_FILTERS.map(([v, l, test]) => <option key={v} value={v}>{l} ({lineSales.filter(test).length})</option>)}
              </select>
            ) : null}
            <SearchInput value={query} onChange={setQuery}
              placeholder={view === "invoices" ? "Name, phone, invoice, VIN, amount…" : "Name, receipt, reference, amount…"} />
          </div>
        </div>
        {searching || line !== "all" ? (
          <div className="search-note">
            <span>
              {view === "invoices" ? plural(invoiceRows.length, "invoice") : plural(receiptRows.length, "receipt")}
              {line !== "all" && lineName ? <> in <b>{lineName}</b></> : null}
              {searching ? <> matching “<b>{query.trim()}</b>”</> : null}
            </span>
            <button type="button" className="link-btn small" onClick={() => { setQuery(""); setLine("all"); }}>Show everything</button>
          </div>
        ) : null}

        {view === "invoices" ? (
          invoiceRows.length ? (
            <><div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Invoice</th><th>Customer</th><th className="hide-md">What was sold</th>
                    <th className="right hide-sm">Total</th><th className="right hide-sm">Paid</th><th className="right">Balance</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {invoicePager.rows.map((s) => (
                    <tr key={s.id} {...rowProps(() => onOpen(s.id))}>
                      <td>
                        <button type="button" className="cell-btn" onClick={() => onOpen(s.id)}>
                          <b className="nowrap">
                            {lines.length && line === "all" ? <Icon name={LINE_ICON[s.kind] || biz.item.icon} size={14} className="line-ico" /> : null}
                            {s.invoice_no}{s.kind === "rent" ? <span className="tag-rent">Rent</span> : s.kind === "charger" ? <span className="tag-rent">EV charger</span>
                              : s.kind === "repair" ? <span className="tag-rent">Repair</span> : null}
                          </b>
                          <span className="nowrap">{date(s.sold_on)}</span>
                        </button>
                      </td>
                      <td>{s.customer_name}</td>
                      <td className="hide-md small ink-2 clip">{s.summary}</td>
                      <td className="right num hide-sm">{naira(s.total)}</td>
                      <td className="right num hide-sm ink-2">{naira(s.paid)}</td>
                      <td className="right num">
                        {s.status === "void" ? <span className="muted">—</span> : s.balance ? naira(s.balance) : <span className="good-text">Nil</span>}
                        {s.state === "overdue" && s.plan.length ? <span className="cell-sub bad-text">{naira(s.arrears)} late</span>
                          : s.state === "overdue" ? <span className="cell-sub bad-text">due {date(s.due_on)}</span>
                            : s.balance && s.next_due ? <span className="cell-sub">next {naira(s.next_due.amount)} · {date(s.next_due.due_on)}</span>
                              : s.balance && s.due_on ? <span className="cell-sub">due {date(s.due_on)}</span> : null}
                      </td>
                      <td><StatusChip state={s.state} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager pager={invoicePager} label="invoices" /></>
          ) : sales.length ? (
            <EmptyState icon="search" title={lineSales.length ? "No invoices match" : `No ${lineName || "sales"} yet`}>
              {lineSales.length ? "Try other words: a name, phone number, invoice or receipt number, VIN, charger number or amount." : "Switch to Everything to see the rest."}
            </EmptyState>
          ) : (
            <div className="stack" style={{ alignItems: "center", paddingBottom: 28 }}>
              <EmptyState icon="tag" title="No sales yet">Record a sale to issue its invoice. Payments get their own receipts.</EmptyState>
              <Can page="sales" action="add"><button type="button" className="btn btn-primary btn-sm" onClick={onNew}><Icon name="plus" size={16} />New sale</button></Can>
            </div>
          )
        ) : receiptRows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Receipt</th><th>Customer</th><th className="hide-sm">For invoice</th><th className="hide-md">Paid by</th>
                  <th className="right">Amount</th><th>Status</th><th className="right hide-sm"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {receiptPager.rows.map((p) => (
                  <tr key={p.id} {...rowProps(() => navigate(biz.to(`/documents/${p.document_id}`)))}>
                    <td>
                      <Link className="cell-btn" to={biz.to(`/documents/${p.document_id}`)}>
                        <b className="nowrap">
                          {lines.length && line === "all" ? <Icon name={LINE_ICON[p.kind] || biz.item.icon} size={14} className="line-ico" /> : null}
                          {p.receipt_no}
                        </b><span className="nowrap">{date(p.paid_on)}</span>
                      </Link>
                    </td>
                    <td>{p.customer_name}</td>
                    <td className="hide-sm">
                      <button type="button" className="link-btn" onClick={() => onOpen(p.sale_id)}>{p.invoice_no}</button>
                    </td>
                    <td className="hide-md small ink-2">{p.method}{p.reference ? ` · ${p.reference}` : ""}</td>
                    <td className="right num">{naira(p.amount)}</td>
                    <td><StatusChip state={p.status} /></td>
                    <td className="right hide-sm">
                      <Link className="btn btn-sm" to={biz.to(`/documents/${p.document_id}`)} onClick={(e) => e.stopPropagation()}>
                        <Icon name="printer" size={14} />View / print
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={receiptPager} label="receipts" /></>
        ) : (
          <EmptyState icon="receipt" title={receipts.length ? "No receipts match" : "No receipts yet"}>
            {receipts.length ? "Try another search." : "A receipt is issued every time a customer pays."}
          </EmptyState>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- new sale

function NewSale({ itemIds, customerId, onClose, onDone }) {
  const biz = useBiz();
  const options = usePolling(biz.api("/form-options"), 600000);
  const [result, setResult] = useState(null);
  const { busy, error, save } = useSave();

  async function submit(body) {
    const r = await save(biz.api("/sales"), body, (res) => `Invoice ${res.sale.invoice_no} issued.`);
    if (r) {
      setResult(r);
      onDone();
    }
  }

  return (
    <Dialog title={result ? "Sale recorded" : "New sale"} onClose={onClose} width={960} closeOnOutside={!!result}>
      {result ? (
        <IssuedNotice title={`${result.sale.invoice_no} issued to ${result.sale.customer_name}`} docs={[
          { id: result.sale.document_id, icon: "file", label: `Invoice ${result.sale.invoice_no}`, note: `${naira(result.sale.total)} · ${result.sale.summary}` },
          result.receipt && { id: result.receipt.document_id, icon: "receipt", label: `Receipt ${result.receipt.receipt_no}`,
            note: `${naira(result.receipt.amount)} received · ${result.sale.balance ? `balance ${naira(result.sale.balance)}` : "paid in full"}` },
        ]}>
          {biz.agreements ? (
            <Can page="agreements" action="add"><Link className="btn" to={biz.to(`/agreements?sale=${result.sale.id}`)}><Icon name="edit" size={18} />Make sale agreement</Link></Can>
          ) : null}
          <button type="button" className="btn btn-dark" onClick={onClose}>Done</button>
        </IssuedNotice>
      ) : (
        <Loaded state={options} blocks={[140, 200, 120]}>
          {(o) => <DocumentForm mode="sale" options={o} itemIds={itemIds} customerId={customerId} busy={busy} error={error} onSubmit={submit} />}
        </Loaded>
      )}
    </Dialog>
  );
}

/** Correct a sale: same invoice number, the invoice in the archive shows the change. */
function EditSale({ sale, onClose, onDone }) {
  const biz = useBiz();
  const options = usePolling(biz.api("/form-options"), 600000);
  const { busy, error, save } = useSave();
  async function submit(body) {
    const r = await save(biz.api(`/sales/${sale.id}/edit`), body, `${sale.invoice_no} updated. The invoice shows the change.`);
    if (r) onDone();
  }
  return (
    <Dialog title={`Edit sale ${sale.invoice_no}`} onClose={onClose} width={960} closeOnOutside={false}>
      <Loaded state={options} blocks={[140, 200, 120]}>
        {(o) => <DocumentForm mode="sale" options={o} initial={sale} busy={busy} error={error} onSubmit={submit} />}
      </Loaded>
    </Dialog>
  );
}

// ---------------------------------------------------------------- one sale: its invoice, plan, payments and receipts

export function SaleLines({ items }) {
  const biz = useBiz();
  return (
    <ul className="doc-lines">
      {items.map((x, i) => (
        <li key={i}>
          <span className="line-icon" aria-hidden="true"><Icon name={x.item_id || x.spec ? biz.item.icon : "plus"} size={16} /></span>
          <span className="grow stack-sm">
            {x.item_id ? <Link to={biz.itemLink(x.item_id)}>{x.description}</Link> : <span>{x.description}</span>}
            {x.spec ? <span className="chip chip-outline xsmall fit">{biz.typed?.tag || "Typed in"}</span> : null}
            {x.details ? <span className="muted xsmall">{x.details}</span> : null}
            {x.qty !== 1 ? <span className="muted xsmall">{units(x.qty, x.unit)} × {naira(x.unit_price)}</span> : null}
          </span>
          <b className="num">{naira(x.amount)}</b>
        </li>
      ))}
    </ul>
  );
}

function SaleDialog({ sale: s, methods, onClose, onChanged }) {
  const biz = useBiz();
  const [mode, setMode] = useState(null); // "pay" | "void" | { voidPayment: id }
  const [issued, setIssued] = useState(null);
  const [editing, setEditing] = useState(false);
  const active = s.status === "active";
  const editable = active && s.kind === "sale" && !s.plan.length;
  const due = s.due_on && s.balance > 0 && !s.plan.length ? daysFromToday(s.due_on) : null;

  return (
    <Dialog title={`${s.kind === "rent" ? "Rent bill" : "Sale"} ${s.invoice_no}`} onClose={onClose} width={780} closeOnOutside={!mode}>
      <div className="between wrap" style={{ marginTop: -6 }}>
        <div className="stack-sm">
          <b className="title">{s.customer_id && biz.nav.some((n) => n.to === "customers")
            ? <Link to={biz.to(`/customers?customer=${s.customer_id}`)}>{s.customer_name}</Link> : s.customer_name}</b>
          <span className="muted small">{[s.customer_phone, s.customer_email, s.customer_address].filter(Boolean).join(" · ") || "No contact details"}</span>
        </div>
        <StatusChip state={s.state} />
      </div>

      <dl className="facts">
        <div><dt>{s.kind === "rent" ? "Billed on" : "Sold on"}</dt><dd>{date(s.sold_on)}</dd></div>
        {s.plan.length ? (
          <div>
            <dt>Next payment</dt>
            <dd className={s.arrears ? "bad-text" : ""}>
              {s.next_due ? `${naira(s.next_due.amount)}` : "—"}
              {s.next_due ? <small>{s.arrears ? `${naira(s.arrears)} late` : `due ${date(s.next_due.due_on)}`}</small> : null}
            </dd>
          </div>
        ) : (
          <div>
            <dt>Payment due</dt>
            <dd className={due != null && due < 0 ? "bad-text" : ""}>
              {s.due_on ? date(s.due_on) : "—"}
              {due != null ? <small>{due < 0 ? `${plural(-due, "day")} late` : due === 0 ? "today" : `in ${plural(due, "day")}`}</small> : null}
            </dd>
          </div>
        )}
        {s.proforma_no ? <div><dt>From proforma</dt><dd>{s.proforma_no}</dd></div> : null}
        <div><dt>Recorded by</dt><dd>{s.created_by}</dd></div>
      </dl>

      <SaleLines items={s.items} />

      <div className="sale-money">
        <dl className="totals readonly">
          <div><dt>Subtotal</dt><dd className="num">{naira(s.subtotal)}</dd></div>
          {s.discount ? <div><dt>Discount</dt><dd className="num">-{naira(s.discount)}</dd></div> : null}
          {s.vat ? <div><dt>VAT ({s.vat_rate}%)</dt><dd className="num">{naira(s.vat)}</dd></div> : null}
          <div className="total"><dt>Total</dt><dd className="num">{naira(s.total)}</dd></div>
        </dl>
        {active ? (
          <div className="paid-box">
            <div className="between"><span className="muted small">Paid</span><b className="num">{naira(s.paid)}</b></div>
            <ProgressBar value={s.paid} max={s.total} label="Paid so far" />
            <div className="between">
              <span className="muted small">Balance</span>
              <b className={`num big-num${s.balance ? "" : " good-text"}`}>{s.balance ? naira(s.balance) : "Paid in full"}</b>
            </div>
          </div>
        ) : null}
      </div>

      {s.plan.length ? (
        <Section label="Payment plan">
          <ol className="plan-rows">
            {s.plan.map((r) => (
              <li key={r.label} className={r.late ? "late" : r.state}>
                <span className="tick" aria-hidden="true">{r.state === "paid" ? <Icon name="check" size={13} strokeWidth={3} /> : null}</span>
                <span className="stack-sm">
                  <span>{r.label}</span>
                  <span className="muted xsmall when">{r.late ? "Late · " : ""}due {date(r.due_on)}{r.state === "part" ? ` · ${naira(r.paid)} paid` : ""}</span>
                </span>
                <b className="num">{naira(r.amount)}</b>
                <StatusChip state={r.state === "paid" ? "paid" : r.late ? "overdue" : r.state === "part" ? "part" : "unpaid"} />
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      {s.status === "void" ? (
        <div className="void-note"><Icon name="ban" size={18} /><span>Voided on {date(s.voided_at)}: {s.void_reason}</span></div>
      ) : null}

      <div className="row wrap">
        {active && s.balance > 0 ? (
          <Can page="sales" action="add"><button type="button" className="btn btn-primary btn-sm" onClick={() => { setMode("pay"); setIssued(null); }} disabled={mode === "pay"}>
            <Icon name="banknote" size={16} />Record payment
          </button></Can>
        ) : null}
        {editable ? (
          <Can page="sales" action="edit"><button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>
            <Icon name="edit" size={16} />Edit sale
          </button></Can>
        ) : null}
        <Link className="btn btn-sm" to={biz.to(`/documents/${s.document_id}`)}><Icon name="file" size={16} />View / print invoice</Link>
        {/* the latest receipt, opened the same way (each receipt also has its own button under Payments and receipts) */}
        {(() => {
          const last = [...s.payments].reverse().find((p) => p.status === "active");
          return last ? (
            <Link className="btn btn-sm" to={biz.to(`/documents/${last.document_id}`)}>
              <Icon name="receipt" size={16} />View / print receipt{s.payments.filter((p) => p.status === "active").length > 1 ? ` ${last.receipt_no}` : ""}
            </Link>
          ) : null;
        })()}
        {/* Felsmart: a vehicle sale agreement for the buyer and witnesses to sign */}
        {biz.agreements && active && s.items.some((x) => x.item_id) ? (
          <Can page="agreements" action="add"><Link className="btn btn-sm" to={biz.to(`/agreements?sale=${s.id}`)}><Icon name="edit" size={16} />Sale agreement</Link></Can>
        ) : null}
        {active ? (
          <Can page="sales" action="delete"><button type="button" className="btn btn-sm btn-danger-outline" onClick={() => setMode("void")} disabled={mode === "void"}>
            <Icon name="ban" size={16} />Void {s.kind === "rent" ? "bill" : "sale"}
          </button></Can>
        ) : null}
      </div>

      {issued ? (
        <IssuedNotice title={`Receipt ${issued.receipt_no} issued`} docs={[{ id: issued.document_id, icon: "receipt",
          label: `Receipt ${issued.receipt_no}`, note: `${naira(issued.amount)} by ${issued.method.toLowerCase()}` }]} />
      ) : null}
      {editing ? <EditSale sale={s} onClose={() => setEditing(false)} onDone={() => { setEditing(false); onChanged(); }} /> : null}
      {mode === "pay" ? (
        <PaymentForm sale={s} methods={methods} onCancel={() => setMode(null)}
          onDone={(r) => { setIssued(r.payment); setMode(null); onChanged(); }} />
      ) : null}
      {mode === "void" ? (
        <VoidForm what={s.kind === "rent" ? "Rent bill" : "Sale"} post={biz.api(`/sales/${s.id}/void`)} onCancel={() => setMode(null)}
          warning={s.kind === "rent"
            ? "The invoice and its receipts are marked void, and that rent period can be billed again."
            : s.kind === "repair" ? "The invoice and all its receipts are marked void, and the repair job opens again so its parts and labour can be corrected and invoiced again."
              : `The invoice and all its receipts are marked void, and the ${s.kind === "charger" ? "chargers" : biz.item.many} go back into stock. The numbers are never reused.`}
          onDone={() => { setMode(null); setIssued(null); onChanged(); }} />
      ) : null}

      <Section label="Payments and receipts">
        {s.payments.length ? (
          <ul className="mini-list">
            {s.payments.map((p) => (
              <li key={p.id} className={p.status === "void" ? "is-void" : ""}>
                <Link className="small nowrap" to={biz.to(`/documents/${p.document_id}`)}>{p.receipt_no}</Link>
                <span className="grow small">
                  {date(p.paid_on)} · {p.method}{p.reference ? ` · ${p.reference}` : ""}
                  {p.status === "void" ? <span className="muted"> · void: {p.void_reason}</span> : null}
                </span>
                <b className="num small">{naira(p.amount)}</b>
                <StatusChip state={p.status} />
                <Link className="btn btn-sm" to={biz.to(`/documents/${p.document_id}`)} aria-label={`View or print receipt ${p.receipt_no}`}>
                  <Icon name="printer" size={14} />View / print
                </Link>
                {p.status === "active" && active ? (
                  <Can page="sales" action="delete"><button type="button" className="btn btn-sm btn-danger-outline" onClick={() => setMode({ voidPayment: p.id })}
                    aria-label={`Void receipt ${p.receipt_no}`}>
                    <Icon name="ban" size={14} />Void receipt
                  </button></Can>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <span className="muted small">No payments yet.</span>}
        {mode?.voidPayment ? (
          <ReceiptVoid sale={s} payment={s.payments.find((p) => p.id === mode.voidPayment)} itemWord={s.kind === "charger" ? "chargers" : biz.item.many}
            onCancel={() => setMode(null)} onDone={() => { setMode(null); setIssued(null); onChanged(); }} />
        ) : null}
      </Section>
    </Dialog>
  );
}

/**
 * Voiding a receipt: either only that payment (the money didn't arrive; the sale stands and is owed again), or the
 * whole sale (it didn't happen: invoice and every receipt void, and what was sold goes back into stock).
 */
function ReceiptVoid({ sale: s, payment: p, itemWord, onCancel, onDone }) {
  const biz = useBiz();
  const [reason, setReason] = useState("");
  const [whole, setWhole] = useState(null);   // null: not chosen yet; false: this receipt; true: the whole sale
  const { busy, error, save } = useSave(onDone);
  const rent = s.kind === "rent";
  function submit(e) {
    e.preventDefault();
    if (whole) save(biz.api(`/sales/${s.id}/void`), { reason }, `${s.invoice_no} voided. ${rent ? "" : "Stock returned."}`);
    else save(biz.api(`/payments/${p.id}/void`), { reason }, `Receipt ${p.receipt_no} voided.`);
  }
  return (
    <form className="confirm-box" onSubmit={submit}>
      <p><b>What should be cancelled?</b></p>
      <div className="stack-sm">
        <label className="void-option">
          <input type="radio" name="void-what" checked={whole === false} onChange={() => setWhole(false)} />
          <span><b>Only receipt {p.receipt_no}</b> ({naira(p.amount)})<br />
            <span className="muted small">The money didn't arrive or was entered wrongly. The sale stays, and {naira(p.amount)} goes back onto what the customer owes.</span></span>
        </label>
        <label className="void-option">
          <input type="radio" name="void-what" checked={whole === true} onChange={() => setWhole(true)} />
          <span><b>The whole sale, {s.invoice_no}</b><br />
            <span className="muted small">The sale didn't happen. The invoice and all its receipts are voided{rent ? ", and the rent period can be billed again." : s.kind === "repair" ? ", and the repair job opens again." : `, and the ${itemWord} go back into stock.`}</span></span>
        </label>
      </div>
      <FormError>{error}</FormError>
      <label className="field">
        <span className="field-label">Reason (kept on record)</span>
        <input className="input sm" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={240}
          placeholder={whole ? "e.g. Customer cancelled the order" : "e.g. Customer's bank reversed the transfer"} />
      </label>
      <div className="row wrap">
        <button className="btn btn-danger btn-sm" type="submit" disabled={busy || whole === null || !reason.trim()}>
          {busy ? <Spinner /> : <Icon name="ban" size={16} />}{whole ? `Void ${s.invoice_no} and its receipts` : whole === false ? `Void receipt ${p.receipt_no}` : "Void"}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel} disabled={busy}>Keep it</button>
      </div>
    </form>
  );
}

function PaymentForm({ sale, methods, onCancel, onDone }) {
  const biz = useBiz();
  const suggested = sale.arrears || sale.next_due?.amount || sale.balance;
  const [f, setF] = useState({ amount: String(suggested), method: methods[0], paid_on: today(), reference: "", note: "" });
  const { busy, error, save } = useSave();
  const amount = Number(f.amount) || 0;

  async function submit(e) {
    e.preventDefault();
    const r = await save(biz.api(`/sales/${sale.id}/payments`), f, (res) => `Receipt ${res.payment.receipt_no} issued.`);
    if (r) onDone(r);
  }

  return (
    <form className="inset-form" onSubmit={submit}>
      <b>Record a payment</b>
      <div className="form-grid">
        <div className="field">
          <label className="field-label" htmlFor="pay-amount">Amount received</label>
          <MoneyInput id="pay-amount" className="sm" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} autoFocus />
          <div className="row wrap">
            {sale.arrears && sale.arrears !== sale.balance ? (
              <button type="button" className="choice sm" onClick={() => setF({ ...f, amount: String(sale.arrears) })}>Late amount {naira(sale.arrears)}</button>
            ) : null}
            {sale.next_due && !sale.arrears ? (
              <button type="button" className="choice sm" onClick={() => setF({ ...f, amount: String(sale.next_due.amount) })}>Next instalment {naira(sale.next_due.amount)}</button>
            ) : null}
            <button type="button" className="choice sm" onClick={() => setF({ ...f, amount: String(sale.balance) })}>Whole balance {naira(sale.balance)}</button>
          </div>
          <span className={`field-hint${amount > sale.balance ? " bad" : ""}`}>
            {amount > sale.balance ? `More than the balance of ${naira(sale.balance)}.`
              : amount && amount < sale.balance ? `Leaves ${naira(sale.balance - amount)} to pay.` : "Clears the balance."}
          </span>
        </div>
        <label className="field"><span className="field-label">Date paid</span>
          <input className="input sm" type="date" value={f.paid_on} max={today()} onChange={(e) => setF({ ...f, paid_on: e.target.value })} /></label>
        <label className="field"><span className="field-label">Reference <span className="field-hint">(optional)</span></span>
          <input className="input sm" value={f.reference} maxLength={80} onChange={(e) => setF({ ...f, reference: e.target.value })}
            placeholder="Transfer or teller number" /></label>
      </div>
      <div className="field">
        <span className="field-label">Paid by</span>
        <Choices value={f.method} onChange={(method) => setF({ ...f, method })} options={methods.map((m) => [m, m])} label="Payment method" />
      </div>
      <label className="field"><span className="field-label">Note on the receipt <span className="field-hint">(optional)</span></span>
        <input className="input sm" value={f.note} maxLength={240} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !amount || amount > sale.balance}>
          {busy ? <Spinner /> : <Icon name="receipt" size={16} />}Record payment · issue receipt
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
