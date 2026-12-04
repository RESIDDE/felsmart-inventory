// FEL Properties: land and houses for sale (often on instalments), and flats, shops and offices for rent.
//
// Estates and buildings hold units. A unit is either for sale (sold once, through the shared sales engine, with an
// optional payment plan) or for rent (let to a tenant on a lease; each rent period is billed as its own invoice).

import { AppError, Db, nextNumber } from "../db.ts";
import type { Business, Line } from "../biz.ts";
import { log, naira } from "../core.ts";
import { Routes } from "../routes.ts";
import { link, short } from "../dashboard.ts";
import { createSale, saleView } from "../sales.ts";
import { addDays, addMonths, commas, day, dayField, dayText, daysBetween, get, money, Now, pyRound, sum, T, text, ts, whole } from "../util.ts";

type R = Record<string, any>;

const ITEM = { one: "property", many: "properties", a: "a property" };
const LINK = { one: "property", many: "properties", ref: "unit" };
const ESTATE_KINDS: Record<string, string> = { estate: "Estate (land and houses)", building: "Building (flats, shops, offices)" };
const UNIT_TYPES: Record<string, string> = { plot: "Plot", house: "House", flat: "Flat", shop: "Shop", office: "Office" };
const TITLES = ["C of O", "R of O", "Deed of assignment", "Allocation letter", "Gazette", "Excision in progress"];
const PERIOD_MONTHS: Record<string, number> = { year: 12, month: 1 };

const has = (o: Record<string, any>, k: any) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
const toInt = (v: any) => {
  if (typeof v === "number") return Math.trunc(v);
  if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  return NaN;
};
const pyStr = (v: any) => (v === null || v === undefined ? "None" : v === true ? "True" : v === false ? "False" : String(v));
const blankish = (v: any) => v === null || v === undefined || v === "";

const UNIT_SQL = "SELECT u.*, e.name AS estate, e.location FROM units u JOIN estates e ON e.id = u.estate_id";

async function unit(con: Db, id: number) {
  const u = await con.one(`${UNIT_SQL} WHERE u.id = ?`, id);
  if (!u) throw new AppError("That property isn't on record.", 404);
  return u;
}

const unitTitle = (u: R) => `${u.label}, ${u.estate}`;

function unitDetails(u: R) {
  const bits = [UNIT_TYPES[u.type] ?? u.type,
    u.size_sqm ? `${commas(u.size_sqm)} m²` : null,
    u.bedrooms ? `${u.bedrooms}-bedroom` : null,
    u.title_doc ? `Title: ${u.title_doc}` : null,
    u.location, `Ref ${u.ref}`];
  return bits.filter((b) => T(b)).join(" · ");
}

// ---------------------------------------------------------------- what the sales engine needs

async function lineFor(con: Db, itemId: number, line: any, _forSale: boolean, saleId: number | null) {
  const u = await con.one(`${UNIT_SQL} WHERE u.id = ?`, itemId);
  if (!u) throw new AppError("A property on this document is no longer on record.", 404);
  if (u.purpose !== "sale") throw new AppError(`${unitTitle(u)} is for rent. Let it from the Rentals page.`);
  if (u.status === "sold" && u.sale_id !== saleId) throw new AppError(`${unitTitle(u)} has already been sold.`);
  const price = money(get(line, "unit_price", u.price), `Price of ${unitTitle(u)}`);
  return { description: unitTitle(u), details: unitDetails(u), qty: 1, unit: null, unit_price: price };
}

async function canSell(con: Db, itemId: number, _qty: number) {
  return ["available", "reserved"].includes(await con.scalar("SELECT status FROM units WHERE id = ? AND purpose = 'sale'", itemId));
}

async function onSold(con: Db, now: Now, saleId: number, items: Line[], customerName: string, invoiceNo: string) {
  for (const x of items) {
    if (x.item_id) {
      await con.run("UPDATE units SET status = 'sold', sale_id = ?, updated_at = ? WHERE id = ?", saleId, ts(now), x.item_id);
      await log(con, now, "unit.sold", `Sold ${x.description} to ${customerName} on ${invoiceNo} for ${naira(x.amount)}`, "unit", x.item_id);
    }
  }
}

async function onVoid(con: Db, now: Now, sale: R, _items: Line[]) {
  if (sale.kind === "rent") {
    await con.run("DELETE FROM rent_bills WHERE sale_id = ?", sale.id);   // that period can be billed again
    return;
  }
  const back = await con.rows("SELECT id FROM units WHERE sale_id = ?", sale.id);
  await con.run("UPDATE units SET status = 'available', sale_id = NULL, updated_at = ? WHERE sale_id = ?", ts(now), sale.id);
  for (const u of back) await log(con, now, "unit.returned", `Back on sale: ${sale.invoice_no} was voided`, "unit", u.id);
}

async function onRelease(con: Db, now: Now, sale: R, _items: Line[]) {
  await con.run("UPDATE units SET status = 'available', sale_id = NULL, updated_at = ? WHERE sale_id = ?", ts(now), sale.id);
}

async function stockForForms(con: Db) {
  return (await con.rows(`${UNIT_SQL} WHERE u.purpose = 'sale' AND u.status IN ('available', 'reserved') ORDER BY e.name, u.id`))
    .map((u) => ({
      id: u.id, title: unitTitle(u), label: unitTitle(u) + (u.size_sqm ? ` · ${commas(u.size_sqm)} m²` : ""),
      price: u.price, available: null, unit: null, decimals: 0, status: u.status,
      hint: [UNIT_TYPES[u.type], u.title_doc, u.ref].filter((b) => T(b)).join(" · "),
    }));
}

async function linkExists(con: Db, id: number) {
  return !!(await con.one("SELECT 1 FROM units WHERE id = ?", id));
}

async function linkOptions(con: Db) {
  return (await con.rows("SELECT u.*, e.name AS estate FROM units u JOIN estates e ON e.id = u.estate_id ORDER BY e.name, u.id"))
    .map((u) => ({ id: u.id, label: unitTitle(u), status: u.status }));
}

async function counts(con: Db, now: Now) {
  return { rent_due: (await leases(con, now)).filter((x) => x.needs_bill).length };
}

// ---------------------------------------------------------------- the Properties page

async function saveEstate(con: Db, now: Now, id: number | null, body: any) {
  const kind = get(body, "kind") || "";
  if (!has(ESTATE_KINDS, kind)) throw new AppError("Choose estate or building.");
  const name = text(body, "name", 80, "Name the estate or building.");
  if (await con.one("SELECT 1 FROM estates WHERE lower(name) = lower(?) AND id != ?", name, id || 0)) {
    throw new AppError("Another estate or building already has that name.");
  }
  const vals = [name, kind, text(body, "location", 120), text(body, "notes", 400)];
  if (id) await con.run("UPDATE estates SET name = ?, kind = ?, location = ?, notes = ? WHERE id = ?", ...vals, id);
  else id = await con.insert("INSERT INTO estates (name, kind, location, notes, created_at) VALUES (?,?,?,?,?)", ...vals, ts(now));
  await log(con, now, "estate.saved", `Saved ${name}`, "estate", id);
  return { ok: true, id };
}

const UNIT_FIELDS = ["estate_id", "label", "type", "size_sqm", "bedrooms", "title_doc", "purpose", "price", "period",
  "service_charge", "notes"];

async function readUnit(con: Db, body: any): Promise<R> {
  const estateId = toInt(get(body, "estate_id"));
  if (Number.isNaN(estateId)) throw new AppError("Choose the estate or building.");
  if (!(await con.one("SELECT 1 FROM estates WHERE id = ?", estateId))) throw new AppError("That estate or building isn't on record.");
  const kind = get(body, "type") || "";
  if (!has(UNIT_TYPES, kind)) throw new AppError("Choose plot, house, flat, shop or office.");
  const purpose = get(body, "purpose") || "";
  if (purpose !== "sale" && purpose !== "rent") throw new AppError("Choose whether it's for sale or for rent.");
  const period = get(body, "period") || "year";
  if (!has(PERIOD_MONTHS, period)) throw new AppError("Choose yearly or monthly rent.");
  return {
    estate_id: estateId,
    label: text(body, "label", 60, "Give it a label, e.g. Plot 14 or Flat 2B."),
    type: kind,
    size_sqm: whole(get(body, "size_sqm"), "Size", 1, 10_000_000),
    bedrooms: whole(get(body, "bedrooms"), "Bedrooms", 0, 50),
    title_doc: text(body, "title_doc", 60),
    purpose,
    price: money(get(body, "price"), purpose === "sale" ? "Sale price" : "Rent"),
    period,
    service_charge: purpose === "rent" ? money(get(body, "service_charge"), "Service charge", false, true) : 0,
    notes: text(body, "notes", 600),
  };
}

async function createUnit(con: Db, now: Now, body: any) {
  const f = await readUnit(con, body);
  if (await con.one("SELECT 1 FROM units WHERE estate_id = ? AND lower(label) = lower(?)", f.estate_id, f.label)) {
    throw new AppError(`${f.label} is already on record there.`);
  }
  const ref = await nextNumber(con, "unit", "U");
  const cols = ["ref", ...UNIT_FIELDS, "created_at", "updated_at"];
  const id = await con.insert(`INSERT INTO units (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    ref, ...UNIT_FIELDS.map((k) => f[k]), ts(now), ts(now));
  const u = await unit(con, id);
  await log(con, now, "unit.added", `Added ${unitTitle(u)} (${ref}) for ${f.purpose} at ${naira(f.price)}` +
    (f.purpose === "rent" ? ` a ${f.period}` : ""), "unit", id);
  return { ok: true, id };
}

async function updateUnit(con: Db, now: Now, id: number, body: any) {
  const u = await unit(con, id);
  const f = await readUnit(con, body);
  if (f.purpose !== u.purpose && (u.status === "sold" || u.status === "let")) {
    throw new AppError("This property is sold or let, so it can't switch between sale and rent.");
  }
  if (await con.one("SELECT 1 FROM units WHERE estate_id = ? AND lower(label) = lower(?) AND id != ?", f.estate_id, f.label, id)) {
    throw new AppError(`${f.label} is already on record there.`);
  }
  await con.run(`UPDATE units SET ${UNIT_FIELDS.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`,
    ...UNIT_FIELDS.map((k) => f[k]), ts(now), id);
  const note = f.price !== u.price ? `: price ${naira(u.price)} → ${naira(f.price)}` : "";
  await log(con, now, "unit.edited", `Edited ${unitTitle(u)}${note}`, "unit", id);
  return { ok: true };
}

async function setUnitStatus(con: Db, now: Now, id: number, status: any) {
  const u = await unit(con, id);
  if (status !== "available" && status !== "reserved") throw new AppError("Choose available or reserved.");
  if (u.status === "sold" || u.status === "let") throw new AppError("This property is sold or let. Void the sale or end the lease first.");
  await con.run("UPDATE units SET status = ?, updated_at = ? WHERE id = ?", status, ts(now), id);
  await log(con, now, `unit.${status}`, `Marked ${unitTitle(u)} as ${status}`, "unit", id);
  return { ok: true };
}

async function removeUnit(con: Db, now: Now, id: number) {
  const u = await unit(con, id);
  if (u.status === "sold" || u.status === "let" || (await con.one("SELECT 1 FROM leases WHERE unit_id = ?", id))) {
    throw new AppError("This property has a sale or lease on record, so it stays.");
  }
  await con.run("UPDATE expenses SET link_id = NULL WHERE link_id = ?", id);
  await con.run("UPDATE proforma_items SET item_id = NULL WHERE item_id = ?", id);
  await con.run("DELETE FROM units WHERE id = ?", id);
  await log(con, now, "unit.removed", `Removed ${unitTitle(u)}`, "unit", id);
  return { ok: true };
}

const stateOf = (u: R) => (u.purpose === "rent" && u.status === "available" ? "vacant" : u.status);

async function propertyList(con: Db, now: Now) {
  const today = day(now);
  const yearAgo = addDays(today, -365);
  const spent = new Map<number, number>();
  for (const r of await con.rows("SELECT link_id, SUM(amount) AS t FROM expenses WHERE link_id IS NOT NULL GROUP BY link_id")) spent.set(r.link_id, r.t);
  const sold = new Map<number, R>();
  for (const r of await con.rows("SELECT i.item_id, s.id AS sale_id, s.invoice_no, s.sold_on, s.customer_name, s.total, i.amount FROM sale_items i " +
    "JOIN sales s ON s.id = i.sale_id WHERE s.status = 'active' AND s.kind = 'sale' AND i.item_id IS NOT NULL")) sold.set(r.item_id, r);
  const paid = new Map<number, number>();
  for (const r of await con.rows("SELECT sale_id, SUM(amount) AS p FROM payments WHERE status = 'active' GROUP BY sale_id")) paid.set(r.sale_id, r.p);
  const tenants = new Map<number, R>();
  for (const r of await con.rows("SELECT unit_id, id AS lease_id, lease_no, tenant_name, end_on FROM leases WHERE status = 'active'")) {
    tenants.set(r.unit_id, r);
  }
  const estates = await con.rows("SELECT * FROM estates ORDER BY name");
  const units: R[] = [];
  for (const u of await con.rows(`${UNIT_SQL} ORDER BY e.name, u.id`)) {
    u.title = unitTitle(u);
    u.type_label = UNIT_TYPES[u.type] ?? u.type;
    u.expenses = spent.get(u.id) ?? 0;
    const s = sold.get(u.id) ?? null;
    if (s) {
      s.paid = paid.get(s.sale_id) ?? 0;
      s.balance = s.total - s.paid;
    }
    u.sold = s;
    u.tenant = tenants.get(u.id) ?? null;
    u.state = stateOf(u);
    units.push(u);
  }
  for (const e of estates) {
    const mine = units.filter((u) => u.estate_id === e.id);
    e.kind_label = ESTATE_KINDS[e.kind] ?? e.kind;
    e.units = mine.length;
    e.for_sale = mine.filter((u) => u.purpose === "sale" && (u.status === "available" || u.status === "reserved")).length;
    e.sold = mine.filter((u) => u.status === "sold").length;
    e.let = mine.filter((u) => u.status === "let").length;
    e.vacant = mine.filter((u) => u.state === "vacant").length;
  }
  const unsold = units.filter((u) => u.purpose === "sale" && (u.status === "available" || u.status === "reserved"));
  const rentals = units.filter((u) => u.purpose === "rent");
  const soldYear = units.filter((u) => u.sold && u.sold.sold_on >= yearAgo);
  return {
    estates, units,
    options: { estate_kinds: ESTATE_KINDS, unit_types: UNIT_TYPES, titles: TITLES },
    summary: {
      for_sale: unsold.length,
      for_sale_value: sum(unsold.map((u) => u.price)),
      sold_year: soldYear.length,
      sold_value_year: sum(soldYear.map((u) => u.sold.amount)),
      rent_units: rentals.length,
      let: rentals.filter((u) => u.status === "let").length,
      vacant: rentals.filter((u) => u.state === "vacant").length,
    },
  };
}

async function unitDetail(con: Db, now: Now, id: number) {
  const u: R = { ...(await unit(con, id)) };
  u.title = unitTitle(u);
  u.type_label = UNIT_TYPES[u.type] ?? u.type;
  u.state = stateOf(u);
  u.expense_list = await con.rows("SELECT id, spent_on, category, description, amount FROM expenses WHERE link_id = ? " +
    "ORDER BY spent_on DESC, id DESC", id);
  u.expenses = sum(u.expense_list.map((e: R) => e.amount));
  u.sale = null;
  if (u.sale_id) {
    const s = await saleView(con, now, (await con.one("SELECT * FROM sales WHERE id = ?", u.sale_id))!);
    u.sale = {};
    for (const k of ["id", "invoice_no", "sold_on", "customer_name", "total", "paid", "balance", "state", "next_due", "arrears"]) u.sale[k] = s[k];
    u.sale.plan = s.plan.length;
  }
  u.leases = (await leases(con, now)).filter((x) => x.unit_id === id);
  u.proformas = await con.rows("SELECT p.id, p.proforma_no, p.issued_on, p.valid_until, p.customer_name, p.status, i.amount " +
    "FROM proforma_items i JOIN proformas p ON p.id = i.proforma_id WHERE i.item_id = ? ORDER BY p.issued_on DESC, p.id", id);
  u.history = await con.rows("SELECT at, actor, summary FROM activity WHERE ref_type = 'unit' AND ref_id = ? " +
    "ORDER BY id DESC LIMIT 20", id);
  return u;
}

// ---------------------------------------------------------------- the Rentals page: leases and rent bills

async function lease(con: Db, id: number) {
  const x = await con.one("SELECT * FROM leases WHERE id = ?", id);
  if (!x) throw new AppError("That lease isn't on record.", 404);
  return x;
}

/** The next rent period after what's been billed: [start, end], clipped to the end of the lease. */
function nextPeriod(x: R, billedTo: string | null): [string, string] {
  const start = billedTo ? addDays(billedTo, 1) : x.start_on;
  const end = addDays(addMonths(start, PERIOD_MONTHS[x.period]), -1);
  return [start, end < x.end_on ? end : x.end_on];
}

async function leases(con: Db, now: Now) {
  const today = day(now);
  const billed = new Map<number, string>();
  for (const r of await con.rows("SELECT lease_id, MAX(period_end) AS \"to\" FROM rent_bills GROUP BY lease_id")) billed.set(r.lease_id, r.to);
  const owing = new Map<number, { owing: number; late: number }>();
  for (const r of await con.rows(
    "SELECT s.ref_id AS lease_id, s.total - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.sale_id = s.id " +
      "AND p.status = 'active'), 0) AS left, s.due_on FROM sales s WHERE s.kind = 'rent' AND s.status = 'active'")) {
    if (!owing.has(r.lease_id)) owing.set(r.lease_id, { owing: 0, late: 0 });
    const o = owing.get(r.lease_id)!;
    o.owing += r.left;
    if (r.left && r.due_on && r.due_on < today) o.late += r.left;
  }
  const out: R[] = [];
  for (const x of await con.rows("SELECT l.*, u.label, u.type, u.ref AS unit_ref, e.name AS estate FROM leases l " +
    "JOIN units u ON u.id = l.unit_id JOIN estates e ON e.id = u.estate_id ORDER BY l.status, e.name, u.id")) {
    x.unit = `${x.label}, ${x.estate}`;
    x.billed_to = billed.get(x.id) ?? null;
    [x.next_start, x.next_end] = nextPeriod(x, x.billed_to);
    const more = x.next_start <= x.end_on;
    x.needs_bill = x.status === "active" && more && x.next_start <= addDays(today, 30);
    x.owing = owing.get(x.id)?.owing ?? 0;
    x.late = owing.get(x.id)?.late ?? 0;
    x.ends_in = daysBetween(today, x.end_on);
    x.state = x.status === "ended" ? "ended" : x.ends_in < 0 ? "expired" : x.ends_in <= 60 ? "ending" : "active";
    x.yearly = x.rent * Math.floor(12 / PERIOD_MONTHS[x.period]);
    out.push(x);
  }
  return out;
}

async function leaseList(con: Db, now: Now) {
  const all = await leases(con, now);
  const bills = new Map<number, R[]>();
  for (const r of await con.rows("SELECT b.lease_id, b.period_start, b.period_end, s.id AS sale_id, s.invoice_no, s.total, s.due_on, " +
    "COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.sale_id = s.id AND p.status = 'active'), 0) AS paid " +
    "FROM rent_bills b JOIN sales s ON s.id = b.sale_id ORDER BY b.period_start DESC")) {
    const lid = r.lease_id;
    delete r.lease_id;
    if (!bills.has(lid)) bills.set(lid, []);
    bills.get(lid)!.push(r);
  }
  for (const x of all) x.bills = bills.get(x.id) || [];
  const active = all.filter((x) => x.status === "active");
  const vacant = await con.rows("SELECT u.id, u.label, u.type, u.price, u.period, u.service_charge, e.name AS estate FROM units u " +
    "JOIN estates e ON e.id = u.estate_id WHERE u.purpose = 'rent' AND u.status = 'available' ORDER BY e.name, u.id");
  for (const v of vacant) v.title = `${v.label}, ${v.estate}`;
  return {
    leases: all, vacant,
    summary: {
      active: active.length,
      rent_roll: sum(active.map((x) => x.yearly)),
      owing: sum(all.map((x) => x.owing)),
      late: sum(all.map((x) => x.late)),
      to_bill: all.filter((x) => x.needs_bill).length,
      ending: active.filter((x) => x.state === "ending" || x.state === "expired").length,
      vacant: vacant.length,
    },
  };
}

async function removeEstate(con: Db, now: Now, id: number) {
  const e = await con.one("SELECT name FROM estates WHERE id = ?", id);
  if (!e) throw new AppError("That estate or building isn't on record.", 404);
  if (await con.one("SELECT 1 FROM units WHERE estate_id = ?", id)) throw new AppError(`${e.name} has properties in it, so it can't be deleted.`);
  await con.run("DELETE FROM estates WHERE id = ?", id);
  await log(con, now, "estate.deleted", `Deleted ${e.name}`, "estate", id);
  return { ok: true };
}

/**
 * Correct a lease (same number): tenant, contact, rent, service charge, deposit, notes. The start date and length can
 * change only until the first rent is billed; after that, extend or end it. New rent applies to bills from now on.
 */
async function editLease(con: Db, now: Now, id: number, body: any) {
  const l = await con.one("SELECT * FROM leases WHERE id = ?", id);
  if (!l) throw new AppError("That lease isn't on record.", 404);
  if (l.status !== "active") throw new AppError("This lease has ended, so it can't be changed.");
  const billed = !!(await con.one("SELECT 1 FROM rent_bills WHERE lease_id = ?", id));
  let start = l.start_on;
  let end = l.end_on;
  if (!billed && T(get(body, "start_on"))) {
    start = dayField(body, "start_on", "start date", now)!;
    const months = whole(get(body, "months"), "Length of lease", 1, 240, true)!;
    end = addDays(addMonths(start, months), -1);
  }
  const period = get(body, "period") || l.period;
  if (!has(PERIOD_MONTHS, period)) throw new AppError("Choose yearly or monthly rent.");
  if (billed && period !== l.period) throw new AppError("Rent has been billed on this lease, so yearly or monthly can't change.");
  const name = text(body, "tenant_name", 120, "Enter the tenant's name.");
  const rent = money(get(body, "rent"), "Rent");
  await con.run("UPDATE leases SET tenant_name = ?, tenant_phone = ?, tenant_email = ?, start_on = ?, end_on = ?, rent = ?, period = ?, " +
    "service_charge = ?, deposit = ?, notes = ? WHERE id = ?", name, text(body, "tenant_phone", 40), text(body, "tenant_email", 120),
    start, end, rent, period, money(get(body, "service_charge"), "Service charge", false, true),
    money(get(body, "deposit"), "Caution deposit", false, true), text(body, "notes", 400), id);
  await log(con, now, "lease.edited", `Edited lease ${l.lease_no}` + (l.rent !== rent ? `: rent ${naira(l.rent)} → ${naira(rent)}` : ""), "unit", l.unit_id);
  return { ok: true, id };
}

/** Delete a lease that was never billed (made by mistake): the property is vacant again. */
async function removeLease(con: Db, now: Now, id: number) {
  const l = await con.one("SELECT * FROM leases WHERE id = ?", id);
  if (!l) throw new AppError("That lease isn't on record.", 404);
  if (await con.one("SELECT 1 FROM rent_bills WHERE lease_id = ?", id)) {
    throw new AppError(`Rent has been billed on ${l.lease_no}, so it can't be deleted. End the lease instead (or void its rent bills first).`);
  }
  await con.run("DELETE FROM leases WHERE id = ?", id);
  if (l.status === "active") await con.run("UPDATE units SET status = 'available', updated_at = ? WHERE id = ? AND status = 'let'", ts(now), l.unit_id);
  await log(con, now, "lease.deleted", `Deleted lease ${l.lease_no} to ${l.tenant_name} (never billed)`, "unit", l.unit_id);
  return { ok: true };
}

async function createLease(con: Db, now: Now, body: any) {
  const unitId = toInt(get(body, "unit_id"));
  if (Number.isNaN(unitId)) throw new AppError("Choose the property to let.");
  const u = await unit(con, unitId);
  if (u.purpose !== "rent") throw new AppError(`${unitTitle(u)} is for sale, not rent.`);
  if (u.status !== "available") throw new AppError(`${unitTitle(u)} isn't vacant.`);
  const phone = text(body, "tenant_phone", 40);
  const start = dayField(body, "start_on", "start date", now)!;
  const months = whole(get(body, "months"), "Length of lease", 1, 240, true)!;
  const period = get(body, "period") || u.period;
  if (!has(PERIOD_MONTHS, period)) throw new AppError("Choose yearly or monthly rent.");
  const end = addDays(addMonths(start, months), -1);
  const rent = money(!blankish(get(body, "rent")) ? get(body, "rent") : u.price, "Rent");
  const service = money(!blankish(get(body, "service_charge")) ? get(body, "service_charge") : u.service_charge,
    "Service charge", false, true);
  const deposit = money(get(body, "deposit"), "Caution deposit", false, true);
  const num = await nextNumber(con, "lease", "LSE");
  const id = await con.insert(
    "INSERT INTO leases (lease_no, unit_id, tenant_name, tenant_phone, tenant_email, start_on, end_on, rent, period, " +
      "service_charge, deposit, notes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    num, unitId, text(body, "tenant_name", 120, "Enter the tenant's name."), phone,
    text(body, "tenant_email", 120), start, end, rent, period, service, deposit, text(body, "notes", 400), con.actor, ts(now));
  await con.run("UPDATE units SET status = 'let', updated_at = ? WHERE id = ?", ts(now), unitId);
  await log(con, now, "lease.started", `Let ${unitTitle(u)} to ${pyStr(get(body, "tenant_name"))} on ${num} ` +
    `(${naira(rent)} a ${period})`, "unit", unitId);
  const result: R = { ok: true, id, lease_no: num };
  if (T(get(body, "bill_now"))) result.bill = await billRent(con, now, id, { payment: get(body, "payment") });
  return result;
}

/** Issue the rent invoice for the lease's next period (with service charge, and the caution deposit the first time). */
async function billRent(con: Db, now: Now, id: number, body: any) {
  const x = await lease(con, id);
  if (x.status !== "active") throw new AppError("This lease has ended.");
  const billedTo = await con.scalar("SELECT MAX(period_end) FROM rent_bills WHERE lease_id = ?", id);
  const [start, end] = nextPeriod(x, billedTo);
  if (start > x.end_on) throw new AppError("Every period of this lease has been billed. Extend the lease to bill further.");
  const u = await unit(con, x.unit_id);
  const span = `${dayText(start)} to ${dayText(end)}`;
  const items: Line[] = [{ item_id: null, description: `Rent: ${unitTitle(u)}`, details: `${span} · lease ${x.lease_no}`,
    qty: 1, unit: null, unit_price: x.rent, amount: x.rent }];
  if (x.service_charge) {
    items.push({ item_id: null, description: "Service charge", details: span, qty: 1, unit: null,
      unit_price: x.service_charge, amount: x.service_charge });
  }
  if (!billedTo && x.deposit) {
    items.push({ item_id: null, description: "Caution deposit (refundable)",
      details: "Returned at the end of the lease, less the cost of any damage", qty: 1, unit: null,
      unit_price: x.deposit, amount: x.deposit });
  }
  const billOn = dayField(body, "bill_on", "bill date", now)!;
  const saleBody = {
    customer: { name: x.tenant_name, phone: x.tenant_phone, email: x.tenant_email, address: unitTitle(u) },
    sold_on: billOn, due_on: start > billOn ? start : billOn,   // rent is paid in advance, from the period start
    payment: get(body, "payment"),
  };
  const result = await createSale(con, now, properties, saleBody, null, items, "rent", ["lease", id]);
  await con.run("INSERT INTO rent_bills (lease_id, sale_id, period_start, period_end) VALUES (?,?,?,?)", id, result.sale.id, start, end);
  await log(con, now, "lease.billed", `Billed rent for ${span} on ${result.sale.invoice_no}`, "unit", x.unit_id);
  return result;
}

async function endLease(con: Db, now: Now, id: number, body: any) {
  const x = await lease(con, id);
  if (x.status === "ended") throw new AppError("This lease has already ended.");
  const on = dayField(body, "ended_on", "end date", now);
  const reason = text(body, "reason", 200, "Say why the lease is ending, e.g. tenant moved out.");
  await con.run("UPDATE leases SET status = 'ended', ended_on = ?, end_reason = ? WHERE id = ?", on, reason, id);
  await con.run("UPDATE units SET status = 'available', updated_at = ? WHERE id = ?", ts(now), x.unit_id);
  await log(con, now, "lease.ended", `${x.tenant_name} moved out (${x.lease_no}): ${reason}`, "unit", x.unit_id);
  return { ok: true };
}

async function extendLease(con: Db, now: Now, id: number, body: any) {
  const x = await lease(con, id);
  if (x.status === "ended") throw new AppError("This lease has ended. Start a new lease instead.");
  const months = whole(get(body, "months"), "Extend by", 1, 240, true)!;
  const end = addDays(addMonths(addDays(x.end_on, 1), months), -1);
  const rent = money(!blankish(get(body, "rent")) ? get(body, "rent") : x.rent, "New rent");
  await con.run("UPDATE leases SET end_on = ?, rent = ? WHERE id = ?", end, rent, id);
  const note = rent !== x.rent ? `, rent ${naira(x.rent)} → ${naira(rent)}` : "";
  await log(con, now, "lease.extended", `Renewed ${x.lease_no} for ${x.tenant_name} to ${dayText(end)}${note}`, "unit", x.unit_id);
  return { ok: true };
}

// ---------------------------------------------------------------- the Dashboard page: FEL Properties' own part

async function dashboard(con: Db, now: Now) {
  const units = await con.rows("SELECT u.*, e.name AS estate FROM units u JOIN estates e ON e.id = u.estate_id ORDER BY e.name, u.id");
  const rentals = units.filter((u) => u.purpose === "rent");
  const let_ = rentals.filter((u) => u.status === "let");
  const forSale = units.filter((u) => u.purpose === "sale" && (u.status === "available" || u.status === "reserved"));
  const all = await leases(con, now);
  const toBill = all.filter((x) => x.needs_bill);
  const ending = all.filter((x) => x.status === "active" && 0 <= x.ends_in && x.ends_in <= 30);
  const late = sum(all.map((x) => x.late));
  const occupancy = rentals.length ? pyRound((100 * let_.length) / rentals.length) : 0;
  const state = (u: R) => {
    if (u.purpose === "rent") return u.status === "let" ? "let" : "vacant";
    return u.status === "sold" ? "sold" : u.status === "reserved" ? "reserved" : "sale";
  };
  const estates = new Map<string, number>();
  for (const x of all) if (x.status === "active") estates.set(x.estate, (estates.get(x.estate) ?? 0) + x.yearly);
  const s = (n: number) => (n !== 1 ? "s" : "");
  const attention: R[] = [];
  if (late) {
    attention.push({ tone: "bad", title: "Rent overdue", detail: `${short(late)} of billed rent is past its due date`, link: link("rentals") });
  }
  if (toBill.length) {
    attention.push({ tone: "warn", title: `${toBill.length} rent bill${s(toBill.length)} to issue`,
      detail: toBill.slice(0, 3).map((x) => x.tenant_name).join(", "), link: link("rentals") });
  }
  if (ending.length) {
    attention.push({ tone: "warn", title: `${ending.length} lease${s(ending.length)} ending within 30 days`,
      detail: ending.slice(0, 3).map((x) => `${x.tenant_name} (${x.unit})`).join(", "), link: link("rentals") });
  }
  return {
    tiles: [
      { key: "occupancy", label: "Occupancy", icon: "key", value: occupancy, format: "pct",
        sub: `${let_.length} of ${rentals.length} rental units let`, link: link("rentals") },
      { key: "forsale", label: "For sale", icon: "building", value: forSale.length, format: "count",
        sub: `plots and houses worth ${short(sum(forSale.map((u) => u.price)))}`, link: link("properties") },
    ],
    feature: {
      title: "Properties", page: "properties",
      dots: units.slice(0, 60).map((u) => {
        const words = u.label.split(/\s+/).filter((w: string) => w);
        return {
          id: u.id, label: (words.length ? words[words.length - 1] : u.ref).slice(0, 4), state: state(u),
          title: `${u.label}, ${u.estate} · ${state(u).replace("sale", "for sale")}`,
          link: link("properties", `unit=${u.id}`),
        };
      }),
      legend: [["let", "Let"], ["vacant", "Vacant"], ["sale", "For sale"], ["sold", "Sold"]],
      gauge: { value: occupancy, label: "Rental units let" },
      headline: `${short(sum(all.filter((x) => x.status === "active").map((x) => x.yearly)))} rent a year`,
      sub: `${let_.length} let · ${rentals.length - let_.length} vacant · ${forSale.length} for sale`,
    },
    attention,
    top: {
      title: "Rent by estate", period: "A year, current leases",
      rows: [...estates.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, amount]) => ({ label: name, value: amount, sub: "a year" })),
      link: link("rentals"),
    },
  };
}

const routes = new Routes();
routes.get("/properties", (c) => propertyList(c.con, c.now));
routes.get("/units/(\\d+)", (c) => unitDetail(c.con, c.now, c.arg(1)));
routes.post("/estates", (c) => saveEstate(c.con, c.now, null, c.body));
routes.post("/estates/(\\d+)", (c) => saveEstate(c.con, c.now, c.arg(1), c.body));
routes.post("/units", (c) => createUnit(c.con, c.now, c.body));
routes.post("/units/(\\d+)", (c) => updateUnit(c.con, c.now, c.arg(1), c.body));
routes.post("/units/(\\d+)/status", (c) => setUnitStatus(c.con, c.now, c.arg(1), get(c.body, "status")));
routes.post("/units/(\\d+)/delete", (c) => removeUnit(c.con, c.now, c.arg(1)));
routes.get("/rentals", (c) => leaseList(c.con, c.now));
routes.post("/leases", (c) => createLease(c.con, c.now, c.body));
routes.post("/leases/(\\d+)/bill", (c) => billRent(c.con, c.now, c.arg(1), c.body));
routes.post("/leases/(\\d+)/end", (c) => endLease(c.con, c.now, c.arg(1), c.body));
routes.post("/estates/(\\d+)/delete", (c) => removeEstate(c.con, c.now, c.arg(1)));
routes.post("/leases/(\\d+)/edit", (c) => editLease(c.con, c.now, c.arg(1), c.body));
routes.post("/leases/(\\d+)/delete", (c) => removeLease(c.con, c.now, c.arg(1)));
routes.post("/leases/(\\d+)/extend", (c) => extendLease(c.con, c.now, c.arg(1), c.body));

export const properties: Business = {
  key: "properties", ITEM, REQUIRES_ITEM: true, PLANS: true, LINK, TABLES: ["rent_bills", "leases", "units", "estates"],
  lineFor, canSell, onSold, onVoid, onRelease, stockForForms, linkExists, linkOptions, counts, dashboard, routes,
};
