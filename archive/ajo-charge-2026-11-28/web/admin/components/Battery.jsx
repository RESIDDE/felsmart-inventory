// Battery levels. Staff type the car's battery % when a charge starts and again when it ends;
// the charge costs (battery % added) x (price per 1%). Free charges cost nothing.
import { useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { FormError, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { chargeCost, naira, parsePct, perPct } from "../../shared/lib/format.js";
import Dialog from "./Dialog.jsx";

const FREE = new Set(["free", "reward"]);

/** A battery % field with a % sign, optional quick-pick buttons and an inline error. */
export function BatteryInput({ id, label, value, onChange, min = 0, max = 100, quick, hint, autoFocus = false }) {
  const n = parsePct(value, min, max);
  const invalid = value !== "" && n == null;
  const hintId = `${id}-hint`;
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className={`pct-input${invalid ? " invalid" : ""}`}>
        <input id={id} className="input" inputMode="numeric" autoComplete="off" maxLength={3} placeholder={`${min}–${max}`}
          value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} autoFocus={autoFocus}
          aria-invalid={invalid} aria-describedby={hintId} />
        <span className="pct-suffix" aria-hidden="true">%</span>
      </div>
      {quick ? (
        <div className="choice-row" role="group" aria-label={`Quick ${label.toLowerCase()}`}>
          {quick.filter((q) => q >= min && q <= max).map((q) => (
            <button key={q} type="button" className={`choice${n === q ? " on" : ""}`} aria-pressed={n === q}
              onClick={() => onChange(String(q))}>{q === 100 ? "Full (100%)" : `${q}%`}</button>
          ))}
        </div>
      ) : null}
      <span id={hintId} className={`field-hint${invalid ? " bad" : ""}`}>
        {invalid ? `Enter a whole number from ${min} to ${max}.` : hint}
      </span>
    </div>
  );
}

/** Ask for the battery level now, show what the charge costs, then end it. */
export function EndChargeForm({ bay, startPct, rate, mode, onEnded, onCancel, autoFocus = false }) {
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const start = startPct ?? 0;
  const free = FREE.has(mode);
  const endN = parsePct(end, start, 100);
  const cost = endN == null ? null : chargeCost(start, endN, free ? 0 : rate);

  async function submit(e) {
    e.preventDefault();
    if (endN == null) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.post(`/api/admin/chargers/${bay}/end`, { end_pct: endN });
      await onEnded(result);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const label = endN == null ? "Enter the battery level"
    : free ? `End free charge at ${endN}%`
      : mode === "tab" ? `End charge · ${naira(cost)} on Crew Tab`
        : `End charge · collect ${naira(cost)}`;

  return (
    <form className="form" onSubmit={submit}>
      <FormError>{error}</FormError>
      <BatteryInput id={`end-pct-${bay}`} label="Battery now" value={end} onChange={setEnd} min={start} max={100}
        quick={[80, 90, 100]} autoFocus={autoFocus} hint={`Started at ${start}%. Read it from the car's dashboard.`} />
      <dl className="charge-estimate" aria-live="polite">
        <div><dt>Battery added</dt><dd className="num">{endN == null ? "–" : `+${endN - start}%`}</dd></div>
        <div><dt>Price</dt><dd className="num">{free ? "Free charge" : perPct(rate)}</dd></div>
        <div className="total">
          <dt>{free ? "To pay" : mode === "tab" ? "On Crew Tab" : "To collect"}</dt>
          <dd className="num">{free ? naira(0) : cost == null ? "–" : naira(cost)}</dd>
        </div>
      </dl>
      <button className="btn btn-dark btn-lg btn-block" type="submit" disabled={busy || endN == null}>
        {busy ? <Spinner /> : <Icon name="check" size={18} />}{label}
      </button>
      {onCancel ? <button type="button" className="btn btn-ghost btn-block" onClick={onCancel} disabled={busy}>Cancel</button> : null}
    </form>
  );
}

export function EndChargeDialog({ bay, who, startPct, rate, mode, onClose, onEnded }) {
  return (
    <Dialog title={`End charge · Bay ${bay}`} onClose={onClose} width={440}>
      {who ? <p className="small ink-2">{who}</p> : null}
      <EndChargeForm bay={bay} startPct={startPct} rate={rate} mode={mode} autoFocus onCancel={onClose}
        onEnded={async (result) => { await onEnded(result); onClose(); }} />
    </Dialog>
  );
}

/** One line about an ended charge, for toasts and confirmation screens. */
export function endedText(r) {
  const range = `${r.start_pct}% → ${r.end_pct}% (+${r.gained}%)`;
  if (FREE.has(r.mode)) return `${range} · free, nothing to pay`;
  if (r.mode === "tab") return `${range} · ${naira(r.amount)} on Crew Tab, due by 11:59 pm`;
  return `${range} · collect ${naira(r.amount)}`;
}
