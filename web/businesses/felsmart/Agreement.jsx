// One agreement (staff), either kind: its signing link, who has signed, signing in person, and the paper to print.
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { FormError, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { dateTime } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz, useCan } from "../../app/business.jsx";
import { auditEvent, setPrintSubject } from "../../shared/lib/audit.js";
import { ActionButton, Loaded, PageHeader, Toggle, VoidForm } from "../../app/components/common.jsx";
import { AgreementForm } from "./Agreements.jsx";
import TransferForm from "./TransferForm.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import AgreementPaper from "./AgreementPaper.jsx";
import { AS, kindOf } from "./agreementKinds.js";
import AgreementSignForm from "./AgreementSignForm.jsx";

export default function Agreement() {
  const biz = useBiz();
  const { id } = useParams();
  // every 20 s, so signatures made on the link show up while the page is open
  const state = usePolling(biz.api(`/agreements/${id}`), 20000);
  const navigate = useNavigate();
  const location = useLocation();
  const a = state.data;
  usePageTitle(a ? `${kindOf(a).title} ${a.agreement_no} - ${a.buyer_name}` : "Agreement", biz.name);
  const back = () => (location.key !== "default" ? navigate(-1) : navigate(biz.to("/agreements")));
  const can = useCan();
  useEffect(() => a ? setPrintSubject({ business: biz.key, what: `agreement ${a.agreement_no}`, ref_type: "agreement", ref_id: a.id }) : undefined,
    [a?.id, a?.agreement_no]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title={a ? `Agreement ${a.agreement_no}` : "Agreement"}>
        <button type="button" className="btn" onClick={back}><Icon name="arrowLeft" size={18} />Back</button>
        {can("agreements", "print") ? (
          <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={!a}>
            <Icon name="printer" size={18} />Print or save as PDF
          </button>
        ) : null}
      </PageHeader>
      <Loaded state={state} blocks={[200, 900]}>
        {(x) => (
          <div className={`doc-page${can("agreements", "print") ? "" : " no-print"}`}>
            <SigningPanel a={x} onDone={state.reload} />
            <AgreementPaper a={x} />
          </div>
        )}
      </Loaded>
    </>
  );
}

function SigningPanel({ a, onDone }) {
  const biz = useBiz();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [signing, setSigning] = useState(null);
  const [voiding, setVoiding] = useState(false);
  const [sure, setSure] = useState("");
  const link = `${window.location.origin}/a/${biz.key}/${a.token}`;
  const live = a.status === "active";
  const kind = kindOf(a);
  const ROLES = kind.roles;
  const total = Object.keys(ROLES).length;
  const done = Object.keys(ROLES).filter((r) => a.signatures[r]).length;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // ?edit=1 (from the list's Edit button) opens the form straight away
  const [editing, setEditing] = useState(params.get("edit") === "1" && live && !done);
  const closeEdit = () => { setEditing(false); if (params.get("edit")) setParams({}, { replace: true }); };
  const can = useCan();
  const canSend = can("agreements", "send");
  const canDelete = can("agreements", "delete");
  const logSend = (kindOfEvent, who) => auditEvent(kindOfEvent, { business: biz.key, what: `agreement ${a.agreement_no}${who ? ` to the ${who.toLowerCase()}` : ""}`,
    ref_type: "agreement", ref_id: a.id });

  async function post(what, path, body, message) {
    setBusy(what);
    setError("");
    try {
      await api.post(biz.api(`/agreements/${a.id}${path}`), body);
      if (message) toast.success(message);
      await onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
      setSure("");
    }
  }
  const confirm = (key, fn) => () => (sure === key ? fn() : (setSure(key), setTimeout(() => setSure((s) => (s === key ? "" : s)), 4000)));

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(kind.key === "transfer" ? "Link copied. Send it to the owner and the buyer." : "Link copied. Send it to the buyer.");
      logSend("copy_link");
    } catch {
      setError("The browser wouldn't copy the link. Select it and copy it yourself.");
    }
  }
  const company = a.data.company?.name || biz.name;
  // a WhatsApp message with the link, for each party who signs on it
  const whatsapp = (p, what) => {
    const phone = (p?.phone || "").replace(/\D/g, "").replace(/^0/, "234");
    const text = `Hello ${p.name.split(" ")[0]}, here is the ${kind.title.toLowerCase()} for ${what} (${a.agreement_no}), from ${company}. ` +
      `Please read and sign it, and ask your witness to sign too: ${link}`;
    return `https://wa.me/${phone.length >= 10 ? phone : ""}?text=${encodeURIComponent(text)}`;
  };
  const sends = kind.key === "transfer"
    ? [["Owner", whatsapp(a.data.owner, `the ${a.vehicle} you're selling`)], ["Buyer", whatsapp(a.data.buyer, `the ${a.vehicle} you're buying`)]]
    : [["", whatsapp(a.data.buyer, `your ${a.vehicle}`)]];

  return (
    <div className="card share-card">
      <div className="share-status">
        <Icon name={!live ? "ban" : a.complete ? "checkCircle" : "clock"} size={20} />
        <span className="grow">
          {!live ? <>Void: {a.void_reason}</> : a.complete ? <b>Fully signed by all {total}.</b> : <>{done} of {total} signatures. Waiting for {Object.entries(ROLES).filter(([r]) => !a.signatures[r]).map(([r]) => AS[r]).join(", ")}.</>}
        </span>
      </div>

      <ul className="agr-parties">
        {Object.entries(ROLES).map(([role, label]) => {
          const s = a.signatures[role];
          return (
            <li key={role} className={s ? "on" : ""}>
              <span className="agr-party-sig">{s ? <img src={s.signature} alt="" /> : <Icon name="edit" size={18} />}</span>
              <span className="stack-sm grow">
                <b>{label}</b>
                <span className="muted xsmall">{s ? `${s.name} · ${dateTime(s.signed_at)} · ${s.signed_from.startsWith("link") ? "on the link" : s.signed_from}` : role === kind.staff ? "Sign here for Felsmart" : "Not signed yet"}</span>
              </span>
              {live && !s && canSend ? <button type="button" className="btn btn-sm" onClick={() => setSigning(role)}>{role === kind.staff ? "Sign" : "Sign in person"}</button> : null}
              {live && s && canDelete ? (
                <button type="button" className={`btn btn-ghost btn-sm${sure === role ? " btn-confirm" : ""}`} disabled={!!busy}
                  onClick={confirm(role, () => post(role, "/unsign", { role }, `${label}'s signature removed.`))}>
                  {sure === role ? "Click again to remove" : "Remove"}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>

      {live && canSend ? (
        <>
          <div className="share-link">
            <input className="input sm mono" value={link} readOnly aria-label="Signing link" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-sm" onClick={copy}><Icon name="clipboard" size={16} />Copy</button>
            {sends.map(([who, href]) => (
              <a key={who} className="btn btn-sm" target="_blank" rel="noreferrer" href={href} onClick={() => logSend("whatsapp", who || "buyer")}><Icon name="phone" size={16} />WhatsApp{who ? ` ${who.toLowerCase()}` : ""}</a>
            ))}
            <a className="btn btn-sm" href={link} target="_blank" rel="noreferrer"><Icon name="arrowRight" size={16} />Open</a>
          </div>
          <p className="muted xsmall">{kind.key === "transfer" ? "The owner, the buyer and both witnesses can sign on this link. Felsmart signs here, as agent."
            : "The buyer and both witnesses can sign on this link. Felsmart signs here, as seller."}</p>
          <div className="between wrap">
            <Toggle checked={a.allow_download} label={`${kind.key === "transfer" ? "Owner and buyer" : "Buyer"} can download it (PDF, PNG, JPG)`} small
              onChange={(on) => post("download", "/download", { allow: on }, on ? "Downloads turned on for this agreement." : "Downloads turned off for this agreement.")} />
            <div className="row wrap">
              <button type="button" className={`btn btn-ghost btn-sm${sure === "relink" ? " btn-confirm" : ""}`} disabled={!!busy}
                onClick={confirm("relink", () => post("relink", "/new-link", {}, "New link made. The old one no longer works."))}>
                {busy === "relink" ? <Spinner /> : <Icon name="refresh" size={16} />}{sure === "relink" ? "Click again: the old link stops working" : "New link"}
              </button>
              {canDelete ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setVoiding(true)}><Icon name="ban" size={16} />Void</button> : null}
              {!done && canDelete ? (
                <ActionButton post={biz.api(`/agreements/${a.id}/delete`)} className="btn btn-ghost btn-sm" confirm="Delete for good?"
                  success={`${a.agreement_no} deleted.`} onDone={() => navigate(biz.to(`/agreements${kind.key === "transfer" ? "?tab=transfer" : ""}`))}>
                  <Icon name="trash" size={16} />Delete
                </ActionButton>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
      <FormError>{error}</FormError>

      {signing ? (
        <Dialog title={signing === kind.staff ? "Sign for Felsmart" : `Sign as ${AS[signing]}`} onClose={() => setSigning(null)} width={620} closeOnOutside={false}>
          {signing !== kind.staff ? <p className="muted small" style={{ marginBottom: 14 }}>Hand this device to {["buyer", "owner"].includes(signing) ? `the ${signing}` : AS[signing]} to sign.</p> : null}
          <AgreementSignForm role={signing} a={a} onCancel={() => setSigning(null)} onSubmit={async (body) => {
            await api.post(biz.api(`/agreements/${a.id}/sign`), body);
            toast.success(`Signed by ${body.name}.`);
            setSigning(null);
            await onDone();
          }} />
        </Dialog>
      ) : null}
      {live && !done && can("agreements", "edit") ? (
        <div className="row wrap" style={{ marginTop: 4 }}>
          <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}><Icon name="edit" size={16} />Edit agreement</button>
          <span className="muted xsmall">Nobody has signed yet, so it can still be changed. Once someone signs, void it and make a new one.</span>
        </div>
      ) : null}
      {editing && kind.key === "transfer" ? <TransferForm initial={a} onClose={closeEdit} onDone={() => { closeEdit(); onDone(); }} /> : null}
      {editing && kind.key !== "transfer" ? (
        <AgreementForm initial={a} pick={{ sale_id: a.sale_id, vehicle_id: a.vehicle_id }} onClose={closeEdit} onDone={() => { closeEdit(); onDone(); }} />
      ) : null}
      {voiding ? (
        <Dialog title={`Void ${a.agreement_no}`} onClose={() => setVoiding(false)}>
          <VoidForm what="Agreement" post={biz.api(`/agreements/${a.id}/void`)}
            warning="The link will show it as cancelled and it can't be signed. A new agreement can then be made for the vehicle."
            onCancel={() => setVoiding(false)} onDone={() => { setVoiding(false); onDone(); }} />
        </Dialog>
      ) : null}
    </div>
  );
}
