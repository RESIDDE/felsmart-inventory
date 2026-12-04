// Staff sign in, and creating an account. No email is sent or checked: a new account waits until someone who
// already uses the ERP approves it (Settings → Staff accounts). The very first account is approved at once.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthLayout from "../../shared/components/AuthLayout.jsx";
import Icon from "../../shared/components/Icon.jsx";
import { FormError, SecretInput, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { usePageTitle } from "../../shared/lib/hooks.js";

export default function SignIn() {
  const navigate = useNavigate();
  const [mode, setMode] = useState("signin");   // signin | signup | waiting
  const [f, setF] = useState({ name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState(null); // { open, first } from the server
  usePageTitle(mode === "signin" ? "Staff sign in" : "Create account");

  useEffect(() => {
    api.get("/api/me").then(() => navigate("/", { replace: true })).catch(() => {});
    api.get("/api/demo-account").then(setOptions).catch(() => setOptions({ open: false, first: false }));
  }, [navigate]);

  const set = (k) => (v) => setF((x) => ({ ...x, [k]: typeof v === "string" ? v : v.target.value }));
  const go = (m) => { setMode(m); setError(""); setF((x) => ({ ...x, password: "", confirm: "" })); };

  async function signIn(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      // With open sign-in the server lets an empty sign-in through as the first staff account.
      await api.post("/api/login", options?.open ? {} : { email: f.email, password: f.password });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function signUp(e) {
    e.preventDefault();
    setError("");
    if (f.password.length < 8) return setError("Use a password of at least 8 characters.");
    if (f.password !== f.confirm) return setError("The two passwords aren't the same.");
    setBusy(true);
    try {
      const r = await api.post("/api/signup", { name: f.name, email: f.email, password: f.password });
      if (r.approved) return navigate("/", { replace: true });
      setBusy(false);
      go("waiting");
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const heading = (
    <AuthHeading title={mode === "signup" ? "Create account" : mode === "waiting" ? "Account created" : "Staff sign in"}
      text={mode === "signup" ? (options?.first ? "You're the first: your account is ready to use as soon as it's made."
        : "Someone who already uses the ERP approves new accounts before they can sign in.")
        : mode === "waiting" ? "" : "For staff of the Felsmart group."} />
  );

  return (
    <AuthLayout
      heading="Run the group."
      text="Felsmart, FEL Sunny, FEL Agro and FEL Properties: stock, sales, invoices, receipts and expenses for each business, from one sign-in."
      points={["Switch between businesses in one tap", "Each company keeps its own records and letterhead", "Invoices and receipts numbered and archived"]}
    >
      {heading}

      {!options ? null : mode === "waiting" ? (
        <>
          <div className="auth-demo" role="status">
            <div className="row small strong"><Icon name="clock" size={16} />Waiting for approval</div>
            <span className="muted small">
              Your account for {f.email} is made. Ask someone who already uses the ERP to approve it in
              Settings → Staff accounts. Then sign in here with your email and password.
            </span>
          </div>
          <button type="button" className="btn btn-dark btn-lg btn-block" onClick={() => go("signin")}>Back to sign in</button>
        </>
      ) : mode === "signup" ? (
        <>
          <form className="form" onSubmit={signUp} noValidate>
            <FormError>{error}</FormError>
            <label className="field">
              <span className="field-label">Your name</span>
              <input className="input" autoComplete="name" value={f.name} onChange={set("name")} maxLength={80} required autoFocus />
            </label>
            <label className="field">
              <span className="field-label">Email</span>
              <input className="input" type="email" autoComplete="username" value={f.email} onChange={set("email")} maxLength={120} required />
            </label>
            <label className="field">
              <span className="field-label">Password <span className="field-hint">(8 characters or more)</span></span>
              <SecretInput value={f.password} onChange={set("password")} autoComplete="new-password" required />
            </label>
            <label className="field">
              <span className="field-label">Password again</span>
              <SecretInput value={f.confirm} onChange={set("confirm")} autoComplete="new-password" required />
            </label>
            <button className="btn btn-dark btn-lg btn-block" type="submit" disabled={busy}>
              {busy ? <Spinner /> : null}Create account
            </button>
          </form>
          <p className="auth-switch">Already have an account? <button type="button" className="link-btn" onClick={() => go("signin")}>Sign in</button></p>
        </>
      ) : (
        <>
          <form className="form" onSubmit={signIn} noValidate>
            <FormError>{error}</FormError>
            {!options.open ? (
              <>
                <label className="field">
                  <span className="field-label">Email</span>
                  <input className="input" type="email" autoComplete="username" value={f.email} onChange={set("email")} required />
                </label>
                <label className="field">
                  <span className="field-label">Password</span>
                  <SecretInput value={f.password} onChange={set("password")} autoComplete="current-password" required />
                </label>
              </>
            ) : null}
            <button className="btn btn-dark btn-lg btn-block" type="submit" disabled={busy} autoFocus={options.open}>
              {busy ? <Spinner /> : null}Sign in
            </button>
          </form>
          {!options.open ? (
            <p className="auth-switch">New here? <button type="button" className="link-btn" onClick={() => go("signup")}>Create an account</button></p>
          ) : null}
        </>
      )}
    </AuthLayout>
  );
}

function AuthHeading({ title, text }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span className="eyebrow">Felsmart Group ERP</span>
      <h1>{title}</h1>
      {text ? <p className="muted">{text}</p> : null}
    </div>
  );
}
