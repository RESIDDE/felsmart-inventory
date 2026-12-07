// Staff sign in with the username (or email) and password the admin gave them. Nobody makes their own account:
// the admin creates every login in Settings → Staff accounts.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthLayout from "../../shared/components/AuthLayout.jsx";
import { FormError, SecretInput, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { usePageTitle } from "../../shared/lib/hooks.js";

export default function SignIn() {
  const navigate = useNavigate();
  const [f, setF] = useState({ login: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState(null); // { open } from the server
  usePageTitle("Staff sign in");

  useEffect(() => {
    api.get("/api/me").then(() => navigate("/", { replace: true })).catch(() => {});
    api.get("/api/demo-account").then(setOptions).catch(() => setOptions({ open: false }));
  }, [navigate]);

  const set = (k) => (v) => setF((x) => ({ ...x, [k]: typeof v === "string" ? v : v.target.value }));

  async function signIn(e) {
    e.preventDefault();
    setError("");
    if (!options?.open && (!f.login.trim() || !f.password)) return setError("Enter your username and password.");
    setBusy(true);
    try {
      // With open sign-in the server lets an empty sign-in through as the first admin.
      // `email` too: an API from before usernames only reads that (it accepts an email address there).
      await api.post("/api/login", options?.open ? {} : { login: f.login.trim(), email: f.login.trim(), password: f.password });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      heading="Run the group."
      text="Felsmart, Felsunny Technology Ltd, FEL Agro and FEL Properties: stock, sales, invoices, receipts and expenses for each business, from one sign-in."
      points={["Switch between businesses in one tap", "Each company keeps its own records and letterhead", "Invoices and receipts numbered and archived"]}
    >
      <AuthHeading title="Staff sign in" text="Use the username and password your admin gave you." />
      {!options ? null : (
        <>
          <form className="form" onSubmit={signIn} noValidate>
            <FormError>{error}</FormError>
            {!options.open ? (
              <>
                <label className="field">
                  <span className="field-label">Username or email</span>
                  <input className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    value={f.login} onChange={set("login")} required autoFocus />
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
          <p className="auth-switch">No login yet, or forgot your password? Ask your admin.</p>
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
