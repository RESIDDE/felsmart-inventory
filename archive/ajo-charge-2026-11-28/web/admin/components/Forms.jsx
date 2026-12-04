// Admin forms: start a charge, register a driver, create a crew.
import { useState } from "react";
import { FormError, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { parsePct, perPct } from "../../shared/lib/format.js";
import { BatteryInput } from "./Battery.jsx";

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(fn) {
    setError("");
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit, setError };
}

export function StartChargeForm({ bays, roster, price, onDone }) {
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const idle = bays.filter((b) => b.status === "idle");
  const [bay, setBay] = useState("");
  const [driverId, setDriverId] = useState("");
  const [mode, setMode] = useState("paid");
  const [custPhone, setCustPhone] = useState("");
  const [custName, setCustName] = useState("");
  const [startPct, setStartPct] = useState("");

  const bayValue = idle.some((b) => String(b.id) === bay) ? bay : idle[0] ? String(idle[0].id) : "";
  const driver = roster.find((r) => String(r.id) === driverId);
  const walkin = !driverId;
  const startN = parsePct(startPct, 0, 99);

  const options = [
    { value: "paid", label: "Paid", note: perPct(price.driver), ok: true },
    { value: "free", label: "Free Charge Day", note: driver?.free_day ? "Ready to use" : "None available", ok: !!driver?.free_day },
    { value: "tab", label: "Crew Tab", note: driver?.tab ? "Pay by midnight" : "Not available", ok: !!driver?.tab },
  ];
  const chosen = options.find((o) => o.value === mode);
  const effective = walkin ? "walkin" : chosen?.ok ? mode : "paid";
  const groups = [...new Set(roster.map((r) => r.crew))];

  async function onSubmit(e) {
    e.preventDefault();
    const ok = await submit(() => api.post("/api/admin/charges", {
      charger_id: bayValue, driver_id: driverId || null, mode: effective, start_pct: startN,
      customer_phone: walkin && custPhone.trim() ? custPhone : undefined,
      customer_name: walkin && custName.trim() ? custName : undefined,
    }));
    if (ok) {
      toast.success(`Charge started on bay ${bayValue}${driver ? ` for ${driver.name}` : custName.trim() ? ` for ${custName.trim()}` : ""} at ${startN}%.`);
      setDriverId("");
      setMode("paid");
      setCustPhone("");
      setCustName("");
      setStartPct("");
      onDone?.();
    }
  }

  const rate = walkin ? price.customer : price.driver;
  const batteryHint = effective === "free" ? "Free Charge Day: nothing to pay."
    : `${perPct(rate)}. The amount is worked out when the charge ends.`;

  return (
    <form className="form" onSubmit={onSubmit}>
      <FormError>{error}</FormError>
      <label className="field">
        <span className="field-label">Bay</span>
        <select className="select" value={bayValue} onChange={(e) => setBay(e.target.value)} disabled={!idle.length}>
          {idle.length ? idle.map((b) => <option key={b.id} value={b.id}>Bay {b.id}</option>) : <option value="">No free bay</option>}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Driver</span>
        <select className="select" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
          <option value="">Customer (not a crew driver)</option>
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {roster.filter((r) => r.crew === g).map((r) => (
                <option key={r.id} value={r.id} disabled={r.charging}>
                  {r.name}{r.charging ? " · charging now" : r.free_day ? " · Free Day ready" : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field-label" style={{ marginBottom: 6 }}>Payment</legend>
        {walkin ? (
          <div className="stack" style={{ gap: 10 }}>
            <div className="mode-option selected static">
              <b>Customer · {perPct(price.customer)}</b>
              <span>Paid at the counter when the charge ends. Add their phone so it counts toward a free charge.</span>
            </div>
            <div className="form-grid">
              <input className="input sm" type="tel" inputMode="tel" placeholder="Phone (optional)" value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)} aria-label="Customer phone (optional)" />
              <input className="input sm" placeholder="Name (optional)" value={custName} maxLength={60}
                onChange={(e) => setCustName(e.target.value)} aria-label="Customer name (optional)" />
            </div>
          </div>
        ) : (
          <div className="mode-options">
            {options.map((o) => (
              <label key={o.value} className={`mode-option${effective === o.value ? " selected" : ""}${o.ok ? "" : " disabled"}`}>
                <input type="radio" name="mode" value={o.value} checked={effective === o.value} disabled={!o.ok}
                  onChange={() => setMode(o.value)} />
                <b>{o.label}</b>
                <span>{o.note}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <BatteryInput id="start-pct" label="Battery now" value={startPct} onChange={setStartPct} min={0} max={99}
        hint={batteryHint} />
      <button className="btn btn-primary btn-block" type="submit" disabled={busy || !bayValue || startN == null}>
        {busy ? <Spinner /> : null}{startN == null ? "Enter the battery level to start" : `Start charge at ${startN}%`}
      </button>
    </form>
  );
}

export function RegisterDriverForm({ onRegistered, onCancel }) {
  const { busy, error, submit } = useSubmit();
  const empty = { name: "", phone: "", plate: "", area: "" };
  const [f, setF] = useState(empty);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    const result = await submit(() => api.post("/api/admin/drivers", f));
    if (result) {
      setF(empty);
      onRegistered?.(result);
    }
  }

  return (
    <form className="form" onSubmit={onSubmit}>
      <FormError>{error}</FormError>
      <div className="form-grid">
        <label className="field">
          <span className="field-label">Full name</span>
          <input className="input" value={f.name} onChange={set("name")} required maxLength={80} autoComplete="off" />
        </label>
        <label className="field">
          <span className="field-label">Phone</span>
          <input className="input" value={f.phone} onChange={set("phone")} required inputMode="tel" maxLength={16}
            placeholder="0803 123 4567" autoComplete="off" />
        </label>
        <label className="field">
          <span className="field-label">Plate number</span>
          <input className="input" value={f.plate} onChange={set("plate")} required maxLength={20} placeholder="ABJ-123XY"
            autoComplete="off" style={{ textTransform: "uppercase" }} />
        </label>
        <label className="field">
          <span className="field-label">Area <span className="field-hint">(optional)</span></span>
          <input className="input" value={f.area} onChange={set("area")} maxLength={40} placeholder="e.g. Wuse" autoComplete="off" />
        </label>
      </div>
      <div className="row wrap">
        <button className="btn btn-dark" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Add to waiting list</button>
        {onCancel ? <button className="btn btn-ghost" type="button" onClick={onCancel}>Cancel</button> : null}
        <span className="muted xsmall">A sign-in PIN is created for the driver.</span>
      </div>
    </form>
  );
}

export function CreateCrewForm({ onDone, onCancel }) {
  const toast = useToast();
  const { busy, error, submit } = useSubmit();
  const [name, setName] = useState("");

  async function onSubmit(e) {
    e.preventDefault();
    const ok = await submit(() => api.post("/api/admin/crews", { name }));
    if (ok) {
      toast.success(`${name} created. Place drivers from the waiting list.`);
      setName("");
      onDone?.();
    }
  }

  return (
    <form className="form" onSubmit={onSubmit}>
      <FormError>{error}</FormError>
      <div className="row wrap" style={{ alignItems: "flex-end", gap: 12 }}>
        <label className="field" style={{ flex: "1 1 260px" }}>
          <span className="field-label">Crew name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={40}
            placeholder="e.g. Maitama Stars" autoComplete="off" />
        </label>
        <button className="btn btn-dark" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Create crew</button>
        {onCancel ? <button className="btn btn-ghost" type="button" onClick={onCancel}>Cancel</button> : null}
      </div>
    </form>
  );
}
