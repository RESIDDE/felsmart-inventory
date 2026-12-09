// A vehicle typed in on a proforma because it isn't in stock: quoted to order, or still on its way.
// The proforma form adds the number of vehicles and the price each; this is the vehicle itself.
import { useMemo } from "react";
import { VIN_MAX, cleanVin, readVin } from "./vin.js";

export const BLANK_TYPED = { make: "", model: "", year: "", trim: "", color: "", condition: "new", vin: "", delivery: "", details: "" };

const DELIVERY = ["Available now", "In transit", "2–4 weeks", "4–6 weeks", "6–8 weeks", "8–12 weeks", "On arrival at Lagos port"];
const COLOURS = ["White", "Pearl White", "Black", "Silver", "Grey", "Blue", "Red", "Green", "Brown", "Gold", "Beige"];

/** "2025 Toyota Land Cruiser 300 VX": how the vehicle is named on the proforma. */
export const typedTitle = (spec) => [spec.year, spec.make, spec.model, spec.trim].map((x) => String(x || "").trim()).filter(Boolean).join(" ");

/** The line under the name on the proforma: colour, VIN, condition, details, delivery (as the server prints it). */
export const typedDetails = (spec, conditions) => [
  spec.color && `Colour: ${spec.color}`, spec.vin && `Chassis/VIN: ${spec.vin}`, spec.condition && conditions[spec.condition],
  spec.details, spec.delivery && `Delivery: ${spec.delivery}`,
].filter(Boolean).join(" · ");

export default function TypedVehicle({ spec, onChange, options, index, autoFocus, sale = false }) {
  const set = (k) => (e) => onChange({ ...spec, [k]: e.target.value });
  const id = (k) => `typed-${index}-${k}`;
  const models = useMemo(() => {
    const make = Object.keys(options.models).find((m) => m.toLowerCase() === spec.make.trim().toLowerCase());
    return make ? options.models[make] : [];
  }, [options.models, spec.make]);
  const vin = readVin(spec.vin);
  const vinYear = vin && vin.year && !spec.year ? vin.year : null;
  const vinMake = vin && vin.make && !spec.make ? vin.make : null;

  return (
    <div className="typed-grid">
      <label className="field"><span className="field-label">Make</span>
        <input className="input sm" list={id("makes")} value={spec.make} onChange={set("make")} maxLength={40} required
          placeholder="e.g. Toyota" autoComplete="off" autoFocus={autoFocus} />
        <datalist id={id("makes")}>{options.makes.map((m) => <option key={m} value={m} />)}</datalist>
      </label>
      <label className="field"><span className="field-label">Model</span>
        <input className="input sm" list={id("models")} value={spec.model} onChange={set("model")} maxLength={60} required={!sale}
          placeholder="e.g. Land Cruiser 300" autoComplete="off" />
        <datalist id={id("models")}>{models.map((m) => <option key={m} value={m} />)}</datalist>
      </label>
      <label className="field"><span className="field-label">Year</span>
        <input className="input sm num" inputMode="numeric" value={spec.year} maxLength={4} placeholder="2025"
          onChange={(e) => onChange({ ...spec, year: e.target.value.replace(/\D/g, "").slice(0, 4) })} /></label>
      <label className="field"><span className="field-label">Trim or version</span>
        <input className="input sm" value={spec.trim} onChange={set("trim")} maxLength={60} placeholder="e.g. VX, Long Range" /></label>
      <label className="field"><span className="field-label">Colour</span>
        <input className="input sm" list={id("colours")} value={spec.color} onChange={set("color")} maxLength={40} autoComplete="off" />
        <datalist id={id("colours")}>{COLOURS.map((c) => <option key={c} value={c} />)}</datalist>
      </label>
      <label className="field"><span className="field-label">Condition</span>
        <select className="select sm" value={spec.condition} onChange={set("condition")}>
          <option value="">Not stated</option>
          {Object.entries(options.conditions).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select></label>
      <label className="field"><span className="field-label">Chassis / VIN <span className="field-hint">
        {spec.vin ? `(${spec.vin.length} of ${VIN_MAX})` : "(if known)"}</span></span>
        <input className="input sm mono" value={spec.vin} autoComplete="off" spellCheck={false} placeholder="Up to 17 characters"
          onChange={(e) => onChange({ ...spec, vin: cleanVin(e.target.value) })} />
        {vinMake || vinYear ? (
          <span className="field-hint">
            Looks like {[vinYear, vinMake].filter(Boolean).join(" ")}.{" "}
            <button type="button" className="link-btn" onClick={() => onChange({ ...spec, make: spec.make || vin.make || "", year: spec.year || String(vin.year || "") })}>
              Use this
            </button>
          </span>
        ) : null}
      </label>
      {sale ? null : <label className="field"><span className="field-label">Delivery <span className="field-hint">(optional)</span></span>
        <input className="input sm" list={id("delivery")} value={spec.delivery} onChange={set("delivery")} maxLength={80}
          placeholder="e.g. 6–8 weeks" autoComplete="off" />
        <datalist id={id("delivery")}>{DELIVERY.map((d) => <option key={d} value={d} />)}</datalist>
      </label>}
      <label className="field typed-wide"><span className="field-label">Other details <span className="field-hint">({sale ? "printed on the invoice" : "printed on the proforma"})</span></span>
        <input className="input sm" value={spec.details} onChange={set("details")} maxLength={240}
          placeholder="e.g. Petrol V6 twin-turbo · 7 seats · leather · 360° camera" /></label>
    </div>
  );
}

/** Has anything been typed in for this vehicle yet? */
export const typedStarted = (spec) => Boolean(spec.make.trim() || spec.model.trim());
