import { useState } from "react";
import { useToast } from "../../shared/components/Toast.jsx";
import { EndChargeDialog, endedText } from "./Battery.jsx";
import { ActionButton, MODE_LABEL } from "./common.jsx";

/** Grid of charging bays. `compact` hides the buttons (used on the overview). */
export function BayGrid({ bays, compact = false, onDone }) {
  return (
    <div className={`bays${compact ? " compact" : ""}`}>
      {bays.map((b) => <Bay key={b.id} bay={b} compact={compact} onDone={onDone} />)}
    </div>
  );
}

function Bay({ bay: b, compact, onDone }) {
  const toast = useToast();
  const [ending, setEnding] = useState(false);
  let cls = b.status;
  let chip;
  let big;
  let who;
  let action = null;

  if (b.status === "charging") {
    cls = b.mode === "free" || b.mode === "reward" ? "free" : "charging";
    chip = MODE_LABEL[b.mode] || "Charging";
    big = `${b.minutes} min`;
    who = b.start_pct != null ? `${b.driver} · from ${b.start_pct}%` : b.driver;
    action = (
      <>
        <button type="button" className="btn btn-sm" onClick={() => setEnding(true)}>End charge</button>
        {ending ? (
          <EndChargeDialog bay={b.id} who={`${b.driver} · ${chip} · ${b.minutes} min so far`} startPct={b.start_pct}
            rate={b.rate} mode={b.mode} onClose={() => setEnding(false)}
            onEnded={async (r) => { toast.success(`Bay ${b.id} ended: ${endedText(r)}.`); await onDone?.(); }} />
        ) : null}
      </>
    );
  } else if (b.status === "idle") {
    chip = "Idle";
    big = "Ready";
    who = b.minutes != null ? `Idle ${b.minutes} min` : "Waiting for a car";
    action = (
      <ActionButton post={`/api/admin/chargers/${b.id}/status`} body={{ status: "offline", note: "Taken offline by staff" }}
        onDone={onDone} success={`Bay ${b.id} is offline.`} confirm="Take offline?">
        Set offline
      </ActionButton>
    );
  } else {
    chip = "Offline";
    big = "Out";
    who = b.note || "Out of service";
    action = (
      <ActionButton post={`/api/admin/chargers/${b.id}/status`} body={{ status: "idle" }} onDone={onDone}
        success={`Bay ${b.id} is back online.`}>
        Bring online
      </ActionButton>
    );
  }

  return (
    <article className={`bay ${cls}`} aria-label={`Bay ${b.id}: ${chip}${who ? `, ${who}` : ""}`}>
      <div className="between">
        <span className="bay-id">Bay {b.id}</span>
        <span className="bay-chip">{chip}</span>
      </div>
      <span className="bay-big num">{big}</span>
      <span className="bay-who">{who}</span>
      {compact ? null : <div className="bay-action">{action}</div>}
    </article>
  );
}

export function baySummary(bays) {
  const c = { charging: 0, idle: 0, offline: 0 };
  bays.forEach((b) => { c[b.status] += 1; });
  return c;
}
