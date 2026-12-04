import { useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, FormError, SecretInput, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { phone } from "../../shared/lib/format.js";
import { usePageTitle } from "../../shared/lib/hooks.js";
import { ChargeList } from "../components/Cards.jsx";
import { useDriver } from "../session.jsx";

export default function Account() {
  usePageTitle("Account", "Ajo Charge Driver");
  const d = useDriver();
  const p = d.driver;

  return (
    <>
      <h1 className="sr-only">Account</h1>
      <div className="d-grid">
        <div className="d-col">
          <section className="card" aria-label="Profile">
            <div className="row" style={{ gap: 14, marginBottom: 20 }}>
              <Avatar initials={p.initials} tone="ink" size={56} />
              <div className="stack-sm">
                <h2 className="title" style={{ fontSize: 20 }}>{p.name}</h2>
                <span className="muted small">{p.crew ? `${p.crew} · joined ${p.joined}` : "On the waiting list"}</span>
              </div>
            </div>
            <dl className="kv">
              <dt>Phone</dt><dd>{phone(p.phone)}</dd>
              <dt>Plate number</dt><dd>{p.plate}</dd>
              <dt>Area</dt><dd>{p.area || "Not set"}</dd>
              <dt>Registered</dt><dd>{p.registered}</dd>
            </dl>
            <p className="muted xsmall" style={{ marginTop: 16 }}>To change these details, speak to an attendant at the station.</p>
          </section>

          <ChangePin />

          <section className="card between" aria-label="Sign out">
            <div className="stack-sm">
              <b>Sign out</b>
              <span className="muted small">You'll need your phone number and PIN to sign back in.</span>
            </div>
            <button className="btn" type="button" onClick={d.signOut}><Icon name="logout" size={18} />Sign out</button>
          </section>
        </div>
        <div className="d-col">
          <ChargeList charges={d.charges} title="Charging history" />
        </div>
      </div>
    </>
  );
}

function ChangePin() {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const digits = (v) => v.replace(/\D/g, "").slice(0, 4);

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (next.length !== 4) return setError("Your new PIN must be 4 digits.");
    if (next !== confirm) return setError("The new PINs don't match.");
    setBusy(true);
    try {
      await api.post("/api/driver/pin", { current_pin: current, new_pin: next });
      toast.success("PIN changed.");
      setCurrent(""); setNext(""); setConfirm("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="pin-h">
      <div className="card-head"><h2 id="pin-h">Change your PIN</h2></div>
      <form className="form" onSubmit={submit} noValidate>
        <FormError>{error}</FormError>
        <label className="field">
          <span className="field-label">Current PIN</span>
          <SecretInput value={current} onChange={(v) => setCurrent(digits(v))} reveal="PIN" inputMode="numeric"
            autoComplete="current-password" maxLength={4} required />
        </label>
        <div className="form-grid">
          <label className="field">
            <span className="field-label">New PIN</span>
            <SecretInput value={next} onChange={(v) => setNext(digits(v))} reveal="PIN" inputMode="numeric"
              autoComplete="new-password" maxLength={4} required />
          </label>
          <label className="field">
            <span className="field-label">Repeat new PIN</span>
            <SecretInput value={confirm} onChange={(v) => setConfirm(digits(v))} reveal="PIN" inputMode="numeric"
              autoComplete="new-password" maxLength={4} required />
          </label>
        </div>
        <div>
          <button className="btn btn-dark" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Change PIN</button>
        </div>
      </form>
    </section>
  );
}
