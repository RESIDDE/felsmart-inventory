// The customer's page for a receipt sent to them to sign: /r/<business>/<link>. No sign-in: the link is the key.
// It shows the receipt exactly as it was issued (the same paper staff print), a box to sign it once, and, when the
// business allows it, downloads as PDF, PNG or JPG.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { FormError, PageLoader, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { dateTime } from "../../shared/lib/format.js";
import { usePageTitle } from "../../shared/lib/hooks.js";
import { BUSINESSES } from "../../businesses/index.js";
import { BizProvider } from "../business.jsx";
import BizMark from "../components/BizMark.jsx";
import DocumentPaper from "../components/DocumentPaper.jsx";
import { Downloads, SignaturePad } from "../components/Signing.jsx";

export default function ReceiptSign() {
  const { biz, token } = useParams();
  const config = BUSINESSES[biz];
  if (!config) return <Broken title="This link isn't complete">Check that you opened the whole link you were sent.</Broken>;
  return <BizProvider biz={config}><SignPage biz={config} token={token} /></BizProvider>;
}

function SignPage({ biz, token }) {
  const url = `/api/${biz.key}/public/receipts/${token}`;
  const [state, setState] = useState({ loading: true });
  const load = useCallback(async () => {
    try { setState({ data: await api.get(url) }); } catch (error) { setState({ error }); }
  }, [url]);
  useEffect(() => { load(); }, [load]);

  useLayoutEffect(() => {
    document.documentElement.dataset.biz = biz.key;
    const icon = document.querySelector('link[rel="icon"]');
    if (icon && biz.mark) { icon.href = biz.mark.src; icon.type = "image/png"; }
  }, [biz]);

  const doc = state.data?.document;
  const share = state.data?.share;
  usePageTitle(doc ? `Receipt ${doc.number}` : "Receipt", doc?.data?.company?.name || biz.name);

  if (state.loading) return <div className="rs-page"><PageLoader blocks={[90, 700]} /></div>;
  if (state.error) {
    return <Broken title="This receipt can't be opened">{state.error.status === 404 ? "This link doesn't work any more. Ask the business to send you a new one." : state.error.message}</Broken>;
  }

  const company = doc.data.company?.name || biz.name;
  const isVoid = doc.status === "void";
  return (
    <div className="rs-page">
      <header className="rs-head">
        <div className="rs-brand"><BizMark biz={biz} size={30} /><div><b>{company}</b><span>Receipt {doc.number}</span></div></div>
        {share.allow_download ? <ReceiptDownloads doc={doc} share={share} /> : null}
      </header>

      {isVoid ? (
        <div className="void-note"><Icon name="ban" size={18} /><span>{company} cancelled this receipt, so it can't be signed.</span></div>
      ) : share.signed ? (
        <div className="notice rs-note good"><Icon name="checkCircle" size={18} />
          <span>Signed by <b>{share.signed_name}</b> on {dateTime(share.signed_at)}. Thank you.</span></div>
      ) : (
        <div className="notice rs-note"><Icon name="info" size={18} />
          <span>{company} has sent you this receipt to confirm. Check it, then sign at the bottom of the page.</span></div>
      )}

      <div className="rs-paper"><DocumentPaper doc={doc} signed={share.signed ? share : null} /></div>

      {!share.signed && !isVoid ? <SignForm url={`${url}/sign`} name={doc.data.customer?.name || ""} onSigned={(data) => setState({ data })} /> : null}
      <p className="rs-foot">Sent by {company} using Felsmart Group ERP.</p>
    </div>
  );
}

function Broken({ title, children }) {
  return (
    <div className="rs-page">
      <div className="card rs-broken">
        <Icon name="alert" size={26} />
        <h1>{title}</h1>
        <p className="muted">{children}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- signing

function SignForm({ url, name: suggested, onSigned }) {
  const pad = useRef(null);
  const [drawn, setDrawn] = useState(false);
  const [name, setName] = useState(suggested);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    if (!drawn) return setError("Draw your signature in the box.");
    if (name.trim().length < 2) return setError("Type your full name.");
    if (!agree) return setError("Tick the box to confirm the receipt is correct.");
    setBusy(true);
    setError("");
    try {
      const r = await api.post(url, { name: name.trim(), signature: pad.current.toPng(), agree: true });
      onSigned({ document: r.document, share: r.share });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err.message);
      if (err.status === 409) window.location.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card rs-sign" onSubmit={submit}>
      <div className="card-head"><h2>Sign this receipt</h2></div>
      <FormError>{error}</FormError>
      <div className="field">
        <span className="field-label" id="sig-label">Your signature</span>
        <SignaturePad ref={pad} onChange={setDrawn} labelledBy="sig-label" />
        <div className="row between">
          <span className="field-hint">Use your finger, a stylus or the mouse.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => pad.current.clear()} disabled={!drawn}>Clear</button>
        </div>
      </div>
      <label className="field"><span className="field-label">Your full name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" /></label>
      <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        I confirm that this receipt is correct and I am signing it.</label>
      <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : <Icon name="check" size={18} />}Sign receipt</button>
      <p className="muted xsmall">Once signed, the receipt can't be signed again. The business sees your name, signature and the time you signed.</p>
    </form>
  );
}

// ---------------------------------------------------------------- downloads

function ReceiptDownloads({ doc, share }) {
  return (
    <Downloads name={`Receipt ${doc.number}`} title={share.signed ? `Receipt ${doc.number}, signed by ${share.signed_name}` : `Receipt ${doc.number}`}>
      <DocumentPaper doc={doc} signed={share.signed ? share : null} full />
    </Downloads>
  );
}
