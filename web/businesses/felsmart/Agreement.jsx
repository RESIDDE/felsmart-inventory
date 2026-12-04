// One sale agreement (staff): its signing link, who has signed, signing in person, and the paper to print.
import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { FormError, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { dateTime } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { useBiz } from "../../app/business.jsx";
import { Loaded, PageHeader, Toggle, VoidForm } from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import AgreementPaper, { ROLES } from "./AgreementPaper.jsx";
import AgreementSignForm from "./AgreementSignForm.jsx";

export default function Agreement() {
  const biz = useBiz();
  const { id } = useParams();
  // every 20 s, so signatures made on the link show up while the page is open
  const state = usePolling(biz.api(`/agreements/${id}`), 20000);
  const navigate = useNavigate();
  const location = useLocation();
  const a = state.data;
  usePageTitle(a ? `Sale agreement ${a.agreement_no} - ${a.buyer_name}` : "Sale agreement", biz.name);
  const back = () => (location.key !== "default" ? navigate(-1) : navigate(biz.to("/agreements")));

  return (
    <>
      <PageHeader title={a ? `Agreement ${a.agreement_no}` : "Sale agreement"}>
        <button type="button" className="btn" onClick={back}><Icon name="arrowLeft" size={18} />Back</button>
        <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={!a}>
          <Icon name="printer" size={18} />Print or save as PDF
        </button>
      </PageHeader>
      <Loaded state={state} blocks={[200, 900]}>
        {(x) => (
          <div className="doc-page">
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
  const done = Object.keys(ROLES).filter((r) => a.signatures[r]).length;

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
      toast.success("Link copied. Send it to the buyer.");
    } catch {
      setError("The browser wouldn't copy the link. Select it and copy it yourself.");
    }
  }
  const first = a.data.buyer.name.split(" ")[0];
  const message = `Hello ${first}, here is the sale agreement for your ${a.vehicle} from ${a.data.company?.name || biz.name} (${a.agreement_no}). ` +
    `Please read and sign it, and ask your witness to sign too: ${link}`;
  const phone = (a.data.buyer.phone || "").replace(/\D/g, "").replace(/^0/, "234");

  return (
    <div className="card share-card">
      <div className="share-status">
        <Icon name={!live ? "ban" : a.complete ? "checkCircle" : "clock"} size={20} />
        <span className="grow">
          {!live ? <>Void: {a.void_reason}</> : a.complete ? <b>Fully signed by all four parties.</b> : <>{done} of 4 signatures. Waiting for {Object.entries(ROLES).filter(([r]) => !a.signatures[r]).map(([, l]) => l.toLowerCase()).join(", ")}.</>}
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
                <span className="muted xsmall">{s ? `${s.name} · ${dateTime(s.signed_at)} · ${s.signed_from.startsWith("link") ? "on the link" : s.signed_from}` : role === "seller" ? "Sign here for Felsmart" : "Not signed yet"}</span>
              </span>
              {live && !s ? <button type="button" className="btn btn-sm" onClick={() => setSigning(role)}>{role === "seller" ? "Sign" : "Sign in person"}</button> : null}
              {live && s ? (
                <button type="button" className={`btn btn-ghost btn-sm${sure === role ? " btn-confirm" : ""}`} disabled={!!busy}
                  onClick={confirm(role, () => post(role, "/unsign", { role }, `${label}'s signature removed.`))}>
                  {sure === role ? "Click again to remove" : "Remove"}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>

      {live ? (
        <>
          <div className="share-link">
            <input className="input sm mono" value={link} readOnly aria-label="Signing link" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-sm" onClick={copy}><Icon name="clipboard" size={16} />Copy</button>
            <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/${phone.length >= 10 ? phone : ""}?text=${encodeURIComponent(message)}`}>
              <Icon name="phone" size={16} />WhatsApp
            </a>
            <a className="btn btn-sm" href={link} target="_blank" rel="noreferrer"><Icon name="arrowRight" size={16} />Open</a>
          </div>
          <p className="muted xsmall">The buyer and both witnesses can sign on this link. Felsmart signs here, as seller.</p>
          <div className="between wrap">
            <Toggle checked={a.allow_download} label="Buyer can download it (PDF, PNG, JPG)" small
              onChange={(on) => post("download", "/download", { allow: on }, on ? "The buyer can download this agreement." : "Downloads turned off for this agreement.")} />
            <div className="row wrap">
              <button type="button" className={`btn btn-ghost btn-sm${sure === "relink" ? " btn-confirm" : ""}`} disabled={!!busy}
                onClick={confirm("relink", () => post("relink", "/new-link", {}, "New link made. The old one no longer works."))}>
                {busy === "relink" ? <Spinner /> : <Icon name="refresh" size={16} />}{sure === "relink" ? "Click again: the old link stops working" : "New link"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setVoiding(true)}><Icon name="ban" size={16} />Void</button>
            </div>
          </div>
        </>
      ) : null}
      <FormError>{error}</FormError>

      {signing ? (
        <Dialog title={`Sign as ${ROLES[signing].toLowerCase()}`} onClose={() => setSigning(null)} width={620} closeOnOutside={false}>
          {signing !== "seller" ? <p className="muted small" style={{ marginBottom: 14 }}>Hand this device to {signing === "buyer" ? "the buyer" : ROLES[signing]} to sign.</p> : null}
          <AgreementSignForm role={signing} a={a} onCancel={() => setSigning(null)} onSubmit={async (body) => {
            await api.post(biz.api(`/agreements/${a.id}/sign`), body);
            toast.success(`Signed by ${body.name}.`);
            setSigning(null);
            await onDone();
          }} />
        </Dialog>
      ) : null}
      {voiding ? (
        <Dialog title={`Void ${a.agreement_no}`} onClose={() => setVoiding(false)}>
          <VoidForm what="Agreement" post={biz.api(`/agreements/${a.id}/void`)}
            warning="The link will show it as cancelled and it can't be signed. The vehicle can then get a new agreement."
            onCancel={() => setVoiding(false)} onDone={() => { setVoiding(false); onDone(); }} />
        </Dialog>
      ) : null}
    </div>
  );
}
