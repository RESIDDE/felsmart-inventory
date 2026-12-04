// Which of the business's bank accounts print on a new invoice or proforma: a switch to show them or not, and which
// ones when there are several. It starts with the accounts marked for that kind of document in Settings.
import { Link } from "react-router-dom";
import { useBiz } from "../business.jsx";
import { Toggle } from "./common.jsx";

/** The accounts a new document of this kind prints unless changed: those marked for it in Settings. */
export const defaultBanks = (accounts, kind) => (accounts || []).filter((a) => a.use.includes(kind)).map((a) => a.id);

export default function BankChooser({ accounts, kinds, kind, value, onChange }) {
  const biz = useBiz();
  const word = kind === "proforma" ? "proforma" : "invoice";
  if (!accounts.length) {
    return (
      <p className="muted small">
        No bank accounts yet, so the {word} won't say where to pay. <Link to={biz.to("/settings")}>Add them in Settings</Link>.
      </p>
    );
  }
  const on = value.length > 0;
  const fallback = defaultBanks(accounts, kind);
  const marked = (a) => (a.use.length ? `set for ${a.use.map((k) => kinds[k].toLowerCase()).join(" and ")}` : "not set for any document");
  return (
    <div className="bank-chooser">
      <Toggle checked={on} label={`Show bank account details on the ${word}`}
        onChange={(show) => onChange(show ? (fallback.length ? fallback : [accounts[0].id]) : [])} />
      {on ? (
        <ul className="bank-pick">
          {accounts.map((a) => {
            const picked = value.includes(a.id);
            const body = (
              <span className="stack-sm">
                <b>{a.bank_name} · <span className="num">{a.account_number}</span></b>
                <span className="small muted">{a.account_name}{accounts.length > 1 ? ` · ${marked(a)}` : ""}</span>
              </span>
            );
            return (
              <li key={a.id}>
                {accounts.length > 1 ? (
                  <label className={`bank-option${picked ? " on" : ""}`}>
                    <input type="checkbox" checked={picked}
                      onChange={() => onChange(picked ? value.filter((x) => x !== a.id) : accounts.map((x) => x.id).filter((x) => x === a.id || value.includes(x)))} />
                    {body}
                  </label>
                ) : <div className="bank-option on single">{body}</div>}
              </li>
            );
          })}
        </ul>
      ) : <span className="small muted">The {word} won't show any bank account.</span>}
    </div>
  );
}
