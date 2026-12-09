// FEL Properties: tenants and leases, rent bills, what's owed, and vacant flats, shops and offices.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { addMonths, addDays, date, digits, naira, nairaShort, plural, today } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import { Filters, ActionButton, Choices, IssuedNotice, Loaded, MoneyInput, PageHeader, Segmented, StatusChip, Tile, rowProps, useSave, Pager, usePager, Panel, Section } from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { useStaff } from "../../app/session.jsx";

const VIEWS = [
  ["attention", "Needs attention", (x) => x.status === "active" && (x.needs_bill || x.owing || x.state === "ending" || x.state === "expired")],
  ["active", "Active", (x) => x.status === "active"],
  ["ended", "Ended", (x) => x.status === "ended"],
  ["all", "All", () => true],
];

export default function Rentals() {
  const biz = useBiz();
  usePageTitle(`Rentals · ${biz.name}`);
  const state = usePolling(biz.api("/rentals"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);
  const [letting, setLetting] = useState(null); // { unitId } while the new-lease window is open

  useEffect(() => {
    const lease = params.get("lease");
    const unit = params.get("let");
    if (lease) setOpenId(Number(lease));
    if (unit) setLetting({ unitId: unit });
    if (lease || unit) setParams({}, { replace: true });
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };
  const open = state.data?.leases.find((x) => x.id === openId);
  return (
    <>
      <PageHeader title="Rentals">
        <button type="button" className="btn btn-primary" onClick={() => setLetting({ unitId: "" })}><Icon name="key" size={18} />New lease</button>
      </PageHeader>
      <Loaded state={state} blocks={[110, 420]}>
        {(data) => <RentalBook data={data} onOpen={setOpenId} onLet={(unitId) => setLetting({ unitId: String(unitId) })} />}
      </Loaded>
      {open ? <LeaseDialog lease={open} onClose={() => setOpenId(null)} onChanged={changed} onDeleted={() => { setOpenId(null); changed(); }} /> : null}
      {letting && state.data ? <NewLease vacant={state.data.vacant} unitId={letting.unitId} onClose={() => setLetting(null)} onDone={changed} /> : null}
    </>
  );
}

function RentalBook({ data, onOpen, onLet }) {
  const { leases, vacant, summary } = data;
  const [firstView] = useState(() => (VIEWS[0][2] && leases.some(VIEWS[0][2]) ? "attention" : "active"));
  const [view, setView] = useState(firstView);
  const rows = leases.filter(VIEWS.find((v) => v[0] === view)[2]);
  const pager = usePager(rows);
  return (
    <>
      <div className="tiles">
        <Tile label="Active leases" value={summary.active} hint={`${nairaShort(summary.rent_roll)} rent a year`} />
        <Tile label="Rent owed" value={nairaShort(summary.owing)} title={naira(summary.owing)} tone={summary.late ? "warn" : ""}
          hint={summary.late ? `${nairaShort(summary.late)} of it late` : "nothing late"} />
        <Tile label="To bill soon" value={summary.to_bill} hint="rent periods starting within 30 days" />
        <Tile label="Ending soon" value={summary.ending} hint={`leases ending within 60 days · ${plural(summary.vacant, "vacant unit")}`} />
      </div>
      <section className="card flush">
        <div className="toolbar">
          <Filters groups={[{ key: "show", label: "Show", value: view, onChange: setView, initial: firstView,
            options: VIEWS.map(([value, label, test]) => ({ value, label, count: leases.filter(test).length })) }]} />
        </div>
        {rows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead><tr><th>Property</th><th>Tenant</th><th className="right hide-sm">Rent</th><th className="hide-md">Lease</th><th className="right">Owing</th><th>Status</th></tr></thead>
              <tbody>
                {pager.rows.map((x) => (
                  <tr key={x.id} {...rowProps(() => onOpen(x.id))}>
                    <td><button type="button" className="cell-btn" onClick={() => onOpen(x.id)}><b>{x.label}</b><span>{x.estate} · {x.lease_no}</span></button></td>
                    <td>{x.tenant_name}{x.tenant_phone ? <span className="cell-sub">{x.tenant_phone}</span> : null}</td>
                    <td className="right num hide-sm">{naira(x.rent)}<span className="cell-sub">a {x.period}</span></td>
                    <td className="hide-md small">{date(x.start_on)} to {date(x.end_on)}
                      {x.status === "active" ? <span className={`cell-sub${x.ends_in <= 60 ? " warn-text" : ""}`}>{x.ends_in < 0 ? `ended ${plural(-x.ends_in, "day")} ago` : `${plural(x.ends_in, "day")} left`}</span> : null}</td>
                    <td className={`right num${x.late ? " bad-text" : x.owing ? "" : " muted"}`}>{x.owing ? naira(x.owing) : "Nil"}{x.late ? <span className="cell-sub bad-text">late</span> : null}</td>
                    <td>
                      <div className="row wrap" style={{ gap: 6 }}>
                        {x.needs_bill ? <span className="chip chip-warn">Bill rent</span> : null}
                        <StatusChip state={x.state} label={x.state === "active" ? "Active" : x.state === "expired" ? "Lease ran out" : undefined} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={pager} label="leases" /></>
        ) : <EmptyState icon="key" title="Nothing here">{view === "attention" ? "No rent to bill, nothing owed and no leases ending soon." : "No leases in this view."}</EmptyState>}
      </section>
      {vacant.length ? (
        <Panel title="Vacant" id="rent-vacant" collapsible aside={<span className="period">{plural(vacant.length, "unit")}</span>}>
          <ul className="mini-list">
            {vacant.map((v) => (
              <li key={v.id}>
                <span className="grow"><b className="normal">{v.title}</b><span className="muted small"> · {naira(v.price)} a {v.period}</span></span>
                <button type="button" className="btn btn-sm" onClick={() => onLet(v.id)}><Icon name="key" size={14} />Let</button>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}

function LeaseDialog({ lease: x, onClose, onChanged, onDeleted }) {
  const biz = useBiz();
  const [mode, setMode] = useState(null); // "extend" | "end" | "edit"
  const [billed, setBilled] = useState(null);
  // the period just billed: the button stays off until the lease reloads with the next one, so it can't bill twice
  const [billedFrom, setBilledFrom] = useState(null);
  const bill = useSave((r) => { setBilled(r); setBilledFrom(x.next_start); onChanged(); });
  const stale = billedFrom != null && billedFrom === x.next_start;
  const nextAmount = x.rent + x.service_charge + (x.billed_to ? 0 : x.deposit);
  const canBill = x.status === "active" && x.next_start <= x.end_on;
  return (
    <Dialog title={`${x.label}, ${x.estate}`} onClose={onClose} width={760} closeOnOutside={!mode}>
      <div className="between wrap" style={{ marginTop: -6 }}>
        <div className="stack-sm">
          <b className="title">{x.tenant_name}</b>
          <span className="muted small">{[x.tenant_phone, x.tenant_email, x.lease_no].filter(Boolean).join(" · ")}</span>
        </div>
        <StatusChip state={x.state} label={x.state === "active" ? "Active" : x.state === "expired" ? "Lease ran out" : undefined} />
      </div>
      <dl className="facts">
        <div><dt>Lease</dt><dd>{date(x.start_on)}<small>to {date(x.end_on)}</small></dd></div>
        <div><dt>Rent</dt><dd>{naira(x.rent)}<small>a {x.period}{x.service_charge ? ` + ${naira(x.service_charge)} service` : ""}</small></dd></div>
        <div><dt>Billed up to</dt><dd>{x.billed_to ? date(x.billed_to) : "Nothing yet"}</dd></div>
        <div><dt>Owing</dt><dd className={x.late ? "bad-text" : ""}>{naira(x.owing)}{x.late ? <small>{naira(x.late)} late</small> : null}</dd></div>
      </dl>
      {x.status === "ended" ? <div className="void-note"><Icon name="info" size={18} /><span>Ended {date(x.ended_on)}: {x.end_reason}</span></div> : null}

      {x.status === "active" ? (
        <div className="row wrap">
          {canBill ? (
            <button type="button" className="btn btn-primary btn-sm" disabled={bill.busy || stale}
              onClick={() => bill.save(biz.api(`/leases/${x.id}/bill`), {}, (r) => `Rent bill ${r.sale.invoice_no} issued.`)}>
              {bill.busy || stale ? <Spinner /> : <Icon name="file" size={16} />}Bill {date(x.next_start)} to {date(x.next_end)} · {naira(nextAmount)}
            </button>
          ) : <span className="muted small">Every period of this lease has been billed.</span>}
          <button type="button" className="btn btn-sm" onClick={() => { setMode("extend"); setBilled(null); }} disabled={mode === "extend"}><Icon name="refresh" size={16} />Renew</button>
          <button type="button" className="btn btn-sm btn-danger-outline" onClick={() => { setMode("end"); setBilled(null); }} disabled={mode === "end"}><Icon name="logout" size={16} />Tenant moving out</button>
          <Can page="rentals" action="edit">
            <button type="button" className="btn btn-sm" onClick={() => { setMode("edit"); setBilled(null); }} disabled={mode === "edit"}><Icon name="edit" size={16} />Edit lease</button>
          </Can>
          {!x.bills.length ? (
            <Can page="rentals" action="delete">
              <ActionButton post={biz.api(`/leases/${x.id}/delete`)} confirm="Delete for good?" success={`Lease ${x.lease_no} deleted. The property is vacant again.`}
                className="btn btn-sm btn-danger-outline" onDone={onDeleted}><Icon name="trash" size={16} />Delete lease</ActionButton>
            </Can>
          ) : null}
        </div>
      ) : null}
      <FormError>{bill.error}</FormError>
      {billed ? (
        <IssuedNotice title={`Rent bill ${billed.sale.invoice_no} issued`} docs={[{ id: billed.sale.document_id, icon: "file",
          label: `Invoice ${billed.sale.invoice_no}`, note: `${naira(billed.sale.total)} due ${date(billed.sale.due_on)}` }]}>
          <Link className="btn btn-sm" to={biz.to(`/sales?sale=${billed.sale.id}`)}>Record the payment</Link>
        </IssuedNotice>
      ) : null}
      {mode === "extend" ? <ExtendForm lease={x} onCancel={() => setMode(null)} onDone={() => { setMode(null); onChanged(); }} /> : null}
      {mode === "edit" ? <EditLeaseForm lease={x} onCancel={() => setMode(null)} onDone={() => { setMode(null); onChanged(); }} /> : null}
      {mode === "end" ? <EndForm lease={x} onCancel={() => setMode(null)} onDone={() => { setMode(null); onChanged(); }} /> : null}

      <Section label="Rent bills">
        {x.bills.length ? (
          <ul className="mini-list">
            {x.bills.map((b) => (
              <li key={b.sale_id}>
                <Link className="small nowrap" to={biz.to(`/sales?sale=${b.sale_id}`)}>{b.invoice_no}</Link>
                <span className="grow small">{date(b.period_start)} to {date(b.period_end)}</span>
                <b className="num small">{naira(b.total)}</b>
                <StatusChip state={b.paid >= b.total ? "paid" : b.due_on && b.due_on < today() ? "overdue" : b.paid ? "part_paid" : "unpaid"} />
              </li>
            ))}
          </ul>
        ) : <span className="muted small">No rent billed yet.</span>}
      </Section>
    </Dialog>
  );
}

/** Correct a lease's details. The dates can change only while no rent has been billed on it. */
function EditLeaseForm({ lease: l, onCancel, onDone }) {
  const biz = useBiz();
  const billed = l.bills.length > 0;
  const after = addDays(l.end_on, 1);
  const months = (Number(after.slice(0, 4)) - Number(l.start_on.slice(0, 4))) * 12 + Number(after.slice(5, 7)) - Number(l.start_on.slice(5, 7));
  const [f, setF] = useState({
    tenant_name: l.tenant_name || "", tenant_phone: l.tenant_phone || "", tenant_email: l.tenant_email || "",
    rent: String(l.rent), service_charge: l.service_charge ? String(l.service_charge) : "", deposit: l.deposit ? String(l.deposit) : "",
    start_on: l.start_on, months: String(months || 12), notes: l.notes || "",
  });
  const { busy, error, save } = useSave(onDone);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  function submit(e) {
    e.preventDefault();
    const body = { ...f, period: l.period };
    if (billed) { delete body.start_on; delete body.months; }
    save(biz.api(`/leases/${l.id}/edit`), body, `Lease ${l.lease_no} saved.`);
  }
  return (
    <form className="inset-form" onSubmit={submit}>
      <b>Edit lease {l.lease_no}</b>
      <div className="form-grid">
        <label className="field"><span className="field-label">Tenant</span><input className="input sm" value={f.tenant_name} onChange={set("tenant_name")} maxLength={120} required autoFocus /></label>
        <label className="field"><span className="field-label">Phone</span><input className="input sm" value={f.tenant_phone} onChange={set("tenant_phone")} maxLength={40} inputMode="tel" /></label>
        <label className="field"><span className="field-label">Email</span><input className="input sm" type="email" value={f.tenant_email} onChange={set("tenant_email")} maxLength={120} /></label>
      </div>
      <div className="form-grid">
        <div className="field"><label className="field-label" htmlFor="el-rent">Rent (a {l.period})</label>
          <MoneyInput id="el-rent" className="sm" value={f.rent} onChange={(rent) => setF({ ...f, rent })} required /></div>
        <div className="field"><label className="field-label" htmlFor="el-sc">Service charge</label>
          <MoneyInput id="el-sc" className="sm" value={f.service_charge} onChange={(service_charge) => setF({ ...f, service_charge })} placeholder="0" /></div>
        <div className="field"><label className="field-label" htmlFor="el-dep">Caution deposit</label>
          <MoneyInput id="el-dep" className="sm" value={f.deposit} onChange={(deposit) => setF({ ...f, deposit })} placeholder="0" /></div>
      </div>
      {billed ? <span className="muted small">Rent has been billed on this lease, so its dates stay as they are. Use Renew to extend it.</span> : (
        <div className="form-grid">
          <label className="field"><span className="field-label">Starts on</span><input className="input sm" type="date" value={f.start_on} onChange={set("start_on")} required /></label>
          <label className="field"><span className="field-label">Length (months)</span>
            <input className="input sm num" inputMode="numeric" value={f.months} onChange={(e) => setF({ ...f, months: digits(e.target.value).slice(0, 3) })} required />
            <span className="field-hint">Ends {date(addDays(addMonths(f.start_on, Number(f.months) || 0), -1))}</span></label>
        </div>
      )}
      <label className="field"><span className="field-label">Notes <span className="field-hint">(optional)</span></span>
        <textarea className="input textarea" rows={2} value={f.notes} onChange={set("notes")} maxLength={400} /></label>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save changes</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function ExtendForm({ lease, onCancel, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState({ months: lease.period === "year" ? "12" : "12", rent: String(lease.rent) });
  const { busy, error, save } = useSave(onDone);
  const newEnd = addDays(addMonths(addDays(lease.end_on, 1), Number(f.months) || 0), -1);
  return (
    <form className="inset-form" onSubmit={(e) => { e.preventDefault(); save(biz.api(`/leases/${lease.id}/extend`), f, "Lease renewed."); }}>
      <b>Renew the lease</b>
      <div className="form-grid">
        <label className="field"><span className="field-label">Extend by (months)</span>
          <input className="input sm num" inputMode="numeric" value={f.months} onChange={(e) => setF({ ...f, months: digits(e.target.value).slice(0, 3) })} autoFocus />
          <span className="field-hint">New end date: {date(newEnd)}</span></label>
        <div className="field"><label className="field-label" htmlFor="ext-rent">Rent from now on (a {lease.period})</label>
          <MoneyInput id="ext-rent" className="sm" value={f.rent} onChange={(rent) => setF({ ...f, rent })} /></div>
      </div>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !Number(f.months)}>{busy ? <Spinner /> : null}Renew</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function EndForm({ lease, onCancel, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState({ ended_on: today(), reason: "" });
  const { busy, error, save } = useSave(onDone);
  return (
    <form className="confirm-box" onSubmit={(e) => { e.preventDefault(); save(biz.api(`/leases/${lease.id}/end`), f, "Lease ended. The unit is vacant."); }}>
      <p><b>{lease.tenant_name} is moving out?</b> The lease ends and {lease.label} becomes vacant. {lease.owing ? `${naira(lease.owing)} is still owed and stays on record.` : ""}</p>
      <div className="form-grid">
        <label className="field"><span className="field-label">Moving out on</span>
          <input className="input sm" type="date" value={f.ended_on} onChange={(e) => setF({ ...f, ended_on: e.target.value })} /></label>
        <label className="field"><span className="field-label">Reason</span>
          <input className="input sm" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} maxLength={200} autoFocus placeholder="e.g. Lease not renewed" /></label>
      </div>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-danger btn-sm" type="submit" disabled={busy || !f.reason.trim()}>{busy ? <Spinner /> : null}End lease</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel}>Keep it</button>
      </div>
    </form>
  );
}

function NewLease({ vacant, unitId, onClose, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState(() => {
    const u = vacant.find((v) => String(v.id) === unitId) || vacant[0];
    return { unit_id: u ? String(u.id) : "", tenant_name: "", tenant_phone: "", tenant_email: "", start_on: today(), months: "12",
      rent: u ? String(u.price) : "", period: u?.period || "year", service_charge: u ? String(u.service_charge || "") : "", deposit: "",
      bill_now: true };
  });
  const [pay, setPay] = useState({ amount: "", method: "Bank transfer", reference: "" });
  const [result, setResult] = useState(null);
  const { busy, error, save } = useSave();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const first = (Number(f.rent) || 0) + (Number(f.service_charge) || 0) + (Number(f.deposit) || 0);

  function pickUnit(id) {
    const u = vacant.find((v) => String(v.id) === id);
    setF({ ...f, unit_id: id, rent: u ? String(u.price) : f.rent, period: u?.period || f.period, service_charge: u ? String(u.service_charge || "") : f.service_charge });
  }

  async function submit(e) {
    e.preventDefault();
    const body = { ...f };
    if (f.bill_now && Number(pay.amount)) body.payment = { ...pay, paid_on: f.start_on };
    const r = await save(biz.api("/leases"), body, (res) => `${res.lease_no} started.`);
    if (r) {
      setResult(r);
      onDone();
    }
  }

  if (!vacant.length && !result) {
    return <Dialog title="New lease" onClose={onClose}><EmptyState icon="key" title="No vacant units">Every flat, shop and office for rent is let. Add more on the Properties page.</EmptyState></Dialog>;
  }
  return (
    <Dialog title={result ? "Lease started" : "New lease"} onClose={onClose} width={760} closeOnOutside={!!result}>
      {result ? (
        <IssuedNotice title={`${result.lease_no} started`} docs={result.bill ? [
          { id: result.bill.sale.document_id, icon: "file", label: `Rent bill ${result.bill.sale.invoice_no}`, note: naira(result.bill.sale.total) },
          result.bill.receipt && { id: result.bill.receipt.document_id, icon: "receipt", label: `Receipt ${result.bill.receipt.receipt_no}`, note: `${naira(result.bill.receipt.amount)} received` },
        ] : []}>
          <button type="button" className="btn btn-dark" onClick={onClose}>Done</button>
        </IssuedNotice>
      ) : (
        <form className="form" onSubmit={submit}>
          <label className="field"><span className="field-label">Property</span>
            <select className="select sm" value={f.unit_id} onChange={(e) => pickUnit(e.target.value)}>
              {vacant.map((v) => <option key={v.id} value={v.id}>{v.title} · {naira(v.price)} a {v.period}</option>)}
            </select></label>
          <div className="form-grid">
            <label className="field"><span className="field-label">Tenant's name</span><input className="input sm" value={f.tenant_name} onChange={set("tenant_name")} maxLength={120} required autoFocus /></label>
            <label className="field"><span className="field-label">Phone</span><input className="input sm" value={f.tenant_phone} onChange={set("tenant_phone")} maxLength={40} inputMode="tel" /></label>
            <label className="field"><span className="field-label">Email</span><input className="input sm" type="email" value={f.tenant_email} onChange={set("tenant_email")} maxLength={120} /></label>
          </div>
          <div className="form-grid">
            <label className="field"><span className="field-label">Starts on</span><input className="input sm" type="date" value={f.start_on} onChange={set("start_on")} /></label>
            <label className="field"><span className="field-label">Length (months)</span>
              <input className="input sm num" inputMode="numeric" value={f.months} onChange={(e) => setF({ ...f, months: digits(e.target.value).slice(0, 3) })} />
              <span className="field-hint">Ends {date(addDays(addMonths(f.start_on, Number(f.months) || 0), -1))}</span></label>
            <div className="field"><span className="field-label">Rent is paid</span>
              <Choices value={f.period} onChange={(period) => setF({ ...f, period })} label="Rent period" options={[["year", "Yearly"], ["month", "Monthly"]]} /></div>
          </div>
          <div className="form-grid">
            <div className="field"><label className="field-label" htmlFor="l-rent">Rent a {f.period}</label><MoneyInput id="l-rent" className="sm" value={f.rent} onChange={(rent) => setF({ ...f, rent })} /></div>
            <div className="field"><label className="field-label" htmlFor="l-svc">Service charge a {f.period}</label><MoneyInput id="l-svc" className="sm" value={f.service_charge} onChange={(service_charge) => setF({ ...f, service_charge })} placeholder="0" /></div>
            <div className="field"><label className="field-label" htmlFor="l-dep">Caution deposit</label><MoneyInput id="l-dep" className="sm" value={f.deposit} onChange={(deposit) => setF({ ...f, deposit })} placeholder="0" /></div>
          </div>
          <label className="check"><input type="checkbox" checked={f.bill_now} onChange={(e) => setF({ ...f, bill_now: e.target.checked })} />Issue the first rent bill now ({naira(first)})</label>
          {f.bill_now ? (
            <div className="form-grid">
              <div className="field"><label className="field-label" htmlFor="l-pay">Paid today</label>
                <MoneyInput id="l-pay" className="sm" value={pay.amount} onChange={(amount) => setPay({ ...pay, amount })} placeholder="0" />
                <button type="button" className="choice sm" style={{ alignSelf: "flex-start" }} onClick={() => setPay({ ...pay, amount: String(first) })}>All of it</button></div>
              {Number(pay.amount) ? <div className="field"><span className="field-label">Paid by</span>
                <Choices value={pay.method} onChange={(method) => setPay({ ...pay, method })} label="Paid by" options={[["Bank transfer", "Bank transfer"], ["Cash", "Cash"], ["POS", "POS"], ["Cheque", "Cheque"]]} /></div> : null}
            </div>
          ) : null}
          <FormError>{error}</FormError>
          <div className="row wrap">
            <button className="btn btn-primary" type="submit" disabled={busy || !f.unit_id || !f.tenant_name.trim() || Number(pay.amount) > first}>
              {busy ? <Spinner /> : <Icon name="key" size={18} />}Start lease{f.bill_now ? " · issue first rent bill" : ""}
            </button>
            <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
