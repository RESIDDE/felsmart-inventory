import { useEffect, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Avatar, FormError, Spinner } from "../../shared/components/ui.jsx";
import { useToast } from "../../shared/components/Toast.jsx";
import { api } from "../../shared/lib/api.js";
import { naira, perPct } from "../../shared/lib/format.js";
import { usePageTitle, usePolling } from "../../shared/lib/hooks.js";
import { ActionButton, Loaded, PageHeader, Panel } from "../components/common.jsx";
import Dialog from "../components/Dialog.jsx";
import { useStaff } from "../session.jsx";

function initials(name) {
  return name.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

/** POST helper with a toast, a busy flag and an inline error. */
function useSave(onDone) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(url, body, message) {
    setBusy(true);
    setError("");
    try {
      const r = await api.post(url, body);
      if (message) toast.success(message);
      await onDone?.(r);
      return r;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save, setError };
}

export default function Settings() {
  usePageTitle("Settings", "Ajo Charge Admin");
  const state = usePolling("/api/admin/settings", 60000);
  const staff = useStaff();

  return (
    <>
      <PageHeader title="Settings" />
      <Loaded state={state} blocks={[480]}>
        {(data) => (
          <div className="settings-grid">
            <div className="stack" style={{ gap: 20 }}>
              <PricesCard prices={data.prices} onDone={state.reload} />
              <RulesCard title="Crew rules" id="crew-rules" rules={data.rules.filter((r) => r.group === "crew")} onDone={state.reload} />
              <RulesCard title="Crew Tab rules" id="tab-rules" rules={data.rules.filter((r) => r.group === "tab")} onDone={state.reload} />
            </div>
            <div className="stack" style={{ gap: 20 }}>
              <RulesCard title="Customer rewards" id="customer-rules" icon="star"
                note="For regular customers only. Crew drivers earn Free Days through their crew instead."
                rules={data.rules.filter((r) => r.group === "customer")} onDone={state.reload} />
              <CompanyCard company={data.company} onDone={state.reload} />
              <Panel title="Launch Season" id="season">
                <dl className="kv">
                  <dt>Started</dt><dd>{data.launch_start}</dd>
                  <dt>Ends</dt><dd>{data.launch_end}</dd>
                  <dt>Now</dt><dd>{data.season.launch ? `Week ${data.season.week} of ${data.season.weeks}` : "Standard rate"}</dd>
                  <dt>Current rate</dt><dd>1 free per {data.season.rate} paid</dd>
                </dl>
              </Panel>
              <Panel title="Your account" id="account">
                <div className="stack" style={{ gap: 16 }}>
                  <div className="row" style={{ gap: 12 }}>
                    <Avatar initials={initials(staff.name)} tone="ink" size={48} />
                    <div className="stack-sm grow">
                      <b style={{ fontWeight: 500 }}>{staff.name}</b>
                      <span className="muted small">{staff.email}</span>
                    </div>
                  </div>
                  <div className="row wrap">
                    <a className="btn btn-sm" href="/driver" target="_blank" rel="noreferrer"><Icon name="car" size={16} />Open driver app</a>
                    <button className="btn btn-sm" type="button" onClick={staff.signOut}><Icon name="logout" size={16} />Sign out</button>
                  </div>
                </div>
              </Panel>
              {data.demo ? (
                <Panel title="Sample data" id="demo">
                  <div className="stack">
                    <p className="small ink-2">
                      The dashboard is running on sample crews, drivers, customers and three weeks of history. Reloading
                      wipes them and starts again. Staff accounts and company details are kept.
                    </p>
                    <div>
                      <ActionButton post="/api/admin/reset-demo" confirm="Yes, wipe and reload" className="btn"
                        success="Sample data reloaded." onDone={() => { state.reload(); staff.refresh(); }}>
                        <Icon name="refresh" size={16} />Reload sample data
                      </ActionButton>
                    </div>
                  </div>
                </Panel>
              ) : null}
            </div>
          </div>
        )}
      </Loaded>
    </>
  );
}

// ---------------------------------------------------------------- prices

function PricesCard({ prices, onDone }) {
  const [dialog, setDialog] = useState(null); // "change" | "sync"
  const { current, scheduled, history, in_sync: inSync } = prices;
  return (
    <section className="card" aria-labelledby="prices-h">
      <div className="card-head">
        <div className="card-title">
          <span className="icon-tile orange sm"><Icon name="wallet" size={20} /></span>
          <h2 id="prices-h">Price per 1% of battery</h2>
        </div>
        <span className={`chip ${inSync ? "chip-good" : "chip-warn"}`}>
          <Icon name="link" size={13} />{inSync ? "Prices in sync" : "Different prices"}
        </span>
      </div>
      <p className="small ink-2" style={{ marginBottom: 16 }}>
        A charge costs the battery % it adds × this price. At {perPct(current.driver.amount)}, a charge
        from 20% to 80% adds 60% and costs {naira(60 * current.driver.amount)}.
      </p>

      <div className="price-tiles">
        {["driver", "customer"].map((a) => (
          <div key={a} className="price-tile">
            <span className="muted small">{current[a].label}</span>
            <b className="num">{naira(current[a].amount)}<small>per 1%</small></b>
            <span className="muted xsmall">0 → 100%: {naira(100 * current[a].amount)} · since {current[a].since || "the start"}</span>
          </div>
        ))}
      </div>

      <div className="row wrap" style={{ marginTop: 16 }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog("change")}><Icon name="plus" size={16} />Change price</button>
        <button type="button" className="btn btn-sm" onClick={() => setDialog("sync")} disabled={inSync}><Icon name="link" size={16} />Sync prices</button>
      </div>

      {scheduled.length ? (
        <div className="stack" style={{ gap: 8, marginTop: 20 }}>
          <span className="dialog-label">Coming up</span>
          {scheduled.map((p) => (
            <div key={p.id} className="price-row upcoming">
              <Icon name="calendar" size={16} />
              <span className="grow small"><b>{p.label}</b>: {perPct(p.amount)} from {p.from}</span>
              <ActionButton post={`/api/admin/prices/${p.id}/cancel`} confirm="Cancel it?" className="btn btn-sm btn-ghost"
                success="Scheduled price cancelled." onDone={onDone}>Cancel</ActionButton>
            </div>
          ))}
        </div>
      ) : null}

      <details className="price-history">
        <summary><span>Price history</span><Icon name="chevronDown" size={16} /></summary>
        <ul>
          {history.map((p) => (
            <li key={p.id} className="price-row">
              <span className="muted xsmall nowrap num">{p.from}</span>
              <span className="grow small">{p.label}</span>
              <b className="num small">{perPct(p.amount)}</b>
              <span className="muted xsmall">{p.note}</span>
            </li>
          ))}
        </ul>
      </details>

      {dialog === "change" ? <ChangePriceDialog prices={current} onClose={() => setDialog(null)} onDone={onDone} /> : null}
      {dialog === "sync" ? <SyncDialog prices={current} onClose={() => setDialog(null)} onDone={onDone} /> : null}
    </section>
  );
}

function ChangePriceDialog({ prices, onClose, onDone }) {
  const [audience, setAudience] = useState("both");
  const [amount, setAmount] = useState("");
  const [when, setWhen] = useState("now");
  const [start, setStart] = useState("");
  const { busy, error, save } = useSave(async () => { await onDone(); onClose(); });
  const minStart = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const rate = Number(amount.replace(/,/g, "")) || 0;

  function submit(e) {
    e.preventDefault();
    const label = when === "now" ? "Price updated." : "Price change scheduled.";
    save("/api/admin/prices", { audience, amount, start: when === "now" ? "now" : start }, label);
  }

  return (
    <Dialog title="Change price" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <FormError>{error}</FormError>
        <div className="field">
          <span className="field-label">Who is it for?</span>
          <div className="choice-row">
            {[["both", "Everyone"], ["driver", "Crew drivers"], ["customer", "Customers"]].map(([v, l]) => (
              <button key={v} type="button" className={`choice${audience === v ? " on" : ""}`} onClick={() => setAudience(v)}
                aria-pressed={audience === v}>{l}</button>
            ))}
          </div>
          <span className="field-hint">
            Now: drivers {perPct(prices.driver.amount)} · customers {perPct(prices.customer.amount)}
          </span>
        </div>
        <label className="field">
          <span className="field-label">New price for each 1% of battery (₦)</span>
          <input className="input" inputMode="numeric" placeholder="e.g. 300" value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ""))} required aria-describedby="new-price-hint" />
          <span id="new-price-hint" className="field-hint">
            {rate ? `At ${perPct(rate)}: 20% → 80% costs ${naira(60 * rate)} · a full 0 → 100% costs ${naira(100 * rate)}`
              : "Between ₦10 and ₦10,000 for each 1% the battery goes up."}
          </span>
        </label>
        <div className="field">
          <span className="field-label">When does it start?</span>
          <div className="choice-row">
            <button type="button" className={`choice${when === "now" ? " on" : ""}`} onClick={() => setWhen("now")} aria-pressed={when === "now"}>Right now</button>
            <button type="button" className={`choice${when === "later" ? " on" : ""}`} onClick={() => setWhen("later")} aria-pressed={when === "later"}>On a date</button>
          </div>
          {when === "later" ? (
            <input className="input" type="datetime-local" min={minStart} value={start} onChange={(e) => setStart(e.target.value)} required />
          ) : null}
        </div>
        <p className="muted xsmall">Charges already made, and cars charging right now, keep the price they started at.</p>
        <button className="btn btn-primary btn-block" type="submit" disabled={busy || !amount || (when === "later" && !start)}>
          {busy ? <Spinner /> : null}{when === "now" ? "Set new price" : "Schedule price"}
        </button>
      </form>
    </Dialog>
  );
}

function SyncDialog({ prices, onClose, onDone }) {
  const { busy, error, save } = useSave(async () => { await onDone(); onClose(); });
  const options = [
    ["driver_to_customer", `Customers pay the driver price`, prices.driver.amount],
    ["customer_to_driver", `Drivers pay the customer price`, prices.customer.amount],
  ];
  return (
    <Dialog title="Sync prices" onClose={onClose}>
      <p className="small ink-2">Make both prices the same, starting now. You can set them apart again any time.</p>
      <FormError>{error}</FormError>
      <div className="stack" style={{ gap: 10 }}>
        {options.map(([direction, label, amount]) => (
          <button key={direction} type="button" className="sync-option" disabled={busy}
            onClick={() => save("/api/admin/prices/sync", { direction }, `Prices synced at ${perPct(amount)}.`)}>
            <span className="stack-sm">
              <b>{label}</b>
              <span className="muted small">Everyone pays {perPct(amount)}</span>
            </span>
            {busy ? <Spinner /> : <Icon name="chevronRight" size={18} />}
          </button>
        ))}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- rules and company

function RulesCard({ title, id, rules, note, icon, onDone }) {
  const initial = Object.fromEntries(rules.map((r) => [r.key, String(r.value)]));
  const [values, setValues] = useState(initial);
  const { busy, error, save } = useSave(onDone);
  const key = rules.map((r) => `${r.key}:${r.value}`).join("|");

  // when the server's values change (after a save or reload), show them
  useEffect(() => {
    setValues(Object.fromEntries(rules.map((r) => [r.key, String(r.value)])));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` already covers `rules`

  const changes = Object.fromEntries(rules.filter((r) => values[r.key] !== String(r.value)).map((r) => [r.key, values[r.key]]));
  const dirty = Object.keys(changes).length > 0;

  return (
    <section className="card" aria-labelledby={`${id}-h`}>
      <div className="card-head">
        <div className="card-title">
          {icon ? <span className="icon-tile amber sm"><Icon name={icon} size={20} /></span> : null}
          <h2 id={`${id}-h`}>{title}</h2>
        </div>
      </div>
      {note ? <p className="muted small" style={{ marginTop: -6, marginBottom: 14 }}>{note}</p> : null}
      <form className="form" onSubmit={(e) => { e.preventDefault(); save("/api/admin/settings", { changes }, "Settings saved."); }}>
        <FormError>{error}</FormError>
        <ul className="rule-inputs">
          {rules.map((r) => (
            <li key={r.key}>
              <label htmlFor={`rule-${r.key}`} className="small">{r.label}</label>
              <input id={`rule-${r.key}`} className={`input sm num${values[r.key] !== String(r.value) ? " changed" : ""}`}
                inputMode="numeric" value={values[r.key] ?? ""} aria-describedby={`rule-${r.key}-range`}
                onChange={(e) => setValues({ ...values, [r.key]: e.target.value.replace(/\D/g, "") })} />
              <span id={`rule-${r.key}-range`} className="sr-only">Between {r.min} and {r.max}</span>
            </li>
          ))}
        </ul>
        {dirty ? (
          <div className="row wrap">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save changes</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setValues(initial)} disabled={busy}>Undo</button>
          </div>
        ) : null}
      </form>
    </section>
  );
}

function CompanyCard({ company, onDone }) {
  const [f, setF] = useState(company);
  const { busy, error, save } = useSave(onDone);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const missing = !company.address || !company.phone;
  return (
    <section className="card" aria-labelledby="company-h">
      <div className="card-head">
        <div className="card-title">
          <span className="icon-tile night sm"><Icon name="file" size={20} /></span>
          <h2 id="company-h">Company details</h2>
        </div>
      </div>
      <p className="muted small" style={{ marginTop: -6, marginBottom: 14 }}>
        Printed on the letterhead of exported reports.{missing ? " Add your address and phone so reports look complete." : ""}
      </p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save("/api/admin/company", f, "Company details saved."); }}>
        <FormError>{error}</FormError>
        <label className="field"><span className="field-label">Company name</span>
          <input className="input sm" value={f.name} onChange={set("name")} maxLength={120} required /></label>
        <label className="field"><span className="field-label">Address</span>
          <textarea className="input textarea" rows={2} value={f.address} onChange={set("address")} maxLength={240}
            placeholder="Street, area, city" /></label>
        <div className="form-grid">
          <label className="field"><span className="field-label">Phone</span>
            <input className="input sm" value={f.phone} onChange={set("phone")} maxLength={120} inputMode="tel" /></label>
          <label className="field"><span className="field-label">Email</span>
            <input className="input sm" type="email" value={f.email} onChange={set("email")} maxLength={120} /></label>
        </div>
        <label className="field"><span className="field-label">Website</span>
          <input className="input sm" value={f.website} onChange={set("website")} maxLength={120} placeholder="www.example.com" /></label>
        <div>
          <button className="btn btn-dark btn-sm" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Save company details</button>
        </div>
      </form>
    </section>
  );
}
