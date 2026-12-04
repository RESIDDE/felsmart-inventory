import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthLayout from "../../shared/components/AuthLayout.jsx";
import Icon from "../../shared/components/Icon.jsx";
import { FormError, SecretInput, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { phone as fmtPhone } from "../../shared/lib/format.js";
import { usePageTitle } from "../../shared/lib/hooks.js";

export default function SignIn() {
  usePageTitle("Driver sign in");
  const navigate = useNavigate();
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(null);

  useEffect(() => {
    // Already signed in? Go straight to the app.
    api.get("/api/driver/me").then(() => navigate("/", { replace: true })).catch(() => {});
    api.get("/api/public/demo-accounts").then((d) => d.enabled && setDemo(d)).catch(() => {});
  }, [navigate]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.post("/api/driver/login", { phone, pin });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  function pickDemo(value) {
    if (!value) return;
    setPhone(fmtPhone(value));
    setPin(demo.driver_pin);
    setError("");
  }

  const groups = demo ? [...new Set(demo.drivers.map((d) => d.crew))] : [];

  return (
    <AuthLayout
      heading="Charge with your crew."
      text="See your place in line, your crew's pot and your Crew Tab, all in one place."
      points={["Free Charge Days paid out from your crew pot", "Crew Tab: charge now, pay by midnight", "No interest, no fees"]}
      topRight={<a className="btn btn-ghost btn-sm" href="/admin/signin">Staff sign in</a>}
    >
      <div className="stack" style={{ gap: 8 }}>
        <span className="eyebrow">Driver app</span>
        <h1>Sign in</h1>
        <p className="muted">Use the phone number you registered with at the station and your 4-digit PIN.</p>
      </div>

      <form className="form" onSubmit={submit} noValidate>
        <FormError>{error}</FormError>
        <label className="field">
          <span className="field-label">Phone number</span>
          <input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="0803 123 4567"
            value={phone} onChange={(e) => setPhone(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field-label">PIN</span>
          <SecretInput value={pin} onChange={(v) => setPin(v.replace(/\D/g, "").slice(0, 4))} reveal="PIN"
            inputMode="numeric" autoComplete="current-password" placeholder="4 digits" maxLength={4} required />
        </label>
        <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>
          {busy ? <Spinner /> : null}Sign in
        </button>
      </form>

      <p className="auth-switch">
        New driver or forgot your PIN? Ask an attendant at the Felsmart station.
      </p>

      {demo ? (
        <div className="auth-demo">
          <div className="row small strong"><Icon name="info" size={16} />Sample data is loaded</div>
          <span className="muted small">Pick any sample driver to fill in their phone number. Every sample driver's PIN is {demo.driver_pin}.</span>
          <select className="select sm" defaultValue="" onChange={(e) => pickDemo(e.target.value)} aria-label="Sample driver">
            <option value="" disabled>Choose a sample driver…</option>
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {demo.drivers.filter((d) => d.crew === g).map((d) => (
                  <option key={d.phone} value={d.phone}>{d.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      ) : null}
    </AuthLayout>
  );
}
