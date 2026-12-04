// Making a transfer of ownership agreement: Felsmart arranges the sale of a private owner's vehicle to a buyer, as agent.
// The owner and the buyer; the vehicle (from Felsmart's stock, or typed in); the price, Felsmart's fee and who pays it;
// what the buyer has paid and when the balance is due; what the owner receives and when; the transfer date and papers.
import { useEffect, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { FormError, Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { naira } from "../../shared/lib/format.js";
import { useBiz } from "../../app/business.jsx";
import { Segmented, useSave } from "../../app/components/common.jsx";
import Dialog from "../../app/components/Dialog.jsx";
import { TRANSFER_PAPERS } from "./agreementKinds.js";
import ScheduleRows, { amountOf } from "./ScheduleRows.jsx";
import MoneyInput from "../../shared/components/MoneyInput.jsx";

const today = () => new Date().toISOString().slice(0, 10);
const blankParty = { name: "", phone: "", address: "", id_type: "", id_number: "" };
const METHODS = ["Bank transfer", "Cash", "POS", "Cheque"];

const str = (x) => (x === null || x === undefined ? "" : String(x));
const partyOf = (p) => ({ ...blankParty, ...Object.fromEntries(Object.entries(p || {}).map(([k, v]) => [k, str(v)])) });

/** The form's values for an agreement being edited (before anyone has signed it). */
function fromAgreement(a) {
  const m = a.data.money || {};
  const v = a.data.vehicle || {};
  return {
    owner: partyOf(a.data.owner), buyer: partyOf(a.data.buyer), source: a.vehicle_id ? "stock" : "typed", vehicle_id: str(a.vehicle_id),
    vehicle: { make: str(v.make), model: str(v.model), year: str(v.year), color: str(v.color), vin: str(v.vin), plate: str(v.plate),
      engine_no: str(v.engine_no), mileage: str(v.mileage), condition: str(v.condition), transmission: str(v.transmission), fuel: str(v.fuel) },
    agreed_on: a.agreed_on, transfer_on: a.data.transfer_on || a.agreed_on, price: str(m.price),
    fee: { type: m.fee?.type || "none", rate: str(m.fee?.rate), amount: str(m.fee?.amount), paid_by: m.fee?.paid_by || "owner" },
    paid: m.paid_to_date ? str(m.paid_to_date) : "", payment_method: m.payment_method || "Bank transfer",
    schedule: (m.schedule || []).map((r) => ({ due_on: r.due_on, amount: str(r.amount), label: r.label || "" })),
    payout_on: m.payout_on || "", payment_note: m.payment_note || "",
    papers: a.data.papers || [], delivery: a.data.delivery || "", extra_terms: (a.data.extra_terms || []).join("\n"),
  };
}

/** initial: an agreement to edit (same number and link), before anyone has signed it. */
export default function TransferForm({ onClose, onDone, initial = null }) {
  const biz = useBiz();
  const [draft, setDraft] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [f, setF] = useState(initial ? () => fromAgreement(initial) : {
    owner: blankParty, buyer: blankParty, source: "typed", vehicle_id: "",
    vehicle: { make: "", model: "", year: "", color: "", vin: "", plate: "", engine_no: "", mileage: "", condition: "", transmission: "", fuel: "" },
    agreed_on: today(), transfer_on: today(), price: "",
    fee: { type: "percent", rate: "", amount: "", paid_by: "owner" },
    paid: "", payment_method: "Bank transfer", schedule: [], payout_on: "", payment_note: "",
    papers: [], delivery: "", extra_terms: "",
  });
  const { busy, error, save } = useSave();
  useEffect(() => {
    api.get(biz.api("/transfer-draft")).then((d) => {
      // editing: this agreement's own vehicle is "taken" by it, so add it back to the list
      if (initial?.vehicle_id && !d.vehicles.some((v) => v.id === initial.vehicle_id)) {
        d = { ...d, vehicles: [{ id: initial.vehicle_id, title: initial.vehicle, stock_no: initial.data.vehicle?.stock_no || "", price: initial.price, papers: [] }, ...d.vehicles] };
      }
      setDraft(d);
      if (!initial && d.vehicles.length) setF((x) => ({ ...x, source: "stock" }));
    }).catch((e) => setLoadError(e.message));
  }, [biz, initial]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setIn = (group, k) => (e) => setF({ ...f, [group]: { ...f[group], [k]: e.target.value } });
  const togglePaper = (p) => setF({ ...f, papers: f.papers.includes(p) ? f.papers.filter((x) => x !== p) : [...f.papers, p] });
  const picked = draft?.vehicles.find((v) => String(v.id) === String(f.vehicle_id));

  // the money, as the agreement will print it
  const price = amountOf(f.price);
  const rate = Number(String(f.fee.rate).replace(/[%\s]/g, "")) || 0;
  const fee = f.fee.type === "fixed" ? amountOf(f.fee.amount) : f.fee.type === "percent" ? Math.round((price * rate) / 100) : 0;
  const buyerTotal = price + (f.fee.paid_by === "buyer" ? fee : 0);
  const ownerGets = price - (f.fee.paid_by === "owner" ? fee : 0);
  const balance = Math.max(0, buyerTotal - amountOf(f.paid));

  async function submit(e) {
    e.preventDefault();
    const body = {
      owner: f.owner, buyer: f.buyer, agreed_on: f.agreed_on, transfer_on: f.transfer_on, price: f.price,
      fee: f.fee.type === "none" ? { type: "none" } : f.fee, paid: f.paid || "0", payment_method: amountOf(f.paid) ? f.payment_method : "",
      schedule: balance ? f.schedule : [], payout_on: f.payout_on, payment_note: f.payment_note,
      papers: f.papers, delivery: f.delivery, extra_terms: f.extra_terms,
      ...(f.source === "stock" ? { vehicle_id: f.vehicle_id } : { vehicle: f.vehicle }),
    };
    const r = initial ? await save(biz.api(`/agreements/${initial.id}/edit`), body, `${initial.agreement_no} updated.`)
      : await save(biz.api("/transfers"), body, (x) => `Agreement ${x.agreement_no} made.`);
    if (r) onDone(r.id);
  }

  return (
    <Dialog title={initial ? `Edit ${initial.agreement_no}` : "New transfer of ownership agreement"} onClose={onClose} width={720} closeOnOutside={false}>
      {loadError ? <FormError>{loadError}</FormError> : !draft ? <div className="center-pad"><Spinner /></div> : (
        <form className="form" onSubmit={submit}>
          <p className="muted small">Felsmart arranges the sale as agent: the owner transfers the vehicle to the buyer. Both sign it, with Felsmart and two witnesses.</p>

          <PartyFields title="Owner (selling the vehicle)" p={f.owner} set={(k) => setIn("owner", k)} idTypes={draft.id_types} />
          <PartyFields title="Buyer" p={f.buyer} set={(k) => setIn("buyer", k)} idTypes={draft.id_types} />

          <h3 className="form-h">The vehicle</h3>
          <Segmented value={f.source} onChange={(source) => setF({ ...f, source })} label="Where the vehicle is listed" options={[
            { value: "stock", label: "In our stock", count: draft.vehicles.length }, { value: "typed", label: "Not in our stock" }]} />
          {f.source === "stock" ? (
            draft.vehicles.length ? (
              <label className="field"><span className="field-label">Vehicle</span>
                <select className="input sm" value={f.vehicle_id} onChange={(e) => {
                  const v = draft.vehicles.find((x) => String(x.id) === e.target.value);
                  setF({ ...f, vehicle_id: e.target.value, price: f.price || (v?.price ? String(v.price) : ""), papers: v ? [...new Set([...f.papers, ...v.papers])] : f.papers });
                }} required>
                  <option value="">Choose the vehicle</option>
                  {draft.vehicles.map((v) => <option key={v.id} value={v.id}>{v.title} · {v.stock_no}</option>)}
                </select>
                <span className="field-hint">Its details (chassis, engine, plate and so on) are copied from the inventory.</span>
              </label>
            ) : <p className="muted small">No unsold vehicles in stock. Choose "Not in our stock" and type the details in.</p>
          ) : (
            <>
              <div className="form-grid three">
                <label className="field"><span className="field-label">Make</span><input className="input sm" value={f.vehicle.make} onChange={setIn("vehicle", "make")} maxLength={60} required placeholder="e.g. Toyota" /></label>
                <label className="field"><span className="field-label">Model</span><input className="input sm" value={f.vehicle.model} onChange={setIn("vehicle", "model")} maxLength={60} required placeholder="e.g. Camry" /></label>
                <label className="field"><span className="field-label">Year</span><input className="input sm" inputMode="numeric" value={f.vehicle.year} onChange={setIn("vehicle", "year")} maxLength={4} placeholder="e.g. 2019" /></label>
              </div>
              <div className="form-grid three">
                <label className="field"><span className="field-label">Chassis / VIN</span><input className="input sm mono" value={f.vehicle.vin} onChange={setIn("vehicle", "vin")} maxLength={40} /></label>
                <label className="field"><span className="field-label">Plate number</span><input className="input sm mono" value={f.vehicle.plate} onChange={setIn("vehicle", "plate")} maxLength={20} /></label>
                <label className="field"><span className="field-label">Engine number</span><input className="input sm mono" value={f.vehicle.engine_no} onChange={setIn("vehicle", "engine_no")} maxLength={40} /></label>
              </div>
              <div className="form-grid three">
                <label className="field"><span className="field-label">Colour</span><input className="input sm" value={f.vehicle.color} onChange={setIn("vehicle", "color")} maxLength={40} /></label>
                <label className="field"><span className="field-label">Mileage</span><input className="input sm" value={f.vehicle.mileage} onChange={setIn("vehicle", "mileage")} maxLength={30} placeholder="e.g. 85,000 km" /></label>
                <label className="field"><span className="field-label">Condition</span><input className="input sm" value={f.vehicle.condition} onChange={setIn("vehicle", "condition")} maxLength={40} placeholder="e.g. Nigerian used" /></label>
              </div>
              <p className="field-hint">The chassis/VIN or the plate number is needed, so the vehicle can be identified.</p>
            </>
          )}

          <h3 className="form-h">Price and Felsmart's fee</h3>
          <div className="form-grid">
            <label className="field"><span className="field-label">Price agreed for the vehicle</span>
              <MoneyInput value={f.price} onChange={(price) => setF({ ...f, price })} required placeholder="₦" /></label>
            <div className="field"><span className="field-label">Felsmart's fee</span>
              <Segmented value={f.fee.type} onChange={(type) => setF({ ...f, fee: { ...f.fee, type } })} label="Felsmart's fee" options={[
                { value: "percent", label: "% of price" }, { value: "fixed", label: "Fixed amount" }, { value: "none", label: "No fee" }]} />
            </div>
          </div>
          {f.fee.type !== "none" ? (
            <div className="form-grid">
              {f.fee.type === "percent" ? (
                <label className="field"><span className="field-label">Fee rate</span>
                  <input className="input sm" inputMode="decimal" value={f.fee.rate} onChange={setIn("fee", "rate")} required placeholder="e.g. 5 (%)" />
                  {fee ? <span className="field-hint">{naira(fee)}</span> : null}</label>
              ) : (
                <label className="field"><span className="field-label">Fee amount</span>
                  <MoneyInput value={f.fee.amount} onChange={(amount) => setF({ ...f, fee: { ...f.fee, amount } })} required placeholder="₦" /></label>
              )}
              <div className="field"><span className="field-label">Who pays the fee</span>
                <Segmented value={f.fee.paid_by} onChange={(paid_by) => setF({ ...f, fee: { ...f.fee, paid_by } })} label="Who pays Felsmart's fee" options={[
                  { value: "owner", label: "The owner" }, { value: "buyer", label: "The buyer" }]} />
                <span className="field-hint">{f.fee.paid_by === "owner" ? "Taken from the price: the owner receives the price less the fee." : "On top of the price: the buyer pays the price plus the fee."}</span>
              </div>
            </div>
          ) : null}
          {price ? (
            <div className="agr-pay-sum">
              <span><small>Buyer pays in all</small><b>{naira(buyerTotal)}</b></span>
              <span><small>Felsmart's fee</small><b>{fee ? naira(fee) : "None"}</b></span>
              <span className="is-paid"><small>Owner receives</small><b>{naira(ownerGets)}</b></span>
            </div>
          ) : null}

          <h3 className="form-h">Payment (the buyer pays through Felsmart)</h3>
          <div className="form-grid">
            <label className="field"><span className="field-label">Paid by the buyer so far <span className="field-hint">(0 if nothing yet)</span></span>
              <MoneyInput value={f.paid} onChange={(paid) => setF({ ...f, paid })} placeholder="₦" /></label>
            <label className="field"><span className="field-label">Paid by</span>
              <select className="input sm" value={f.payment_method} onChange={set("payment_method")} disabled={!amountOf(f.paid)}>
                {METHODS.map((m) => <option key={m}>{m}</option>)}
              </select></label>
          </div>
          {price && balance ? (
            <ScheduleRows rows={f.schedule} onChange={(schedule) => setF({ ...f, schedule })} balance={balance} min={f.agreed_on} />
          ) : price ? (
            <p className="notice good small"><Icon name="checkCircle" size={16} />Paid in full: the agreement will say so.</p>
          ) : null}
          <div className="form-grid">
            <label className="field"><span className="field-label">Felsmart pays the owner by <span className="field-hint">(optional)</span></span>
              <input className="input sm" type="date" value={f.payout_on} min={f.agreed_on} onChange={set("payout_on")} />
              <span className="field-hint">Left blank, it says: once the buyer has paid in full.</span></label>
            <label className="field"><span className="field-label">How payments are made <span className="field-hint">(optional)</span></span>
              <input className="input sm" value={f.payment_note} onChange={set("payment_note")} maxLength={300} placeholder="e.g. By bank transfer to Felsmart's account" /></label>
          </div>

          <h3 className="form-h">Transfer</h3>
          <div className="form-grid">
            <label className="field"><span className="field-label">Date of the agreement</span>
              <input className="input sm" type="date" value={f.agreed_on} onChange={set("agreed_on")} required /></label>
            <label className="field"><span className="field-label">Transfer date <span className="field-hint">(ownership passes)</span></span>
              <input className="input sm" type="date" value={f.transfer_on} min={f.agreed_on} onChange={set("transfer_on")} required /></label>
          </div>
          <label className="field"><span className="field-label">Delivery <span className="field-hint">(optional)</span></span>
            <input className="input sm" value={f.delivery} onChange={set("delivery")} maxLength={160} placeholder="e.g. Collected from Felsmart's showroom on the transfer date" /></label>
          <div className="field">
            <span className="field-label">Papers the owner hands over</span>
            <div className="choice-row">
              {[...new Set([...(picked?.papers || []), ...TRANSFER_PAPERS])].map((p) => (
                <button key={p} type="button" className={`choice sm${f.papers.includes(p) ? " on" : ""}`} aria-pressed={f.papers.includes(p)} onClick={() => togglePaper(p)}>{p}</button>
              ))}
            </div>
          </div>
          <label className="field"><span className="field-label">Extra terms for this transfer <span className="field-hint">(optional, one per line)</span></span>
            <textarea className="input textarea" rows={2} value={f.extra_terms} onChange={set("extra_terms")} maxLength={3000}
              placeholder="e.g. The Owner will clear the outstanding vehicle licence before the transfer date." /></label>
          <p className="muted xsmall">The standard transfer terms (at the bottom of the Transfer of ownership tab) are added automatically.
            Once made, the agreement doesn't change: to correct it, void it and make a new one.</p>
          <FormError>{error}</FormError>
          <div className="row wrap">
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}{initial ? "Save changes" : "Make agreement"}</button>
            <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function PartyFields({ title, p, set, idTypes }) {
  return (
    <>
      <h3 className="form-h">{title}</h3>
      <div className="form-grid">
        <label className="field"><span className="field-label">Full name</span>
          <input className="input sm" value={p.name} onChange={set("name")} maxLength={120} required /></label>
        <label className="field"><span className="field-label">Phone</span>
          <input className="input sm" type="tel" value={p.phone} onChange={set("phone")} maxLength={40} /></label>
      </div>
      <label className="field"><span className="field-label">Address</span>
        <input className="input sm" value={p.address} onChange={set("address")} maxLength={240} required placeholder="House number, street, town" /></label>
      <div className="form-grid">
        <label className="field"><span className="field-label">ID <span className="field-hint">(optional)</span></span>
          <select className="input sm" value={p.id_type} onChange={set("id_type")}>
            <option value="">No ID on the agreement</option>
            {idTypes.map((t) => <option key={t} value={t}>{t}</option>)}
          </select></label>
        <label className="field"><span className="field-label">ID number</span>
          <input className="input sm" value={p.id_number} onChange={set("id_number")} maxLength={40} disabled={!p.id_type} /></label>
      </div>
    </>
  );
}
