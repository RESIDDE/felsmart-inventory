// The link the parties open to read and sign an agreement: /a/felsmart/<link>. No sign-in: the link is the key.
// Everyone but Felsmart signs here (each once): the buyer, the owner on a transfer, and both witnesses. Felsmart signs
// in the app. Downloads when Felsmart allows them.
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useParams } from "react-router-dom";
import Icon from "../../shared/components/Icon.jsx";
import { PageLoader } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { dateTime } from "../../shared/lib/format.js";
import { usePageTitle } from "../../shared/lib/hooks.js";
import { BUSINESSES } from "../index.js";
import { BizProvider } from "../../app/business.jsx";
import BizMark from "../../app/components/BizMark.jsx";
import { Downloads } from "../../app/components/Signing.jsx";
import AgreementPaper from "./AgreementPaper.jsx";
import { AS, kindOf } from "./agreementKinds.js";
import AgreementSignForm from "./AgreementSignForm.jsx";

// Only Felsmart makes these agreements.
export default function AgreementSign() {
  const { biz, token } = useParams();
  if (biz !== "felsmart") return <Broken title="This link isn't complete">Check that you opened the whole link you were sent.</Broken>;
  return <BizProvider biz={BUSINESSES.felsmart}><SignPage biz={BUSINESSES.felsmart} token={token} /></BizProvider>;
}

function SignPage({ biz, token }) {
  const url = `/api/${biz.key}/public/agreements/${token}`;
  const [state, setState] = useState({ loading: true });
  const [signing, setSigning] = useState(null);
  const [thanks, setThanks] = useState("");
  const load = useCallback(async () => {
    try { setState({ data: await api.get(url) }); } catch (error) { setState({ error }); }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  useLayoutEffect(() => {
    document.documentElement.dataset.biz = biz.key;
  }, [biz]);

  const a = state.data;
  usePageTitle(a ? `${kindOf(a).title} ${a.agreement_no}` : "Agreement", a?.data?.company?.name || biz.name);

  if (state.loading) return <div className="rs-page"><PageLoader blocks={[90, 900]} /></div>;
  if (state.error) {
    return <Broken title="This agreement can't be opened">{state.error.status === 404 ? "This link doesn't work any more. Ask Felsmart to send you a new one." : state.error.message}</Broken>;
  }

  const company = a.data.company?.name || biz.name;
  const kind = kindOf(a);
  const ROLES = kind.roles;
  const total = Object.keys(ROLES).length;
  const live = a.status === "active";
  const waiting = Object.keys(ROLES).filter((r) => !a.signatures[r]);
  const transfer = kind.key === "transfer";
  return (
    <div className="rs-page">
      <header className="rs-head">
        <div className="rs-brand"><BizMark biz={biz} size={30} /><div><b>{company}</b><span>{kind.title} {a.agreement_no}</span></div></div>
        {a.allow_download ? (
          <Downloads name={`${kind.title} ${a.agreement_no}`} title={`${kind.title} ${a.agreement_no}`}>
            <AgreementPaper a={a} full />
          </Downloads>
        ) : null}
      </header>

      {!live ? (
        <div className="void-note"><Icon name="ban" size={18} /><span>{company} cancelled this agreement, so it can't be signed.</span></div>
      ) : a.complete ? (
        <div className="notice rs-note good"><Icon name="checkCircle" size={18} /><span>{transfer ? "Signed by everyone: the owner, the buyer, Felsmart and both witnesses." : "Signed by everyone: the seller, the buyer and both witnesses."}</span></div>
      ) : (
        <div className="notice rs-note"><Icon name="info" size={18} />
          <span>{thanks || (transfer
            ? `${company} has sent you this agreement to transfer the ${a.vehicle} from ${a.data.owner.name} to ${a.data.buyer.name}. Read it, then sign at the bottom of the page. The other party and the witnesses can sign here too.`
            : `${company} has sent you this agreement for the ${a.vehicle}. Read it, then sign at the bottom of the page. Your witnesses can sign here too.`)}</span></div>
      )}

      <div className="rs-paper"><AgreementPaper a={a} /></div>

      {live ? (
        <section className="card rs-sign">
          <div className="card-head"><h2>Signatures</h2><span className="muted small">{total - waiting.length} of {total} signed</span></div>
          <ul className="agr-parties">
            {Object.entries(ROLES).map(([role, label]) => {
              const s = a.signatures[role];
              return (
                <li key={role} className={s ? "on" : ""}>
                  <span className="agr-party-sig">{s ? <img src={s.signature} alt="" /> : <Icon name="edit" size={18} />}</span>
                  <span className="stack-sm grow">
                    <b>{label}{a.data[role]?.name ? ` · ${a.data[role].name}` : ""}</b>
                    <span className="muted xsmall">{s ? `Signed by ${s.name} on ${dateTime(s.signed_at)}` : role === kind.staff ? `${company} signs this` : "Not signed yet"}</span>
                  </span>
                  {!s && role !== kind.staff && signing !== role ? (
                    <button type="button" className={`btn btn-sm${["buyer", "owner"].includes(role) ? " btn-primary" : ""}`} onClick={() => setSigning(role)}>
                      Sign as {AS[role]}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {signing ? (
            <div className="agr-sign-here">
              <h3>Sign as {AS[signing]}</h3>
              {signing.startsWith("witness") ? <p className="muted small">A witness is someone who saw the agreement signed, other than {transfer ? "the owner and the buyer" : "the buyer and the seller"}.</p> : null}
              <AgreementSignForm key={signing} role={signing} a={a} onCancel={() => setSigning(null)} onSubmit={async (body) => {
                try {
                  const r = await api.post(`${url}/sign`, body);
                  setState({ data: r.agreement });
                  setSigning(null);
                  setThanks(`Thank you, ${body.name}. Your signature has been added.`);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                } catch (e) {
                  if (e.status === 409) load();
                  throw e;
                }
              }} />
            </div>
          ) : null}
        </section>
      ) : null}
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
