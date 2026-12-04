// The "Customer" side of the Scan page: regular customers are found by phone number and
// earn a free charge after every few paid ones. Nothing here touches crews or Free Days.
import { useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, FormError, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { ordinal, parsePct, perPct, phone as fmtPhone, plural } from "../../shared/lib/format.js";
import { useStaff } from "../session.jsx";
import { BatteryInput, EndChargeForm, endedText } from "./Battery.jsx";
import { Panel } from "./common.jsx";
import { BayPicker, DoneView, StampDots, startLabel } from "./ScanParts.jsx";

export default function CustomerScan() {
  const staff = useStaff();
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function lookup(p) {
    setBusy(true);
    setError("");
    try {
      setResult(await api.post("/api/admin/customers/lookup", { phone: p }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function anonymous() {
    setBusy(true);
    setError("");
    try {
      const c = await api.get("/api/admin/chargers");
      setResult({ state: "anon", price: c.price.customer, idle_bays: c.bays.filter((b) => b.status === "idle").map((b) => b.id) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const reset = () => { setResult(null); setDone(null); setError(""); setPhone(""); };
  const finish = (summary) => { setResult(null); setDone({ ...summary, next: "Next customer" }); staff.refresh(); };

  let body;
  if (done) body = <DoneView done={done} onNext={reset} />;
  else if (result) body = <CustomerResult data={result} onFinish={finish} onCancel={reset} />;
  else {
    body = (
      <form className="customer-find" onSubmit={(e) => { e.preventDefault(); if (phone.trim()) lookup(phone); }}>
        <span className="customer-find-icon"><Icon name="phone" size={30} /></span>
        <h2 className="title">Customer's phone number</h2>
        <p className="muted small">Their phone number is their loyalty card. No app needed.</p>
        <FormError>{error}</FormError>
        <input className="input customer-phone" type="tel" inputMode="tel" autoComplete="off" placeholder="0803 123 4567"
          value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Customer's phone number" autoFocus />
        <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy || !phone.trim()}>
          {busy ? <Spinner /> : <Icon name="search" size={18} />}Find customer
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={anonymous} disabled={busy}>
          No phone number? Charge without rewards
        </button>
      </form>
    );
  }

  return (
    <div className="scan-layout">
      <section className="card scan-card" aria-live="polite">{body}</section>
      <div className="stack scan-side">
        <Panel title="Customer rewards" id="cust-how">
          <ol className="scan-steps">
            <li><b>1</b><span>Ask for the customer's phone number and type it in.</span></li>
            <li><b>2</b><span>Every <b>paid</b> charge adds a stamp. A full card gives them a <b>free charge</b>.</span></li>
            <li><b>3</b><span>Pick the bay and press the button. Crew drivers use their QR code instead.</span></li>
          </ol>
        </Panel>
      </div>
    </div>
  );
}

function CustomerResult({ data, onFinish, onCancel }) {
  const toast = useToast();
  const [bay, setBay] = useState(null);
  const [name, setName] = useState("");
  const [startPct, setStartPct] = useState("");
  const [busy, setBusy] = useState(false);
  const c = data.customer;
  const label = c ? c.name || fmtPhone(c.phone) : data.phone ? fmtPhone(data.phone) : "Walk-in customer";
  const startN = parsePct(startPct, 0, 99);
  const ready = !busy && bay && startN != null;

  async function run(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(e.message);
      setBusy(false);
    }
  }
  const start = (mode) => run(async () => {
    await api.post("/api/admin/charges", {
      charger_id: bay, mode, start_pct: startN, customer_phone: data.state === "anon" ? undefined : data.phone,
      customer_name: data.state === "new" ? name.trim() || undefined : undefined,
    });
    const stampsAfter = mode === "walkin" && data.state !== "anon" ? data.stamps + 1 : data.stamps;
    const earned = mode === "walkin" && data.state !== "anon" && stampsAfter >= data.every;
    onFinish({
      title: mode === "reward" ? "Free charge started" : "Charge started",
      sub: mode === "reward" ? `${label} · Bay ${bay} · from ${startN}%`
        : `${name.trim() || label} · Bay ${bay} · from ${startN}% · ${perPct(data.price)}, collect when it ends`
          + (data.state === "anon" ? "" : earned ? " · they've earned a free charge!" : ` · ${stampsAfter} of ${data.every} stamps`),
    });
  });
  const ended = (r) => onFinish({ title: "Charge ended", sub: `${label} · Bay ${data.charging.bay} · ${endedText(r)}` });

  if (data.state === "driver") {
    return (
      <div className="scan-result">
        <div className="scan-status driver-note">
          <span className="scan-status-icon"><Icon name="idcard" size={26} /></span>
          <div className="stack-sm"><b>Crew driver</b><span>This number belongs to {data.driver.name}. Scan their QR code on the Driver QR tab.</span></div>
        </div>
        <button type="button" className="btn btn-ghost btn-block" onClick={onCancel}>Back</button>
      </div>
    );
  }

  const status = data.state === "charging" ? { cls: "charging", icon: "bolt", title: "Already charging",
    sub: `Bay ${data.charging.bay} · from ${data.charging.start_pct ?? 0}% · ${data.charging.minutes} min so far · ${data.charging.label}` }
    : data.state === "reward" ? { cls: "free", icon: "gift", title: "Free charge ready",
      sub: data.reward.expires ? `Use by ${data.reward.expires}` : "Never expires" }
      : { cls: "paid", icon: "wallet", title: "Paid charge", sub: `${perPct(data.price)} · worked out when the charge ends` };

  return (
    <div className="scan-result">
      <div className="scan-driver">
        <Avatar initials={(c?.name || "C").split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase()} tone="ink" size={52} />
        <div className="stack-sm grow">
          <b className="scan-name">{data.state === "new" ? "New customer" : label}</b>
          <span className="muted small">
            {data.state === "anon" ? "No rewards without a phone number"
              : c ? `${fmtPhone(c.phone)} · ${plural(c.visits, "visit")}` : fmtPhone(data.phone)}
          </span>
        </div>
      </div>

      <div className={`scan-status ${status.cls}`}>
        <span className="scan-status-icon"><Icon name={status.icon} size={26} /></span>
        <div className="stack-sm"><b>{status.title}</b><span>{status.sub}</span></div>
      </div>

      {data.state !== "anon" ? (
        <div className="stamp-card">
          <StampDots stamps={data.stamps} every={data.every} />
          <span className="small ink-2">
            {data.state === "new" ? `Their ${ordinal(data.every)} paid charge earns a free one.`
              : `${data.stamps} of ${data.every} · ${plural(data.every - data.stamps, "more paid charge")} to a free one`}
          </span>
        </div>
      ) : null}

      {data.state === "new" ? (
        <label className="field">
          <span className="field-label">Name <span className="field-hint">(optional)</span></span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Amaka Obi" />
        </label>
      ) : null}

      {data.state === "charging" ? (
        <EndChargeForm bay={data.charging.bay} startPct={data.charging.start_pct} rate={data.charging.rate}
          mode={data.charging.mode} onEnded={ended} />
      ) : (
        <>
          <div className="stack" style={{ gap: 10 }}>
            <span className="field-label">Choose a bay</span>
            <BayPicker bays={data.idle_bays} value={bay} onChange={setBay} />
          </div>
          <BatteryInput id="cust-start-pct" label="Battery now" value={startPct} onChange={setStartPct} min={0} max={99}
            hint={`Read it from the car's dashboard. Paid charges are ${perPct(data.price)} of battery added.`} />
          {data.state === "reward" ? (
            <div className="stack" style={{ gap: 10 }}>
              <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!ready} onClick={() => start("reward")}>
                {busy ? <Spinner /> : <Icon name="gift" size={18} />}{startLabel(bay, startN, `Use free charge on Bay ${bay}`)}
              </button>
              <button type="button" className="btn btn-block" disabled={!ready} onClick={() => start("walkin")}>
                Pay {perPct(data.price)} and keep the free charge for later
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!ready} onClick={() => start("walkin")}>
              {busy ? <Spinner /> : <Icon name="bolt" size={18} />}{startLabel(bay, startN, `Start paid charge on Bay ${bay}`)}
            </button>
          )}
        </>
      )}
      <button type="button" className="btn btn-ghost btn-block" onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  );
}
