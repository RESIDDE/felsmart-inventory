import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { FormError, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { dateTime } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, useCan } from "../business.jsx";
import { auditEvent, setPrintSubject } from "../../shared/lib/audit.js";
import { KIND_LABEL, Loaded, PageHeader, Toggle } from "../components/common.jsx";
import DocumentPaper, { banksOn, SHOW_ALL } from "../components/DocumentPaper.jsx";

/** One archived invoice, receipt or proforma, ready to print or save as PDF. */
export default function DocumentPage() {
  const biz = useBiz();
  const { id } = useParams();
  // every 30 s, so a customer's signature shows up while the receipt is open
  const state = usePolling(biz.api(`/documents/${id}`), 30000);
  const navigate = useNavigate();
  const location = useLocation();
  const doc = state.data;
  // the tab title becomes the PDF's file name when it's saved from the print window
  usePageTitle(doc ? `${KIND_LABEL[doc.kind]} ${doc.number} - ${doc.party}` : "Document", biz.name);
  const back = () => (location.key !== "default" ? navigate(-1) : navigate(biz.to("/archive")));
  const can = useCan();
  const page = doc?.kind === "proforma" ? "proformas" : "sales";
  const canPrint = can(page, "print") || can("archive", "print");
  // what a print of this page is, for the audit log
  useEffect(() => doc ? setPrintSubject({ business: biz.key, what: `${KIND_LABEL[doc.kind].toLowerCase()} ${doc.number}`, ref_type: "document", ref_id: doc.id }) : undefined,
    [doc?.id, doc?.number]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title={doc ? `${KIND_LABEL[doc.kind]} ${doc.number}` : "Document"}>
        <button type="button" className="btn" onClick={back}><Icon name="arrowLeft" size={18} />Back</button>
        {canPrint ? (
          <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={!doc}>
            <Icon name="printer" size={18} />Print or save as PDF
          </button>
        ) : null}
      </PageHeader>
      <Loaded state={state} blocks={[900]}>
        {(d) => (
          <div className={`doc-page${canPrint ? "" : " no-print"}`}>
            {canPrint ? <ShowPanel doc={d} onDone={state.reload} /> : null}
            <MissingDetails doc={d} />
            {d.kind === "receipt" && can("sales", "send") ? <SharePanel doc={d} onDone={state.reload} /> : null}
            <DocumentPaper doc={d} signed={d.share?.signed ? d.share : null} />
          </div>
        )}
      </Loaded>
    </>
  );
}

/** On screen only: switch the stamp and the company signature on or off, and tick which bank accounts print, for this
 *  document. Saved on the document, so a reprint, a PDF and the customer's link all show the same. */
function ShowPanel({ doc, onDone }) {
  const biz = useBiz();
  const toast = useToast();
  const fromDoc = () => ({ ...SHOW_ALL, banks: [], ...doc.show });
  const [show, setShow] = useState(fromDoc);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = JSON.stringify(doc.show || {});
  useEffect(() => setShow(fromDoc()), [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const live = doc.status !== "void";
  const accounts = doc.banks_all || [];

  async function save(change, next, message) {
    const before = show;
    setShow(next);   // show it at once; put it back if the save fails
    setBusy(true);
    setError("");
    try {
      await api.post(biz.api(`/documents/${doc.id}/show`), change);
      toast.success(message);
      await onDone();
    } catch (e) {
      setShow(before);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const flip = (k, on, word) => save({ [k]: on }, { ...show, [k]: on }, `${word} ${on ? "on" : "off"} for ${doc.number}.`);
  function tick(number, on) {
    const banks = accounts.map((a) => a.account_number).filter((n) => (n === number ? on : show.banks.includes(n)));
    const a = accounts.find((x) => x.account_number === number);
    save({ banks }, { ...show, banks, bank: banks.length > 0 },
      `${a.bank_name} ${a.account_number} ${on ? "added to" : "taken off"} ${doc.number}.`);
  }

  if (!live && !accounts.length) return null;
  return (
    <div className="card show-card" aria-busy={busy}>
      <span className="field-label">On this {KIND_LABEL[doc.kind].toLowerCase()}</span>
      {live ? (
        <div className="row wrap show-toggles">
          <Toggle small checked={!!show.stamp} label="Company stamp" onChange={(on) => flip("stamp", on, "Stamp")} />
          {doc.has_signature ? <Toggle small checked={!!show.signature} label="Company signature" onChange={(on) => flip("signature", on, "Company signature")} /> : null}
        </div>
      ) : null}
      <div className="show-banks">
        <span className="muted xsmall">Bank accounts to print{accounts.length > 1 ? ": tick the ones you want" : ""}</span>
        {accounts.length ? (
          <div className="show-bank-list">
            {accounts.map((a) => {
              const on = show.banks.includes(a.account_number);
              return (
                <label key={a.account_number} className={`show-bank${on ? " on" : ""}`}>
                  <input type="checkbox" checked={on} disabled={busy} onChange={(e) => tick(a.account_number, e.target.checked)} />
                  <span className="stack-sm"><b>{a.bank_name}</b><span className="mono small">{a.account_number}</span>
                    <span className="muted xsmall">{a.account_name}</span></span>
                </label>
              );
            })}
          </div>
        ) : (
          <span className="small muted">No bank accounts yet. <Link to={biz.to("/settings")}>Add them in Settings</Link>, then tick the ones to print here.</span>
        )}
      </div>
      <FormError>{error}</FormError>
    </div>
  );
}

/** On screen only: say which company details were empty when this document was issued. */
function MissingDetails({ doc }) {
  const biz = useBiz();
  const c = doc.data.company || {};
  const banks = banksOn(doc.data);
  const missing = [];
  if (!c.address) missing.push("address");
  if (!c.phone && !c.email) missing.push("phone or email");
  if (doc.kind !== "receipt" && !banks.length && !doc.data.banks_hidden && doc.show?.bank !== false && !doc.banks_all?.length) missing.push("bank details");
  if (!missing.length) return null;
  return (
    <div className="doc-hint notice">
      <Icon name="info" size={18} />
      <span>
        The company {missing.join(", ").replace(/, ([^,]*)$/, " and $1")} {missing.length > 1 ? "were" : "was"} empty when this
        was issued, so {missing.length > 1 ? "they don't" : "it doesn't"} print. Add them in <Link to={biz.to("/settings")}>Settings</Link>.
        Documents issued after that will include them.
      </span>
    </div>
  );
}

/** On screen only, receipts: a private link the customer opens to see the receipt, sign it and (if allowed) download it. */
function SharePanel({ doc, onDone }) {
  const biz = useBiz();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [sure, setSure] = useState(false);
  const s = doc.share;
  const link = s ? `${window.location.origin}/r/${biz.key}/${s.token}` : "";
  const isVoid = doc.status === "void";

  async function post(what, path, body, message) {
    setBusy(what);
    setError("");
    try {
      await api.post(biz.api(`/documents/${doc.id}/share${path}`), body);
      if (message) toast.success(message);
      await onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
      setSure(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copied. Send it to the customer.");
      auditEvent("copy_link", { business: biz.key, what: `receipt ${doc.number}`, ref_type: "document", ref_id: doc.id });
    } catch {
      setError("The browser wouldn't copy the link. Select it and copy it yourself.");
    }
  }

  const who = doc.data.customer?.name;
  const message = `Hello${who ? ` ${who.split(" ")[0]}` : ""}, here is your receipt ${doc.number} from ${doc.data.company?.name || biz.name}. ` +
    `Please check it and sign: ${link}`;
  const phone = (doc.data.customer?.phone || "").replace(/\D/g, "").replace(/^0/, "234");

  if (!s) {
    if (isVoid) return null;
    return (
      <div className="card share-card">
        <div className="share-status">
          <Icon name="edit" size={20} />
          <span className="grow">Send this receipt to the customer to sign. They get a private link: no account, no app.</span>
          <button type="button" className="btn btn-primary btn-sm" disabled={!!busy}
            onClick={() => post("make", "", {}, "Signing link made.")}>
            {busy === "make" ? <Spinner /> : <Icon name="link" size={16} />}Send to customer to sign
          </button>
        </div>
        <FormError>{error}</FormError>
      </div>
    );
  }

  return (
    <div className="card share-card">
      <div className="share-status">
        {s.signed ? (
          <>
            <Icon name="checkCircle" size={20} />
            <span className="grow">Signed by <b>{s.signed_name}</b> on {dateTime(s.signed_at)}</span>
            <img className="share-sig" src={s.signature} alt={`Signature of ${s.signed_name}`} />
          </>
        ) : (
          <>
            <Icon name="clock" size={20} />
            <span className="grow">{isVoid ? "Voided: the link now shows it as cancelled and can't be signed." : "Waiting for the customer to sign."}</span>
          </>
        )}
      </div>
      <div className="share-link">
        <input className="input sm mono" value={link} readOnly aria-label="Signing link" onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-sm" onClick={copy}><Icon name="clipboard" size={16} />Copy</button>
        <a className="btn btn-sm" target="_blank" rel="noreferrer"
          onClick={() => auditEvent("whatsapp", { business: biz.key, what: `receipt ${doc.number}${who ? ` to ${who}` : ""}`, ref_type: "document", ref_id: doc.id })}
          href={`https://wa.me/${phone.length >= 10 ? phone : ""}?text=${encodeURIComponent(message)}`}>
          <Icon name="phone" size={16} />WhatsApp
        </a>
        <a className="btn btn-sm" href={link} target="_blank" rel="noreferrer"><Icon name="arrowRight" size={16} />Open</a>
      </div>
      <div className="between wrap">
        <Toggle checked={s.allow_download} label="Customer can download it (PDF, PNG, JPG)" small
          onChange={(on) => post("download", "/download", { allow: on }, on ? "The customer can download this receipt." : "Downloads turned off for this receipt.")} />
        <button type="button" className={`btn btn-ghost btn-sm${sure ? " btn-confirm" : ""}`} disabled={!!busy}
          onClick={() => (sure ? post("relink", "/new-link", {}, "New link made. The old one no longer works.") : (setSure(true), setTimeout(() => setSure(false), 4000)))}>
          {busy === "relink" ? <Spinner /> : <Icon name="refresh" size={16} />}{sure ? "Click again: the old link stops working" : "New link"}
        </button>
      </div>
      <FormError>{error}</FormError>
    </div>
  );
}
