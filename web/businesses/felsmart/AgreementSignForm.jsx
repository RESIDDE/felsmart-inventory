// The form one person fills in to sign an agreement: Felsmart's signatory (the seller, or the agent on a transfer),
// the buyer, the owner (transfers), witness 1 or witness 2. Used on the staff page (signing in person) and on the link.
import { useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { FormError, Spinner } from "../../shared/components/ui.jsx";
import { SignaturePad } from "../../app/components/Signing.jsx";
import { AS, kindOf } from "./agreementKinds.js";

const CONFIRM = {
  seller: "I am authorised to sign this agreement for the seller, and I agree to its terms.",
  agent: "I am authorised to sign this agreement for Felsmart, as agent, and I agree to its terms.",
  buyer: "I have read this agreement, I have inspected the vehicle, and I agree to these terms.",
  owner: "I am the owner of this vehicle, I have read this agreement, and I agree to transfer it to the Buyer on these terms.",
  witness: "I saw the parties sign this agreement, and the details I've entered are true.",
};

export default function AgreementSignForm({ role, a, onSubmit, onCancel }) {
  const witness = role.startsWith("witness");
  const staff = role === kindOf(a).staff;
  const pad = useRef(null);
  const [drawn, setDrawn] = useState(false);
  const [f, setF] = useState({ name: a.data[role]?.name || "", occupation: "", address: "", phone: "" });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!drawn) return setError("Draw the signature in the box.");
    if (!agree) return setError("Tick the box to confirm.");
    setBusy(true);
    setError("");
    try {
      await onSubmit({ role, ...f, name: f.name.trim(), signature: pad.current.toPng(), agree: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form agr-form" onSubmit={submit}>
      <div className="form-grid">
        <label className="field"><span className="field-label">Full name</span>
          <input className="input sm" value={f.name} onChange={set("name")} maxLength={120} required autoComplete="name" /></label>
        {staff ? (
          <label className="field"><span className="field-label">Position</span>
            <input className="input sm" value={f.occupation} onChange={set("occupation")} maxLength={80} required placeholder="e.g. Sales manager" /></label>
        ) : witness ? (
          <label className="field"><span className="field-label">Occupation <span className="field-hint">(optional)</span></span>
            <input className="input sm" value={f.occupation} onChange={set("occupation")} maxLength={80} /></label>
        ) : null}
      </div>
      {witness ? (
        <div className="form-grid">
          <label className="field"><span className="field-label">Address</span>
            <input className="input sm" value={f.address} onChange={set("address")} maxLength={240} required autoComplete="street-address" /></label>
          <label className="field"><span className="field-label">Phone <span className="field-hint">(optional)</span></span>
            <input className="input sm" type="tel" value={f.phone} onChange={set("phone")} maxLength={40} autoComplete="tel" /></label>
        </div>
      ) : null}
      <div className="field">
        <span className="field-label" id={`sig-${role}`}>Signature of {AS[role]}</span>
        <SignaturePad ref={pad} onChange={setDrawn} labelledBy={`sig-${role}`} />
        <div className="row between">
          <span className="field-hint">Use a finger, a stylus or the mouse.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => pad.current.clear()} disabled={!drawn}>Clear</button>
        </div>
      </div>
      <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        {CONFIRM[witness ? "witness" : role]}</label>
      <FormError>{error}</FormError>
      <div className="row wrap">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : <Icon name="check" size={18} />}{staff ? "Sign" : `Sign as ${AS[role]}`}</button>
        {onCancel ? <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button> : null}
      </div>
    </form>
  );
}
