// Felsmart's agreements, in two tabs:
//   Sale and payment       Felsmart sells its own vehicle (made from the sale): vehicles sold without one first, then the list
//   Transfer of ownership  Felsmart arranges a private owner's sale to a buyer, as agent: made here, then the list
// Each list shows how many signatures are in. Opening one goes to its own page.
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { date, naira } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, Can } from "../../app/business.jsx";
import { Filters, ActionButton, Loaded, PageHeader, Panel, SearchInput, Segmented, Toggle, rowProps, useSave, Pager, usePager } from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { KINDS, PAPERS, rolesOf } from "./agreementKinds.js";
import ScheduleRows from "./ScheduleRows.jsx";
import TransferForm from "./TransferForm.jsx";

export default function Agreements() {
  const biz = useBiz();
  usePageTitle(`Agreements · ${biz.name}`);
  const state = usePolling(biz.api("/agreements"), 60000);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [making, setMaking] = useState(null);   // { sale_id, vehicle_id }
  const [transferring, setTransferring] = useState(false);
  const tab = params.get("tab") === "transfer" ? "transfer" : "sale";
  const setTab = (t) => setParams(t === "transfer" ? { tab: t } : {}, { replace: true });

  // from a sale: open its agreement if it has one, otherwise start one
  useEffect(() => {
    const sale = Number(params.get("sale"));
    if (!sale || !state.data) return;
    setParams({}, { replace: true });
    const live = state.data.agreements.find((a) => a.kind !== "transfer" && a.sale_id === sale && a.status === "active");
    const ready = state.data.ready.find((r) => r.sale_id === sale);
    if (ready) setMaking({ sale_id: ready.sale_id, vehicle_id: ready.vehicle_id });
    else if (live) navigate(biz.to(`/agreements/${live.id}`));
  }, [params, setParams, state.data, navigate, biz]);

  return (
    <>
      <PageHeader title="Agreements">
        {tab === "transfer" ? <Can page="agreements" action="add"><button type="button" className="btn btn-primary" onClick={() => setTransferring(true)}><Icon name="plus" size={18} />New transfer agreement</button></Can> : null}
      </PageHeader>
      <Loaded state={state} blocks={[110, 420]}>
        {(data) => {
          const rows = data.agreements.filter((a) => (a.kind || "sale") === tab);
          return (
            <>
              <Segmented value={tab} onChange={setTab} label="Kind of agreement" options={Object.values(KINDS).map((k) => (
                { value: k.key, label: k.tab, count: data.agreements.filter((a) => (a.kind || "sale") === k.key && a.status === "active").length }))} />
              {tab === "sale" ? (
                <>
                  <p className="page-intro">When Felsmart sells one of its own vehicles: the price, what's been paid, and the dates the balance will be paid (or that it's paid in full).
                    Signed by Felsmart, the buyer and two witnesses. Send the buyer a private link to sign on their phone, or sign in person here.</p>
                  {data.ready.length ? <Ready rows={data.ready} onMake={setMaking} /> : null}
                </>
              ) : (
                <p className="page-intro">When Felsmart helps a private owner sell their vehicle: ownership passes from the owner to the buyer, with Felsmart as agent.
                  It sets out the price, Felsmart's fee and who pays it, what the owner receives, and the transfer date. Signed by the owner, the buyer, Felsmart and two witnesses.</p>
              )}
              <AgreementList key={tab} kind={tab} rows={rows} onChanged={state.reload} />
              <TermsPanel key={`terms-${tab}`} kind={tab} settings={data.settings} onDone={state.reload} />
            </>
          );
        }}
      </Loaded>
      {transferring ? <TransferForm onClose={() => setTransferring(false)}
        onDone={(id) => { setTransferring(false); navigate(biz.to(`/agreements/${id}`)); }} /> : null}
      {making ? <AgreementForm pick={making} onClose={() => setMaking(null)}
        onDone={(id) => { setMaking(null); navigate(biz.to(`/agreements/${id}`)); }} /> : null}
    </>
  );
}

function Ready({ rows, onMake }) {
  return (
    <Panel title="Sold, waiting for an agreement" icon="edit" tone="accent" aside={<span className="muted small">{rows.length}</span>}>
      <ul className="agr-ready">
        {rows.map((r) => (
          <li key={`${r.sale_id}-${r.vehicle_id}`}>
            <span className="stack-sm grow"><b>{r.vehicle}</b><span className="muted small">{r.customer_name} · {r.invoice_no} · sold {date(r.sold_on)} · {naira(r.amount)}</span></span>
            <Can page="agreements" action="add"><button type="button" className="btn btn-primary btn-sm" onClick={() => onMake({ sale_id: r.sale_id, vehicle_id: r.vehicle_id })}>
              <Icon name="plus" size={16} />Make agreement
            </button></Can>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const signedCount = (a) => a.signed.length;
const allSigned = (a) => a.signed.length === Object.keys(rolesOf(a)).length;

/** Edit and delete right on the list, for agreements nobody has signed yet; signed ones are opened, and voided there. */
function RowActions({ a, onChanged }) {
  const biz = useBiz();
  const navigate = useNavigate();
  if (a.status !== "active" || a.signed.length) {
    return <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate(biz.to(`/agreements/${a.id}`))}>Open</button>;
  }
  return (
    <span className="row" style={{ gap: 6, justifyContent: "flex-end", flexWrap: "nowrap" }}>
      <Can page="agreements" action="edit">
        <button type="button" className="btn btn-sm" onClick={() => navigate(biz.to(`/agreements/${a.id}?edit=1`))}><Icon name="edit" size={15} />Edit</button>
      </Can>
      <Can page="agreements" action="delete">
        <ActionButton post={biz.api(`/agreements/${a.id}/delete`)} className="btn btn-ghost btn-sm" confirm="Delete for good?"
          success={`${a.agreement_no} deleted.`} onDone={onChanged}><Icon name="trash" size={15} />Delete</ActionButton>
      </Can>
    </span>
  );
}

function AgreementList({ rows, kind, onChanged }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const [show, setShow] = useState("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const live = rows.filter((a) => a.status === "active");
  const groups = {
    all: rows,
    waiting: live.filter((a) => !allSigned(a)),
    signed: live.filter(allSigned),
    void: rows.filter((a) => a.status === "void"),
  };
  const shown = useMemo(() => groups[show].filter((a) => !q || [a.agreement_no, a.buyer_name, a.owner_name, a.vehicle, a.invoice_no].some((x) => x?.toLowerCase().includes(q))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, show, q]);
  const pager = usePager(shown);
  const open = (a) => navigate(biz.to(`/agreements/${a.id}`));
  return (
    <section className="card flush">
      <div className="toolbar">
        <Filters groups={[{ key: "show", label: "Show", value: show, onChange: setShow, initial: "all", options: [
          { value: "all", label: "All", count: rows.length },
          { value: "waiting", label: "Waiting for signatures", count: groups.waiting.length },
          { value: "signed", label: "Fully signed", count: groups.signed.length },
          { value: "void", label: "Void", count: groups.void.length },
        ] }]} />
        <div className="toolbar-filters"><SearchInput value={query} onChange={setQuery} placeholder={kind === "transfer" ? "Owner, buyer, vehicle or TOA number" : "Buyer, vehicle, AGR or INV number"} /></div>
      </div>
      {shown.length ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Agreement</th><th>{kind === "transfer" ? "Owner → buyer" : "Buyer"}</th><th className="hide-sm">Vehicle</th><th className="right hide-md">Price</th><th>Signatures</th><th className="right"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {pager.rows.map((a) => (
                  <tr key={a.id} {...rowProps(() => open(a))}>
                    <td><button type="button" className="cell-btn stack-sm" onClick={() => open(a)}><b>{a.agreement_no}</b><span className="muted xsmall">{date(a.agreed_on)}{a.invoice_no ? ` · ${a.invoice_no}` : ""}</span></button></td>
                    <td>{a.owner_name ? <span className="stack-sm"><span>{a.owner_name}</span><span className="muted xsmall">to {a.buyer_name}</span></span> : a.buyer_name}</td>
                    <td className="hide-sm">{a.vehicle}</td>
                    <td className="right hide-md num">{naira(a.price)}</td>
                    <td><SignState a={a} /></td>
                    <td className="right" onClick={(e) => e.stopPropagation()}><RowActions a={a} onChanged={onChanged} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager pager={pager} label="agreements" />
        </>
      ) : (
        <EmptyState icon="file" title={rows.length ? "Nothing here" : kind === "transfer" ? "No transfer agreements yet" : "No agreements yet"}>
          {rows.length ? "Try another filter or search." : kind === "transfer" ? "Use New transfer agreement, above, when Felsmart arranges the sale of someone's vehicle."
            : "Make one from a vehicle sold, above, or from the sale on the Sales page."}
        </EmptyState>
      )}
    </section>
  );
}

function SignState({ a }) {
  if (a.status === "void") return <span className="chip chip-neutral">Void</span>;
  const n = signedCount(a);
  const ROLES = rolesOf(a);
  const total = Object.keys(ROLES).length;
  return (
    <span className="agr-dots" title={Object.entries(ROLES).map(([r, l]) => `${l}: ${a.signed.includes(r) ? "signed" : "waiting"}`).join("\n")}>
      {Object.keys(ROLES).map((r) => <i key={r} className={a.signed.includes(r) ? "on" : ""} />)}
      <span className={n === total ? "chip chip-good" : "chip chip-warn"}>{n === total ? "Signed" : `${n} of ${total}`}</span>
    </span>
  );
}

// ---------------------------------------------------------------- making one

/** initial: a sale agreement to edit (same number and link), before anyone has signed it. */
export function AgreementForm({ pick, onClose, onDone, initial = null }) {
  const biz = useBiz();
  const [draft, setDraft] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [f, setF] = useState(null);
  const { busy, error, save } = useSave();

  useEffect(() => {
    api.get(biz.api(`/agreement-draft?sale=${pick.sale_id}&vehicle=${pick.vehicle_id}`)).then((d) => {
      setDraft(d);
      if (initial) {
        const m = initial.data.money || {};
        const kept = Object.fromEntries(Object.entries(initial.data.buyer || {}).map(([k, v]) => [k, v ?? ""]));
        setF({ buyer: { ...d.buyer, ...kept }, papers: initial.data.papers || [], agreed_on: initial.agreed_on,
          delivery: initial.data.delivery || "", extra_terms: (initial.data.extra_terms || []).join("\n"),
          schedule: (m.schedule?.length ? m.schedule : d.schedule).map((r) => ({ ...r, label: r.label || "", amount: String(r.amount) })),
          payment_note: m.payment_note || "" });
        return;
      }
      setF({ buyer: d.buyer, papers: d.papers, agreed_on: new Date().toISOString().slice(0, 10), delivery: "", extra_terms: "",
        schedule: d.schedule.map((r) => ({ ...r, amount: String(r.amount) })), payment_note: "" });
    }).catch((e) => setLoadError(e.message));
  }, [biz, pick, initial]);

  const setBuyer = (k) => (e) => setF({ ...f, buyer: { ...f.buyer, [k]: e.target.value } });
  const togglePaper = (p) => setF({ ...f, papers: f.papers.includes(p) ? f.papers.filter((x) => x !== p) : [...f.papers, p] });

  async function submit(e) {
    e.preventDefault();
    const r = initial ? await save(biz.api(`/agreements/${initial.id}/edit`), f, `${initial.agreement_no} updated.`)
      : await save(biz.api("/agreements"), { ...pick, ...f }, (x) => `Agreement ${x.agreement_no} made.`);
    if (r) onDone(r.id);
  }

  return (
    <Dialog title={initial ? `Edit ${initial.agreement_no}` : "New sale and payment agreement"} onClose={onClose} width={680} closeOnOutside={false}>
      {loadError ? <FormError>{loadError}</FormError> : !f ? <div className="center-pad"><Spinner /></div> : (
        <form className="form" onSubmit={submit}>
          <div className="agr-pick">
            <Icon name="car" size={20} />
            <span className="stack-sm"><b>{draft.vehicle}</b><span className="muted small">{draft.invoice_no} · {naira(draft.price)}</span></span>
          </div>
          <h3 className="form-h">Buyer, as printed on the agreement</h3>
          <div className="form-grid">
            <label className="field"><span className="field-label">Full name</span>
              <input className="input sm" value={f.buyer.name} onChange={setBuyer("name")} maxLength={120} required /></label>
            <label className="field"><span className="field-label">Phone</span>
              <input className="input sm" value={f.buyer.phone} onChange={setBuyer("phone")} maxLength={40} /></label>
          </div>
          <label className="field"><span className="field-label">Address</span>
            <input className="input sm" value={f.buyer.address} onChange={setBuyer("address")} maxLength={240} required placeholder="House number, street, town" /></label>
          <div className="form-grid">
            <label className="field"><span className="field-label">ID <span className="field-hint">(optional)</span></span>
              <select className="input sm" value={f.buyer.id_type || ""} onChange={setBuyer("id_type")}>
                <option value="">No ID on the agreement</option>
                {draft.id_types.map((t) => <option key={t} value={t}>{t}</option>)}
              </select></label>
            <label className="field"><span className="field-label">ID number</span>
              <input className="input sm" value={f.buyer.id_number || ""} onChange={setBuyer("id_number")} maxLength={40} disabled={!f.buyer.id_type} /></label>
          </div>
          <h3 className="form-h">The sale</h3>
          <div className="form-grid">
            <label className="field"><span className="field-label">Date of the agreement</span>
              <input className="input sm" type="date" value={f.agreed_on} onChange={(e) => setF({ ...f, agreed_on: e.target.value })} required /></label>
            <label className="field"><span className="field-label">Delivery <span className="field-hint">(optional)</span></span>
              <input className="input sm" value={f.delivery} onChange={(e) => setF({ ...f, delivery: e.target.value })} maxLength={160} placeholder="e.g. Collected from the showroom today" /></label>
          </div>
          <div className="field">
            <span className="field-label">Papers handed over with the vehicle</span>
            <div className="choice-row">
              {[...new Set([...draft.papers, ...PAPERS])].map((p) => (
                <button key={p} type="button" className={`choice sm${f.papers.includes(p) ? " on" : ""}`} aria-pressed={f.papers.includes(p)} onClick={() => togglePaper(p)}>{p}</button>
              ))}
            </div>
          </div>
          <PaymentFields draft={draft} f={f} setF={setF} />
          <label className="field"><span className="field-label">Extra terms for this sale <span className="field-hint">(optional, one per line)</span></span>
            <textarea className="input textarea" rows={2} value={f.extra_terms} onChange={(e) => setF({ ...f, extra_terms: e.target.value })} maxLength={3000}
              placeholder="e.g. The Seller will replace the rear tyres before delivery." /></label>
          <p className="muted xsmall">The standard terms (at the bottom of this tab) and the vehicle's warranty are added automatically.
            It can be edited until someone signs it; after that, void it and make a new one.</p>
          <FormError>{error}</FormError>
          <div className="row wrap">
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}{initial ? "Save changes" : "Make agreement"}</button>
            <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** What's been paid on the sale, and the dates the buyer agrees to pay the balance by (or that it's paid in full). */
function PaymentFields({ draft, f, setF }) {
  return (
    <>
      <h3 className="form-h">Payment</h3>
      <div className="agr-pay-sum">
        <span><small>Invoice total</small><b>{naira(draft.invoice_total)}</b></span>
        <span><small>Paid so far</small><b>{naira(draft.paid_to_date)}</b></span>
        <span className={draft.balance ? "is-due" : "is-paid"}><small>Balance</small><b>{draft.balance ? naira(draft.balance) : "Paid in full"}</b></span>
      </div>
      {draft.payments.length ? (
        <ul className="agr-pay-list" aria-label="Payments received">
          {draft.payments.map((p) => (
            <li key={p.receipt_no}><span>{date(p.paid_on)}</span><span className="muted">{p.receipt_no} · {p.method}</span><b>{naira(p.amount)}</b></li>
          ))}
        </ul>
      ) : <p className="muted small">No payment received yet. Record a deposit on the sale first if one was paid.</p>}
      {draft.balance ? (
        <ScheduleRows rows={f.schedule} onChange={(schedule) => setF({ ...f, schedule })} balance={draft.balance} min={f.agreed_on} />
      ) : (
        <p className="notice good small"><Icon name="checkCircle" size={16} />Paid in full{draft.payments.length ? ` on ${date(draft.payments.at(-1).paid_on)}` : ""}. The agreement will say so, with the payments received.</p>
      )}
      <label className="field"><span className="field-label">How payments are made <span className="field-hint">(optional)</span></span>
        <input className="input sm" value={f.payment_note} onChange={(e) => setF({ ...f, payment_note: e.target.value })} maxLength={300}
          placeholder={draft.balance ? "e.g. By bank transfer to the account on the invoice; a receipt is issued for each payment" : "e.g. Paid by bank transfer"} /></label>
    </>
  );
}

// ---------------------------------------------------------------- standard terms

function TermsPanel({ kind, settings, onDone }) {
  const biz = useBiz();
  const field = kind === "transfer" ? "transfer_terms" : "terms";
  const [terms, setTerms] = useState(settings[field]);
  const [allow, setAllow] = useState(settings.allow_download);
  const { busy, error, save } = useSave(onDone);
  const dirty = terms !== settings[field] || allow !== settings.allow_download;
  useEffect(() => { setTerms(settings[field]); setAllow(settings.allow_download); }, [settings, field]);
  return (
    <Panel collapsible title={kind === "transfer" ? "Standard terms: transfer of ownership" : "Standard terms: sale and payment"} icon="sliders" id="agreement-terms">
      <p className="muted small card-note">Printed, numbered, on every new agreement. One term per line. Agreements already made keep the terms they were made with.
        Have a lawyer check these before you rely on them.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api("/agreement-settings"), { [field]: terms, allow_download: allow }, "Standard terms saved."); }}>
        <textarea className="input textarea" rows={9} value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={20000} aria-label="Standard terms" />
        <div className="field">
          <Toggle checked={allow} onChange={setAllow} label="The parties can download agreements sent to them to sign (both kinds)" />
          <span className="field-hint">The starting choice for each new agreement. You can change it on any agreement.</span>
        </div>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-dark btn-sm" type="submit" disabled={busy || !dirty}>{busy ? <Spinner /> : null}Save terms</button>
          {dirty ? <button className="btn btn-ghost btn-sm" type="button" onClick={() => { setTerms(settings[field]); setAllow(settings.allow_download); }}>Undo</button> : null}
        </div>
      </form>
    </Panel>
  );
}
