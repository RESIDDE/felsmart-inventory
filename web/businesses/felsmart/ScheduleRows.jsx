// The dates a buyer agrees to pay a balance by: one row per payment (date, amount, note), adding up to the balance.
// Used by both kinds of agreement form. `rows`: [{ due_on, amount (text as typed), label }].
import Icon from "../../shared/components/Icon.jsx";
import { naira } from "../../shared/lib/format.js";
import MoneyInput from "../../shared/components/MoneyInput.jsx";

export const amountOf = (x) => parseInt(String(x ?? "").replace(/[^\d]/g, ""), 10) || 0;

export default function ScheduleRows({ rows, onChange, balance, min, hint }) {
  const put = (i, k) => (e) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: typeof e === "string" ? e : e.target.value } : r)));
  const add = () => {
    const left = balance - rows.reduce((t, r) => t + amountOf(r.amount), 0);
    onChange([...rows, { due_on: "", amount: left > 0 ? String(left) : "", label: "" }]);
  };
  const gap = balance - rows.reduce((t, r) => t + amountOf(r.amount), 0);
  return (
    <div className="field">
      <span className="field-label">When the buyer will pay the balance <span className="field-hint">({hint || "printed on the agreement; the buyer agrees to these dates by signing"})</span></span>
      <div className="agr-sched">
        {rows.map((r, i) => (
          <div key={i} className="agr-sched-row">
            <span className="agr-sched-n">{i + 1}</span>
            <input className="input sm" type="date" value={r.due_on} min={min} onChange={put(i, "due_on")} aria-label={`Payment ${i + 1}: date due`} required />
            <MoneyInput value={r.amount} onChange={put(i, "amount")} placeholder="Amount (₦)" aria-label={`Payment ${i + 1}: amount`} required />
            <input className="input sm" value={r.label} onChange={put(i, "label")} maxLength={60} placeholder="Note, e.g. Instalment 1" aria-label={`Payment ${i + 1}: note`} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={`Remove payment ${i + 1}`}><Icon name="x" size={16} /></button>
          </div>
        ))}
      </div>
      <div className="row wrap" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn btn-sm" onClick={add}><Icon name="plus" size={16} />Add a payment date</button>
        <span className={`small ${gap ? "agr-gap" : "muted"}`}>
          {gap === 0 ? `Adds up to the balance, ${naira(balance)}` : gap > 0 ? `${naira(gap)} of the balance has no date yet` : `${naira(-gap)} more than the balance`}
        </span>
      </div>
    </div>
  );
}
