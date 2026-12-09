// Felsmart: auto repairs. A job card for every car brought into the workshop: customer, car, what's wrong, diagnosis,
// work done, technician, status (booked in → being worked on → waiting for parts → ready → collected), and the parts
// and labour. "Create invoice" bills the job as a normal Felsmart sale, with an invoice and receipts.
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { date, dateTime, digits, naira, nairaShort, plural, today } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can, useCan } from "../../app/business.jsx";
import { Filters,
  ActionButton, Choices, IssuedNotice, Loaded, MoneyInput, PageHeader, SearchInput, Segmented, StatusChip, Tile, rowProps, useSave,
  Pager, usePager, Section,
} from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import CustomerPicker, { BLANK_CUSTOMER, customerBody } from "../../app/components/CustomerPicker.jsx";
import { searcher } from "../../app/components/lines.js";
import { useStaff } from "../../app/session.jsx";

const VIEWS = [
  ["workshop", "In the workshop", (j) => !["collected", "cancelled"].includes(j.status)],
  ["ready", "Ready for collection", (j) => j.status === "ready"],
  ["collected", "Collected", (j) => j.status === "collected"],
  ["cancelled", "Cancelled", (j) => j.status === "cancelled"],
  ["all", "All jobs", () => true],
];
// the next steps offered on a job, in order
const FLOW = ["booked", "in_progress", "waiting_parts", "ready", "collected"];
// the step to highlight from each status: the one that usually comes next
const NEXT_STEP = { booked: "in_progress", in_progress: "ready", waiting_parts: "in_progress", ready: "collected" };
const STEP_ICON = { booked: "calendar", in_progress: "wrench", waiting_parts: "clock", ready: "checkCircle", collected: "key", cancelled: "ban" };

export default function Repairs() {
  const biz = useBiz();
  usePageTitle(`Auto repairs · ${biz.name}`);
  const state = usePolling(biz.api("/repairs"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null);       // {} to book a car in, or the job being edited
  const [billing, setBilling] = useState(null); // the job being invoiced

  useEffect(() => {
    const job = params.get("job");
    if (job) {
      setOpenId(Number(job));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };
  const open = state.data?.jobs.find((j) => j.id === openId);

  return (
    <>
      <PageHeader title="Auto repairs">
        <Can page="repairs" action="add"><button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="wrench" size={18} />Book in a car</button></Can>
      </PageHeader>
      <Loaded state={state} blocks={[110, 460]}>
        {(data) => <JobBoard data={data} onOpen={setOpenId} onNew={() => setForm({})} />}
      </Loaded>
      {open && !form && !billing ? (
        <JobDialog job={open} onClose={() => setOpenId(null)} onChanged={changed}
          onEdit={() => setForm(open)} onBill={() => setBilling(open)} onDeleted={() => { setOpenId(null); changed(); }} />
      ) : null}
      {form && state.data ? (
        <JobForm job={form.id ? form : null} options={state.data.options} onClose={() => setForm(null)}
          onDone={(id) => { setForm(null); changed(); setOpenId(id); }} />
      ) : null}
      {billing ? <InvoiceJob job={billing} onClose={() => setBilling(null)} onDone={changed} /> : null}
    </>
  );
}

// ---------------------------------------------------------------- the board

function JobBoard({ data, onOpen, onNew }) {
  const { jobs, summary } = data;
  const [firstView] = useState(() => (jobs.some(VIEWS[0][2]) ? "workshop" : "all"));
  const [view, setView] = useState(firstView);
  const [tech, setTech] = useState("");
  const [query, setQuery] = useState("");
  const matches = useMemo(() => searcher(query), [query]);
  const rows = jobs.filter((j) => VIEWS.find((v) => v[0] === view)[2](j) && (!tech || j.technician === tech)
    && matches(j.job_no, j.customer_name, j.customer_phone, j.car, j.plate, j.vin, j.color, j.complaint, j.diagnosis, j.work_done,
      j.technician, j.lines.map((l) => l.description), j.invoice?.invoice_no, j.invoices.map((i) => i.invoice_no),
      String(j.estimate), naira(j.estimate), date(j.received_on), j.status.replace("_", " ")));
  const pager = usePager(rows);
  return (
    <>
      <div className="tiles">
        <Tile label="Cars in the workshop" value={summary.in_workshop}
          hint={summary.waiting_parts ? `${summary.waiting_parts} waiting for parts` : "none waiting for parts"} />
        <Tile label="Ready for collection" value={summary.ready} tone={summary.ready ? "good" : ""}
          hint={summary.to_invoice ? `${plural(summary.to_invoice, "job")} not invoiced yet` : "call the customers"} />
        <Tile label="Late" value={summary.late} tone={summary.late ? "warn" : ""} hint={summary.late ? "past the promised date" : "all on time"} />
        <Tile label="Repairs this month" value={nairaShort(summary.month_total)} title={naira(summary.month_total)}
          hint={`${plural(summary.month_count, "invoice")} · ${nairaShort(summary.owed)} owed`} />
      </div>
      <section className="card flush">
        <div className="toolbar">
          <Filters groups={[
            { key: "show", label: "Show", value: view, onChange: setView, initial: firstView,
              options: VIEWS.map(([value, label, test]) => ({ value, label, count: jobs.filter(test).length })) },
            data.options.technicians.length ? { key: "tech", label: "Technician", type: "select", value: tech, onChange: setTech, initial: "",
              options: [{ value: "", label: "Every technician" }, ...data.options.technicians.map((t) => ({ value: t, label: t }))] } : null,
          ]} />
          <div className="toolbar-filters">
            <SearchInput value={query} onChange={setQuery} placeholder="Plate, customer, car, job no, problem…" />
          </div>
        </div>
        {query.trim() ? (
          <div className="search-note">
            <span>{plural(rows.length, "job")} matching “<b>{query.trim()}</b>”</span>
            <button type="button" className="link-btn small" onClick={() => setQuery("")}>Clear search</button>
          </div>
        ) : null}
        {rows.length ? (
          <><div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Job</th><th>Car</th><th>Customer</th><th className="hide-md">Problem</th><th className="hide-lg">Technician</th>
                  <th className="right hide-sm">Amount</th><th>Status</th></tr>
              </thead>
              <tbody>
                {pager.rows.map((j) => (
                  <tr key={j.id} {...rowProps(() => onOpen(j.id))} className={`clickable${j.status === "cancelled" ? " row-void" : ""}`}>
                    <td><button type="button" className="cell-btn" onClick={() => onOpen(j.id)}>
                      <b className="nowrap">{j.job_no}{j.priority === "urgent" ? <span className="tag-rent">Urgent</span> : null}</b>
                      <span className="nowrap">in {date(j.received_on)}</span></button></td>
                    <td><b className="normal">{j.car}</b>{j.plate ? <span className="cell-sub mono">{j.plate}</span> : null}</td>
                    <td>{j.customer_name}{j.customer_phone ? <span className="cell-sub">{j.customer_phone}</span> : null}</td>
                    <td className="hide-md small ink-2 clip">{j.complaint}</td>
                    <td className="hide-lg small">{j.technician || <span className="muted">—</span>}</td>
                    <td className="right num hide-sm">
                      {j.invoice ? naira(j.invoice.total) : j.estimate ? naira(j.estimate) : <span className="muted">—</span>}
                      <span className="cell-sub">{j.invoice ? (j.invoice.balance > 0 ? `${naira(j.invoice.balance)} owed` : "paid") : j.estimate ? "not invoiced" : ""}</span>
                    </td>
                    <td>
                      <StatusChip state={j.status} />
                      {j.late ? <span className="cell-sub bad-text">due {date(j.promised_on)}</span>
                        : j.promised_on && !["collected", "cancelled"].includes(j.status) ? <span className="cell-sub">promised {date(j.promised_on)}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <Pager pager={pager} label="jobs" /></>
        ) : (
          <EmptyState icon="wrench" title={jobs.length ? "No jobs here" : "No cars booked in yet"}>
            {jobs.length ? "Try another view or search." : <>When a car comes in for repair, book it in: the customer, the car, and what's wrong.
              <Can page="repairs" action="add"><div style={{ marginTop: 12 }}><button type="button" className="btn btn-primary btn-sm" onClick={onNew}><Icon name="wrench" size={16} />Book in a car</button></div></Can></>}
          </EmptyState>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- one job

function JobDialog({ job: j, onClose, onChanged, onEdit, onBill, onDeleted }) {
  const biz = useBiz();
  const can = useCan();
  const [mode, setMode] = useState(null); // "note" | "cancel"
  const [note, setNote] = useState("");
  const status = useSave(() => { setMode(null); setNote(""); onChanged(); });
  const live = !["collected", "cancelled"].includes(j.status);
  const next = FLOW.filter((s) => s !== j.status && FLOW.indexOf(s) > 0);
  const setTo = (s, extra = {}) => status.save(biz.api(`/repairs/${j.id}/status`), { status: s, ...extra }, `${j.job_no}: ${STATUS_WORD[s]}.`);
  const parts = j.lines.filter((l) => l.kind === "part");
  const labour = j.lines.filter((l) => l.kind !== "part");
  return (
    <Dialog title={`${j.job_no} · ${j.car}`} onClose={onClose} width={860} closeOnOutside={!mode}>
      <div className="between wrap" style={{ marginTop: -6 }}>
        <div className="stack-sm">
          <b className="title">{j.customer_name}</b>
          <span className="muted small">{[j.customer_phone, j.customer_email].filter(Boolean).join(" · ") || "No phone on record"}</span>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          {j.priority === "urgent" ? <span className="chip chip-bad">Urgent</span> : null}
          <StatusChip state={j.status} />
        </div>
      </div>

      <dl className="facts">
        <div><dt>Car</dt><dd>{j.car}<small>{[j.color, j.plate].filter(Boolean).join(" · ") || "—"}</small></dd></div>
        <div><dt>Chassis / VIN</dt><dd className="mono">{j.vin || "—"}<small>{j.mileage != null ? `${j.mileage.toLocaleString("en-GB")} km` : "mileage not taken"}{j.fuel_level ? ` · fuel ${j.fuel_level}` : ""}</small></dd></div>
        <div><dt>Received</dt><dd>{date(j.received_on)}<small>{j.promised_on ? `promised ${date(j.promised_on)}` : "no promised date"}</small></dd></div>
        <div><dt>Technician</dt><dd>{j.technician || "Not assigned"}<small>{j.collected_on ? `collected ${date(j.collected_on)}` : j.completed_on ? `finished ${date(j.completed_on)}` : "booked by " + j.created_by}</small></dd></div>
      </dl>
      {j.late ? <div className="void-note"><Icon name="alert" size={18} /><span>Late: it was promised for {date(j.promised_on)}.</span></div> : null}

      {/* move the job along */}
      {live && can("repairs", "edit") ? (
        <div className="job-steps">
          {next.map((s) => (
            <button key={s} type="button" className={`btn btn-sm${s === NEXT_STEP[j.status] ? " btn-primary" : ""}`} disabled={status.busy}
              onClick={() => setTo(s)}><Icon name={STEP_ICON[s]} size={16} />{STEP_BUTTON[s]}</button>
          ))}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMode("note")} disabled={mode === "note"}><Icon name="edit" size={16} />Add a note</button>
        </div>
      ) : null}
      {j.status === "cancelled" && can("repairs", "edit") ? (
        <div className="row wrap"><button type="button" className="btn btn-sm" onClick={() => setTo("booked")} disabled={status.busy}><Icon name="refresh" size={16} />Reopen the job</button></div>
      ) : null}
      <FormError>{status.error}</FormError>
      {mode === "note" ? (
        <form className="inset-form" onSubmit={(e) => { e.preventDefault(); status.save(biz.api(`/repairs/${j.id}/note`), { note }, "Note added."); }}>
          <label className="field"><span className="field-label">Note for the job's history</span>
            <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoFocus
              placeholder="e.g. Customer approved the extra cost on the phone" /></label>
          <div className="row wrap">
            <button className="btn btn-primary btn-sm" type="submit" disabled={status.busy || !note.trim()}>{status.busy ? <Spinner /> : null}Add note</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      {mode === "cancel" ? (
        <form className="confirm-box" onSubmit={(e) => { e.preventDefault(); setTo("cancelled", { note }); }}>
          <p><b>Cancel {j.job_no}?</b> Use this when the customer took the car away without the work being done. It stays on record.</p>
          <label className="field"><span className="field-label">Reason</span>
            <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoFocus placeholder="e.g. Customer declined the quote" /></label>
          <div className="row wrap">
            <button className="btn btn-danger btn-sm" type="submit" disabled={status.busy || !note.trim()}>{status.busy ? <Spinner /> : <Icon name="ban" size={16} />}Cancel the job</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMode(null)}>Keep it</button>
          </div>
        </form>
      ) : null}

      <Section label="What's wrong">
        <div className="job-text">
          <div><span className="field-label">Customer says</span><p>{j.complaint}</p></div>
          <div><span className="field-label">Diagnosis</span><p className={j.diagnosis ? "" : "muted"}>{j.diagnosis || "Not written yet. Use Edit job."}</p></div>
          <div><span className="field-label">Work done</span><p className={j.work_done ? "" : "muted"}>{j.work_done || "Not written yet."}</p></div>
          {j.notes ? <div><span className="field-label">Notes</span><p>{j.notes}</p></div> : null}
        </div>
      </Section>

      <Section label="Parts and labour">
        {j.lines.length ? (
          <>
            <ul className="doc-lines stretch">
              {[...parts, ...labour].map((l) => (
                <li key={l.id}>
                  <span className="line-icon" aria-hidden="true"><Icon name={l.kind === "part" ? "box" : l.kind === "labour" ? "wrench" : "plus"} size={16} /></span>
                  <span className="grow stack-sm"><span>{l.description}</span>
                    <span className="muted xsmall">{KIND_WORD[l.kind]} · {l.qty} {l.kind === "labour" ? (Number(l.qty) === 1 ? "job/hour" : "hours") : "×"} {naira(l.unit_price)}</span></span>
                  <b className="num">{naira(l.amount)}</b>
                </li>
              ))}
            </ul>
            <dl className="totals readonly">
              <div><dt>Parts</dt><dd className="num">{naira(j.parts)}</dd></div>
              <div><dt>Labour and other</dt><dd className="num">{naira(j.estimate - j.parts)}</dd></div>
              <div className="total"><dt>{j.invoice ? "Before VAT and discount" : "Estimate"}</dt><dd className="num">{naira(j.estimate)}</dd></div>
            </dl>
          </>
        ) : <span className="muted small">No parts or labour yet. Use Edit job to add them, then create the invoice.</span>}
      </Section>

      <Section label="Invoice and payment">
        {j.invoice ? (
          <div className="row wrap stretch" style={{ alignItems: "center" }}>
            <span className="grow small"><b>{j.invoice.invoice_no}</b> · {naira(j.invoice.total)} · {j.invoice.balance > 0 ? `${naira(j.invoice.balance)} still owed` : "paid in full"}</span>
            <StatusChip state={j.invoice.state} />
            {j.invoice.document_id ? <Link className="btn btn-sm" to={biz.to(`/documents/${j.invoice.document_id}`)}><Icon name="file" size={16} />View / print invoice</Link> : null}
            <Link className="btn btn-sm btn-primary" to={biz.to(`/sales?sale=${j.invoice.id}`)}><Icon name="banknote" size={16} />{j.invoice.balance > 0 ? "Record payment" : "Receipts"}</Link>
          </div>
        ) : j.status === "cancelled" ? <span className="muted small">Cancelled jobs aren't invoiced.</span> : (
          <div className="row wrap stretch" style={{ alignItems: "center" }}>
            <span className="grow small muted">{j.lines.length ? `Not invoiced yet. The parts and labour come to ${naira(j.estimate)}.` : "Add the parts and labour first."}</span>
            <Can page="repairs" action="add"><button type="button" className="btn btn-sm btn-primary" onClick={onBill} disabled={!j.estimate}><Icon name="receipt" size={16} />Create invoice</button></Can>
          </div>
        )}
        {j.invoices.some((i) => i.status === "void") ? (
          <p className="muted xsmall" style={{ marginTop: 8 }}>Voided invoices: {j.invoices.filter((i) => i.status === "void").map((i) => i.invoice_no).join(", ")}</p>
        ) : null}
      </Section>

      <Section label="History">
        <ul className="mini-list">
          {j.history.map((e) => (
            <li key={e.id}>
              <span className="muted small nowrap">{dateTime(e.created_at)}</span>
              <span className="grow small">{e.status ? <b className="normal">{STATUS_WORD[e.status]}</b> : null}{e.status && e.note ? " · " : ""}{e.note}</span>
              <span className="muted xsmall">{e.created_by}</span>
            </li>
          ))}
        </ul>
      </Section>

      <div className="dialog-section"><div className="row wrap">
        <Can page="repairs" action="edit"><button type="button" className="btn btn-sm" onClick={onEdit}><Icon name="edit" size={16} />Edit job</button></Can>
        <Link className="btn btn-sm" to={biz.to(`/repairs/${j.id}/card`)}><Icon name="printer" size={16} />Print job card</Link>
        {live && !j.invoice ? (
          <Can page="repairs" action="edit"><button type="button" className="btn btn-sm btn-danger-outline" onClick={() => setMode("cancel")} disabled={mode === "cancel"}><Icon name="ban" size={16} />Cancel job</button></Can>
        ) : null}
        {!j.invoices.length ? (
          <Can page="repairs" action="delete">
            <ActionButton post={biz.api(`/repairs/${j.id}/delete`)} confirm="Delete for good?" success={`${j.job_no} deleted.`}
              className="btn btn-sm btn-danger-outline" onDone={onDeleted}><Icon name="trash" size={16} />Delete</ActionButton>
          </Can>
        ) : null}
      </div></div>
    </Dialog>
  );
}

export const STATUS_WORD = { booked: "Booked in", in_progress: "Being worked on", waiting_parts: "Waiting for parts", ready: "Ready for collection",
  collected: "Collected", cancelled: "Cancelled" };
const STEP_BUTTON = { in_progress: "Start work", waiting_parts: "Waiting for parts", ready: "Ready for collection", collected: "Customer collected it" };
const KIND_WORD = { part: "Part", labour: "Labour", other: "Other" };

// ---------------------------------------------------------------- book in / edit

let lineKey = 0;
const newLine = (kind = "part", x = {}) => ({ key: ++lineKey, kind, description: "", qty: "1", unit_price: "", ...x });

function JobForm({ job, options: opts, onClose, onDone }) {
  const biz = useBiz();
  const formOptions = usePolling(biz.api("/form-options"), 600000);
  return (
    <Dialog title={job ? `Edit ${job.job_no}` : "Book in a car"} onClose={onClose} width={940} closeOnOutside={false}>
      <Loaded state={formOptions} blocks={[140, 200, 200]}>
        {(fo) => <JobFields job={job} opts={opts} fo={fo} onClose={onClose} onDone={onDone} />}
      </Loaded>
    </Dialog>
  );
}

function JobFields({ job, opts, fo, onClose, onDone }) {
  const biz = useBiz();
  const [pick, setPick] = useState(() => {
    if (job?.customer_id && fo.customers.some((c) => c.id === job.customer_id)) return { mode: "linked", id: job.customer_id };
    if (job) return { mode: "new", record: { ...BLANK_CUSTOMER, name: job.customer_name, phone: job.customer_phone || "", email: job.customer_email || "" } };
    return { mode: "search" };
  });
  const s = (v) => (v == null ? "" : String(v));
  const [f, setF] = useState(() => ({
    make: s(job?.make), model: s(job?.model), year: s(job?.year), color: s(job?.color), plate: s(job?.plate), vin: s(job?.vin),
    mileage: s(job?.mileage), fuel_level: s(job?.fuel_level), complaint: s(job?.complaint), diagnosis: s(job?.diagnosis),
    work_done: s(job?.work_done), technician: s(job?.technician), priority: job?.priority || "normal",
    received_on: job?.received_on || today(), promised_on: s(job?.promised_on), notes: s(job?.notes),
  }));
  const [lines, setLines] = useState(() => (job?.lines.length
    ? job.lines.map((l) => newLine(l.kind, { description: l.description, qty: String(l.qty), unit_price: String(l.unit_price) }))
    : [newLine("part")]));
  const { busy, error, save } = useSave();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setLine = (key, patch) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const amount = (l) => Math.round((Number(l.qty) || 0) * (Number(l.unit_price) || 0));
  const total = lines.reduce((t, l) => t + amount(l), 0);
  const customer = customerBody(pick);
  const locked = !!job?.invoice;

  async function submit(e) {
    e.preventDefault();
    const body = { ...f, customer, lines: lines.filter((l) => l.description.trim() || l.unit_price)
      .map((l) => ({ kind: l.kind, description: l.description, qty: l.qty, unit_price: l.unit_price })) };
    const r = await save(biz.api(job ? `/repairs/${job.id}` : "/repairs"), body, job ? `${job.job_no} saved.` : (res) => `${res.job_no} booked in.`);
    if (r) onDone(r.id);
  }

  return (
    <form className="form doc-form" onSubmit={submit}>
      <section className="form-section first">
        <CustomerPicker pick={pick} onPick={setPick} options={fo} walkin={biz.walkin} saleWord={job ? "save the job" : "book the car in"} />
      </section>

      <section className="form-section">
        <h3>The car</h3>
        <div className="form-grid">
          <label className="field"><span className="field-label">Make</span>
            <input className="input sm" list="rep-makes" value={f.make} onChange={set("make")} maxLength={40} required placeholder="e.g. Toyota" />
            <datalist id="rep-makes">{opts.makes.map((m) => <option key={m} value={m} />)}</datalist></label>
          <label className="field"><span className="field-label">Model</span>
            <input className="input sm" value={f.model} onChange={set("model")} maxLength={60} required placeholder="e.g. Camry" /></label>
          <label className="field"><span className="field-label">Year</span>
            <input className="input sm num" inputMode="numeric" value={f.year} onChange={(e) => setF({ ...f, year: digits(e.target.value).slice(0, 4) })} /></label>
          <label className="field"><span className="field-label">Colour</span>
            <input className="input sm" value={f.color} onChange={set("color")} maxLength={40} /></label>
        </div>
        <div className="form-grid">
          <label className="field"><span className="field-label">Plate number</span>
            <input className="input sm mono" value={f.plate} onChange={(e) => setF({ ...f, plate: e.target.value.toUpperCase() })} maxLength={20} placeholder="e.g. ABC 123 XY" /></label>
          <label className="field"><span className="field-label">Chassis / VIN <span className="field-hint">(optional)</span></span>
            <input className="input sm mono" value={f.vin} onChange={(e) => setF({ ...f, vin: e.target.value.toUpperCase() })} maxLength={17} /></label>
          <label className="field"><span className="field-label">Mileage (km)</span>
            <input className="input sm num" inputMode="numeric" value={f.mileage} onChange={(e) => setF({ ...f, mileage: digits(e.target.value).slice(0, 7) })} /></label>
          <label className="field"><span className="field-label">Fuel / charge level</span>
            <select className="select sm" value={f.fuel_level} onChange={set("fuel_level")}>
              <option value="">Not noted</option>
              {opts.fuel.map((x) => <option key={x} value={x}>{x}</option>)}
            </select></label>
        </div>
      </section>

      <section className="form-section">
        <h3>The job</h3>
        <label className="field"><span className="field-label">What the customer says is wrong</span>
          <textarea className="input textarea" rows={2} value={f.complaint} onChange={set("complaint")} maxLength={1000} required
            placeholder="e.g. Brakes make a squealing noise; AC not cooling" /></label>
        <div className="form-grid">
          <label className="field"><span className="field-label">Diagnosis <span className="field-hint">(what the technician found)</span></span>
            <textarea className="input textarea" rows={2} value={f.diagnosis} onChange={set("diagnosis")} maxLength={1500} /></label>
          <label className="field"><span className="field-label">Work done</span>
            <textarea className="input textarea" rows={2} value={f.work_done} onChange={set("work_done")} maxLength={1500} /></label>
        </div>
        <div className="form-grid">
          <label className="field"><span className="field-label">Technician</span>
            <input className="input sm" list="rep-techs" value={f.technician} onChange={set("technician")} maxLength={80} />
            <datalist id="rep-techs">{opts.technicians.map((t) => <option key={t} value={t} />)}</datalist></label>
          <label className="field"><span className="field-label">Date in</span>
            <input className="input sm" type="date" value={f.received_on} max={today()} onChange={set("received_on")} required /></label>
          <label className="field"><span className="field-label">Promised for <span className="field-hint">(optional)</span></span>
            <input className="input sm" type="date" value={f.promised_on} min={f.received_on} onChange={set("promised_on")} /></label>
          <div className="field"><span className="field-label">Priority</span>
            <Choices value={f.priority} onChange={(priority) => setF({ ...f, priority })} label="Priority" options={[["normal", "Normal"], ["urgent", "Urgent"]]} /></div>
        </div>
      </section>

      <section className="form-section">
        <h3>Parts and labour</h3>
        {locked ? <p className="small muted">This job is on invoice {job.invoice.invoice_no}, so its parts and labour can't change. Void that sale first to change them.</p> : null}
        <ul className="lines">
          {lines.map((l, i) => (
            <li key={l.key} className="line repair-line">
              <select className="select sm line-kind" value={l.kind} onChange={(e) => setLine(l.key, { kind: e.target.value })} disabled={locked} aria-label={`Line ${i + 1}: kind`}>
                {Object.entries(opts.line_kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <div className="line-main">
                <input className="input sm" list="rep-jobs" value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} disabled={locked}
                  maxLength={160} placeholder={l.kind === "labour" ? "e.g. Fit brake pads" : "e.g. Brake pads (front)"} aria-label={`Line ${i + 1}: description`} />
              </div>
              <label className="line-qty"><span className="sr-only">{l.kind === "labour" ? "Hours" : "Quantity"}</span>
                <input className="input sm num" inputMode="decimal" value={l.qty} disabled={locked}
                  onChange={(e) => setLine(l.key, { qty: e.target.value.replace(/[^\d.]/g, "").slice(0, 6) })} />
                <span className="line-qty-unit">{l.kind === "labour" ? "hrs" : "×"}</span></label>
              <div className="line-price">
                <MoneyInput value={l.unit_price} onChange={(unit_price) => setLine(l.key, { unit_price })} disabled={locked}
                  placeholder={l.kind === "labour" ? "Rate" : "Price each"} aria-label={`Line ${i + 1}: price`} />
                {Number(l.qty) !== 1 && amount(l) ? <span className="line-total num">= {naira(amount(l))}</span> : null}
              </div>
              <button type="button" className="btn btn-ghost btn-icon btn-sm line-remove" aria-label={`Remove line ${i + 1}`} disabled={locked}
                onClick={() => setLines((all) => (all.length > 1 ? all.filter((x) => x.key !== l.key) : [newLine("part")]))}><Icon name="x" size={16} /></button>
            </li>
          ))}
        </ul>
        <datalist id="rep-jobs">{opts.suggestions.map((x) => <option key={x} value={x} />)}</datalist>
        <div className="between wrap">
          <div className="row wrap">
            <button type="button" className="btn btn-sm" onClick={() => setLines([...lines, newLine("part")])} disabled={locked}><Icon name="box" size={16} />Add part</button>
            <button type="button" className="btn btn-sm" onClick={() => setLines([...lines, newLine("labour", { qty: "1" })])} disabled={locked}><Icon name="wrench" size={16} />Add labour</button>
          </div>
          <span className="small ink-2">Estimate <b className="num accent">{naira(total)}</b></span>
        </div>
      </section>

      <label className="field"><span className="field-label">Notes <span className="field-hint">(optional: items left in the car, scratches noted at check-in…)</span></span>
        <textarea className="input textarea" rows={2} value={f.notes} onChange={set("notes")} maxLength={600} /></label>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary" type="submit" disabled={busy || !customer}>{busy ? <Spinner /> : <Icon name="wrench" size={18} />}{job ? "Save job" : "Book the car in"}</button>
        <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        {!customer ? <span className="muted small">Choose or add the customer first.</span> : null}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- invoicing a job

function InvoiceJob({ job: j, onClose, onDone }) {
  const biz = useBiz();
  const options = usePolling(biz.api("/form-options"), 600000);
  const [f, setF] = useState({ discount: "", vat: false, due_on: "", sold_on: today(), notes: "" });
  const [pay, setPay] = useState({ amount: "", method: "", reference: "" });
  const [result, setResult] = useState(null);
  const { busy, error, save } = useSave();
  const vatRate = options.data?.vat_rate || 0;
  const off = Math.min(Number(f.discount) || 0, j.estimate);
  const vat = f.vat ? Math.round(((j.estimate - off) * vatRate) / 100) : 0;
  const total = j.estimate - off + vat;
  const method = pay.method || options.data?.methods[0];

  async function submit(e) {
    e.preventDefault();
    const body = { ...f, payment: Number(pay.amount) ? { ...pay, method } : null };
    const r = await save(biz.api(`/repairs/${j.id}/invoice`), body, (res) => `Invoice ${res.sale.invoice_no} issued.`);
    if (r) {
      setResult(r);
      onDone();
    }
  }

  return (
    <Dialog title={result ? "Repair invoiced" : `Invoice ${j.job_no}`} onClose={onClose} width={720} closeOnOutside={!!result}>
      {result ? (
        <IssuedNotice title={`${result.sale.invoice_no} issued to ${result.sale.customer_name}`} docs={[
          { id: result.sale.document_id, icon: "file", label: `Invoice ${result.sale.invoice_no}`, note: `${naira(result.sale.total)} · ${j.car}` },
          result.receipt && { id: result.receipt.document_id, icon: "receipt", label: `Receipt ${result.receipt.receipt_no}`,
            note: `${naira(result.receipt.amount)} received · ${result.sale.balance ? `balance ${naira(result.sale.balance)}` : "paid in full"}` },
        ]}>
          <button type="button" className="btn btn-dark" onClick={onClose}>Done</button>
        </IssuedNotice>
      ) : (
        <Loaded state={options} blocks={[120, 160]}>
          {(o) => (
            <form className="form" onSubmit={submit}>
              <p className="small ink-2">{j.customer_name} · {j.car}{j.plate ? ` · ${j.plate}` : ""}. The invoice lists each part and labour line with its price,
                and notes the car and the work done.</p>
              <ul className="doc-lines">
                {j.lines.map((l) => (
                  <li key={l.id}><span className="grow small">{l.description} <span className="muted">· {KIND_WORD[l.kind]}{Number(l.qty) !== 1 ? ` · ${l.qty} × ${naira(l.unit_price)}` : ""}</span></span><b className="num small">{naira(l.amount)}</b></li>
                ))}
              </ul>
              <div className="form-grid">
                <div className="field"><label className="field-label" htmlFor="ri-disc">Discount</label>
                  <MoneyInput id="ri-disc" className="sm" value={f.discount} onChange={(discount) => setF({ ...f, discount })} placeholder="0" /></div>
                <label className="field"><span className="field-label">Invoice date</span>
                  <input className="input sm" type="date" value={f.sold_on} max={today()} onChange={(e) => setF({ ...f, sold_on: e.target.value })} /></label>
                <label className="field"><span className="field-label">Payment due by <span className="field-hint">(optional)</span></span>
                  <input className="input sm" type="date" value={f.due_on} min={f.sold_on} onChange={(e) => setF({ ...f, due_on: e.target.value })} /></label>
              </div>
              <label className="check"><input type="checkbox" checked={f.vat} onChange={(e) => setF({ ...f, vat: e.target.checked })} /> Add VAT ({o.vat_rate}%)</label>
              <dl className="totals readonly">
                <div><dt>Parts and labour</dt><dd className="num">{naira(j.estimate)}</dd></div>
                {off ? <div><dt>Discount</dt><dd className="num">-{naira(off)}</dd></div> : null}
                {vat ? <div><dt>VAT ({o.vat_rate}%)</dt><dd className="num">{naira(vat)}</dd></div> : null}
                <div className="total"><dt>Total</dt><dd className="num">{naira(total)}</dd></div>
              </dl>
              <div className="form-grid">
                <div className="field"><label className="field-label" htmlFor="ri-paid">Paid now <span className="field-hint">(a receipt is issued)</span></label>
                  <MoneyInput id="ri-paid" className="sm" value={pay.amount} onChange={(amount) => setPay({ ...pay, amount })} placeholder="0" />
                  <button type="button" className="choice sm" style={{ alignSelf: "flex-start" }} onClick={() => setPay({ ...pay, amount: String(total) })}>Paid in full</button></div>
                <label className="field"><span className="field-label">Reference</span>
                  <input className="input sm" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} maxLength={80} /></label>
              </div>
              {Number(pay.amount) ? <Choices value={method} onChange={(m) => setPay({ ...pay, method: m })} label="Paid by" options={o.methods.map((m) => [m, m])} /> : null}
              <label className="field"><span className="field-label">Extra note on the invoice <span className="field-hint">(optional; the car and work done are added)</span></span>
                <input className="input sm" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={400} /></label>
              <FormError>{error}</FormError>
              <div className="row wrap">
                <button className="btn btn-primary" type="submit" disabled={busy || Number(pay.amount) > total}>{busy ? <Spinner /> : <Icon name="receipt" size={18} />}Issue invoice · {naira(total)}</button>
                <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
              </div>
            </form>
          )}
        </Loaded>
      )}
    </Dialog>
  );
}
