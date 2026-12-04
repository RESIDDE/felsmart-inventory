// FEL Sunny: electronics and appliances. Products are counted stock; purchases from suppliers bring stock in.

import { AppError, Db, nextNumber } from "../db.ts";
import type { Business, Line } from "../biz.ts";
import { log, naira, PAYMENT_METHODS } from "../core.ts";
import { Routes } from "../routes.ts";
import { link, short } from "../dashboard.ts";
import { addDays, cmp, commas, day, dayField, g, get, isDict, money, Now, pyRound, quantity, sortedStrings, sum, T, text, ts, whole } from "../util.ts";

type R = Record<string, any>;

const ITEM = { one: "product", many: "products", a: "a product" };
const PRODUCT_CATEGORIES = ["TVs", "Audio", "Gaming", "Cameras", "Refrigerators & freezers", "Air conditioners",
  "Washing machines", "Kitchen appliances", "Fans & small appliances", "Accessories"];

const toInt = (v: any) => {
  if (typeof v === "number") return Math.trunc(v);
  if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  return NaN;
};

async function product(con: Db, id: number) {
  const p = await con.one("SELECT * FROM products WHERE id = ?", id);
  if (!p) throw new AppError("That product isn't on record.", 404);
  return p;
}

function details(p: R) {
  const bits = [p.brand, p.model_no ? `Model ${p.model_no}` : null,
    p.warranty_months ? `${p.warranty_months}-month warranty` : null, `SKU ${p.sku}`];
  return bits.filter((b) => T(b)).join(" · ");
}

async function move(con: Db, now: Now, productId: number, kind: string, qty: number, refType: string | null = null,
  refId: number | null = null, note: string | null = null, onDay: string | null = null) {
  await con.run("UPDATE products SET qty = qty + ?, updated_at = ? WHERE id = ?", qty, ts(now), productId);
  await con.run("INSERT INTO stock_moves (product_id, on_day, kind, qty, ref_type, ref_id, note, created_by, created_at) " +
    "VALUES (?,?,?,?,?,?,?,?,?)", productId, onDay || day(now), kind, qty, refType, refId, note, con.actor, ts(now));
}

const stateOf = (p: R) => (p.qty <= 0 ? "out" : p.qty <= p.reorder_level ? "low" : "ok");

// ---------------------------------------------------------------- what the sales engine needs

async function lineFor(con: Db, itemId: number, line: any, forSale: boolean, _saleId: number | null) {
  const p = await con.one("SELECT * FROM products WHERE id = ?", itemId);
  if (!p) throw new AppError("A product on this document is no longer on record.", 404);
  const qty = quantity(get(line, "qty", 1), `Quantity of ${p.name}`)!;
  if (forSale) {
    if (!p.active) throw new AppError(`${p.name} is no longer sold.`);
    if (qty > p.qty) throw new AppError(p.qty ? `Only ${p.qty} of ${p.name} in stock.` : `${p.name} is out of stock.`);
  }
  const price = money(get(line, "unit_price", p.price), `Price of ${p.name}`);
  return { description: p.name, details: details(p), qty, unit: null, unit_price: price };
}

async function canSell(con: Db, itemId: number, qty: number) {
  const p = await con.one("SELECT qty, active FROM products WHERE id = ?", itemId);
  return !!p && !!p.active && p.qty >= qty;
}

async function onSold(con: Db, now: Now, saleId: number, items: Line[], customerName: string, invoiceNo: string) {
  for (const x of items) {
    if (x.item_id) await move(con, now, x.item_id, "sale", -Math.trunc(x.qty), "sale", saleId, `${invoiceNo} to ${customerName}`);
  }
}

async function onVoid(con: Db, now: Now, sale: R, items: Line[]) {
  for (const x of items) {
    if (x.item_id && (await con.one("SELECT 1 FROM products WHERE id = ?", x.item_id))) {
      await move(con, now, x.item_id, "return", Math.trunc(x.qty), "sale", sale.id, `${sale.invoice_no} voided`);
    }
  }
}

async function onRelease(con: Db, now: Now, sale: R, items: Line[]) {
  for (const x of items) {
    if (x.item_id && (await con.one("SELECT 1 FROM products WHERE id = ?", x.item_id))) {
      await move(con, now, x.item_id, "return", Math.trunc(x.qty), "sale", sale.id, `${sale.invoice_no} edited`);
    }
  }
}

async function stockForForms(con: Db) {
  return (await con.rows("SELECT * FROM products WHERE active = 1 ORDER BY category, name")).map((p) => ({
    id: p.id, title: p.name, label: `${p.name} · ${p.sku}`, price: p.price, available: p.qty, unit: null, decimals: 0,
    status: stateOf(p), hint: p.qty > 0 ? `${p.qty} in stock` : "Out of stock",
  }));
}

async function counts(con: Db, now: Now) {
  return {
    low_stock: (await con.scalar("SELECT COUNT(*) FROM products WHERE active = 1 AND qty <= reorder_level")) || 0,
    supplier_due: (await con.scalar("SELECT COUNT(*) FROM purchases WHERE status = 'active' AND paid < total " +
      "AND due_on IS NOT NULL AND due_on < ?", day(now))) || 0,
  };
}

// ---------------------------------------------------------------- the Products page

const PRODUCT_FIELDS = ["name", "brand", "category", "model_no", "cost", "price", "reorder_level", "warranty_months", "notes"];

function readProduct(body: any): R {
  const category = String(get(body, "category") || "").trim();
  if (!category) throw new AppError("Choose a category.");
  return {
    name: text(body, "name", 120, "Enter the product name, e.g. Sony Bravia 7 55\" 4K TV."),
    brand: text(body, "brand", 40),
    category: category.slice(0, 40),
    model_no: text(body, "model_no", 40),
    cost: money(get(body, "cost"), "Unit cost", false, true),
    price: money(get(body, "price"), "Selling price"),
    reorder_level: whole(get(body, "reorder_level"), "Reorder level", 0, 100_000) || 0,
    warranty_months: whole(get(body, "warranty_months"), "Warranty", 0, 120),
    notes: text(body, "notes", 600),
  };
}

async function createProduct(con: Db, now: Now, body: any) {
  const f = readProduct(body);
  if (await con.one("SELECT 1 FROM products WHERE lower(name) = lower(?)", f.name)) {
    throw new AppError("A product with that name is already on record.");
  }
  const opening = whole(get(body, "opening_qty"), "Opening stock", 0, 1_000_000) || 0;
  const sku = await nextNumber(con, "product", "SKU");
  const cols = ["sku", ...PRODUCT_FIELDS, "created_at", "updated_at"];
  const id = await con.insert(`INSERT INTO products (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    sku, ...PRODUCT_FIELDS.map((k) => f[k]), ts(now), ts(now));
  if (opening) await move(con, now, id, "opening", opening, null, null, "Opening stock");
  await log(con, now, "product.added", `Added ${f.name} (${sku}) at ${naira(f.price)}` + (opening ? ` with ${opening} in stock` : ""),
    "product", id);
  return { ok: true, product: productRow(await product(con, id)) };
}

async function updateProduct(con: Db, now: Now, id: number, body: any) {
  const p = await product(con, id);
  const f = readProduct(body);
  if (await con.one("SELECT 1 FROM products WHERE lower(name) = lower(?) AND id != ?", f.name, id)) {
    throw new AppError("Another product already has that name.");
  }
  await con.run(`UPDATE products SET ${PRODUCT_FIELDS.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`,
    ...PRODUCT_FIELDS.map((k) => f[k]), ts(now), id);
  const note = f.price !== p.price ? `: price ${naira(p.price)} → ${naira(f.price)}` : "";
  await log(con, now, "product.edited", `Edited ${f.name}${note}`, "product", id);
  return { ok: true, product: productRow(await product(con, id)) };
}

/** Correct the stock after a count, or write off damaged or missing units. */
async function adjustStock(con: Db, now: Now, id: number, body: any) {
  const p = await product(con, id);
  const counted = whole(get(body, "counted"), "Units counted", 0, 1_000_000, true)!;
  const reason = text(body, "reason", 200, "Say why the stock is changing, e.g. stock count or damaged in store.");
  const change = counted - p.qty;
  if (change === 0) throw new AppError(`The count matches the ${p.qty} already recorded, so nothing changes.`);
  await move(con, now, id, "adjust", change, null, null, reason);
  await log(con, now, "product.adjusted", `Stock of ${p.name}: ${p.qty} → ${counted} (${reason})`, "product", id);
  return { ok: true };
}

async function setActive(con: Db, now: Now, id: number, active: boolean) {
  const p = await product(con, id);
  await con.run("UPDATE products SET active = ?, updated_at = ? WHERE id = ?", active ? 1 : 0, ts(now), id);
  await log(con, now, active ? "product.active" : "product.retired", `${active ? "Brought back" : "Stopped selling"} ${p.name}`,
    "product", id);
  return { ok: true };
}

function productRow(p: R, sold: number | null = null) {
  const out: R = { ...p };
  out.stock_value = p.qty * p.cost;
  out.retail_value = p.qty * p.price;
  out.margin = p.price - p.cost;
  out.state = !p.active ? "retired" : stateOf(p);
  out.sold_30 = sold ?? 0;
  return out;
}

async function productList(con: Db, now: Now) {
  const since = addDays(day(now), -30);
  const sold = new Map<number, number>();
  for (const r of await con.rows("SELECT i.item_id, SUM(i.qty) AS n FROM sale_items i JOIN sales s ON s.id = i.sale_id " +
    "WHERE s.status = 'active' AND s.sold_on >= ? AND i.item_id IS NOT NULL GROUP BY i.item_id", since)) sold.set(r.item_id, r.n);
  const products = (await con.rows("SELECT * FROM products ORDER BY active DESC, category, name"))
    .map((p) => productRow(p, Math.trunc(sold.get(p.id) ?? 0)));
  const live = products.filter((p) => p.active);
  return {
    products,
    summary: {
      lines: live.length,
      units: sum(live.map((p) => p.qty)),
      stock_value: sum(live.map((p) => p.stock_value)),
      retail_value: sum(live.map((p) => p.retail_value)),
      low: live.filter((p) => p.state === "low" || p.state === "out").length,
      out: live.filter((p) => p.state === "out").length,
      sold_30: sum(products.map((p) => p.sold_30)),
    },
    categories: PRODUCT_CATEGORIES,
    brands: sortedStrings(new Set(products.filter((p) => T(p.brand)).map((p) => p.brand))),
  };
}

async function productDetail(con: Db, _now: Now, id: number) {
  const p = await product(con, id);
  const out = productRow(p);
  out.moves = await con.rows("SELECT on_day, kind, qty, note, created_by FROM stock_moves WHERE product_id = ? " +
    "ORDER BY id DESC LIMIT 40", id);
  out.sales = await con.rows("SELECT s.id, s.invoice_no, s.sold_on, s.customer_name, i.qty, i.unit_price, s.status FROM sale_items i " +
    "JOIN sales s ON s.id = i.sale_id WHERE i.item_id = ? ORDER BY s.sold_on DESC, s.id DESC LIMIT 15", id);
  out.history = await con.rows("SELECT at, actor, summary FROM activity WHERE ref_type = 'product' AND ref_id = ? " +
    "ORDER BY id DESC LIMIT 15", id);
  return out;
}

// ---------------------------------------------------------------- the Purchases page

async function supplierId(con: Db, now: Now, body: any): Promise<number> {
  let sid: any = get(body, "supplier_id");
  if (T(sid)) {
    sid = toInt(sid);
    if (Number.isNaN(sid)) throw new AppError("Choose a supplier.");
    if (!(await con.one("SELECT 1 FROM suppliers WHERE id = ?", sid))) throw new AppError("That supplier isn't on record.");
    return sid;
  }
  const name = text(body, "supplier_name", 120, "Choose a supplier or type a new one.");
  const row = await con.one("SELECT id FROM suppliers WHERE lower(name) = lower(?)", name);
  if (row) return row.id;
  const id = await con.insert("INSERT INTO suppliers (name, phone, created_at) VALUES (?,?,?)", name, text(body, "supplier_phone", 40), ts(now));
  await log(con, now, "supplier.added", `Added supplier ${name}`, "supplier", id);
  return id;
}

/** The products bought, from the purchase form: [{ product, qty, unit_cost, amount }]. */
async function purchaseItems(con: Db, body: any) {
  const lines = get(body, "items");
  if (!Array.isArray(lines) || !lines.length) throw new AppError("Add at least one product.");
  const items: R[] = [];
  const seen = new Set<number>();
  for (const [k, line] of lines.entries()) {
    const i = k + 1;
    const productId = isDict(line) ? toInt(line.product_id) : NaN;
    if (Number.isNaN(productId)) throw new AppError(`Line ${i}: choose a product.`);
    if (seen.has(productId)) throw new AppError("The same product is on two lines.");
    seen.add(productId);
    const p = await product(con, productId);
    const qty = quantity(get(line, "qty"), `Quantity of ${p.name}`)!;
    const cost = money(get(line, "unit_cost"), `Unit cost of ${p.name}`);
    items.push({ product: p, qty, unit_cost: cost, amount: qty * cost });
  }
  return items;
}

async function createPurchase(con: Db, now: Now, body: any) {
  const sid = await supplierId(con, now, body);
  const items = await purchaseItems(con, body);
  const total = sum(items.map((x) => x.amount));
  const boughtOn = dayField(body, "bought_on", "purchase date", now)!;
  const dueOn = dayField(body, "due_on", "payment due date", now, false);
  const paid = money(get(body, "paid"), "Amount paid", false, true);
  if (paid > total) throw new AppError(`That's more than the purchase total of ${naira(total)}.`);
  const num = await nextNumber(con, "purchase", "PUR");
  const id = await con.insert(
    "INSERT INTO purchases (purchase_no, supplier_id, bought_on, reference, total, paid, due_on, notes, created_by, " +
      "created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    num, sid, boughtOn, text(body, "reference", 60), total, 0, dueOn, text(body, "notes", 400), con.actor, ts(now));
  for (const x of items) {
    const p = x.product;
    await con.run("INSERT INTO purchase_items (purchase_id, product_id, qty, unit_cost, amount) VALUES (?,?,?,?,?)",
      id, p.id, x.qty, x.unit_cost, x.amount);
    await con.run("UPDATE products SET cost = ? WHERE id = ?", x.unit_cost, p.id);
    await move(con, now, p.id, "purchase", x.qty, "purchase", id, num, boughtOn);
  }
  const supplier = await con.scalar("SELECT name FROM suppliers WHERE id = ?", sid);
  await log(con, now, "purchase.added", `Bought stock from ${supplier} on ${num} for ${naira(total)}`, "purchase", id);
  if (paid) {
    await paySupplier(con, now, id, { amount: paid, method: get(body, "method"), paid_on: boughtOn, reference: get(body, "pay_reference") });
  }
  return { ok: true, id, purchase_no: num };
}

async function paySupplier(con: Db, now: Now, id: number, body: any) {
  const p = await con.one("SELECT * FROM purchases WHERE id = ?", id);
  if (!p) throw new AppError("That purchase isn't on record.", 404);
  if (p.status === "void") throw new AppError("This purchase has been voided.");
  const owed = p.total - p.paid;
  const amount = money(get(body, "amount"), "Amount paid");
  if (amount > owed) throw new AppError(`That's more than the ${naira(owed)} still owed.`);
  const method = get(body, "method") || "";
  if (!PAYMENT_METHODS.includes(method)) throw new AppError("Choose how the supplier was paid.");
  const paidOn = dayField(body, "paid_on", "payment date", now);
  await con.run("INSERT INTO supplier_payments (purchase_id, paid_on, amount, method, reference, created_by, created_at) " +
    "VALUES (?,?,?,?,?,?,?)", id, paidOn, amount, method, text(body, "reference", 80), con.actor, ts(now));
  await con.run("UPDATE purchases SET paid = paid + ? WHERE id = ?", amount, id);
  await log(con, now, "purchase.paid", `Paid ${naira(amount)} on ${p.purchase_no} (${method})`, "purchase", id);
  return { ok: true };
}

async function voidPurchase(con: Db, now: Now, id: number, body: any) {
  const p = await con.one("SELECT * FROM purchases WHERE id = ?", id);
  if (!p) throw new AppError("That purchase isn't on record.", 404);
  if (p.status === "void") throw new AppError("This purchase is already void.");
  const reason = text(body, "reason", 240, "Say why this purchase is being voided.");
  const items = await con.rows("SELECT i.*, pr.name, pr.qty AS in_stock FROM purchase_items i JOIN products pr ON pr.id = i.product_id " +
    "WHERE i.purchase_id = ?", id);
  const shortOf = items.filter((x) => x.in_stock < x.qty).map((x) => x.name);
  if (shortOf.length) {
    throw new AppError(`Some of this stock has already been sold (${shortOf.join(", ")}), so the purchase can't be undone. ` +
      "Correct the stock count on the Products page instead.");
  }
  for (const x of items) await move(con, now, x.product_id, "purchase_void", -x.qty, "purchase", id, `${p.purchase_no} voided`);
  await con.run("UPDATE purchases SET status = 'void', void_reason = ? WHERE id = ?", reason, id);
  await log(con, now, "purchase.voided", `Voided ${p.purchase_no}: ${reason}`, "purchase", id);
  return { ok: true };
}

/**
 * Correct a purchase (same number): supplier, date, reference, notes, and the products, quantities and costs. Stock moves
 * by the difference. Refused when stock it brought in has already been sold, or it's now less than what's been paid.
 */
async function editPurchase(con: Db, now: Now, id: number, body: any) {
  const p = await con.one("SELECT * FROM purchases WHERE id = ?", id);
  if (!p) throw new AppError("That purchase isn't on record.", 404);
  if (p.status === "void") throw new AppError("This purchase has been voided, so it can't be changed.");
  const old = await con.rows("SELECT i.*, pr.name FROM purchase_items i JOIN products pr ON pr.id = i.product_id WHERE i.purchase_id = ?", id);
  // take the old quantities out, then put the new ones in; stock can't go below zero in between
  for (const x of old) await move(con, now, x.product_id, "purchase_void", -x.qty, "purchase", id, `${p.purchase_no} edited`);
  const sid = await supplierId(con, now, body);
  const items = await purchaseItems(con, body);
  const total = sum(items.map((x) => x.amount));
  if (total < p.paid) throw new AppError(`${naira(p.paid)} has already been paid on this purchase, more than the new total of ${naira(total)}.`);
  const boughtOn = dayField(body, "bought_on", "purchase date", now)!;
  const dueOn = dayField(body, "due_on", "payment due date", now, false);
  await con.run("DELETE FROM purchase_items WHERE purchase_id = ?", id);
  for (const x of items) {
    await con.run("INSERT INTO purchase_items (purchase_id, product_id, qty, unit_cost, amount) VALUES (?,?,?,?,?)",
      id, x.product.id, x.qty, x.unit_cost, x.amount);
    await con.run("UPDATE products SET cost = ? WHERE id = ?", x.unit_cost, x.product.id);
    await move(con, now, x.product.id, "purchase", x.qty, "purchase", id, `${p.purchase_no} edited`, boughtOn);
  }
  const short = await con.rows("SELECT name FROM products WHERE qty < 0");
  if (short.length) {
    throw new AppError(`Some of this stock has already been sold (${short.map((x) => x.name).join(", ")}), so those quantities ` +
      "can't be lowered. Correct the stock count on the Products page instead.");
  }
  await con.run("UPDATE purchases SET supplier_id = ?, bought_on = ?, reference = ?, total = ?, due_on = ?, notes = ? WHERE id = ?",
    sid, boughtOn, text(body, "reference", 60), total, dueOn, text(body, "notes", 400), id);
  await log(con, now, "purchase.edited", `Edited ${p.purchase_no}` + (p.total !== total ? `: total ${naira(p.total)} → ${naira(total)}` : ""),
    "purchase", id);
  return { ok: true, id, purchase_no: p.purchase_no };
}

/** Delete a supplier with no purchases (added by mistake). */
async function removeSupplier(con: Db, now: Now, id: number) {
  const s = await con.one("SELECT name FROM suppliers WHERE id = ?", id);
  if (!s) throw new AppError("That supplier isn't on record.", 404);
  if (await con.one("SELECT 1 FROM purchases WHERE supplier_id = ?", id)) {
    throw new AppError(`${s.name} has purchases on record, so they can't be deleted.`);
  }
  await con.run("DELETE FROM suppliers WHERE id = ?", id);
  await log(con, now, "supplier.deleted", `Deleted supplier ${s.name}`, "supplier", id);
  return { ok: true };
}

/** Delete a product that was never sold, quoted or bought (added by mistake). Otherwise: stop selling it. */
async function removeProduct(con: Db, now: Now, id: number) {
  const p = await product(con, id);
  const used = await con.one("SELECT 1 FROM sale_items WHERE item_id = ? UNION ALL SELECT 1 FROM proforma_items WHERE item_id = ? " +
    "UNION ALL SELECT 1 FROM purchase_items WHERE product_id = ? LIMIT 1", id, id, id);
  if (used) throw new AppError(`${p.name} has been sold, quoted or bought, so it stays on record. Use "Stop selling" instead.`);
  await con.run("DELETE FROM stock_moves WHERE product_id = ?", id);
  await con.run("DELETE FROM products WHERE id = ?", id);
  await log(con, now, "product.deleted", `Deleted product ${p.name} (${p.sku})`, "product", id);
  return { ok: true };
}

async function saveSupplier(con: Db, now: Now, id: number | null, body: any) {
  const name = text(body, "name", 120, "Enter the supplier's name.");
  if (await con.one("SELECT 1 FROM suppliers WHERE lower(name) = lower(?) AND id != ?", name, id || 0)) {
    throw new AppError("A supplier with that name is already on record.");
  }
  const vals = [name, text(body, "phone", 40), text(body, "email", 120), text(body, "address", 240)];
  if (id) {
    await con.run("UPDATE suppliers SET name = ?, phone = ?, email = ?, address = ? WHERE id = ?", ...vals, id);
  } else {
    id = await con.insert("INSERT INTO suppliers (name, phone, email, address, created_at) VALUES (?,?,?,?,?)", ...vals, ts(now));
  }
  await log(con, now, "supplier.saved", `Saved supplier ${name}`, "supplier", id);
  return { ok: true, id };
}

async function purchaseList(con: Db, now: Now) {
  const today = day(now);
  const items = new Map<number, R[]>();
  for (const r of await con.rows("SELECT i.purchase_id, i.product_id, i.qty, i.unit_cost, i.amount, p.name FROM purchase_items i " +
    "JOIN products p ON p.id = i.product_id ORDER BY i.id")) {
    const pid = r.purchase_id;
    delete r.purchase_id;
    if (!items.has(pid)) items.set(pid, []);
    items.get(pid)!.push(r);
  }
  const pays = new Map<number, R[]>();
  for (const r of await con.rows("SELECT * FROM supplier_payments ORDER BY paid_on, id")) {
    if (!pays.has(r.purchase_id)) pays.set(r.purchase_id, []);
    pays.get(r.purchase_id)!.push(r);
  }
  const purchases: R[] = [];
  for (const p of await con.rows("SELECT p.*, s.name AS supplier FROM purchases p JOIN suppliers s ON s.id = p.supplier_id " +
    "ORDER BY p.bought_on DESC, p.id DESC")) {
    p.items = items.get(p.id) || [];
    p.payments = pays.get(p.id) || [];
    p.owed = p.status === "void" ? 0 : p.total - p.paid;
    p.state = p.status === "void" ? "void" : !p.owed ? "paid" : p.due_on && p.due_on < today ? "overdue" : p.paid ? "part_paid" : "unpaid";
    const first = p.items[0];
    p.summary = first
      ? first.name + (first.qty !== 1 ? ` × ${first.qty}` : "") + (p.items.length > 1 ? ` + ${p.items.length - 1} more` : "")
      : "";
    purchases.push(p);
  }
  const suppliers = await con.rows("SELECT * FROM suppliers ORDER BY name");
  for (const s of suppliers) {
    const mine = purchases.filter((p) => p.supplier_id === s.id && p.status === "active");
    s.bought = sum(mine.map((p) => p.total));
    s.owed = sum(mine.map((p) => p.owed));
    s.purchases = mine.length;
  }
  const month = today.slice(0, 7);
  const active = purchases.filter((p) => p.status === "active");
  const thisMonth = active.filter((p) => p.bought_on.slice(0, 7) === month);
  return {
    purchases,
    suppliers,
    products: (await con.rows("SELECT * FROM products WHERE active = 1 ORDER BY name"))
      .map((p) => ({ id: p.id, label: `${p.name} · ${p.sku}`, cost: p.cost, qty: p.qty })),
    methods: PAYMENT_METHODS,
    summary: {
      month_total: sum(thisMonth.map((p) => p.total)),
      month_count: thisMonth.length,
      owed: sum(active.map((p) => p.owed)),
      owed_to: new Set(active.filter((p) => p.owed).map((p) => p.supplier_id)).size,
      overdue: active.filter((p) => p.state === "overdue").length,
    },
  };
}

// ---------------------------------------------------------------- the Dashboard page: FEL Sunny's own part

async function dashboard(con: Db, now: Now) {
  const today = day(now);
  const products = await con.rows("SELECT * FROM products WHERE active = 1 ORDER BY name");
  const out = products.filter((p) => stateOf(p) === "out");
  const low = products.filter((p) => stateOf(p) === "low");
  const cost = sum(products.map((p) => Math.max(p.qty, 0) * p.cost));
  const units = sum(products.map((p) => Math.max(p.qty, 0)));
  const due = (await counts(con, now)).supplier_due;
  const owedSuppliers = (await con.scalar("SELECT COALESCE(SUM(total - paid), 0) FROM purchases WHERE status = 'active'")) || 0;
  const best = await con.rows("SELECT p.name AS label, SUM(i.qty) AS n, SUM(i.amount) AS amount FROM sale_items i " +
    "JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.item_id WHERE s.status = 'active' " +
    "AND substr(s.sold_on, 1, 7) = ? GROUP BY p.id ORDER BY amount DESC LIMIT 5", today.slice(0, 7));
  const order: R = { out: 0, low: 1, ok: 2 };
  const shown = [...products].sort((a, b) => order[stateOf(a)] - order[stateOf(b)] || cmp(a.name, b.name)).slice(0, 40);
  const attention: R[] = [];
  const n = out.length + low.length;
  if (n) {
    attention.push({ tone: out.length ? "bad" : "warn", title: `${n} product${n !== 1 ? "s" : ""} low or out of stock`,
      detail: [...out, ...low].slice(0, 3).map((p) => p.name).join(", ") + (n > 3 ? "…" : ""), link: link("products") });
  }
  if (due) {
    attention.push({ tone: "bad", title: `${due} supplier bill${due !== 1 ? "s" : ""} overdue`,
      detail: `${short(owedSuppliers)} owed to suppliers in all`, link: link("purchases") });
  }
  const ok = products.filter((p) => stateOf(p) === "ok").length;
  return {
    tiles: [
      { key: "stock", label: "Units in stock", icon: "box", value: units, format: "count",
        sub: `${products.length} products · ${short(cost)} at cost`, link: link("products") },
      { key: "low", label: "Low on stock", icon: "info", value: n, format: "count",
        sub: out.length ? `${out.length} out of stock` : "nothing has run out", tone: out.length ? "warn" : "", link: link("products") },
    ],
    feature: {
      title: "Stock levels", page: "products",
      dots: shown.map((p) => ({ id: p.id, label: String(p.qty), state: stateOf(p),
        title: `${p.name} · ${p.qty} in stock (reorder at ${p.reorder_level})`, link: link("products", `product=${p.id}`) })),
      legend: [["ok", "In stock"], ["low", "Low"], ["out", "Out"]],
      gauge: { value: products.length ? pyRound((100 * ok) / products.length) : 0, label: "Products well stocked" },
      headline: `${short(cost)} of stock`,
      sub: `${commas(units)} units · ${low.length} low · ${out.length} out`,
    },
    attention,
    top: {
      title: "Best sellers", period: "This month",
      rows: best.map((r) => ({ label: r.label, value: r.amount, sub: `${g(r.n)} sold` })), link: link("products"),
    },
  };
}

const routes = new Routes();
routes.get("/products", (c) => productList(c.con, c.now));
routes.get("/products/(\\d+)", (c) => productDetail(c.con, c.now, c.arg(1)));
routes.post("/products", (c) => createProduct(c.con, c.now, c.body));
routes.post("/products/(\\d+)", (c) => updateProduct(c.con, c.now, c.arg(1), c.body));
routes.post("/products/(\\d+)/adjust", (c) => adjustStock(c.con, c.now, c.arg(1), c.body));
routes.post("/products/(\\d+)/active", (c) => setActive(c.con, c.now, c.arg(1), T(get(c.body, "active"))));
routes.get("/purchases", (c) => purchaseList(c.con, c.now));
routes.post("/purchases", (c) => createPurchase(c.con, c.now, c.body));
routes.post("/purchases/(\\d+)/pay", (c) => paySupplier(c.con, c.now, c.arg(1), c.body));
routes.post("/purchases/(\\d+)/void", (c) => voidPurchase(c.con, c.now, c.arg(1), c.body));
routes.post("/purchases/(\\d+)/edit", (c) => editPurchase(c.con, c.now, c.arg(1), c.body));
routes.post("/suppliers/(\\d+)/delete", (c) => removeSupplier(c.con, c.now, c.arg(1)));
routes.post("/products/(\\d+)/delete", (c) => removeProduct(c.con, c.now, c.arg(1)));
routes.post("/suppliers", (c) => saveSupplier(c.con, c.now, null, c.body));
routes.post("/suppliers/(\\d+)", (c) => saveSupplier(c.con, c.now, c.arg(1), c.body));

export const sunny: Business = {
  key: "sunny", ITEM, REQUIRES_ITEM: false, PLANS: false, LINK: null,
  TABLES: ["stock_moves", "supplier_payments", "purchase_items", "purchases", "suppliers", "products"],
  lineFor, canSell, onSold, onVoid, onRelease, stockForForms,
  linkExists: async () => false, linkOptions: async () => [],
  counts, dashboard, routes,
};
