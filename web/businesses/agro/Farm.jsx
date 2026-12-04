// FEL Agro: fields, poultry houses and ponds, and the batches growing in them (with their costs and harvests).
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { addDays, date, dateTime, naira, nairaShort, plural, today } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import { ActionButton, Choices, Loaded, PageHeader, Segmented, StatusChip, Tile, rowProps, useSave, Pager, usePager, Section } from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { useStaff } from "../../app/session.jsx";

const KIND_ICON = { crop: "sprout", poultry: "egg", fish: "fish", livestock: "sprout" };

export default function Farm() {
  const biz = useBiz();
  usePageTitle(`Farm · ${biz.name}`);
  const state = usePolling(biz.api("/farm"), 30000);
  const staff = useStaff();
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(null);
  const [batchForm, setBatchForm] = useState(null);   // {} new, or the batch being edited
  const [plotForm, setPlotForm] = useState(null);     // {} new, or the place being edited

  useEffect(() => {
    const id = params.get("batch");
    if (id) {
      setOpenId(Number(id));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const changed = () => { state.reload(); staff.refresh(); };

  return (
    <>
      <PageHeader title="Farm">
        <Can page="farm" action="add"><button type="button" className="btn" onClick={() => setPlotForm({})}><Icon name="plus" size={18} />Add field, house or pond</button></Can>
        <button type="button" className="btn btn-primary" onClick={() => setBatchForm({})}><Icon name="sprout" size={18} />Start a batch</button>
      </PageHeader>
      <Loaded state={state} blocks={[110, 420]}>
        {(data) => <FarmBody data={data} onOpen={setOpenId} onPlot={setPlotForm} />}
      </Loaded>
      {openId && state.data ? <BatchDialog id={openId} farm={state.data} onClose={() => setOpenId(null)} onChanged={changed}
        onEdit={(b) => { setOpenId(null); setBatchForm(b); }} /> : null}
      {batchForm && state.data ? <BatchForm batch={batchForm.id ? batchForm : null} farm={state.data} onClose={() => setBatchForm(null)}
        onDone={(id) => { setBatchForm(null); changed(); setOpenId(id); }} onDeleted={() => { setBatchForm(null); setOpenId(null); changed(); }} /> : null}
      {plotForm && state.data ? <PlotForm plot={plotForm.id ? plotForm : null} kinds={state.data.plot_kinds} onClose={() => setPlotForm(null)}
        onDone={() => { setPlotForm(null); changed(); }} /> : null}
    </>
  );
}

function FarmBody({ data, onOpen, onPlot }) {
  const [view, setView] = useState("growing");
  const { batches, plots, summary } = data;
  const shown = batches.filter((b) => view === "all" || b.status === view);
  const pager = usePager(plots);
  return (
    <>
      <div className="tiles">
        <Tile label="Batches growing" value={summary.growing} hint={plural(plots.length, "field, house or pond", "fields, houses and ponds")} />
        <Tile label="Due in the next 7 days" value={summary.due} tone={summary.due ? "warn" : ""} hint={summary.due ? "get ready to harvest" : "nothing due this week"} />
        <Tile label="Spent on growing batches" value={nairaShort(summary.cost_growing)} title={naira(summary.cost_growing)} hint="seed, feed, labour…" />
        <Tile label="Harvested this year" value={nairaShort(summary.harvest_year)} title={naira(summary.harvest_year)}
          hint={`against ${nairaShort(summary.cost_year)} of costs`} />
      </div>
      <div className="toolbar bare">
        <Segmented value={view} onChange={setView} label="Show" options={[
          { value: "growing", label: "Growing", count: batches.filter((b) => b.status === "growing").length },
          { value: "closed", label: "Finished", count: batches.filter((b) => b.status === "closed").length },
          { value: "all", label: "All batches", count: batches.length },
          { value: "places", label: "Fields, houses & ponds", count: plots.length },
        ]} />
      </div>
      {view === "places" ? (
        <section className="card flush">
          {plots.length ? (
            <><div className="table-wrap">
              <table className="table">
                <thead><tr><th>Place</th><th>Kind</th><th className="hide-sm">Size</th><th>Now growing</th></tr></thead>
                <tbody>
                  {pager.rows.map((p) => (
                    <tr key={p.id} {...rowProps(() => onPlot(p))}>
                      <td><button type="button" className="cell-btn" onClick={() => onPlot(p)}><b>{p.name}</b><span>{p.location || ""}</span></button></td>
                      <td className="small">{p.kind_label}</td>
                      <td className="hide-sm small ink-2">{p.size || "—"}</td>
                      <td className="small">{p.current.length ? p.current.join(", ") : <span className="muted">Empty</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager pager={pager} label="places" /></>
          ) : <EmptyState icon="sprout" title="No fields, houses or ponds yet">Add the places where crops, birds or fish are raised.</EmptyState>}
        </section>
      ) : shown.length ? (
        <div className="batch-grid">
          {shown.map((b) => <BatchCard key={b.id} b={b} onOpen={() => onOpen(b.id)} />)}
        </div>
      ) : <section className="card"><EmptyState icon="sprout" title="No batches here">Start a batch when you plant a field, take in chicks or stock a pond.</EmptyState></section>}
    </>
  );
}

function BatchCard({ b, onOpen }) {
  const due = b.due_in;
  return (
    <button type="button" className={`card batch-card${b.status === "closed" ? " closed" : ""}`} onClick={onOpen}>
      <div className="between" style={{ alignItems: "flex-start" }}>
        <div className="card-title">
          <span className={`icon-tile sm ${b.status === "closed" ? "" : "accent"}`}><Icon name={KIND_ICON[b.kind] || "sprout"} size={20} /></span>
          <span className="stack-sm">
            <b className="batch-name">{b.name}</b>
            <span className="muted small">{[b.plot, b.batch_no].filter(Boolean).join(" · ")}</span>
          </span>
        </div>
        <StatusChip state={b.status} />
      </div>
      <div className="batch-when">
        {b.status === "closed" ? <span>Finished after {plural(b.days, "day")}</span> : <span>Day {b.days}{b.start_count ? ` · ${b.start_count}` : ""}</span>}
        {due != null ? <b className={due < 0 ? "bad-text" : due <= 7 ? "warn-text" : ""}>{due < 0 ? `Harvest ${plural(-due, "day")} overdue` : due === 0 ? "Harvest today" : `Harvest in ${plural(due, "day")}`}</b> : null}
      </div>
      <dl className="batch-money">
        <div><dt>Costs</dt><dd className="num" title={naira(b.cost)}>{nairaShort(b.cost)}</dd></div>
        <div><dt>Harvested</dt><dd className="num">{b.harvests.length ? b.harvests.map((h) => h.text).join(", ") : "—"}</dd></div>
        <div><dt>Worth</dt><dd className={`num${b.harvest_value > b.cost ? " good-text" : ""}`} title={b.harvest_value ? naira(b.harvest_value) : undefined}>{b.harvest_value ? nairaShort(b.harvest_value) : "—"}</dd></div>
      </dl>
    </button>
  );
}

function BatchDialog({ id, farm, onClose, onChanged, onEdit }) {
  const biz = useBiz();
  const state = usePolling(biz.api(`/batches/${id}`), 60000);
  const [harvesting, setHarvesting] = useState(false);
  const row = farm.batches.find((b) => b.id === id);
  const changed = () => { state.reload(); onChanged(); };
  return (
    <Dialog title={state.data?.name || "Batch"} onClose={onClose} width={760} closeOnOutside={!harvesting}>
      <Loaded state={state} blocks={[60, 160, 200]}>
        {(b) => (
          <>
            <div className="row wrap" style={{ gap: 10, marginTop: -8 }}>
              <StatusChip state={b.status} />
              <span className="muted small">{[b.batch_no, b.plot, b.start_count, `started ${date(b.started_on)}`].filter(Boolean).join(" · ")}</span>
            </div>
            <div className="row wrap">
              {b.status === "growing" ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setHarvesting(true)} disabled={harvesting}><Icon name="basket" size={16} />Record harvest</button>
              ) : null}
              <Link className="btn btn-sm" to={biz.to(`/expenses?link=${b.id}`)}><Icon name="wallet" size={16} />Add a cost</Link>
              <Can page="farm" action="edit"><button type="button" className="btn btn-sm" onClick={() => onEdit(b)}><Icon name="edit" size={16} />Edit</button></Can>
              <ActionButton post={biz.api(`/batches/${b.id}/close`)} body={{ closed_on: today() }} onDone={changed}
                confirm={b.status === "growing" ? "Yes, it's finished" : undefined}
                success={b.status === "growing" ? "Batch closed." : "Batch reopened."}>
                {b.status === "growing" ? <><Icon name="check" size={16} />Close batch</> : <><Icon name="refresh" size={16} />Reopen</>}
              </ActionButton>
            </div>
            {row ? (
              <div className="money-grid">
                <div><span>Costs so far</span><b className="num">{naira(row.cost)}</b></div>
                <div><span>Harvested</span><b className="num small-b">{row.harvests.length ? row.harvests.map((h) => h.text).join(", ") : "Nothing yet"}</b></div>
                <div><span>Worth at today's prices</span><b className="num">{naira(row.harvest_value)}</b></div>
                <div className={row.harvest_value - row.cost < 0 ? "bad" : "good"}><span>{b.status === "closed" ? "Result" : "So far"}</span><b className="num">{naira(row.harvest_value - row.cost)}</b></div>
              </div>
            ) : null}
            {b.expected_on ? <p className="small ink-2">Expected harvest: {date(b.expected_on)}{b.closed_on ? ` · closed ${date(b.closed_on)}` : ""}</p> : null}
            {harvesting ? <HarvestForm batch={b} before={row?.harvests || []} produce={farm.produce} onCancel={() => setHarvesting(false)} onDone={() => { setHarvesting(false); changed(); }} /> : null}

            <Section label="Harvests">
              {b.harvest_list.length ? (
                <ul className="mini-list">{b.harvest_list.map((h, i) => <li key={i}><span className="muted small nowrap">{date(h.on_day)}</span><span className="grow small">{h.name}</span><b className="small num">{h.text}</b></li>)}</ul>
              ) : <span className="muted small">Nothing harvested yet.</span>}
            </Section>
            <div className="dialog-section">
              <div className="between" style={{ width: "100%" }}>
                <span className="dialog-label">Costs</span>
                <Link className="card-link" to={biz.to(`/expenses?link=${b.id}`)}><Icon name="plus" size={14} />Add a cost</Link>
              </div>
              {b.expenses.length ? (
                <ul className="mini-list">{b.expenses.map((e) => <li key={e.id}><span className="muted small nowrap">{date(e.spent_on)}</span><span className="grow small">{e.description}</span><b className="num small">{naira(e.amount)}</b></li>)}</ul>
              ) : <span className="muted small">No costs recorded against this batch.</span>}
            </div>
            <Section label="History">
              <ul className="history">{b.history.map((h, i) => <li key={i}><span className="muted xsmall nowrap">{dateTime(h.at)}</span><span className="small">{h.summary}</span><span className="muted xsmall">{h.actor}</span></li>)}</ul>
            </Section>
          </>
        )}
      </Loaded>
    </Dialog>
  );
}

function HarvestForm({ batch, before: earlier, produce, onCancel, onDone }) {
  const biz = useBiz();
  // what this batch was harvested as before; for a first harvest nothing is guessed
  const before = produce.find((x) => earlier.some((h) => h.name === x.name));
  const [f, setF] = useState({ produce_id: before ? String(before.id) : "", qty: "", harvested_on: today(), note: "", close: false });
  const { busy, error, save } = useSave(onDone);
  const p = produce.find((x) => String(x.id) === f.produce_id);
  return (
    <form className="inset-form" onSubmit={(e) => { e.preventDefault(); save(biz.api(`/batches/${batch.id}/harvest`), f, "Harvest added to the store."); }}>
      <b>Record a harvest</b>
      <p className="muted small">It goes into the store on the Produce page, ready to sell.</p>
      <div className="form-grid">
        <label className="field"><span className="field-label">What was harvested</span>
          <select className="select sm" value={f.produce_id} onChange={(e) => setF({ ...f, produce_id: e.target.value })}>
            {f.produce_id ? null : <option value="">Choose…</option>}
            {produce.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select></label>
        <label className="field"><span className="field-label">How many {p ? `(${p.unit}s)`.replace(/(kg|tonne|litre)s/, "$1") : ""}</span>
          <input className="input sm num" inputMode={p?.decimals ? "decimal" : "numeric"} value={f.qty} autoFocus
            onChange={(e) => setF({ ...f, qty: e.target.value.replace(p?.decimals ? /[^\d.]/g : /\D/g, "") })} /></label>
        <label className="field"><span className="field-label">Date</span>
          <input className="input sm" type="date" value={f.harvested_on} min={batch.started_on} max={today()} onChange={(e) => setF({ ...f, harvested_on: e.target.value })} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={f.close} onChange={(e) => setF({ ...f, close: e.target.checked })} />This was the last harvest: close the batch</label>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !Number(f.qty) || !f.produce_id}>{busy ? <Spinner /> : null}Add to store</button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function BatchForm({ batch, farm, onClose, onDone, onDeleted }) {
  const biz = useBiz();
  const [f, setF] = useState(() => ({
    kind: batch?.kind || "crop", name: batch?.name || "", plot_id: batch?.plot_id ? String(batch.plot_id) : "",
    started_on: batch?.started_on || today(), expected_on: batch?.expected_on || addDays(today(), 90),
    start_count: batch?.start_count || "", notes: batch?.notes || "",
  }));
  const { busy, error, save } = useSave();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    const r = await save(biz.api(batch ? `/batches/${batch.id}` : "/batches"), f, batch ? "Batch saved." : "Batch started.");
    if (r) onDone(r.id);
  }
  return (
    <Dialog title={batch ? `Edit ${batch.batch_no}` : "Start a batch"} onClose={onClose} width={640} closeOnOutside={false}>
      <form className="form" onSubmit={submit}>
        <div className="field"><span className="field-label">What is it</span>
          <Choices value={f.kind} onChange={(kind) => setF({ ...f, kind })} label="Kind" options={Object.entries(farm.batch_kinds)} /></div>
        <label className="field"><span className="field-label">Name</span>
          <input className="input sm" value={f.name} onChange={set("name")} maxLength={100} required autoFocus placeholder="e.g. Maize, wet season 2027 or Broilers, batch 12" /></label>
        <div className="form-grid">
          <label className="field"><span className="field-label">Where</span>
            <select className="select sm" value={f.plot_id} onChange={set("plot_id")}>
              <option value="">Not in a particular place</option>
              {farm.plots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
          <label className="field"><span className="field-label">Started with</span>
            <input className="input sm" value={f.start_count} onChange={set("start_count")} maxLength={80} placeholder="e.g. 2,000 day-old chicks or 4 hectares" /></label>
        </div>
        <div className="form-grid">
          <label className="field"><span className="field-label">Started on</span>
            <input className="input sm" type="date" value={f.started_on} max={today()} onChange={set("started_on")} required /></label>
          <label className="field"><span className="field-label">Expected harvest</span>
            <input className="input sm" type="date" value={f.expected_on} min={f.started_on} onChange={set("expected_on")} /></label>
        </div>
        <label className="field"><span className="field-label">Notes <span className="field-hint">(optional)</span></span>
          <textarea className="input textarea" rows={2} value={f.notes} onChange={set("notes")} maxLength={600} /></label>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}{batch ? "Save" : "Start batch"}</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          {batch ? (
            <Can page="farm" action="delete">
              <ActionButton post={biz.api(`/batches/${batch?.id}/delete`)} confirm="Delete for good?" success="Batch deleted."
                className="btn btn-sm btn-danger-outline" onDone={onDeleted}><Icon name="trash" size={16} />Delete</ActionButton>
            </Can>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}

function PlotForm({ plot, kinds, onClose, onDone }) {
  const biz = useBiz();
  const [f, setF] = useState({ name: plot?.name || "", kind: plot?.kind || "field", size: plot?.size || "", location: plot?.location || "", notes: plot?.notes || "" });
  const { busy, error, save } = useSave(onDone);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog title={plot ? `Edit ${plot.name}` : "Add a field, house or pond"} onClose={onClose} width={600} closeOnOutside={false}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api(plot ? `/plots/${plot.id}` : "/plots"), f, "Saved."); }}>
        <div className="field"><span className="field-label">Kind</span>
          <Choices value={f.kind} onChange={(kind) => setF({ ...f, kind })} label="Kind" options={Object.entries(kinds)} /></div>
        <div className="form-grid">
          <label className="field"><span className="field-label">Name</span><input className="input sm" value={f.name} onChange={set("name")} maxLength={80} required autoFocus placeholder="e.g. Field C" /></label>
          <label className="field"><span className="field-label">Size</span><input className="input sm" value={f.size} onChange={set("size")} maxLength={60} placeholder="e.g. 5 hectares" /></label>
          <label className="field"><span className="field-label">Location</span><input className="input sm" value={f.location} onChange={set("location")} maxLength={120} /></label>
        </div>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save</button>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          {plot ? (
            <Can page="farm" action="delete">
              <ActionButton post={biz.api(`/plots/${plot?.id}/delete`)} confirm="Delete for good?" success="Deleted."
                className="btn btn-sm btn-danger-outline" onDone={onDone}><Icon name="trash" size={16} />Delete</ActionButton>
            </Can>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
