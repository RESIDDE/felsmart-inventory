// Felsmart: vehicle sale agreements. Vehicles sold without one are listed first, ready to make; then every agreement
// with how many of its four signatures (seller, buyer, two witnesses) are in. Opening one goes to its own page.
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { EmptyState, FormError, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { date, naira } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz } from "../../app/business.jsx";
import { Loaded, PageHeader, Panel, SearchInput, Segmented, Toggle, rowProps, useSave, Pager, usePager } from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { ROLES } from "./AgreementPaper.jsx";

export default function Agreements() {
  const biz = useBiz();
  usePageTitle(`Sale agreements · ${biz.name}`);
  const state = usePolling(biz.api("/agreements"), 60000);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [making, setMaking] = useState(null);   // { sale_id, vehicle_id }

  // from a sale: open its agreement if it has one, otherwise start one
  useEffect(() => {
    const sale = Number(params.get("sale"));
    if (!sale || !state.data) return;
    setParams({}, { replace: true });
    const live = state.data.agreements.find((a) => a.sale_id === sale && a.status === "active");
    const ready = state.data.ready.find((r) => r.sale_id === sale);
    if (ready) setMaking({ sale_id: ready.sale_id, vehicle_id: ready.vehicle_id });
    else if (live) navigate(biz.to(`/agreements/${live.id}`));
  }, [params, setParams, state.data, navigate, biz]);

  return (
    <>
      <PageHeader title="Sale agreements" />
      <Loaded state={state} blocks={[110, 420]}>
        {(data) => (
          <>
            <p className="page-intro">A vehicle sale agreement for each car sold, signed by Felsmart, the buyer and two witnesses.
              Send the buyer a private link to sign on their phone, or sign in person here.</p>
            {data.ready.length ? <Ready rows={data.ready} onMake={setMaking} /> : null}
            <AgreementList rows={data.agreements} />
            <TermsPanel settings={data.settings} onDone={state.reload} />
          </>
        )}
      </Loaded>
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
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onMake({ sale_id: r.sale_id, vehicle_id: r.vehicle_id })}>
              <Icon name="plus" size={16} />Make agreement
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const signedCount = (a) => a.signed.length;

function AgreementList({ rows }) {
  const biz = useBiz();
  const navigate = useNavigate();
  const [show, setShow] = useState("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const live = rows.filter((a) => a.status === "active");
  const groups = {
    all: rows,
    waiting: live.filter((a) => signedCount(a) < 4),
    signed: live.filter((a) => signedCount(a) === 4),
    void: rows.filter((a) => a.status === "void"),
  };
  const shown = useMemo(() => groups[show].filter((a) => !q || [a.agreement_no, a.buyer_name, a.vehicle, a.invoice_no].some((x) => x?.toLowerCase().includes(q))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, show, q]);
  const pager = usePager(shown);
  const open = (a) => navigate(biz.to(`/agreements/${a.id}`));
  return (
    <section className="card flush">
      <div className="toolbar">
        <Segmented value={show} onChange={setShow} label="Show" options={[
          { value: "all", label: "All", count: rows.length },
          { value: "waiting", label: "Waiting for signatures", count: groups.waiting.length },
          { value: "signed", label: "Fully signed", count: groups.signed.length },
          { value: "void", label: "Void", count: groups.void.length },
        ]} />
        <div className="toolbar-filters"><SearchInput value={query} onChange={setQuery} placeholder="Buyer, vehicle, AGR or INV number" /></div>
      </div>
      {shown.length ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Agreement</th><th>Buyer</th><th className="hide-sm">Vehicle</th><th className="right hide-md">Price</th><th>Signatures</th></tr></thead>
              <tbody>
                {pager.rows.map((a) => (
                  <tr key={a.id} {...rowProps(() => open(a))}>
                    <td><button type="button" className="cell-btn stack-sm" onClick={() => open(a)}><b>{a.agreement_no}</b><span className="muted xsmall">{date(a.agreed_on)} · {a.invoice_no}</span></button></td>
                    <td>{a.buyer_name}</td>
                    <td className="hide-sm">{a.vehicle}</td>
                    <td className="right hide-md num">{naira(a.price)}</td>
                    <td><SignState a={a} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager pager={pager} label="agreements" />
        </>
      ) : (
        <EmptyState icon="file" title={rows.length ? "Nothing here" : "No agreements yet"}>
          {rows.length ? "Try another filter or search." : "Make one from a vehicle sold, above, or from the sale on the Sales page."}
        </EmptyState>
      )}
    </section>
  );
}

function SignState({ a }) {
  if (a.status === "void") return <span className="chip chip-neutral">Void</span>;
  const n = signedCount(a);
  return (
    <span className="agr-dots" title={Object.entries(ROLES).map(([r, l]) => `${l}: ${a.signed.includes(r) ? "signed" : "waiting"}`).join("\n")}>
      {Object.keys(ROLES).map((r) => <i key={r} className={a.signed.includes(r) ? "on" : ""} />)}
      <span className={n === 4 ? "chip chip-good" : "chip chip-warn"}>{n === 4 ? "Signed" : `${n} of 4`}</span>
    </span>
  );
}

// ---------------------------------------------------------------- making one

function AgreementForm({ pick, onClose, onDone }) {
  const biz = useBiz();
  const [draft, setDraft] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [f, setF] = useState(null);
  const { busy, error, save } = useSave();

  useEffect(() => {
    api.get(biz.api(`/agreement-draft?sale=${pick.sale_id}&vehicle=${pick.vehicle_id}`)).then((d) => {
      setDraft(d);
      setF({ buyer: d.buyer, papers: d.papers, agreed_on: new Date().toISOString().slice(0, 10), delivery: "", extra_terms: "" });
    }).catch((e) => setLoadError(e.message));
  }, [biz, pick]);

  const setBuyer = (k) => (e) => setF({ ...f, buyer: { ...f.buyer, [k]: e.target.value } });
  const togglePaper = (p) => setF({ ...f, papers: f.papers.includes(p) ? f.papers.filter((x) => x !== p) : [...f.papers, p] });

  async function submit(e) {
    e.preventDefault();
    const r = await save(biz.api("/agreements"), { ...pick, ...f }, (x) => `Agreement ${x.agreement_no} made.`);
    if (r) onDone(r.id);
  }

  return (
    <Dialog title="New sale agreement" onClose={onClose} width={680} closeOnOutside={false}>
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
          <label className="field"><span className="field-label">Extra terms for this sale <span className="field-hint">(optional, one per line)</span></span>
            <textarea className="input textarea" rows={2} value={f.extra_terms} onChange={(e) => setF({ ...f, extra_terms: e.target.value })} maxLength={3000}
              placeholder="e.g. The Seller will replace the rear tyres before delivery." /></label>
          <p className="muted xsmall">The standard terms (at the bottom of the Sale agreements page) and the vehicle's warranty are added automatically.
            Once made, the agreement doesn't change: to correct it, void it and make a new one.</p>
          <FormError>{error}</FormError>
          <div className="row wrap">
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Make agreement</button>
            <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

const PAPERS = ["Customs papers", "Proof of ownership", "Vehicle licence", "Roadworthiness certificate", "Insurance certificate",
  "Purchase receipt", "Service book", "Spare key"];

// ---------------------------------------------------------------- standard terms

function TermsPanel({ settings, onDone }) {
  const biz = useBiz();
  const [terms, setTerms] = useState(settings.terms);
  const [allow, setAllow] = useState(settings.allow_download);
  const { busy, error, save } = useSave(onDone);
  const dirty = terms !== settings.terms || allow !== settings.allow_download;
  useEffect(() => { setTerms(settings.terms); setAllow(settings.allow_download); }, [settings]);
  return (
    <Panel collapsible title="Standard terms" icon="sliders" id="agreement-terms">
      <p className="muted small card-note">Printed, numbered, on every new agreement. One term per line. Agreements already made keep the terms they were made with.
        Have a lawyer check these before you rely on them.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(biz.api("/agreement-settings"), { terms, allow_download: allow }, "Standard terms saved."); }}>
        <textarea className="input textarea" rows={9} value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={20000} aria-label="Standard terms" />
        <div className="field">
          <Toggle checked={allow} onChange={setAllow} label="Buyers can download agreements sent to them to sign" />
          <span className="field-hint">The starting choice for each new agreement. You can change it on any agreement.</span>
        </div>
        <FormError>{error}</FormError>
        <div className="row wrap">
          <button className="btn btn-dark btn-sm" type="submit" disabled={busy || !dirty}>{busy ? <Spinner /> : null}Save terms</button>
          {dirty ? <button className="btn btn-ghost btn-sm" type="button" onClick={() => { setTerms(settings.terms); setAllow(settings.allow_download); }}>Undo</button> : null}
        </div>
      </form>
    </Panel>
  );
}
