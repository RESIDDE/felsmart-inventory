import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { addMonths, date, daysFromToday, digits, naira, nairaShort, plural, today } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../business.jsx";
import { Filters,
  Choices, IssuedNotice, Loaded, MoneyInput, PageHeader, SearchInput, Segmented, StatusChip, Tile, VoidForm, rowProps, useSave, Pager, usePager,
} from "../components/common.jsx";
import Dialog from "../components/Dialog.jsx";
import BankChooser, { defaultBanks } from "../components/BankChooser.jsx";
import DocumentForm, { planSchedule } from "../components/DocumentForm.jsx";
import { SaleLines } from "./Sales.jsx";
import { useStaff } from "../session.jsx";

const FILTERS = [
  ["open", "Open"],
  ["expired", "Expired"],
  ["converted", "Turned into sales"],
  ["void", "Void"],
  ["all", "All"],
];

export default function Proformas() {
  const biz = useBiz();
  usePageTitle(`Proforma · ${biz.name}`);
  const state = usePolling(biz.api("/proformas"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [quoting, setQuoting] = useState(null); // { itemIds } while the new-proforma window is open
  const [openId, setOpenId] = useState(null);

  // ?quote=12 starts a proforma with item 12; ?customer=5 starts one for customer 5; ?proforma=3 opens proforma 3
  useEffect(() => {
    const quote = params.get("quote");
    const proforma = params.get("proforma");
    const customer = params.get("customer");
    const fresh = params.get("new");   // ?new=1: a blank proforma (from the dashboard)
    if (quote || customer || fresh) setQuoting({ itemIds: quote ? [Number(quote)] : [], customerId: customer ? Number(customer) : null });
    if (proforma) setOpenId(Number(proforma));
    if (quote || proforma || customer || fresh) setParams({}, { replace: true });
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };
  const open = state.data?.proformas.find((p) => p.id === openId);

  return (
    <>
      <PageHeader title="Proforma invoices">
        <Can page="proformas" action="add"><button type="button" className="btn btn-primary" onClick={() => setQuoting({ itemIds: [] })}>
          <Icon name="plus" size={18} />New proforma
        </button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 460]}>
        {(data) => <ProformaList data={data} onOpen={setOpenId} onNew={() => setQuoting({ itemIds: [] })} />}
      </Loaded>
      {quoting ? <NewProforma itemIds={quoting.itemIds} customerId={quoting.customerId} onClose={() => setQuoting(null)} onDone={changed} /> : null}
      {open ? <ProformaDialog proforma={open} onClose={() => setOpenId(null)} onChanged={changed} /> : null}
    </>
  );
}

function ProformaList({ data, onOpen, onNew }) {
  const biz = useBiz();
  const [filter, setFilter] = useState("open");
  const [query, setQuery] = useState("");
  const { proformas, summary } = data;
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => proformas.filter((p) => (filter === "all" || p.state === filter)
    && (!q || [p.proforma_no, p.customer_name, p.summary, p.customer_phone].some((x) => x && x.toLowerCase().includes(q)))),
  [proformas, filter, q]);

  const pager = usePager(rows);
  return (
    <>
      <div className="tiles">
        <Tile label="Open proformas" value={summary.open} hint={summary.open ? `worth ${nairaShort(summary.open_value)}` : "none waiting"} />
        <Tile label="Expiring in 3 days" value={summary.expiring} tone={summary.expiring ? "warn" : ""}
          hint={summary.expiring ? "follow up with these customers" : "nothing expiring soon"} />
        <Tile label="Issued this month" value={summary.issued_month} hint="proforma invoices" />
        <Tile label="Turned into sales" value={summary.converted_month} hint="this month" />
      </div>

      <section className="card flush">
        <div className="toolbar">
          <Filters groups={[{ key: "show", label: "Show", value: filter, onChange: setFilter, initial: "open",
            options: FILTERS.map(([value, label]) => ({ value, label, count: value === "all" ? proformas.length : proformas.filter((p) => p.state === value).length })) }]} />
          <div className="toolbar-filters">
            <SearchInput value={query} onChange={setQuery} placeholder="Customer, proforma no" />
          </div>
        </div>
        {rows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Proforma</th><th>Customer</th><th className="hide-md">What it's for</th>
                  <th className="hide-sm">Valid until</th><th className="right">Total</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {pager.rows.map((p) => {
                  const left = daysFromToday(p.valid_until);
                  return (
                    <tr key={p.id} {...rowProps(() => onOpen(p.id))}>
                      <td>
                        <button type="button" className="cell-btn" onClick={() => onOpen(p.id)}>
                          <b className="nowrap">{p.proforma_no}</b><span className="nowrap">{date(p.issued_on)}</span>
                        </button>
                      </td>
                      <td>{p.customer_name}</td>
                      <td className="hide-md small ink-2 clip">{p.summary}</td>
                      <td className="hide-sm small nowrap">
                        {date(p.valid_until)}
                        {p.state === "open" ? <span className={`cell-sub${left <= 3 ? " warn-text" : ""}`}>
                          {left === 0 ? "last day" : `${plural(left, "day")} left`}</span> : null}
                      </td>
                      <td className="right num">{naira(p.total)}</td>
                      <td>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <StatusChip state={p.state} label={p.state === "converted" ? `Sold · ${p.invoice_no}` : undefined} />
                          {p.unavailable ? <span className="chip chip-bad" title={`Something on it ${biz.item.goneLong}`}>{biz.item.gone}</span> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
            <Pager pager={pager} label="proformas" /></>
        ) : proformas.length ? (
          <EmptyState icon="search" title="No proformas here">Try another filter or search.</EmptyState>
        ) : (
          <div className="stack" style={{ alignItems: "center", paddingBottom: 28 }}>
            <EmptyState icon="clipboard" title="No proformas yet">
              A proforma gives a customer a priced quote before they buy, for their bank or company. Turn it into a sale when they pay.
            </EmptyState>
            <Can page="proformas" action="add"><button type="button" className="btn btn-primary btn-sm" onClick={onNew}><Icon name="plus" size={16} />New proforma</button></Can>
          </div>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- new proforma

function NewProforma({ itemIds, customerId, onClose, onDone }) {
  const biz = useBiz();
  const options = usePolling(biz.api("/form-options"), 600000);
  const [result, setResult] = useState(null);
  const { busy, error, save } = useSave();

  async function submit(body) {
    const r = await save(biz.api("/proformas"), body, (res) => `Proforma ${res.proforma.proforma_no} issued.`);
    if (r) {
      setResult(r.proforma);
      onDone();
    }
  }

  return (
    <Dialog title={result ? "Proforma issued" : "New proforma"} onClose={onClose} width={960} closeOnOutside={!!result}>
      {result ? (
        <IssuedNotice title={`${result.proforma_no} issued to ${result.customer_name}`} docs={[{ id: result.document_id, icon: "clipboard",
          label: `Proforma ${result.proforma_no}`, note: `${naira(result.total)} · valid until ${date(result.valid_until)}` }]}>
          <button type="button" className="btn btn-dark" onClick={onClose}>Done</button>
        </IssuedNotice>
      ) : (
        <Loaded state={options} blocks={[140, 200, 120]}>
          {(o) => <DocumentForm mode="proforma" options={o} itemIds={itemIds} customerId={customerId} busy={busy} error={error} onSubmit={submit} />}
        </Loaded>
      )}
    </Dialog>
  );
}

/** Correct an open proforma: same number, the copy in the archive shows the change. */
function EditProforma({ proforma, onClose, onDone }) {
  const biz = useBiz();
  const options = usePolling(biz.api("/form-options"), 600000);
  const { busy, error, save } = useSave();
  async function submit(body) {
    const r = await save(biz.api(`/proformas/${proforma.id}/edit`), body, `${proforma.proforma_no} updated.`);
    if (r) onDone();
  }
  return (
    <Dialog title={`Edit proforma ${proforma.proforma_no}`} onClose={onClose} width={960} closeOnOutside={false}>
      <Loaded state={options} blocks={[140, 200, 120]}>
        {(o) => <DocumentForm mode="proforma" options={o} initial={proforma} busy={busy} error={error} onSubmit={submit} />}
      </Loaded>
    </Dialog>
  );
}

// ---------------------------------------------------------------- one proforma

function ProformaDialog({ proforma: p, onClose, onChanged }) {
  const biz = useBiz();
  const [mode, setMode] = useState(null); // "convert" | "void"
  const [sold, setSold] = useState(null);
  const [editing, setEditing] = useState(false);
  const left = daysFromToday(p.valid_until);
  const canConvert = (p.state === "open" || p.state === "expired") && !sold;

  return (
    <Dialog title={`Proforma ${p.proforma_no}`} onClose={onClose} width={780} closeOnOutside={!mode}>
      <div className="between wrap" style={{ marginTop: -6 }}>
        <div className="stack-sm">
          <b className="title">{p.customer_name}</b>
          <span className="muted small">{[p.customer_phone, p.customer_email, p.customer_address].filter(Boolean).join(" · ") || "No contact details"}</span>
        </div>
        <StatusChip state={p.state} />
      </div>

      <dl className="facts">
        <div><dt>Issued</dt><dd>{date(p.issued_on)}</dd></div>
        <div>
          <dt>Valid until</dt>
          <dd className={p.state === "expired" ? "warn-text" : ""}>
            {date(p.valid_until)}
            {p.state === "open" ? <small>{left === 0 ? "last day" : `${plural(left, "day")} left`}</small> : null}
            {p.state === "expired" ? <small>expired {plural(-left, "day")} ago</small> : null}
          </dd>
        </div>
        <div><dt>Prepared by</dt><dd>{p.created_by}</dd></div>
        {p.invoice_no ? <div><dt>Sale</dt><dd><Link to={biz.to(`/sales?sale=${p.sale_id}`)}>{p.invoice_no}</Link></dd></div> : null}
      </dl>

      <SaleLines items={p.items} />
      <dl className="totals readonly">
        <div><dt>Subtotal</dt><dd className="num">{naira(p.subtotal)}</dd></div>
        {p.discount ? <div><dt>Discount</dt><dd className="num">-{naira(p.discount)}</dd></div> : null}
        {p.vat ? <div><dt>VAT ({p.vat_rate}%)</dt><dd className="num">{naira(p.vat)}</dd></div> : null}
        <div className="total"><dt>Total</dt><dd className="num">{naira(p.total)}</dd></div>
      </dl>

      {p.unavailable ? (
        <div className="confirm-box warn">
          <p><b>{p.unavailable === 1 ? "One line" : `${p.unavailable} lines`} on this proforma {biz.item.goneLong}.</b> Change the quantities or issue a new proforma.</p>
        </div>
      ) : null}
      {p.status === "void" ? (
        <div className="void-note"><Icon name="ban" size={18} /><span>Voided on {date(p.voided_at)}: {p.void_reason}</span></div>
      ) : null}

      <div className="row wrap">
        {p.status === "open" && !sold ? (
          <Can page="proformas" action="edit"><button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>
            <Icon name="edit" size={16} />Edit
          </button></Can>
        ) : null}
        <Link className="btn btn-sm" to={biz.to(`/documents/${p.document_id}`)}><Icon name="printer" size={16} />View and print</Link>
        {canConvert ? (
          <Can page="proformas" action="add"><button type="button" className="btn btn-primary btn-sm" onClick={() => setMode("convert")} disabled={mode === "convert"}>
            <Icon name="arrowRight" size={16} />Turn into sale
          </button></Can>
        ) : null}
        {p.status === "open" && !sold ? (
          <Can page="proformas" action="delete"><button type="button" className="btn btn-sm btn-danger-outline" onClick={() => setMode("void")} disabled={mode === "void"}>
            <Icon name="ban" size={16} />Void
          </button></Can>
        ) : null}
      </div>

      {sold ? (
        <IssuedNotice title={`Sale recorded: ${sold.sale.invoice_no}`} docs={[
          { id: sold.sale.document_id, icon: "file", label: `Invoice ${sold.sale.invoice_no}`, note: `${naira(sold.sale.total)} · ${sold.sale.summary}` },
          sold.receipt && { id: sold.receipt.document_id, icon: "receipt", label: `Receipt ${sold.receipt.receipt_no}`, note: `${naira(sold.receipt.amount)} received` },
        ]} />
      ) : null}
      {editing ? <EditProforma proforma={p} onClose={() => setEditing(false)} onDone={() => { setEditing(false); onChanged(); }} /> : null}
      {mode === "convert" ? (
        <ConvertForm proforma={p} onCancel={() => setMode(null)} onDone={(r) => { setSold(r); setMode(null); onChanged(); }} />
      ) : null}
      {mode === "void" ? (
        <VoidForm what="Proforma" post={biz.api(`/proformas/${p.id}/void`)} onCancel={() => setMode(null)}
          warning="It stays in the archive marked void, so the number isn't reused."
          onDone={() => { setMode(null); onChanged(); }} />
      ) : null}
    </Dialog>
  );
}

// ---------------------------------------------------------------- turning a proforma into a sale

/** How well a vehicle in stock fits one typed in on a proforma: the same VIN, else make, model, year, trim, colour. */
function fit(spec, v) {
  const same = (a, b) => a && b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  if (spec.vin && v.vin && spec.vin === v.vin.toUpperCase()) return 100;
  if (!same(spec.make, v.make)) return 0;
  const ours = String(spec.model || "").trim().toLowerCase();
  const theirs = String(v.model || "").trim().toLowerCase();
  const model = ours && theirs ? (ours === theirs ? 10 : ours.includes(theirs) || theirs.includes(ours) ? 6 : 0) : 0;
  if (!model) return 10;   // the same make only: not counted as a match
  return 10 + model + (same(spec.year, v.year) ? 3 : 0) + (same(spec.trim, v.trim) ? 2 : 0) + (same(spec.color, v.color) ? 2 : 0)
    + (spec.condition && spec.condition === v.condition ? 1 : 0);
}

/** Starting picks: the best-fitting vehicles for each typed-in line, never the same one twice. */
function firstPicks(typedLines, stock, taken) {
  const used = new Set(taken);
  const out = {};
  for (const x of typedLines) {
    const best = stock.map((v) => [fit(x.spec, v), v]).filter(([s]) => s >= 16).sort((a, b) => b[0] - a[0]);
    out[x.position] = Array.from({ length: x.qty }, () => {
      const hit = best.find(([, v]) => !used.has(v.id));
      if (!hit) return "";
      used.add(hit[1].id);
      return String(hit[1].id);
    });
  }
  return out;
}

/** The lines typed in on the proforma (not in stock then): choose the vehicle that arrived for each. */
function TypedMatch({ proforma, stock, picks, onChange }) {
  const biz = useBiz();
  const typedLines = proforma.items.filter((x) => x.spec);
  const onStockLines = new Set(proforma.items.filter((x) => x.item_id).map((x) => x.item_id));
  const chosen = new Set(Object.values(picks).flat().filter(Boolean));
  const count = typedLines.reduce((n, x) => n + x.qty, 0);
  const addLink = (spec) => biz.to(`/${biz.item.page}?${new URLSearchParams({ add: "1",
    ...Object.fromEntries(["make", "model", "year", "trim", "color", "vin", "condition"].filter((k) => spec[k]).map((k) => [k, spec[k]])) })}`);
  return (
    <div className="typed-match">
      <span className="field-label">{count === 1 ? `This ${biz.item.one} was` : `These ${biz.item.many} were`} typed in on the proforma, not taken from stock</span>
      <p className="muted small">Choose the {biz.item.one} in stock for each. The invoice shows the actual {biz.item.one} (with its VIN) at the quoted price.</p>
      {typedLines.map((x) => {
        const ranked = stock.filter((v) => !onStockLines.has(v.id)).map((v) => [fit(x.spec, v), v]).sort((a, b) => b[0] - a[0] || a[1].label.localeCompare(b[1].label));
        const good = ranked.filter(([s]) => s >= 16);
        return (
          <div key={x.position} className="typed-match-line">
            <div className="stack-sm">
              <b>{x.description}{x.qty > 1 ? ` × ${x.qty}` : ""}</b>
              <span className="muted xsmall">{[x.details, `${naira(x.unit_price)}${x.qty > 1 ? " each" : ""}`].filter(Boolean).join(" · ")}</span>
            </div>
            {picks[x.position].map((value, k) => (
              <label key={k} className="field">
                <span className="sr-only">{x.description}{x.qty > 1 ? `, ${biz.item.one} ${k + 1} of ${x.qty}` : ""}</span>
                <select className="select sm" value={value} required
                  onChange={(e) => onChange({ ...picks, [x.position]: picks[x.position].map((p, j) => (j === k ? e.target.value : p)) })}>
                  <option value="">{x.qty > 1 ? `Choose ${biz.item.one} ${k + 1} of ${x.qty}…` : `Choose the ${biz.item.one} from stock…`}</option>
                  {good.length ? (
                    <optgroup label="Matches">
                      {good.map(([, v]) => <option key={v.id} value={v.id} disabled={chosen.has(String(v.id)) && String(v.id) !== value}>{v.label}{v.vin ? ` · ${v.vin}` : ""}</option>)}
                    </optgroup>
                  ) : null}
                  <optgroup label={good.length ? "Everything else in stock" : "In stock"}>
                    {ranked.filter(([s]) => s < 16).map(([, v]) => <option key={v.id} value={v.id} disabled={chosen.has(String(v.id)) && String(v.id) !== value}>{v.label}</option>)}
                  </optgroup>
                </select>
              </label>
            ))}
            {!good.length ? (
              <span className="small ink-2">
                No {[x.spec.make, x.spec.model].join(" ")} in stock yet. When it arrives, <Link to={addLink(x.spec)}>add it to {biz.item.many}</Link> (the
                details you typed are filled in), then come back here.
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function ConvertForm({ proforma, onCancel, onDone }) {
  const biz = useBiz();
  const options = usePolling(biz.api("/form-options"), 600000);
  const methods = options.data?.methods || ["Bank transfer"];
  const typedLines = proforma.items.filter((x) => x.spec);
  const stock = useMemo(() => (options.data?.stock || []).filter((v) => v.status === "available" || v.status === "reserved"), [options.data]);
  const [picks, setPicks] = useState(null);
  const [banks, setBanks] = useState(null);   // the invoice's bank accounts: from Settings until changed
  useEffect(() => {
    if (options.data && !banks) setBanks(defaultBanks(options.data.bank_accounts, "invoice"));
  }, [options.data, banks]);
  useEffect(() => {
    if (typedLines.length && options.data && !picks) {
      setPicks(firstPicks(typedLines, stock, proforma.items.filter((x) => x.item_id).map((x) => x.item_id)));
    }
  }, [options.data, stock, picks, typedLines, proforma.items]);
  const unpicked = typedLines.length ? !picks || Object.values(picks).flat().some((v) => !v) : false;
  const [f, setF] = useState({ sold_on: today(), due_on: "" });
  const [plan, setPlan] = useState(null);
  const [pay, setPay] = useState({ amount: String(proforma.total), method: "", reference: "" });
  const { busy, error, save } = useSave();
  const amount = Number(pay.amount) || 0;
  const schedule = plan ? planSchedule(proforma.total, plan, f.sold_on) : [];

  async function submit(e) {
    e.preventDefault();
    const body = { ...f };
    if (banks) body.bank_accounts = banks;
    if (typedLines.length) body.match = Object.fromEntries(Object.entries(picks).map(([pos, ids]) => [pos, ids.map(Number)]));
    if (plan) body.plan = plan;
    if (amount) body.payment = { ...pay, method: pay.method || methods[0], paid_on: f.sold_on };
    const r = await save(biz.api(`/proformas/${proforma.id}/convert`), body, (res) => `Invoice ${res.sale.invoice_no} issued.`);
    if (r) onDone(r);
  }

  return (
    <form className="inset-form" onSubmit={submit}>
      <b>Turn {proforma.proforma_no} into a sale</b>
      <p className="muted small">
        The invoice uses the same items, prices, discount and VAT as the proforma
        {proforma.state === "expired" ? ". This proforma has expired, so check the prices still stand" : ""}.
      </p>
      {typedLines.length ? (picks ? <TypedMatch proforma={proforma} stock={stock} picks={picks} onChange={setPicks} />
        : <span className="muted small"><Spinner /> Looking for the {biz.item.many} in stock…</span>) : null}
      {biz.plans ? (
        <Choices value={plan ? "plan" : "outright"} label="Payment terms"
          onChange={(v) => {
            const next = v === "plan" ? { deposit: String(Math.round(proforma.total * 0.3 / 1000) * 1000), count: "6", every: "1", first_due: "" } : null;
            setPlan(next);
            setPay({ ...pay, amount: next ? next.deposit : String(proforma.total) });
          }}
          options={[["outright", "Outright"], ["plan", "Instalment plan"]]} />
      ) : null}
      {plan ? (
        <>
          <div className="form-grid">
            <div className="field">
              <label className="field-label" htmlFor="conv-deposit">Deposit</label>
              <MoneyInput id="conv-deposit" className="sm" value={plan.deposit} onChange={(deposit) => setPlan({ ...plan, deposit })} />
            </div>
            <label className="field"><span className="field-label">Number of instalments</span>
              <input className="input sm num" inputMode="numeric" value={plan.count} onChange={(e) => setPlan({ ...plan, count: digits(e.target.value).slice(0, 2) })} /></label>
            <label className="field"><span className="field-label">First instalment due</span>
              <input className="input sm" type="date" value={plan.first_due || addMonths(f.sold_on, Number(plan.every) || 1)} min={f.sold_on}
                onChange={(e) => setPlan({ ...plan, first_due: e.target.value })} /></label>
          </div>
          <Choices value={plan.every} onChange={(every) => setPlan({ ...plan, every })} label="How often"
            options={[["1", "Monthly"], ["3", "Every 3 months"], ["6", "Every 6 months"]]} />
          {schedule.length ? (
            <ol className="plan-preview">
              {schedule.map((r) => <li key={r.label}><span>{r.label}</span><span className="muted">{date(r.due_on)}</span><b className="num">{naira(r.amount)}</b></li>)}
            </ol>
          ) : <span className="field-hint bad">Set a deposit below the total and at least one instalment.</span>}
        </>
      ) : null}
      <div className="form-grid">
        <label className="field"><span className="field-label">Sale date</span>
          <input className="input sm" type="date" value={f.sold_on} max={today()} onChange={(e) => setF({ ...f, sold_on: e.target.value })} /></label>
        {!plan ? (
          <label className="field"><span className="field-label">Payment due by <span className="field-hint">(optional)</span></span>
            <input className="input sm" type="date" value={f.due_on} min={f.sold_on} onChange={(e) => setF({ ...f, due_on: e.target.value })} /></label>
        ) : null}
        <div className="field">
          <label className="field-label" htmlFor="conv-amount">Paid today <span className="field-hint">(empty if nothing yet)</span></label>
          <MoneyInput id="conv-amount" className="sm" value={pay.amount} onChange={(v) => setPay({ ...pay, amount: v })} />
        </div>
      </div>
      {options.data && banks ? (
        <BankChooser accounts={options.data.bank_accounts || []} kinds={options.data.doc_kinds || {}} kind="invoice" value={banks} onChange={setBanks} />
      ) : null}
      {amount ? (
        <div className="form-grid">
          <div className="field">
            <span className="field-label">Paid by</span>
            <Choices value={pay.method || methods[0]} onChange={(method) => setPay({ ...pay, method })} options={methods.map((m) => [m, m])} label="Payment method" />
          </div>
          <label className="field"><span className="field-label">Reference <span className="field-hint">(optional)</span></span>
            <input className="input sm" value={pay.reference} maxLength={80} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></label>
        </div>
      ) : null}
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || unpicked || amount > proforma.total || (plan && !schedule.length)}>
          {busy ? <Spinner /> : <Icon name="file" size={16} />}{amount ? "Record sale · issue invoice and receipt" : "Record sale · issue invoice"}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        {amount > proforma.total ? <span className="field-hint bad">More than the total of {naira(proforma.total)}.</span> : null}
      </div>
    </form>
  );
}
