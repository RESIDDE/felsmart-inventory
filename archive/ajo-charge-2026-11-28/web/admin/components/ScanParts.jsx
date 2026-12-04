// Pieces shared by the driver and customer scan screens.
import Icon from "../../shared/components/Icon.jsx";

export function DoneView({ done, onNext }) {
  return (
    <div className="scan-done">
      <span className="scan-done-icon"><Icon name="check" size={34} strokeWidth={2.4} /></span>
      <h2>{done.title}</h2>
      <p>{done.sub}</p>
      <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onNext}>
        <Icon name="scan" size={18} />{done.next || "Scan next driver"}
      </button>
    </div>
  );
}

/** Start-button text: says what is still missing (a bay, the battery level) before it says what it does. */
export function startLabel(bay, startPct, ready) {
  if (!bay) return "Choose a bay to start";
  if (startPct == null) return "Enter the battery level to start";
  return `${ready} at ${startPct}%`;
}

export function BayPicker({ bays, value, onChange }) {
  if (!bays.length) return <span className="muted small">No free bay right now. End a charge on the Chargers page first.</span>;
  return (
    <div className="bay-picker" role="radiogroup" aria-label="Bay">
      {bays.map((b) => (
        <button key={b} type="button" role="radio" aria-checked={value === b}
          className={`bay-pick${value === b ? " on" : ""}`} onClick={() => onChange(b)}>
          {b}
        </button>
      ))}
    </div>
  );
}

/** A loyalty card: one dot per paid charge toward the next free one. */
export function StampDots({ stamps, every }) {
  return (
    <div className="stamps" role="img" aria-label={`${stamps} of ${every} paid charges toward a free charge`}>
      {Array.from({ length: every }, (_, i) => (
        <span key={i} className={i < stamps ? "on" : ""}>{i < stamps ? <Icon name="bolt" size={14} strokeWidth={2.4} /> : null}</span>
      ))}
      <span className="stamps-gift"><Icon name="gift" size={16} /></span>
    </div>
  );
}
