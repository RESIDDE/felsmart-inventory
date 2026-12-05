// Felsmart: EV chargers (wall boxes and DC units) for sale, with counted stock.
//
// A charger sale is an ordinary Felsmart sale (kind "charger"): it has an invoice number, receipts, signing links and
// shows on the Sales page and in the archive like any other. What's sold comes from this list, and its stock goes down;
// voiding the sale puts it back (felsmart.ts onVoid calls returnForSale).

import { AppError, Db, nextNumber } from "../db.ts";
import type { Business, Line } from "../biz.ts";
import { log, naira } from "../core.ts";
import { createSale } from "../sales.ts";
import { day, dayField, g, get, isDict, money, Now, pyRound, T, text, ts, whole } from "../util.ts";

type R = Record<string, any>;

export const TYPES: Record<string, string> = { ac: "AC charger", dc: "DC fast charger" };
const PHASES = ["Single phase", "Three phase"];
const CONNECTORS = ["Type 2", "Type 1", "CCS2", "CCS1", "GB/T", "CHAdeMO", "Tesla (NACS)"];
const BRANDS = ["BYD", "ABB", "Wallbox", "Schneider Electric", "Delta", "Autel", "Zaptec", "Easee", "Tesla", "Huawei", "Siemens"];
const FIELDS = ["name", "brand", "model_no", "charger_type", "power_kw", "phase", "connector", "cost", "price", "reorder_level",
  "warranty_months", "notes"];

export const MOVE_LABEL: Record<string, string> = { stock: "Received", sale: "Sold", return: "Returned", count: "Count correction" };

async function charger(con: Db, id: number) {
  const c = await con.one("SELECT * FROM chargers WHERE id = ?", id);
  if (!c) throw new AppError("That charger isn't on record.", 404);
  return c;
}

/** The charger in one line for the invoice: type, power, connector, warranty and stock number. */
function details(c: R) {
  const bits = [TYPES[c.charger_type] ?? c.charger_type];
  if (c.power_kw) bits.push(`${g(c.power_kw)} kW`);
  if (c.phase) bits.push(c.phase);
  if (c.connector) bits.push(c.connector);
  if (c.model_no) bits.push(`Model ${c.model_no}`);
  if (c.warranty_months) bits.push(`${c.warranty_months}-month warranty`);
  bits.push(c.sku);
  return bits.join(" · ");
}

function read(body: any) {
  const type = get(body, "charger_type") || "ac";
  if (!TYPES[type]) throw new AppError("Choose AC or DC.");
  const kw = T(get(body, "power_kw")) ? Number(String(get(body, "power_kw")).replace(/[^\d.]/g, "")) : null;
  if (kw !== null && !(kw > 0 && kw <= 1000)) throw new AppError("Enter the power in kW, e.g. 7.4 or 22.");
  return {
    name: text(body, "name", 120, "Enter the charger's name.")!,
    brand: text(body, "brand", 40),
    model_no: text(body, "model_no", 60),
    charger_type: type,
    power_kw: kw,
    phase: text(body, "phase", 30),
    connector: text(body, "connector", 40),
    cost: money(get(body, "cost"), "Cost", false, true),
    price: money(get(body, "price"), "Selling price"),
    reorder_level: whole(get(body, "reorder_level"), "Reorder level", 0, 10_000) || 0,
    warranty_months: whole(get(body, "warranty_months"), "Warranty", 0, 240),
    notes: text(body, "notes", 600),
  } as R;
}

async function move(con: Db, now: Now, id: number, kind: string, qty: number, saleId: number | null, note: string | null, on?: string) {
  await con.run("UPDATE chargers SET qty = qty + ?, updated_at = ? WHERE id = ?", qty, ts(now), id);
  await con.run("INSERT INTO charger_moves (charger_id, kind, qty, sale_id, note, moved_on, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)",
    id, kind, qty, saleId, note, on || day(now), con.actor, ts(now));
}

// ---------------------------------------------------------------- the page

export async function list(con: Db, now: Now) {
  const chargers = await con.rows("SELECT * FROM chargers ORDER BY name");
  const moves = await con.rows("SELECT * FROM charger_moves ORDER BY moved_on DESC, id DESC");
  const sold = new Map<number, number>();
  for (const m of moves) if (m.kind === "sale" || m.kind === "return") sold.set(m.charger_id, (sold.get(m.charger_id) || 0) - m.qty);
  const out = chargers.map((c) => ({
    ...c, label: `${c.name}${c.power_kw ? ` · ${g(c.power_kw)} kW` : ""} · ${c.sku}`, details: details(c),
    sold: sold.get(c.id) || 0,
    state: c.qty <= 0 ? "out" : c.qty <= c.reorder_level ? "low" : "ok",
    moves: moves.filter((m) => m.charger_id === c.id).slice(0, 30),
  }));
  // the charger sales, newest first
  const sales = await con.rows("SELECT id, invoice_no, sold_on, customer_name, customer_phone, total, status FROM sales " +
    "WHERE kind = 'charger' ORDER BY sold_on DESC, id DESC");
  const paid = new Map<number, number>();
  for (const p of await con.rows("SELECT sale_id, SUM(amount) AS n FROM payments WHERE status = 'active' GROUP BY sale_id")) {
    paid.set(p.sale_id, Number(p.n));
  }
  const lines = new Map<number, string[]>();
  for (const x of await con.rows("SELECT i.sale_id, i.description, i.qty FROM sale_items i JOIN sales s ON s.id = i.sale_id " +
    "WHERE s.kind = 'charger' ORDER BY i.sale_id, i.position")) {
    if (!lines.has(x.sale_id)) lines.set(x.sale_id, []);
    lines.get(x.sale_id)!.push(x.qty > 1 ? `${g(x.qty)} × ${x.description}` : x.description);
  }
  const month = day(now).slice(0, 7);
  const live = sales.filter((s) => s.status === "active");
  const saleRows = sales.map((s) => {
    const p = paid.get(s.id) || 0;
    return { ...s, paid: p, balance: s.status === "void" ? 0 : s.total - p, summary: (lines.get(s.id) || []).join(", "),
      state: s.status === "void" ? "void" : p >= s.total ? "paid" : p ? "part_paid" : "unpaid" };
  });
  return {
    chargers: out, sales: saleRows,
    summary: {
      in_stock: out.reduce((t, c) => t + Math.max(c.qty, 0), 0),
      stock_value: out.reduce((t, c) => t + Math.max(c.qty, 0) * c.cost, 0),
      low: out.filter((c) => c.state !== "ok").length,
      month_count: live.filter((s) => s.sold_on.startsWith(month)).length,
      month_total: live.filter((s) => s.sold_on.startsWith(month)).reduce((t, s) => t + s.total, 0),
      owed: saleRows.reduce((t, s) => t + Math.max(s.balance, 0), 0),
    },
    options: { types: TYPES, phases: PHASES, connectors: CONNECTORS, brands: BRANDS },
    // what the sale form chooses from (the same shape as form-options' stock)
    stock: out.map((c) => ({
      id: c.id, title: c.name, label: c.label, price: c.price, status: c.qty > 0 ? "ok" : "out",
      hint: `${c.qty} in stock · ${c.details}`, available: c.qty, unit: null, decimals: 0,
    })),
  };
}

export async function create(con: Db, now: Now, body: any) {
  const f = read(body);
  if (await con.one("SELECT 1 FROM chargers WHERE lower(name) = lower(?)", f.name)) throw new AppError("A charger with that name is already on record.");
  const opening = whole(get(body, "opening_qty"), "Opening stock", 0, 100_000) || 0;
  const sku = await nextNumber(con, "charger", "EVC");
  const cols = ["sku", ...FIELDS, "qty", "created_at", "updated_at"];
  const id = await con.insert(`INSERT INTO chargers (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    sku, ...FIELDS.map((k) => f[k]), 0, ts(now), ts(now));
  if (opening) await move(con, now, id, "stock", opening, null, "Opening stock");
  await log(con, now, "charger.added", `Added EV charger ${f.name} (${sku}) at ${naira(f.price)}` + (opening ? ` with ${opening} in stock` : ""),
    "charger", id);
  return { ok: true, charger: await charger(con, id) };
}

export async function update(con: Db, now: Now, id: number, body: any) {
  const c = await charger(con, id);
  const f = read(body);
  if (await con.one("SELECT 1 FROM chargers WHERE lower(name) = lower(?) AND id != ?", f.name, id)) throw new AppError("Another charger already has that name.");
  await con.run(`UPDATE chargers SET ${FIELDS.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`, ...FIELDS.map((k) => f[k]), ts(now), id);
  await log(con, now, "charger.edited", `Edited EV charger ${f.name}` + (f.price !== c.price ? `: price ${naira(c.price)} → ${naira(f.price)}` : ""),
    "charger", id);
  return { ok: true, charger: await charger(con, id) };
}

/** New units received (from a supplier or the BYD/brand distributor). */
export async function receive(con: Db, now: Now, id: number, body: any) {
  const c = await charger(con, id);
  const qty = whole(get(body, "qty"), "Number received", 1, 100_000, true)!;
  const on = dayField(body, "received_on", "date received", now)!;
  const note = text(body, "note", 200);
  if (T(get(body, "unit_cost"))) {
    await con.run("UPDATE chargers SET cost = ? WHERE id = ?", money(get(body, "unit_cost"), "Cost each", false, true), id);
  }
  await move(con, now, id, "stock", qty, null, note || "Received", on);
  await log(con, now, "charger.received", `Received ${qty} × ${c.name} (now ${c.qty + qty} in stock)`, "charger", id);
  return { ok: true };
}

/** Correct the count after checking the store (damaged, missing or found units). */
export async function count(con: Db, now: Now, id: number, body: any) {
  const c = await charger(con, id);
  const actual = whole(get(body, "qty"), "Number in stock", 0, 100_000, true)!;
  const reason = text(body, "note", 200, "Say why the count changed.");
  if (actual === c.qty) throw new AppError(`The count is already ${actual}.`);
  await move(con, now, id, "count", actual - c.qty, null, reason);
  await log(con, now, "charger.counted", `Stock of ${c.name} corrected from ${c.qty} to ${actual}: ${reason}`, "charger", id);
  return { ok: true };
}

/** Delete a charger added by mistake: only if it was never sold. */
export async function remove(con: Db, now: Now, id: number) {
  const c = await charger(con, id);
  if (await con.one("SELECT 1 FROM charger_moves WHERE charger_id = ? AND kind = 'sale'", id)) {
    throw new AppError(`${c.name} has been sold before, so it stays on record. Set its stock to 0 instead.`);
  }
  await con.run("DELETE FROM chargers WHERE id = ?", id);
  await log(con, now, "charger.deleted", `Deleted EV charger ${c.name} (${c.sku})`, "charger", id);
  return { ok: true };
}

/**
 * Sell chargers: the same body as POST /sales (customer, lines, discount, VAT, payment, bank accounts), where a line's
 * item_id is a charger. Lines without one are charges (installation, cabling, delivery).
 */
export async function sell(con: Db, now: Now, biz: Business, body: any) {
  const lines = get(body, "items");
  if (!Array.isArray(lines) || !lines.length) throw new AppError("Add at least one charger.");
  if (lines.length > 40) throw new AppError("Use 40 lines or fewer.");
  const items: (Line & { charger_id?: number })[] = [];
  const seen = new Set<number>();
  for (const [idx, line] of lines.entries()) {
    const i = idx + 1;
    if (!isDict(line)) throw new AppError("Bad line.");
    if (T(line.item_id)) {
      const id = Number(line.item_id);
      if (!Number.isInteger(id)) throw new AppError(`Line ${i}: choose a charger from the list.`);
      if (seen.has(id)) throw new AppError("The same charger is on two lines. Change the quantity instead.");
      seen.add(id);
      const c = await charger(con, id);
      const qty = whole(get(line, "qty", 1), `Quantity of ${c.name}`, 1, 10_000, true)!;
      if (qty > c.qty) throw new AppError(c.qty ? `Only ${c.qty} of ${c.name} in stock.` : `${c.name} is out of stock.`);
      const price = money(get(line, "unit_price", c.price), `Price of ${c.name}`);
      items.push({ item_id: null, charger_id: id, description: c.name, details: details(c), qty, unit: null, unit_price: price,
        amount: pyRound(qty * price) });
    } else {
      const price = money(get(line, "unit_price", get(line, "amount")), `Line ${i}`);
      items.push({ item_id: null, description: text(line, "description", 160, `Line ${i}: describe the charge.`)!,
        details: text(line, "details", 240), qty: 1, unit: null, unit_price: price, amount: price });
    }
  }
  if (!items.some((x) => x.charger_id)) throw new AppError("A charger sale needs at least one charger.");
  const plain = items.map(({ charger_id: _c, ...x }) => x);
  const r = await createSale(con, now, biz, body, null, plain, "charger");
  for (const x of items) {
    if (x.charger_id) await move(con, now, x.charger_id, "sale", -x.qty, r.sale.id, `${r.sale.invoice_no} to ${r.sale.customer_name}`, r.sale.sold_on);
  }
  return r;
}

/** A charger sale was voided: its chargers go back in stock. */
export async function returnForSale(con: Db, now: Now, sale: R) {
  const out = await con.rows("SELECT charger_id, SUM(qty) AS qty FROM charger_moves WHERE sale_id = ? AND kind IN ('sale', 'return') " +
    "GROUP BY charger_id", sale.id);
  for (const m of out) {
    const n = -Number(m.qty);
    if (n > 0 && (await con.one("SELECT 1 FROM chargers WHERE id = ?", m.charger_id))) {
      await move(con, now, m.charger_id, "return", n, sale.id, `${sale.invoice_no} voided`);
    }
  }
}
