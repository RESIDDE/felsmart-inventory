import { useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, FormError, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { naira, parsePct, perPct, phone as fmtPhone, plural } from "../../shared/lib/format.js";
import { usePageTitle } from "../../shared/lib/hooks.js";
import Scanner from "../components/Scanner.jsx";
import CustomerScan from "../components/CustomerScan.jsx";
import { BatteryInput, EndChargeForm, endedText } from "../components/Battery.jsx";
import { BayPicker, DoneView, startLabel } from "../components/ScanParts.jsx";
import { PageHeader, Panel, Segmented } from "../components/common.jsx";
import { useStaff } from "../session.jsx";

export default function Scan() {
  usePageTitle("Scan", "Ajo Charge Admin");
  const [mode, setMode] = useState("driver");
  return (
    <>
      <PageHeader title="Scan QR code" />
      <div className="scan-tabs">
        <Segmented label="Who is charging?" value={mode} onChange={setMode} options={[
          { value: "driver", label: "Driver QR" },
          { value: "customer", label: "Customer" },
        ]} />
      </div>
      {mode === "driver" ? <DriverScan /> : <CustomerScan />}
    </>
  );
}

/** Crew drivers: scan the QR code from their app (or find them by phone). */
function DriverScan() {
  const staff = useStaff();
  const [result, setResult] = useState(null);   // what the server says about the scanned driver
  const [done, setDone] = useState(null);       // confirmation after an action
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [phone, setPhone] = useState("");
  const [camera, setCamera] = useState("starting");

  async function lookup(body) {
    setBusy(true);
    setError("");
    try {
      const r = await api.post("/api/admin/scan", body);
      setResult(r);
      setDone(null);
      if (navigator.vibrate) navigator.vibrate(60);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const reset = () => { setResult(null); setDone(null); setError(""); setPhone(""); };
  const finish = (summary) => { setResult(null); setDone(summary); staff.refresh(); };

  let body;
  if (done) {
    body = <DoneView done={done} onNext={reset} />;
  } else if (result) {
    body = <ScanResult data={result} onFinish={finish} onRefresh={() => lookup({ driver_id: result.driver.id })} onCancel={reset} />;
  } else {
    body = (
      <>
        <Scanner onCode={(text) => lookup({ token: text })} paused={busy || !!error} onStatus={setCamera} />
        <div className="scan-hint">
          {busy ? <span className="row"><Spinner />Checking…</span>
            : error ? (
              <div className="stack" style={{ gap: 10, width: "100%" }}>
                <FormError>{error}</FormError>
                <button className="btn btn-block" type="button" onClick={() => setError("")}><Icon name="scan" size={18} />Scan again</button>
              </div>
            ) : camera === "ready" ? <span>Point the camera at the driver's QR code</span>
              : camera === "starting" ? null : <span>You can still find the driver by phone number.</span>}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="scan-layout">
        <section className="card scan-card" aria-live="polite">{body}</section>

        <div className="stack scan-side">
          <Panel title="No QR code?" id="lookup">
            <form className="form" onSubmit={(e) => { e.preventDefault(); if (phone.trim()) lookup({ phone }); }}>
              <label className="field">
                <span className="field-label">Driver's phone number</span>
                <input className="input" type="tel" inputMode="tel" placeholder="0803 123 4567" value={phone}
                  onChange={(e) => setPhone(e.target.value)} />
              </label>
              <button className="btn" type="submit" disabled={busy || !phone.trim()}>Find driver</button>
            </form>
          </Panel>
          <Panel title="How it works" id="how-scan">
            <ol className="scan-steps">
              <li><b>1</b><span>The driver opens their QR code in the Ajo Charge app.</span></li>
              <li><b>2</b><span>Scan it. The app shows if this charge is <b>free</b>, <b>paid</b> or already <b>charging</b>, and anything they owe.</span></li>
              <li><b>3</b><span>Pick the bay and press the button. Everything is recorded for you.</span></li>
            </ol>
          </Panel>
        </div>
      </div>
    </>
  );
}

const STATUS = {
  free: { icon: "gift", title: "Free charge" },
  paid: { icon: "wallet", title: "Paid charge" },
  charging: { icon: "bolt", title: "Already charging" },
};

function ScanResult({ data, onFinish, onRefresh, onCancel }) {
  const toast = useToast();
  const [bay, setBay] = useState(null);
  const [startPct, setStartPct] = useState("");
  const [busy, setBusy] = useState(false);
  const d = data.driver;
  const st = STATUS[data.state];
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
    await api.post("/api/admin/charges", { charger_id: bay, driver_id: d.id, mode, start_pct: startN });
    const left = data.free_day ? data.free_day.left - 1 : 0;
    const head = `${d.name} · Bay ${bay} · from ${startN}%`;
    onFinish({
      title: mode === "free" ? "Free charge started" : mode === "tab" ? "Charge put on Crew Tab" : "Charge started",
      sub: mode === "free" ? `${head} · ${plural(left, "free charge")} left`
        : mode === "tab" ? `${head} · ${perPct(data.price)}, added to the tab when the charge ends`
          : `${head} · ${perPct(data.price)}, collect when the charge ends`,
    });
  });
  const ended = (r) => onFinish({ title: "Charge ended", sub: `${d.name} · Bay ${data.charging.bay} · ${endedText(r)}` });
  const repay = (tab) => run(async () => {
    await api.post(`/api/admin/tabs/${tab.id}/repay`);
    toast.success(`${naira(tab.amount)} marked as paid.`);
    setBusy(false);
    onRefresh();
  });

  let sub;
  if (data.state === "free") {
    const f = data.free_day;
    sub = `${plural(f.left, "free charge")} left${f.in_use_today ? " today" : ` · use by ${f.expires}`}`;
  } else if (data.state === "paid") {
    sub = `${perPct(data.price)} · worked out when the charge ends`;
  } else {
    const c = data.charging;
    sub = `Bay ${c.bay} · from ${c.start_pct ?? 0}% · ${c.minutes} min so far · ${c.label}`;
  }

  return (
    <div className="scan-result">
      <div className="scan-driver">
        <Avatar initials={d.initials} tone="ink" size={52} />
        <div className="stack-sm grow">
          <b className="scan-name">{d.name}</b>
          <span className="muted small">{d.crew || "Waiting list"} · {fmtPhone(d.phone)}</span>
        </div>
        <div className="plate" title="Check this matches the car">{d.plate}</div>
      </div>

      <div className={`scan-status ${data.state}`}>
        <span className="scan-status-icon"><Icon name={st.icon} size={26} /></span>
        <div className="stack-sm">
          <b>{st.title}</b>
          <span>{sub}</span>
        </div>
      </div>

      {data.owed.map((t) => (
        <div key={t.id} className={`scan-owed ${t.status}`}>
          <Icon name="alert" size={18} />
          <span className="grow">
            {t.charging ? <>Crew Tab charge running now. The amount is set when it ends.</>
              : t.status === "overdue" ? <>Owes <b>{naira(t.amount)}</b> Crew Tab from {t.day} (overdue)</>
                : <>Crew Tab <b>{naira(t.amount)}</b> due tonight</>}
          </span>
          {t.charging ? null : <button type="button" className="btn btn-sm" disabled={busy} onClick={() => repay(t)}>Mark paid</button>}
        </div>
      ))}

      {data.state === "charging" ? (
        <EndChargeForm bay={data.charging.bay} startPct={data.charging.start_pct} rate={data.charging.rate}
          mode={data.charging.mode} onEnded={ended} />
      ) : (
        <>
          <div className="stack" style={{ gap: 10 }}>
            <span className="field-label">Choose a bay</span>
            <BayPicker bays={data.idle_bays} value={bay} onChange={setBay} />
          </div>
          <BatteryInput id="scan-start-pct" label="Battery now" value={startPct} onChange={setStartPct} min={0} max={99}
            hint={data.state === "free" ? "Read it from the car's dashboard. This charge is free."
              : `Read it from the car's dashboard. ${perPct(data.price)} of battery added.`} />

          {data.state === "free" ? (
            <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!ready} onClick={() => start("free")}>
              {busy ? <Spinner /> : <Icon name="gift" size={18} />}{startLabel(bay, startN, `Start free charge on Bay ${bay}`)}
            </button>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!ready} onClick={() => start("paid")}>
                {busy ? <Spinner /> : <Icon name="bolt" size={18} />}{startLabel(bay, startN, `Start paid charge on Bay ${bay}`)}
              </button>
              {data.tab.allowed ? (
                <button type="button" className="btn btn-block" disabled={!ready} onClick={() => start("tab")}>
                  <Icon name="card" size={18} />Put on Crew Tab instead (pay by midnight)
                </button>
              ) : d.crew ? <span className="muted xsmall" style={{ textAlign: "center" }}>Crew Tab: {data.tab.reason}</span> : null}
            </div>
          )}
        </>
      )}

      <button type="button" className="btn btn-ghost btn-block" onClick={onCancel} disabled={busy}>Cancel · scan someone else</button>
    </div>
  );
}
