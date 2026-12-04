import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthLayout from "../../shared/components/AuthLayout.jsx";
import Icon from "../../shared/components/Icon.jsx";
import { FormError, SecretInput, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { usePageTitle } from "../../shared/lib/hooks.js";

export default function SignIn() {
  usePageTitle("Staff sign in", "Ajo Charge Admin");
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(null);

  useEffect(() => {
    api.get("/api/admin/me").then(() => navigate("/", { replace: true })).catch(() => {});
    api.get("/api/public/demo-accounts").then((d) => d.enabled && d.admin && setDemo(d.admin)).catch(() => {});
  }, [navigate]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.post("/api/admin/login", { email, password });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      heading="Run the station."
      text="Chargers, crews, the Crew Tab ledger and the waiting list, live."
      points={["See every bay at a glance", "Settle overdue tabs in one tap", "Place new drivers into crews"]}
      topRight={<a className="btn btn-ghost btn-sm" href="/driver/signin">Driver sign in</a>}
    >
      <div className="stack" style={{ gap: 8 }}>
        <span className="eyebrow">Admin dashboard</span>
        <h1>Staff sign in</h1>
        <p className="muted">For Felsmart station staff only.</p>
      </div>

      <form className="form" onSubmit={submit} noValidate>
        <FormError>{error}</FormError>
        <label className="field">
          <span className="field-label">Email</span>
          <input className="input" type="email" autoComplete="username" value={email}
            onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <SecretInput value={password} onChange={setPassword} autoComplete="current-password" required />
        </label>
        <button className="btn btn-dark btn-lg btn-block" type="submit" disabled={busy}>
          {busy ? <Spinner /> : null}Sign in
        </button>
      </form>

      {demo ? (
        <div className="auth-demo">
          <div className="row small strong"><Icon name="info" size={16} />Demo staff account</div>
          <span className="muted small">
            {demo.email} · {demo.password}. Set your own with AJO_ADMIN_EMAIL and AJO_ADMIN_PASSWORD before going live.
          </span>
          <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }}
            onClick={() => { setEmail(demo.email); setPassword(demo.password); setError(""); }}>
            Fill in demo account
          </button>
        </div>
      ) : null}
    </AuthLayout>
  );
}
