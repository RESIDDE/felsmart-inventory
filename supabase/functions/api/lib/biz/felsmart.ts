// Felsmart: the vehicle dealership.
//
// Each vehicle is one item in stock, sold once. A vehicle records everything about the car (identity, specs, battery,
// features, history, papers), where it came from (its source: a company or an individual), what it cost and where it is.
// The Vehicles page searches all of it, and the Sources page lists every car bought from each source.

import { AppError, Db, nextNumber } from "../db.ts";
import type { Business, Line } from "../biz.ts";
import { log, naira } from "../core.ts";
import { Routes } from "../routes.ts";
import { link, short } from "../dashboard.ts";
import * as agreements from "./agreements.ts";
import * as chargers from "./chargers.ts";
import * as repairs from "./repairs.ts";
import { scanVin } from "./vinscan.ts";
import { PUBLIC } from "../routes.ts";
import {
  addDays, cmp, commas, day, daysBetween, g, get, isDay, isDict, money, Now, pyRound, sortedStrings, sum, T, text, ts, whole,
} from "../util.ts";

const ITEM = { one: "vehicle", many: "vehicles", a: "a vehicle" };
const LINK = { one: "vehicle", many: "vehicles", ref: "vehicle" };

// ---------------------------------------------------------------- the choices on the vehicle form
const CONDITIONS: Record<string, string> = { new: "Brand new", foreign_used: "Foreign used", local_used: "Nigerian used" };
const TRANSMISSIONS = ["Automatic", "Manual"];
const FUELS = ["Petrol", "Diesel", "Hybrid", "Plug-in hybrid", "Electric"];
const BODY_TYPES = ["Sedan", "SUV", "Crossover", "Hatchback", "Pickup", "Van / minivan", "Coupe", "Convertible", "Wagon", "Bus", "Truck"];
const DRIVETRAINS = ["FWD", "RWD", "AWD", "4WD"];
const MILEAGE_UNITS: Record<string, string> = { km: "km", mi: "miles" };
const CUSTOMS: Record<string, string> = { cleared: "Duty paid and cleared", pending: "Clearing in progress", local: "Locally registered" };
const ACCIDENTS: Record<string, string> = { none: "None reported", minor: "Minor, repaired", major: "Major, repaired", salvage: "Salvage or rebuilt" };
const DOCUMENTS = ["Customs papers", "Bill of lading", "Foreign title", "Purchase receipt", "Proof of ownership", "Vehicle licence",
  "Roadworthiness certificate", "Insurance certificate", "Service book", "Spare key"];
const CURRENCIES = ["NGN", "USD", "CAD", "EUR", "GBP", "CNY", "AED"];
const LOCATIONS = ["Showroom", "Yard", "Workshop", "At the port", "In transit"];
const COUNTRIES = ["Nigeria", "USA", "Canada", "China", "Belgium", "Germany", "UAE", "UK", "Japan", "South Korea"];
const SOURCE_KINDS: Record<string, string> = { company: "Company", individual: "Individual" };

const FIELDS = ["make", "model", "year", "trim", "body_type", "color", "interior_color", "vin", "engine_no", "plate",
  "condition", "transmission", "drivetrain", "fuel", "engine_size", "horsepower", "seats", "doors", "mileage",
  "mileage_unit", "battery_kwh", "range_km", "battery_health", "features", "origin_country", "accident_history",
  "service_history", "warranty", "customs_status", "documents", "keys", "location", "source_id", "source_ref",
  "bought_on", "purchase_currency", "purchase_amount", "exchange_rate", "cost_price", "price", "received_on", "notes"];

type R = Record<string, any>;

/** Python's str() for form values. */
const pyStr = (v: any) => (v === null || v === undefined ? "None" : v === true ? "True" : v === false ? "False" : String(v));
const has = (allowed: string[] | Record<string, string>, v: any) =>
  Array.isArray(allowed) ? allowed.includes(v) : typeof v === "string" && Object.prototype.hasOwnProperty.call(allowed, v);

export function vehicleTitle(v: R) {
  const parts = [v.year ? String(v.year) : null, v.make, v.model, v.trim];
  return parts.filter((p) => T(p)).join(" ");
}

function mileageText(v: R) {
  if (v.mileage === null || v.mileage === undefined) return null;
  return `${commas(v.mileage)} ${v.mileage_unit === "mi" ? "mi" : "km"}`;
}

/** One line of specs for invoices: colour, chassis number, mileage and so on. */
function vehicleDetails(v: R) {
  const bits: string[] = [];
  if (v.color) bits.push(`Colour: ${v.color}`);
  if (v.vin) bits.push(`Chassis/VIN: ${v.vin}`);
  if (v.engine_no) bits.push(`Engine no: ${v.engine_no}`);
  if (v.mileage !== null && v.mileage !== undefined) bits.push(`Mileage: ${mileageText(v)}`);
  bits.push(CONDITIONS[v.condition] ?? v.condition);
  for (const key of ["body_type", "transmission", "fuel"]) if (v[key]) bits.push(v[key]);
  if (v.battery_kwh) bits.push(`${g(v.battery_kwh)} kWh battery`);
  bits.push(`Stock no: ${v.stock_no}`);
  return bits.join(" · ");
}

/** The vehicle as a sale agreement describes it (frozen into the agreement when it's made). */
export function agreementVehicle(v: R) {
  return {
    title: vehicleTitle(v), make: v.make, model: v.model, year: v.year, trim: v.trim, body_type: v.body_type, color: v.color,
    vin: v.vin, engine_no: v.engine_no, plate: v.plate, mileage: mileageText(v),
    condition: CONDITIONS[v.condition] ?? v.condition, transmission: v.transmission, fuel: v.fuel, engine_size: v.engine_size,
    customs: CUSTOMS[v.customs_status] ?? null, keys: v.keys, stock_no: v.stock_no,
  };
}

async function getVehicle(con: Db, id: number) {
  const v = await con.one("SELECT * FROM vehicles WHERE id = ?", id);
  if (!v) throw new AppError("That vehicle is no longer in the inventory.", 404);
  return v;
}

// ---------------------------------------------------------------- what the sales engine needs

async function lineFor(con: Db, itemId: number, line: any, _forSale: boolean, saleId: number | null) {
  const v = await con.one("SELECT * FROM vehicles WHERE id = ?", itemId);
  if (!v) throw new AppError("A vehicle on this document is no longer in the inventory.", 404);
  if (v.status === "sold" && v.sale_id !== saleId) throw new AppError(`${vehicleTitle(v)} (${v.stock_no}) has already been sold.`);
  const raw = get(line, "unit_price", get(line, "amount", v.price));
  const price = money(raw, `Price for ${vehicleTitle(v)}`);
  return { description: vehicleTitle(v), details: vehicleDetails(v), qty: 1, unit: null, unit_price: price };
}

async function canSell(con: Db, itemId: number, _qty: number) {
  return ["available", "reserved"].includes(await con.scalar("SELECT status FROM vehicles WHERE id = ?", itemId));
}

async function onSold(con: Db, now: Now, saleId: number, items: Line[], customerName: string, invoiceNo: string) {
  for (const x of items) {
    if (x.item_id) {
      await con.run("UPDATE vehicles SET status = 'sold', sale_id = ?, updated_at = ? WHERE id = ?", saleId, ts(now), x.item_id);
      await log(con, now, "vehicle.sold", `Sold ${x.description} to ${customerName} on ${invoiceNo} for ${naira(x.amount)}`,
        "vehicle", x.item_id);
    }
  }
}

async function onVoid(con: Db, now: Now, sale: R, _items: Line[]) {
  const back = await con.rows("SELECT id FROM vehicles WHERE sale_id = ?", sale.id);
  await con.run("UPDATE vehicles SET status = 'available', sale_id = NULL, updated_at = ? WHERE sale_id = ?", ts(now), sale.id);
  for (const v of back) await log(con, now, "vehicle.returned", `Back in stock: sale ${sale.invoice_no} was voided`, "vehicle", v.id);
  await agreements.voidForSale(con, now, sale);
  if (sale.kind === "charger") await chargers.returnForSale(con, now, sale);
  if (sale.kind === "repair") await repairs.reopenForSale(con, now, sale);
}

/** Editing a sale: its vehicles go back to available until the edited sale takes them again. */
async function onRelease(con: Db, now: Now, sale: R, _items: Line[]) {
  if (sale.kind === "charger") {
    throw new AppError("This is an EV charger sale. To change it, void it and record it again on the EV chargers page.");
  }
  if (sale.kind === "repair") {
    throw new AppError("This is a repair invoice. To change it, void it, change the job on the Auto repairs page, and invoice it again.");
  }
  const live = await con.one("SELECT agreement_no FROM agreements WHERE sale_id = ? AND status = 'active' LIMIT 1", sale.id);
  if (live) {
    throw new AppError(`This sale has agreement ${live.agreement_no}, made with these details. Void the agreement first ` +
      "(Agreements page), edit the sale, then make a new agreement.");
  }
  await con.run("UPDATE vehicles SET status = 'available', sale_id = NULL, updated_at = ? WHERE sale_id = ?", ts(now), sale.id);
}

/** Vehicles that can go on a sale or proforma: everything not yet sold. */
async function stockForForms(con: Db) {
  const found = await con.rows("SELECT * FROM vehicles WHERE status != 'sold' ORDER BY make, model, year DESC NULLS LAST, id");
  return found.map((v) => ({
    id: v.id, title: vehicleTitle(v), label: `${vehicleTitle(v)} · ${v.color || "no colour"} · ${v.stock_no}`,
    price: v.price, status: v.status, hint: v.vin ? `VIN ${v.vin}` : v.stock_no,
    available: null, unit: null, decimals: 0,
    // for matching a vehicle typed in on a proforma to the one that arrived
    make: v.make, model: v.model, year: v.year, trim: v.trim, color: v.color, vin: v.vin,
    condition: v.condition, stock_no: v.stock_no,
  }));
}

// ---------------------------------------------------------------- vehicles typed in on a proforma (not in stock)

const POPULAR_MAKES = ["Toyota", "Lexus", "Honda", "Hyundai", "Kia", "Mercedes-Benz", "BMW", "Audi", "Volkswagen", "Ford", "Nissan",
  "Mitsubishi", "Peugeot", "Land Rover", "Jeep", "Chevrolet", "Mazda", "Suzuki", "Tesla", "BYD", "Geely",
  "Chery", "GAC", "Changan", "Volvo", "Porsche", "Innoson", "Jetour", "Haval", "GWM"];

function choice(body: any, key: string, allowed: string[] | Record<string, string>, label: string) {
  const value = get(body, key) || null;
  if (value !== null && !has(allowed, value)) throw new AppError(`Choose the ${label}.`);
  return value;
}

/** A vehicle typed in on a proforma because it isn't in stock: quoted to order, or still on its way. */
function typedLine(line: any, i: number) {
  const s = line.spec;
  const vin = pyStr(get(s, "vin") || "").replace(/\s/g, "").toUpperCase();
  if (vin && !/^[A-Z0-9-]{6,17}$/.test(vin)) {
    throw new AppError(`Line ${i}: the chassis/VIN must be 6 to 17 letters and numbers (a VIN is at most 17).`);
  }
  const all: R = {
    make: text(s, "make", 40, `Line ${i}: enter the vehicle's make.`),
    model: text(s, "model", 60, `Line ${i}: enter the vehicle's model.`),
    year: whole(get(s, "year"), `Line ${i}: year`, 1950, new Date().getUTCFullYear() + 2),
    trim: text(s, "trim", 60),
    color: text(s, "color", 40),
    condition: choice(s, "condition", CONDITIONS, `vehicle's condition on line ${i}`),
    vin: vin || null,
    delivery: text(s, "delivery", 80),
    details: text(s, "details", 240),
  };
  const spec: R = {};
  for (const [k, v] of Object.entries(all)) if (v !== null && v !== undefined) spec[k] = v;
  const bits = ["color" in spec ? `Colour: ${spec.color}` : null,
    "vin" in spec ? `Chassis/VIN: ${spec.vin}` : null,
    "condition" in spec ? CONDITIONS[spec.condition] : null,
    spec.details ?? null,
    "delivery" in spec ? `Delivery: ${spec.delivery}` : null];
  const title = vehicleTitle({ year: spec.year ?? null, make: spec.make ?? null, model: spec.model ?? null, trim: spec.trim ?? null });
  const qty = whole(get(line, "qty") || 1, `Line ${i}: number of vehicles`, 1, 50)!;
  if (vin && qty > 1) throw new AppError(`Line ${i}: a VIN belongs to one vehicle. Set the number to 1, or leave the VIN out.`);
  return {
    description: title, details: bits.filter((b) => T(b)).join(" · ") || null, qty, unit: null,
    unit_price: money(get(line, "unit_price"), `Price for ${title}`), spec,
  };
}

/** Suggestions for typing in a vehicle on the proforma form. */
/** A vehicle typed in on a sale: added to the inventory (one per vehicle) so it's sold, archived and agreed like any other. */
async function stockTyped(con: Db, now: Now, line: any, i: number): Promise<number[]> {
  const s = isDict(line.spec) ? line.spec : {};
  const qty = whole(get(line, "qty") || 1, `Line ${i}: number of vehicles`, 1, 20)!;
  const vin = pyStr(get(s, "vin") || "").trim();
  if (vin && qty > 1) throw new AppError(`Line ${i}: a VIN belongs to one vehicle. Set the number to 1, or leave the VIN out.`);
  if (!T(get(s, "make"))) throw new AppError(`Line ${i}: enter the vehicle's make.`);
  const price = money(get(line, "unit_price"), `Line ${i}: price`);
  const condition = has(CONDITIONS, get(s, "condition")) ? get(s, "condition") : "new";
  const body = { ...s, vin, condition, price, notes: get(s, "details") || null, fuel: has(FUELS, get(s, "fuel")) ? get(s, "fuel") : null };
  const ids: number[] = [];
  for (let n = 0; n < qty; n++) ids.push((await create(con, now, body)).vehicle.id);
  return ids;
}

async function typedOptions(con: Db) {
  const models = new Map<string, Set<any>>();
  const add = (make: string, model: any) => {
    if (!models.has(make)) models.set(make, new Set());
    if (model !== undefined) models.get(make)!.add(model);
  };
  for (const r of await con.rows("SELECT DISTINCT make, model FROM vehicles WHERE make IS NOT NULL ORDER BY model")) add(r.make, r.model || undefined);
  for (const r of await con.rows("SELECT spec FROM proforma_items WHERE spec IS NOT NULL")) {
    const spec = JSON.parse(r.spec);
    if (T(spec.make)) add(spec.make, spec.model ?? null);
  }
  for (const make of POPULAR_MAKES) add(make, undefined);
  const out: R = {};
  for (const [make, found] of models) out[make] = sortedStrings([...found].filter((m) => T(m)));
  return {
    makes: [...models.keys()].sort((a, b) => cmp(a.toLowerCase(), b.toLowerCase())),
    models: out,
    conditions: CONDITIONS,
  };
}

async function linkExists(con: Db, id: number) {
  return !!(await con.one("SELECT 1 FROM vehicles WHERE id = ?", id));
}

async function linkOptions(con: Db) {
  return (await con.rows("SELECT * FROM vehicles ORDER BY status = 'sold', make, model, id"))
    .map((v) => ({ id: v.id, label: `${vehicleTitle(v)} (${v.stock_no})`, status: v.status }));
}

// ---------------------------------------------------------------- adding and editing vehicles

function number(value: any, label: string, lo: number, hi: number, decimals = 1) {
  if (value === null || value === undefined || pyStr(value).trim() === "") return null;
  const s = pyStr(value).replace(/[,\s]/g, "");
  if (!new RegExp(`^\\d{1,9}(\\.\\d{1,${decimals}})?$`).test(s)) throw new AppError(`${label}: enter a number.`);
  const n = parseFloat(s);
  if (!(lo <= n && n <= hi)) throw new AppError(`${label} must be between ${g(lo)} and ${g(hi)}.`);
  return n;
}

function features(value: any) {
  const items = Array.isArray(value) ? value : pyStr(value || "").split(/[,\n;]/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const name = pyStr(item || "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      out.push(name);
    }
  }
  return out.slice(0, 40).join(", ") || null;
}

function documents(value: any) {
  if (!T(value)) return null;
  if (!Array.isArray(value)) throw new AppError("Bad list of documents.");
  const out: string[] = [];
  for (const item of value) {
    const name = pyStr(item || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (name && !out.includes(name)) out.push(name);
  }
  return out.length ? JSON.stringify(out.slice(0, 20)) : null;
}

const toInt = (v: any) => {
  if (typeof v === "number") return Math.trunc(v);
  if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  return NaN;
};

/** The source chosen on the form, or a new one typed in (found by name if it's already on record). */
async function sourceId(con: Db, now: Now, body: any): Promise<number | null> {
  let sid: any = get(body, "source_id");
  if (T(sid)) {
    sid = toInt(sid);
    if (Number.isNaN(sid)) throw new AppError("Choose a source.");
    if (!(await con.one("SELECT 1 FROM sources WHERE id = ?", sid))) throw new AppError("That source isn't on record.");
    return sid;
  }
  const name = text(body, "source_name", 120);
  if (!name) return null;
  const row = await con.one("SELECT id FROM sources WHERE lower(name) = lower(?)", name);
  if (row) return row.id;
  const kind = has(SOURCE_KINDS, get(body, "source_kind")) ? get(body, "source_kind") : "company";
  return (await saveSource(con, now, null, { kind, name, country: get(body, "origin_country"), phone: get(body, "source_phone") })).id;
}

async function read(con: Db, body: any, now: Now) {
  const vin = pyStr(get(body, "vin") || "").replace(/\s/g, "").toUpperCase() || null;
  if (vin && !/^[A-Z0-9-]{6,17}$/.test(vin)) throw new AppError("Chassis/VIN: use 6 to 17 letters and numbers (a VIN is at most 17).");
  const condition = get(body, "condition") || "";
  if (!has(CONDITIONS, condition)) throw new AppError("Choose the vehicle's condition.");
  for (const key of ["received_on", "bought_on"]) {
    const value = pyStr(get(body, key) || "").trim();
    if (value && !isDay(value)) throw new AppError("Choose a valid date.");
  }
  const currency = get(body, "purchase_currency") || "NGN";
  if (!CURRENCIES.includes(currency)) throw new AppError("Choose the currency it was bought in.");
  const plate = text(body, "plate", 20);
  const f: R = {
    make: text(body, "make", 40, "Enter the make, e.g. Toyota."),
    model: text(body, "model", 60) ?? "",   // optional; the column is NOT NULL, so blank is stored as ""
    year: whole(get(body, "year"), "Year", 1950, now.year + 1),
    trim: text(body, "trim", 60),
    body_type: choice(body, "body_type", BODY_TYPES, "body type"),
    color: text(body, "color", 40),
    interior_color: text(body, "interior_color", 40),
    vin,
    engine_no: text(body, "engine_no", 40),
    plate: plate ? plate.toUpperCase() : null,
    condition,
    transmission: choice(body, "transmission", TRANSMISSIONS, "transmission"),
    drivetrain: choice(body, "drivetrain", DRIVETRAINS, "drivetrain"),
    fuel: choice(body, "fuel", FUELS, "fuel type"),
    engine_size: text(body, "engine_size", 40),
    horsepower: whole(get(body, "horsepower"), "Horsepower", 1, 3000),
    seats: whole(get(body, "seats"), "Seats", 1, 90),
    doors: whole(get(body, "doors"), "Doors", 0, 10),
    mileage: whole(get(body, "mileage"), "Mileage", 0, 2_000_000),
    mileage_unit: has(MILEAGE_UNITS, get(body, "mileage_unit")) ? get(body, "mileage_unit") : "km",
    battery_kwh: number(get(body, "battery_kwh"), "Battery size", 0.1, 500, 2),
    range_km: whole(get(body, "range_km"), "Range", 1, 3000),
    battery_health: whole(get(body, "battery_health"), "Battery health", 1, 100),
    features: features(get(body, "features")),
    origin_country: text(body, "origin_country", 60),
    accident_history: choice(body, "accident_history", ACCIDENTS, "accident history"),
    service_history: text(body, "service_history", 600),
    warranty: text(body, "warranty", 120),
    customs_status: choice(body, "customs_status", CUSTOMS, "customs status"),
    documents: documents(get(body, "documents")),
    keys: whole(get(body, "keys"), "Number of keys", 0, 10),
    location: text(body, "location", 60),
    source_id: await sourceId(con, now, body),
    source_ref: text(body, "source_ref", 80),
    bought_on: pyStr(get(body, "bought_on") || "").trim() || null,
    purchase_currency: currency,
    purchase_amount: null,
    exchange_rate: null,
    cost_price: money(get(body, "cost_price"), "Cost price", false, true),
    price: money(get(body, "price"), "Selling price", false),   // optional: 0 means no asking price yet
    received_on: pyStr(get(body, "received_on") || "").trim() || null,
    notes: text(body, "notes", 1000),
  };
  if (currency !== "NGN") {
    // bought abroad: the naira cost is the foreign price × the exchange rate (both optional; no cost until both are in)
    f.purchase_amount = whole(get(body, "purchase_amount"), `Price paid in ${currency}`, 1, 999_999_999);
    f.exchange_rate = number(get(body, "exchange_rate"), "Exchange rate", 0.0001, 100_000, 4);
    f.cost_price = f.purchase_amount && f.exchange_rate ? Math.trunc(pyRound(f.purchase_amount * f.exchange_rate)) : 0;
  }
  return f;
}

async function checkVin(con: Db, vin: string | null, vehicleId: number | null = null) {
  if (vin) {
    const other = await con.one("SELECT stock_no FROM vehicles WHERE vin = ? AND id != ?", vin, vehicleId || 0);
    if (other) throw new AppError(`That chassis/VIN is already on ${other.stock_no}.`);
  }
}

async function create(con: Db, now: Now, body: any) {
  const f = await read(con, body, now);
  await checkVin(con, f.vin);
  f.received_on = f.received_on || day(now);
  const stockNo = await nextNumber(con, "vehicle", "STK");
  const cols = ["stock_no", ...FIELDS, "status", "created_at", "updated_at"];
  const id = await con.insert(`INSERT INTO vehicles (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    stockNo, ...FIELDS.map((k) => f[k]), "available", ts(now), ts(now));
  const v = await getVehicle(con, id);
  const source = f.source_id ? await con.scalar("SELECT name FROM sources WHERE id = ?", f.source_id) : null;
  await log(con, now, "vehicle.added", `Added ${vehicleTitle(v)} (${stockNo}) to the inventory at ${naira(f.price)}` +
    (source ? `, bought from ${source}` : ""), "vehicle", id);
  return { ok: true, vehicle: await vehicleRow(con, v) };
}

async function update(con: Db, now: Now, id: number, body: any) {
  const v = await getVehicle(con, id);
  const f = await read(con, body, now);
  await checkVin(con, f.vin, id);
  f.received_on = f.received_on || v.received_on;
  await con.run(`UPDATE vehicles SET ${FIELDS.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`,
    ...FIELDS.map((k) => f[k]), ts(now), id);
  const changes: string[] = [];
  if (f.price !== v.price) changes.push(`price ${naira(v.price)} → ${naira(f.price)}`);
  if (f.location !== v.location && f.location) changes.push(`moved to ${f.location}`);
  await log(con, now, "vehicle.edited", `Edited ${vehicleTitle(v)} (${v.stock_no})` + (changes.length ? `: ${changes.join(", ")}` : ""),
    "vehicle", id);
  return { ok: true, vehicle: await vehicleRow(con, await getVehicle(con, id)) };
}

async function setStatus(con: Db, now: Now, id: number, status: any) {
  const v = await getVehicle(con, id);
  if (status !== "available" && status !== "reserved") throw new AppError("Choose available or reserved.");
  if (v.status === "sold") throw new AppError("This vehicle has been sold. Void the sale to put it back in stock.");
  if (v.status !== status) {
    await con.run("UPDATE vehicles SET status = ?, updated_at = ? WHERE id = ?", status, ts(now), id);
    await log(con, now, `vehicle.${status}`, `Marked ${vehicleTitle(v)} (${v.stock_no}) as ${status}`, "vehicle", id);
  }
  return { ok: true };
}

async function remove(con: Db, now: Now, id: number) {
  const v = await getVehicle(con, id);
  if (v.status === "sold") throw new AppError("A sold vehicle stays on record. Void the sale first if it was a mistake.");
  await con.run("UPDATE expenses SET link_id = NULL WHERE link_id = ?", id);
  await con.run("UPDATE proforma_items SET item_id = NULL WHERE item_id = ?", id);
  await con.run("UPDATE sale_items SET item_id = NULL WHERE item_id = ?", id);
  await con.run("DELETE FROM vehicles WHERE id = ?", id);
  await log(con, now, "vehicle.removed", `Removed ${vehicleTitle(v)} (${v.stock_no}) from the inventory`, "vehicle", id);
  return { ok: true };
}

async function vehicleRow(con: Db, v: R, spent: number | null = null, sold: R | null | undefined = undefined,
  sources: Map<number, R> | null = null) {
  const out: R = { ...v };
  out.title = vehicleTitle(v);
  out.condition_label = CONDITIONS[v.condition] ?? v.condition;
  out.mileage_text = mileageText(v);
  out.features = (v.features || "").split(",").map((x: string) => x.trim()).filter((x: string) => x);
  out.documents = v.documents ? JSON.parse(v.documents) : [];
  let src: R | null | undefined;
  if (sources !== null) src = sources.get(v.source_id);
  else src = v.source_id ? await con.one("SELECT id, name, kind FROM sources WHERE id = ?", v.source_id) : null;
  out.source = src ? { ...src } : null;
  out.expenses = spent !== null ? spent
    : (await con.scalar("SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE link_id = ?", v.id)) || 0;
  if ((sold === undefined || sold === null) && v.sale_id) {
    sold = await con.one("SELECT s.invoice_no, s.sold_on, s.customer_name, s.customer_id, i.amount FROM sales s " +
      "JOIN sale_items i ON i.sale_id = s.id AND i.item_id = ? WHERE s.id = ?", v.id, v.sale_id);
  }
  out.sold = sold ? { ...sold } : null;
  const earned = out.sold ? out.sold.amount : v.price;
  out.margin = earned - v.cost_price - out.expenses;
  return out;
}

// ---------------------------------------------------------------- smart search

const WORD_FILTERS: Record<string, [string, string]> = {
  electric: ["fuel", "Electric"], ev: ["fuel", "Electric"], evs: ["fuel", "Electric"],
  hybrid: ["fuel", "Hybrid"], hybrids: ["fuel", "Hybrid"], phev: ["fuel", "Plug-in hybrid"],
  petrol: ["fuel", "Petrol"], gasoline: ["fuel", "Petrol"], diesel: ["fuel", "Diesel"],
  automatic: ["transmission", "Automatic"], auto: ["transmission", "Automatic"], manual: ["transmission", "Manual"],
  suv: ["body_type", "SUV"], suvs: ["body_type", "SUV"], jeep: ["body_type", "SUV"], sedan: ["body_type", "Sedan"],
  saloon: ["body_type", "Sedan"], hatchback: ["body_type", "Hatchback"], crossover: ["body_type", "Crossover"],
  pickup: ["body_type", "Pickup"], "pick-up": ["body_type", "Pickup"], van: ["body_type", "Van / minivan"],
  minivan: ["body_type", "Van / minivan"], bus: ["body_type", "Bus"], coupe: ["body_type", "Coupe"],
  convertible: ["body_type", "Convertible"], wagon: ["body_type", "Wagon"], truck: ["body_type", "Truck"],
  awd: ["drivetrain", "AWD"], "4wd": ["drivetrain", "4WD"], "4x4": ["drivetrain", "4WD"], fwd: ["drivetrain", "FWD"],
  rwd: ["drivetrain", "RWD"],
  new: ["condition", "new"], tokunbo: ["condition", "foreign_used"], used: ["condition", "used"],
  available: ["status", "available"], reserved: ["status", "reserved"], sold: ["status", "sold"],
};
const PHRASES: [string, [string, string]][] = [
  ["\\bbrand[\\s-]*new\\b", ["condition", "new"]],
  ["\\b(foreign|belgium|belgian|us|american|canadian)[\\s-]*used\\b", ["condition", "foreign_used"]],
  ["\\b(nigerian|naija|local(ly)?)[\\s-]*used\\b", ["condition", "local_used"]],
  ["\\bin[\\s-]*stock\\b", ["status", "stock"]],
  ["\\bplug[\\s-]*in(\\s+hybrid)?\\b", ["fuel", "Plug-in hybrid"]],
];
const MAKE_ALIASES: Record<string, string> = {
  benz: "Mercedes-Benz", mercedes: "Mercedes-Benz", vw: "Volkswagen", chevy: "Chevrolet",
  landrover: "Land Rover", "range rover": "Land Rover",
};
const TEXT_COLS = ["v.stock_no", "v.vin", "v.make", "v.model", "v.trim", "v.color", "v.interior_color", "v.plate", "v.engine_no",
  "v.body_type", "v.fuel", "v.features", "v.origin_country", "v.location", "v.source_ref", "src.name",
  "buyer.customer_name"];
const LABELS: Record<string, string> = {
  fuel: "Fuel", transmission: "Transmission", body_type: "Body", drivetrain: "Drive", status: "Status", condition: "Condition",
};
const STATUS_LABEL: Record<string, string> = { stock: "In stock", available: "Available", reserved: "Reserved", sold: "Sold" };

function amount(n: string, unit: string | undefined) {
  let value = parseFloat(n.replace(/,/g, ""));
  const u = (unit || "").toLowerCase();
  if (u === "k") value *= 1_000;
  else if (["m", "mil", "million", "millions"].includes(u)) value *= 1_000_000;
  else if (["b", "bn", "billion"].includes(u)) value *= 1_000_000_000;
  return Math.trunc(value);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\\-]/g, "\\$&");

/** Read a free-text search: pull out what it means (make, year, price, fuel, body…) and keep the rest as words. */
export function parseSearch(q: string, makes: string[]): [R, string[], string[]] {
  let s = " " + (q || "").toLowerCase().trim() + " ";
  const filters: R = {};
  const reading: string[] = [];

  const take = (pattern: string, handle: (m: RegExpMatchArray) => void) => {
    const re = new RegExp(pattern, "g");
    for (const m of [...s.matchAll(re)]) handle(m);
    s = s.replace(re, " ");
  };

  for (const [pattern, [key, value]] of PHRASES) take(pattern, () => { filters[key] = value; });
  const money_ = "₦?\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k|m|mil|million|millions|b|bn|billion)?\\b";
  take("\\b(?:under|below|less than|max|upto|up to|<)\\s*(\\d[\\d,]*)\\s*(km|kms|miles|mi)\\b", (m) => {
    filters.mileage_max = Math.trunc(parseInt(m[1].replace(/,/g, ""), 10) * (["miles", "mi"].includes(m[2]) ? 1.609 : 1));
  });
  take("(?:\\bunder|\\bbelow|\\bless than|\\bmax|\\bupto|\\bup to|<)\\s*" + money_, (m) => { filters.price_max = amount(m[1], m[2]); });
  take("(?:\\bover|\\babove|\\bmore than|\\bmin|>)\\s*" + money_, (m) => { filters.price_min = amount(m[1], m[2]); });
  take("\\b(19[5-9]\\d|20[0-4]\\d)\\s*(?:-|to|–)\\s*(19[5-9]\\d|20[0-4]\\d)\\b", (m) => {
    filters.year_from = parseInt(m[1], 10);
    filters.year_to = parseInt(m[2], 10);
  });
  take("\\b(19[5-9]\\d|20[0-4]\\d)\\s*(?:\\+|and newer|or newer|upwards)", (m) => { filters.year_from = parseInt(m[1], 10); });
  for (const [alias, make] of Object.entries(MAKE_ALIASES)) take("\\b" + escapeRe(alias) + "\\b", () => { filters.make = make; });

  const known = new Map(makes.map((m) => [m.toLowerCase(), m]));
  const words: string[] = [];
  for (let word of s.split(/\s+/)) {
    word = word.replace(/^[.,;:!?"'()]+|[.,;:!?"'()]+$/g, "");
    if (!word) continue;
    if (Object.prototype.hasOwnProperty.call(WORD_FILTERS, word)) {
      const [key, value] = WORD_FILTERS[word];
      filters[key] = value;
    } else if (known.has(word)) {
      filters.make = known.get(word);
    } else if (/^(19[5-9]\d|20[0-4]\d)$/.test(word)) {
      filters.year_or_text = parseInt(word, 10);
    } else {
      words.push(word);
    }
  }

  if ("make" in filters) reading.push(`Make: ${filters.make}`);
  for (const key of ["body_type", "fuel", "transmission", "drivetrain"]) if (key in filters) reading.push(`${LABELS[key]}: ${filters[key]}`);
  if ("condition" in filters) reading.push(filters.condition === "used" ? "Used (any)" : CONDITIONS[filters.condition]);
  if ("status" in filters) reading.push(STATUS_LABEL[filters.status]);
  if ("year_from" in filters || "year_to" in filters) {
    const a = filters.year_from ?? null;
    const b = filters.year_to ?? null;
    reading.push(a && b ? `Year ${a}–${b}` : a ? `Year ${a} or newer` : `Year ${b} or older`);
  }
  if ("year_or_text" in filters) reading.push(`Year ${filters.year_or_text}`);
  if ("price_min" in filters) reading.push(`Over ₦${commas(filters.price_min)}`);
  if ("price_max" in filters) reading.push(`Under ₦${commas(filters.price_max)}`);
  if ("mileage_max" in filters) reading.push(`Under ${commas(filters.mileage_max)} km`);
  for (const w of words) reading.push(`"${w}"`);
  return [filters, words, reading];
}

const ADVANCED: Record<string, [string, "str" | "int"]> = {
  make: ["make", "str"], model: ["model", "str"], body_type: ["body_type", "str"], fuel: ["fuel", "str"],
  transmission: ["transmission", "str"], drivetrain: ["drivetrain", "str"], condition: ["condition", "str"],
  color: ["color", "str"], origin: ["origin_country", "str"], location: ["location", "str"], customs: ["customs_status", "str"],
  source_id: ["source_id", "int"], year_from: ["year_from", "int"], year_to: ["year_to", "int"],
  price_min: ["price_min", "int"], price_max: ["price_max", "int"], mileage_max: ["mileage_max", "int"],
};
// SQLite puts empty values first when sorting up and last when sorting down; PostgreSQL needs telling.
const SORTS: Record<string, string> = {
  newest: "v.created_at DESC, v.id DESC", oldest: "v.created_at, v.id", price_asc: "v.price, v.id",
  price_desc: "v.price DESC, v.id DESC", year_desc: "v.year DESC NULLS LAST, v.id DESC", year_asc: "v.year NULLS FIRST, v.id",
  mileage_asc: "km NULLS FIRST, v.id", make: "v.make, v.model, v.year DESC NULLS LAST",
};
const KM = "(CASE WHEN v.mileage_unit = 'mi' THEN v.mileage * 1.609 ELSE v.mileage END)";

/** SQL conditions for a search. Everything is a parameter; nothing typed ever becomes SQL. */
function where(filters: R, words: string[]): [string[], any[]] {
  const w: string[] = [];
  const args: any[] = [];
  for (const word of words) {
    w.push("(" + TEXT_COLS.map((c) => `lower(coalesce(${c}, '')) ILIKE ?`).join(" OR ") + ")");
    for (const _ of TEXT_COLS) args.push(`%${word}%`);
  }
  if ("year_or_text" in filters) {
    const y = filters.year_or_text;
    w.push("(v.year = ? OR " + TEXT_COLS.map((c) => `coalesce(${c}, '') ILIKE ?`).join(" OR ") + ")");
    args.push(y);
    for (const _ of TEXT_COLS) args.push(`%${y}%`);
  }
  for (const key of ["make", "body_type", "fuel", "transmission", "drivetrain", "origin_country", "location", "customs_status"]) {
    if (T(filters[key])) {
      w.push(`lower(coalesce(v.${key}, '')) = lower(?)`);
      args.push(filters[key]);
    }
  }
  if (T(filters.model)) {
    w.push("lower(v.model) ILIKE ?");
    args.push(`%${String(filters.model).toLowerCase()}%`);
  }
  if (T(filters.color)) {
    w.push("(lower(coalesce(v.color, '')) ILIKE ? OR lower(coalesce(v.interior_color, '')) ILIKE ?)");
    args.push(`%${String(filters.color).toLowerCase()}%`, `%${String(filters.color).toLowerCase()}%`);
  }
  if (filters.condition === "used") {
    w.push("v.condition IN ('foreign_used', 'local_used')");
  } else if (T(filters.condition)) {
    w.push("v.condition = ?");
    args.push(filters.condition);
  }
  if (T(filters.source_id)) {
    w.push("v.source_id = ?");
    args.push(filters.source_id);
  }
  for (const [key, sql] of [["year_from", "v.year >= ?"], ["year_to", "v.year <= ?"], ["price_min", "v.price >= ?"],
    ["price_max", "v.price <= ?"], ["mileage_max", `${KM} <= ?`]]) {
    if (filters[key] !== null && filters[key] !== undefined) {
      w.push(sql);
      args.push(filters[key]);
    }
  }
  return [w, args];
}

const STATUS_CLAUSE: Record<string, string> = {
  stock: "v.status != 'sold'", available: "v.status = 'available'", reserved: "v.status = 'reserved'", sold: "v.status = 'sold'",
};

const BASE = "FROM vehicles v LEFT JOIN sources src ON src.id = v.source_id " +
  "LEFT JOIN sales buyer ON buyer.id = v.sale_id AND buyer.status = 'active'";

async function vehicleList(con: Db, now: Now, query: R = {}) {
  const makes = (await con.rows("SELECT DISTINCT make FROM vehicles")).map((r) => r.make);
  const [filters, words, reading] = parseSearch(query.q || "", makes);
  for (const [param, [key, cast]] of Object.entries(ADVANCED)) {
    const raw = String(query[param] || "").trim();
    if (raw) {
      if (cast === "int") {
        const s = raw.replace(/,/g, "");
        if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new AppError(`Advanced search: ${param.replace(/_/g, " ")} must be a number.`);
        filters[key] = parseInt(s, 10);
      } else {
        filters[key] = raw;
      }
    }
  }
  let status = query.status;
  if (!status) {
    status = filters.status;
    delete filters.status;
  }
  status = status || "stock";
  const [w, args] = where(filters, words);

  // how many of each status match, so the tabs can show counts for this search
  const byStatus: R = {};
  for (const r of await con.rows(`SELECT v.status, COUNT(*) AS n ${BASE}` + (w.length ? ` WHERE ${w.join(" AND ")}` : "") +
    " GROUP BY v.status", ...args)) byStatus[r.status] = r.n;
  const clause = STATUS_CLAUSE[status];
  const sqlWhere = clause ? [...w, clause] : w;
  const order = SORTS[query.sort || "newest"] ?? SORTS.newest;
  const found = await con.rows(`SELECT v.*, ${KM} AS km ${BASE}` + (sqlWhere.length ? ` WHERE ${sqlWhere.join(" AND ")}` : "") +
    ` ORDER BY ${order}`, ...args);

  const spent = new Map<number, number>();
  for (const r of await con.rows("SELECT link_id, SUM(amount) AS total FROM expenses WHERE link_id IS NOT NULL GROUP BY link_id")) {
    spent.set(r.link_id, r.total);
  }
  const sold = new Map<number, R>();
  for (const r of await con.rows("SELECT i.item_id, s.invoice_no, s.sold_on, s.customer_name, s.customer_id, i.amount FROM sale_items i " +
    "JOIN sales s ON s.id = i.sale_id WHERE s.status = 'active' AND i.item_id IS NOT NULL")) sold.set(r.item_id, r);
  const sources = new Map<number, R>();
  for (const r of await con.rows("SELECT id, name, kind FROM sources")) sources.set(r.id, r);
  const vehicles: R[] = [];
  for (const v of found) vehicles.push(await vehicleRow(con, v, spent.get(v.id) ?? 0, sold.get(v.id) ?? null, sources));

  const every: R[] = [];
  for (const v of await con.rows("SELECT * FROM vehicles")) every.push(await vehicleRow(con, v, spent.get(v.id) ?? 0, sold.get(v.id) ?? null, sources));
  const month = day(now).slice(0, 7);
  const stock = every.filter((v) => v.status !== "sold");
  const soldMonth = every.filter((v) => v.status === "sold" && v.sold && v.sold.sold_on.slice(0, 7) === month);
  const brands = new Map<string, R>();
  for (const v of every) {
    if (!brands.has(v.make)) brands.set(v.make, { make: v.make, stock: 0, all: 0 });
    const b = brands.get(v.make)!;
    b.all += 1;
    b.stock += v.status !== "sold" ? 1 : 0;
  }
  const models = new Map<string, Set<string>>();
  for (const v of every) {
    if (!models.has(v.make)) models.set(v.make, new Set());
    models.get(v.make)!.add(v.model);
  }
  const modelsOut: R = {};
  for (const [k, set] of models) modelsOut[k] = sortedStrings(set);
  const years = every.filter((v) => T(v.year)).map((v) => v.year);
  const n = (k: string) => byStatus[k] ?? 0;
  return {
    vehicles,
    search: {
      reading, status, matched: vehicles.length,
      by_status: {
        stock: n("available") + n("reserved"), available: n("available"), reserved: n("reserved"), sold: n("sold"),
        all: sum(Object.values(byStatus)),
      },
    },
    summary: {
      in_stock: stock.length,
      available: stock.filter((v) => v.status === "available").length,
      reserved: stock.filter((v) => v.status === "reserved").length,
      stock_value: sum(stock.map((v) => v.price)),
      stock_cost: sum(stock.map((v) => v.cost_price + v.expenses)),
      expected_margin: sum(stock.map((v) => v.margin)),
      sold_month: soldMonth.length,
      sold_month_value: sum(soldMonth.map((v) => v.sold.amount)),
    },
    facets: {
      brands: [...brands.values()].sort((a, b) => b.stock - a.stock || cmp(a.make, b.make)),
      models: modelsOut,
      colors: sortedStrings(new Set(every.filter((v) => T(v.color)).map((v) => v.color))),
      origins: sortedStrings(new Set(every.filter((v) => T(v.origin_country)).map((v) => v.origin_country))),
      locations: sortedStrings(new Set([...every.filter((v) => T(v.location)).map((v) => v.location), ...LOCATIONS])),
      sources: [...sources.values()].sort((a, b) => cmp(a.name, b.name)).map((s) => ({ id: s.id, name: s.name, kind: s.kind })),
      years: [years.length ? Math.min(...years) : null, years.length ? Math.max(...years) : null],
    },
    options: options(),
  };
}

function options() {
  return {
    conditions: CONDITIONS, transmissions: TRANSMISSIONS, fuels: FUELS, body_types: BODY_TYPES,
    drivetrains: DRIVETRAINS, mileage_units: MILEAGE_UNITS, customs: CUSTOMS, accidents: ACCIDENTS,
    documents: DOCUMENTS, currencies: CURRENCIES, locations: LOCATIONS, countries: COUNTRIES, source_kinds: SOURCE_KINDS,
  };
}

async function vehicleDetail(con: Db, id: number) {
  const v = await getVehicle(con, id);
  const out = await vehicleRow(con, v);
  out.expense_list = await con.rows("SELECT id, spent_on, category, description, amount FROM expenses " +
    "WHERE link_id = ? ORDER BY spent_on DESC, id DESC", id);
  out.proformas = await con.rows("SELECT p.id, p.proforma_no, p.issued_on, p.valid_until, p.customer_name, p.status, " +
    "i.amount FROM proforma_items i JOIN proformas p ON p.id = i.proforma_id WHERE i.item_id = ? ORDER BY p.issued_on DESC, p.id", id);
  out.history = await con.rows("SELECT at, actor, summary FROM activity WHERE ref_type = 'vehicle' AND ref_id = ? " +
    "ORDER BY id DESC LIMIT 20", id);
  out.labels = { customs: CUSTOMS[v.customs_status] ?? null, accident: ACCIDENTS[v.accident_history] ?? null };
  out.photos = await photosOf(con, id);
  return out;
}

// ---------------------------------------------------------------- vehicle photos

const MAX_PHOTOS = 5;
const MAX_PHOTO_CHARS = 450_000;   // the browser shrinks each to WebP, usually well under 100 KB

async function photosOf(con: Db, id: number) {
  return await con.rows("SELECT id, image FROM vehicle_photos WHERE vehicle_id = ? ORDER BY position, id", id);
}

async function addPhoto(con: Db, now: Now, id: number, body: any) {
  const v = await getVehicle(con, id);
  const image = pyStr(get(body, "image") || "");
  if (!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(image)) throw new AppError("Send the photo as a WebP image.");
  if (image.length > MAX_PHOTO_CHARS) throw new AppError("That photo is too large. Try another.");
  const count = Number(await con.scalar("SELECT count(*) FROM vehicle_photos WHERE vehicle_id = ?", id));
  if (count >= MAX_PHOTOS) throw new AppError(`A vehicle can have at most ${MAX_PHOTOS} photos. Remove one first.`);
  const position = Number(await con.scalar("SELECT coalesce(max(position), 0) FROM vehicle_photos WHERE vehicle_id = ?", id)) + 1;
  const photoId = await con.insert("INSERT INTO vehicle_photos (vehicle_id, image, position, created_by, created_at) VALUES (?,?,?,?,?)",
    id, image, position, con.actor, ts(now));
  await log(con, now, "vehicle.photo", `Added a photo to ${vehicleTitle(v)} (${v.stock_no})`, "vehicle", id);
  return { ok: true, photo: { id: photoId, image } };
}

async function removePhoto(con: Db, now: Now, id: number, photoId: number) {
  const v = await getVehicle(con, id);
  if (!(await con.one("SELECT 1 FROM vehicle_photos WHERE id = ? AND vehicle_id = ?", photoId, id))) {
    throw new AppError("That photo is no longer on this vehicle.", 404);
  }
  await con.run("DELETE FROM vehicle_photos WHERE id = ?", photoId);
  await log(con, now, "vehicle.photo", `Removed a photo from ${vehicleTitle(v)} (${v.stock_no})`, "vehicle", id);
  return { ok: true };
}

// ---------------------------------------------------------------- the Sources page

async function saveSource(con: Db, now: Now, id: number | null, body: any) {
  const kind = get(body, "kind") || "";
  if (!has(SOURCE_KINDS, kind)) throw new AppError("Choose company or individual.");
  const name = text(body, "name", 120, "Enter the source's name.")!;
  if (await con.one("SELECT 1 FROM sources WHERE lower(name) = lower(?) AND id != ?", name, id || 0)) {
    throw new AppError(`${name} is already a source.`);
  }
  const email = text(body, "email", 120);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AppError("Enter a valid email, or leave it blank.");
  const vals = [kind, name, text(body, "phone", 40), email, text(body, "address", 240), text(body, "country", 60),
    kind === "company" ? text(body, "contact_person", 120) : null, text(body, "notes", 600)];
  const cols = ["kind", "name", "phone", "email", "address", "country", "contact_person", "notes"];
  if (id) {
    if (!(await con.one("SELECT 1 FROM sources WHERE id = ?", id))) throw new AppError("That source isn't on record.", 404);
    await con.run(`UPDATE sources SET ${cols.map((c) => c + " = ?").join(", ")}, updated_at = ? WHERE id = ?`, ...vals, ts(now), id);
    await log(con, now, "source.edited", `Edited source ${name}`, "source", id);
  } else {
    const num = await nextNumber(con, "source", "SRC");
    id = await con.insert(`INSERT INTO sources (source_no, ${cols.join(", ")}, created_at, updated_at) ` +
      `VALUES (${[0, ...cols, 1, 2].map(() => "?").join(", ")})`, num, ...vals, ts(now), ts(now));
    await log(con, now, "source.added", `Added source ${name} (${num})`, "source", id);
  }
  return { ok: true, id };
}

async function removeSource(con: Db, now: Now, id: number) {
  const s = await con.one("SELECT * FROM sources WHERE id = ?", id);
  if (!s) throw new AppError("That source isn't on record.", 404);
  if (await con.one("SELECT 1 FROM vehicles WHERE source_id = ?", id)) throw new AppError("Vehicles on record came from this source, so it stays.");
  await con.run("DELETE FROM sources WHERE id = ?", id);
  await log(con, now, "source.removed", `Removed source ${s.name}`, "source", id);
  return { ok: true };
}

function sourceFigures(vehicles: R[]) {
  const sold = vehicles.filter((v) => v.status === "sold" && v.sold);
  const bought = vehicles.map((v) => v.bought_on || v.received_on || "");
  return {
    vehicles: vehicles.length,
    in_stock: vehicles.filter((v) => v.status !== "sold").length,
    sold: sold.length,
    bought_for: sum(vehicles.map((v) => v.cost_price)),
    sold_for: sum(sold.map((v) => v.sold.amount)),
    profit: sum(sold.map((v) => v.margin)),
    last_bought: (bought.length ? bought.reduce((a, b) => (b > a ? b : a)) : "") || null,
    makes: sortedStrings(new Set(vehicles.map((v) => v.make))),
  };
}

async function sourceList(con: Db, now: Now) {
  const found = (await vehicleList(con, now, { status: "all" })).vehicles;
  const bySource = new Map<number, R[]>();
  for (const v of found) {
    if (v.source_id) {
      if (!bySource.has(v.source_id)) bySource.set(v.source_id, []);
      bySource.get(v.source_id)!.push(v);
    }
  }
  const sources: R[] = [];
  for (const s of await con.rows("SELECT * FROM sources ORDER BY lower(name)")) {
    Object.assign(s, sourceFigures(bySource.get(s.id) || []));
    sources.push(s);
  }
  return {
    sources,
    kinds: SOURCE_KINDS, countries: COUNTRIES,
    summary: {
      count: sources.length,
      companies: sources.filter((s) => s.kind === "company").length,
      vehicles: sum(sources.map((s) => s.vehicles)),
      unsourced: found.filter((v) => !v.source_id).length,
      bought_for: sum(sources.map((s) => s.bought_for)),
      profit: sum(sources.map((s) => s.profit)),
    },
  };
}

async function sourceDetail(con: Db, now: Now, id: number) {
  const s = await con.one("SELECT * FROM sources WHERE id = ?", id);
  if (!s) throw new AppError("That source isn't on record.", 404);
  const out: R = { ...s };
  out.vehicle_list = (await vehicleList(con, now, { status: "all", source_id: String(id) })).vehicles;
  Object.assign(out, sourceFigures(out.vehicle_list));
  out.kind_label = SOURCE_KINDS[s.kind] ?? s.kind;
  out.history = await con.rows("SELECT at, actor, summary FROM activity WHERE ref_type = 'source' AND ref_id = ? " +
    "ORDER BY id DESC LIMIT 15", id);
  return out;
}

// ---------------------------------------------------------------- the Dashboard page: Felsmart's own part

async function dashboard(con: Db, now: Now) {
  const today = day(now);
  const stock = await con.rows("SELECT * FROM vehicles WHERE status != 'sold' ORDER BY received_on NULLS FIRST, id");
  for (const v of stock) v.days = daysBetween(v.received_on || v.created_at.slice(0, 10), today);
  const reserved = stock.filter((v) => v.status === "reserved");
  const aged = stock.filter((v) => v.status === "available" && v.days > 90);
  const value = sum(stock.map((v) => v.price || 0));
  const month = today.slice(0, 7);
  const soldMonth = await con.rows("SELECT i.amount FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE s.status = 'active' " +
    "AND i.item_id IS NOT NULL AND substr(s.sold_on, 1, 7) = ?", month);
  const sold90 = (await con.scalar("SELECT COUNT(DISTINCT i.item_id) FROM sale_items i JOIN sales s ON s.id = i.sale_id " +
    "WHERE s.status = 'active' AND i.item_id IS NOT NULL AND s.sold_on >= ?", addDays(today, -90))) || 0;
  const through = sold90 + stock.length ? pyRound((100 * sold90) / (sold90 + stock.length)) : 0;
  const makes = await con.rows("SELECT v.make AS label, COUNT(*) AS n, SUM(i.amount) AS amount FROM sale_items i " +
    "JOIN sales s ON s.id = i.sale_id JOIN vehicles v ON v.id = i.item_id WHERE s.status = 'active' " +
    "AND s.sold_on >= ? GROUP BY v.make ORDER BY amount DESC LIMIT 5", today.slice(0, 4) + "-01-01");
  const state = (v: R) => (v.status === "reserved" ? "reserved" : v.days > 90 ? "aged" : "available");
  const s = (n: number) => (n !== 1 ? "s" : "");
  return {
    tiles: [
      { key: "stock", label: "Vehicles in stock", icon: "car", value: stock.length, format: "count",
        sub: `${short(value)} at selling price` + (reserved.length ? ` · ${reserved.length} reserved` : ""), link: link("vehicles") },
      { key: "sold", label: "Sold this month", icon: "tag", value: soldMonth.length, format: "count",
        sub: `${soldMonth.length === 1 ? "vehicle" : "vehicles"} · ${short(sum(soldMonth.map((r) => r.amount)))}`, link: link("sales") },
    ],
    feature: {
      title: "Stock", page: "vehicles",
      dots: stock.slice(0, 40).map((v) => ({
        id: v.id, label: String(parseInt(v.stock_no.replace(/\D/g, "") || "0", 10)), state: state(v),
        title: `${vehicleTitle(v)} · ${v.color || "no colour"} · ${v.status} · ${v.days} days in stock`,
        link: link("vehicles", `vehicle=${v.id}`),
      })),
      legend: [["available", "Available"], ["reserved", "Reserved"], ["aged", "Over 90 days"]],
      gauge: { value: through, label: "Sell-through · 90 days" },
      headline: `${short(value)} in stock`,
      sub: `${stock.length} vehicle${s(stock.length)}` + (reserved.length ? ` · ${reserved.length} reserved` : "") +
        (aged.length ? ` · ${aged.length} over 90 days` : ""),
    },
    attention: aged.length
      ? [{ tone: "warn", title: `${aged.length} vehicle${s(aged.length)} in stock over 90 days`,
        detail: aged.slice(0, 3).map(vehicleTitle).join(", ") + (aged.length > 3 ? "…" : ""), link: link("vehicles") }]
      : [],
    top: {
      title: "Best-selling makes", period: "This year",
      rows: makes.map((r) => ({ label: r.label, value: r.amount, sub: `${r.n} sold` })), link: link("vehicles"),
    },
  };
}

// ---------------------------------------------------------------- its pages

const routes = new Routes();
routes.get("/vehicles", (c) => vehicleList(c.con, c.now, c.query));
routes.get("/vehicles/(\\d+)", (c) => vehicleDetail(c.con, c.arg(1)));
routes.get("/vehicle-options", async (c) => ({
  ...options(), sources: await c.con.rows("SELECT id, name, kind, country FROM sources ORDER BY name"),
}));
routes.post("/vehicles", (c) => create(c.con, c.now, c.body));
// a photo of the VIN in, the vehicle's details out (nothing is saved: the form fills, staff check it)
routes.post("/vehicles/scan-vin", (c) => scanVin(c.body, { bodyTypes: BODY_TYPES, fuels: FUELS, transmissions: TRANSMISSIONS, drivetrains: DRIVETRAINS }));
routes.post("/vehicles/(\\d+)", (c) => update(c.con, c.now, c.arg(1), c.body));
routes.post("/vehicles/(\\d+)/status", (c) => setStatus(c.con, c.now, c.arg(1), get(c.body, "status")));
routes.post("/vehicles/(\\d+)/delete", (c) => remove(c.con, c.now, c.arg(1)));
routes.post("/vehicles/(\\d+)/photos", (c) => addPhoto(c.con, c.now, c.arg(1), c.body));
routes.post("/vehicles/(\\d+)/photos/(\\d+)/delete", (c) => removePhoto(c.con, c.now, c.arg(1), c.arg(2)));
routes.get("/sources", (c) => sourceList(c.con, c.now));
routes.get("/sources/(\\d+)", (c) => sourceDetail(c.con, c.now, c.arg(1)));
routes.post("/sources", (c) => saveSource(c.con, c.now, null, c.body));
routes.post("/sources/(\\d+)", (c) => saveSource(c.con, c.now, c.arg(1), c.body));
routes.post("/sources/(\\d+)/delete", (c) => removeSource(c.con, c.now, c.arg(1)));

// EV chargers (see chargers.ts)
routes.get("/chargers", (c) => chargers.list(c.con, c.now));
routes.post("/chargers", (c) => chargers.create(c.con, c.now, c.body));
routes.post("/chargers/sell", (c) => chargers.sell(c.con, c.now, c.biz, c.body));
routes.post("/chargers/(\\d+)", (c) => chargers.update(c.con, c.now, c.arg(1), c.body));
routes.post("/chargers/(\\d+)/receive", (c) => chargers.receive(c.con, c.now, c.arg(1), c.body));
routes.post("/chargers/(\\d+)/count", (c) => chargers.count(c.con, c.now, c.arg(1), c.body));
routes.post("/chargers/(\\d+)/delete", (c) => chargers.remove(c.con, c.now, c.arg(1)));

// auto repairs (see repairs.ts)
routes.get("/repairs", (c) => repairs.list(c.con, c.now));
routes.get("/repairs/(\\d+)/card", (c) => repairs.card(c.con, c.now, c.arg(1)));
routes.post("/repairs", (c) => repairs.create(c.con, c.now, c.body));
routes.post("/repairs/(\\d+)", (c) => repairs.update(c.con, c.now, c.arg(1), c.body));
routes.post("/repairs/(\\d+)/status", (c) => repairs.setStatus(c.con, c.now, c.arg(1), c.body));
routes.post("/repairs/(\\d+)/note", (c) => repairs.addNote(c.con, c.now, c.arg(1), c.body));
routes.post("/repairs/(\\d+)/invoice", (c) => repairs.invoice(c.con, c.now, c.biz, c.arg(1), c.body));
routes.post("/repairs/(\\d+)/delete", (c) => repairs.remove(c.con, c.now, c.arg(1)));

// vehicle sale agreements (see agreements.ts)
routes.get("/agreements", (c) => agreements.list(c.con));
routes.get("/agreement-draft", (c) => agreements.draft(c.con, Number(c.query.sale), Number(c.query.vehicle)));
routes.post("/agreements", (c) => agreements.create(c.con, c.now, c.body));
routes.get("/transfer-draft", (c) => agreements.transferDraft(c.con));
routes.post("/transfers", (c) => agreements.createTransfer(c.con, c.now, c.body));
routes.post("/agreement-settings", (c) => agreements.updateSettings(c.con, c.now, c.body));
routes.get("/agreements/(\\d+)", (c) => agreements.detail(c.con, c.arg(1)));
routes.post("/agreements/(\\d+)/sign", (c) => agreements.signInPerson(c.con, c.now, c.arg(1), c.body));
routes.post("/agreements/(\\d+)/unsign", (c) => agreements.unsign(c.con, c.now, c.arg(1), c.body));
routes.post("/agreements/(\\d+)/download", (c) => agreements.setDownload(c.con, c.now, c.arg(1), c.body));
routes.post("/agreements/(\\d+)/new-link", (c) => agreements.newLink(c.con, c.now, c.arg(1)));
routes.post("/agreements/(\\d+)/void", (c) => agreements.voidOne(c.con, c.now, c.arg(1), c.body));
routes.post("/agreements/(\\d+)/edit", (c) => agreements.edit(c.con, c.now, c.arg(1), c.body));
routes.post("/agreements/(\\d+)/delete", (c) => agreements.remove(c.con, c.now, c.arg(1)));
routes.get(`/public/agreements/${agreements.TOKEN}`, (c) => agreements.publicView(c.con, c.match[1]), PUBLIC);
routes.post(`/public/agreements/${agreements.TOKEN}/sign`, (c) => agreements.publicSign(c.con, c.now, c.match[1], c.body, c.client), PUBLIC);

export const felsmart: Business = {
  key: "felsmart", ITEM, REQUIRES_ITEM: true, PLANS: false, LINK, TABLES: ["agreement_signatures", "agreements", "charger_moves", "chargers", "repair_events", "repair_lines", "repair_jobs", "vehicle_photos", "vehicles", "sources"],
  lineFor, canSell, onSold, onVoid, onRelease, stockForForms, linkExists, linkOptions,
  counts: async () => ({}),
  dashboard, routes, typedLine, typedOptions, stockTyped,
};
