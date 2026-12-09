// Sales (each billed on an invoice), payments (each with a receipt), instalment plans and proformas. Shared by every
// business: what a line can sell, and what happens to stock, comes from the business module (biz/*.ts).

import { AppError, Db, nextNumber } from "./db.ts";
import type { Business, Line } from "./biz.ts";
import {
  bankAccounts, banksFor, docIdFor, DOC_KINDS, documentSettings, issueDocument, log, PAYMENT_METHODS, updateDocument, voidDocument,
} from "./core.ts";
import * as customers from "./customers.ts";
import {
  addDays, addMonths, capitalize, day, dayField, get, isDict, money, naira, Now, pyRound, qtyText, sum, T, text, totals,
  ts, whole,
} from "./util.ts";

const ITEM_COLS = "item_id, description, details, qty, unit, unit_price, amount, position";
const PROFORMA_COLS = ITEM_COLS + ", spec";

const vatOn = (body: any) => T(get(body, "vat"));
const discountOf = (body: any) => money(get(body, "discount"), "Discount", false, true);

// ---------------------------------------------------------------- invoice lines

/** The form's lines as invoice lines: stock (biz.lineFor), extra charges, or on a proforma only, things typed in. */
export async function buildItems(con: Db, biz: Business, body: any, forSale: boolean, saleId: number | null = null,
  now: Now | null = null) {
  const lines = get(body, "items");
  if (!Array.isArray(lines) || !lines.length) throw new AppError("Add at least one line.");
  if (lines.length > 40) throw new AppError("Use 40 lines or fewer.");
  const out: Line[] = [];
  const seen = new Set<number>();
  for (const [idx, line] of lines.entries()) {
    const i = idx + 1;
    if (!isDict(line)) throw new AppError("Bad line.");
    let x: any;
    const rawId = line.item_id;
    if (T(rawId)) {
      const itemId = typeof rawId === "number" ? Math.trunc(rawId) : /^\s*[+-]?\d+\s*$/.test(String(rawId)) ? parseInt(String(rawId), 10) : NaN;
      if (Number.isNaN(itemId)) throw new AppError(`Line ${i}: choose ${biz.ITEM.a} from the list.`);
      if (seen.has(itemId)) throw new AppError(`The same ${biz.ITEM.one} is on two lines. Change the quantity instead.`);
      seen.add(itemId);
      x = { ...(await biz.lineFor(con, itemId, line, forSale, saleId)), item_id: itemId };
    } else if (isDict(line.spec)) {
      if (!biz.typedLine) throw new AppError(`Line ${i}: choose ${biz.ITEM.a} from stock.`);
      if (forSale && biz.stockTyped && now) {
        // typed in on a sale: it joins the stock now and is sold on this sale like any vehicle chosen from stock
        for (const itemId of await biz.stockTyped(con, now, line, i)) {
          seen.add(itemId);
          const y: any = { ...(await biz.lineFor(con, itemId, { unit_price: line.unit_price }, true, saleId)), item_id: itemId };
          y.amount = pyRound(y.qty * y.unit_price);
          out.push(y);
        }
        continue;
      }
      if (forSale) {
        throw new AppError(`Line ${i}: choose ${biz.ITEM.a} from stock. ${capitalize(biz.ITEM.many)} that aren't in ` +
          "stock can only go on a proforma.");
      }
      x = { ...biz.typedLine(line, i), item_id: null };
    } else {
      x = {
        item_id: null,
        description: text(line, "description", 160, `Line ${i}: describe the charge.`),
        details: text(line, "details", 240),
        qty: 1,
        unit: null,
        unit_price: money(get(line, "unit_price", get(line, "amount")), `Line ${i}`),
      };
    }
    x.amount = pyRound(x.qty * x.unit_price);
    out.push(x);
  }
  if (forSale && biz.REQUIRES_ITEM && !out.some((x) => x.item_id)) throw new AppError(`A sale needs at least one ${biz.ITEM.one}.`);
  return out;
}

async function insertItems(con: Db, table: string, key: string, parentId: number, items: Line[]) {
  const typed = table === "proforma_items";
  const cols = typed ? PROFORMA_COLS : ITEM_COLS;
  for (const [n, x] of items.entries()) {
    const values: any[] = [parentId, x.item_id, x.description, x.details, x.qty, x.unit, x.unit_price, x.amount, n + 1];
    if (typed) values.push(x.spec ? JSON.stringify(x.spec) : null);
    await con.run(`INSERT INTO ${table} (${key}, ${cols}) VALUES (${values.map(() => "?").join(", ")})`, ...values);
  }
}

function tidy(r: Record<string, any>) {
  if ("spec" in r) r.spec = r.spec ? JSON.parse(r.spec) : null;
  return r as Line;
}

async function itemsOf(con: Db, table: string, key: string, parentId: number) {
  const cols = table === "proforma_items" ? PROFORMA_COLS : ITEM_COLS;
  return (await con.rows(`SELECT ${cols} FROM ${table} WHERE ${key} = ? ORDER BY position`, parentId)).map(tidy);
}

/** 2025 BYD Atto 3 · or · Sony Bravia 55" × 2 · or · Maize (100 kg bag) × 120 */
export const lineText = (x: any) => x.description + ((x.qty ?? 1) !== 1 ? ` × ${qtyText(x.qty)}` : "");

function summaryOf(items: any[]) {
  const first = items.length ? lineText(items[0]) : "";
  const more = items.length - 1;
  return first + (more > 0 ? ` + ${more} more` : "");
}

const customerCols = (c: any) => [c.name, c.phone, c.email, c.address];

function customerOf(row: Record<string, any>) {
  const out: Record<string, any> = { name: row.customer_name, phone: row.customer_phone, email: row.customer_email,
    address: row.customer_address };
  if ("customer_id" in row && row.customer_id) out.id = row.customer_id;
  return out;
}

async function banks(con: Db, kind: string, body: any) {
  const chosen = get(body, "bank_accounts");
  return { banks: await banksFor(con, kind, chosen), banks_hidden: Array.isArray(chosen) && chosen.length === 0 };
}

// ---------------------------------------------------------------- instalment plans

function readPlan(biz: Business, body: any, total: number, soldOn: string): [string, number, string][] {
  const p = get(body, "plan");
  if (!T(p)) return [];
  if (!biz.PLANS) throw new AppError("Payment plans aren't used in this business.");
  if (!isDict(p)) throw new AppError("Bad payment plan.");
  const deposit = money(get(p, "deposit"), "Deposit", false, true);
  if (deposit >= total) throw new AppError("The deposit covers the whole price, so there's nothing to spread out. Remove the payment plan.");
  const count = whole(get(p, "count"), "Number of instalments", 1, 60, true)!;
  const every = whole(get(p, "every") || 1, "Months between instalments", 1, 12)!;
  const first = String(get(p, "first_due") || "").trim() || addMonths(soldOn, every);
  if (!dayField({ d: first }, "d", "first instalment date", null, false) || first < soldOn) {
    throw new AppError("The first instalment can't be before the sale date.");
  }
  const out: [string, number, string][] = deposit ? [[soldOn, deposit, "Deposit"]] : [];
  const rest = total - deposit;
  const each = Math.floor(rest / count);
  for (let k = 0; k < count; k++) {
    const amount = each + (k === count - 1 ? rest - each * count : 0);
    out.push([addMonths(first, k * every), amount, `Instalment ${k + 1} of ${count}`]);
  }
  return out;
}

/** Match payments against the plan, oldest first: what each part has had, and what's late. */
function planView(plan: any[], paid: number, today: string): [any[], number, any] {
  let left = paid;
  let arrears = 0;
  let nextDue: any = null;
  const out: any[] = [];
  for (const r of plan) {
    const took = Math.min(left, r.amount);
    left -= took;
    const state = took === r.amount ? "paid" : took ? "part" : "unpaid";
    const late = state !== "paid" && r.due_on < today;
    if (late) arrears += r.amount - took;
    if (nextDue === null && state !== "paid") nextDue = { due_on: r.due_on, amount: r.amount - took, label: r.label };
    out.push({ due_on: r.due_on, amount: r.amount, label: r.label, paid: took, state, late });
  }
  return [out, arrears, nextDue];
}

// ---------------------------------------------------------------- sales and invoices

async function saleRow(con: Db, saleId: number) {
  const s = await con.one("SELECT * FROM sales WHERE id = ?", saleId);
  if (!s) throw new AppError("That sale isn't on record.", 404);
  return s;
}

export async function paidTotal(con: Db, saleId: number): Promise<number> {
  return (await con.scalar("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE sale_id = ? AND status = 'active'", saleId)) || 0;
}

const planRows = (con: Db, saleId: number) =>
  con.rows("SELECT due_on, amount, label FROM payment_plan WHERE sale_id = ? ORDER BY position", saleId);

async function invoiceData(con: Db, s: Record<string, any>) {
  return {
    customer: customerOf(s),
    items: await itemsOf(con, "sale_items", "sale_id", s.id),
    subtotal: s.subtotal, discount: s.discount, vat_rate: s.vat_rate, vat: s.vat,
    total: s.total, due_on: s.due_on, notes: s.notes,
    plan: await planRows(con, s.id),
    proforma_no: s.proforma_id ? await con.scalar("SELECT proforma_no FROM proformas WHERE id = ?", s.proforma_id) : null,
  };
}

/** Record a sale and issue its invoice (and a receipt if something was paid). `items` skips the form's lines. */
export async function createSale(con: Db, now: Now, biz: Business, body: any, proforma: any = null, items: Line[] | null = null,
  kind = "sale", ref: [string | null, number | null] = [null, null]) {
  const [c, customerId] = await customers.forDocument(con, now, body);
  const bankInfo = await banks(con, "invoice", body);
  if (items === null) items = await buildItems(con, biz, body, true, null, now);
  const vatRate = proforma ? get(body, "vat_rate") : (await documentSettings(con)).vat_rate;
  const t = totals(items, discountOf(body), vatOn(body), vatRate);
  const soldOn = dayField(body, "sold_on", "sale date", now)!;
  let dueOn = dayField(body, "due_on", "payment due date", now, false);
  if (dueOn && dueOn < soldOn) throw new AppError("The payment due date is before the sale date.");
  const plan = readPlan(biz, body, t.total, soldOn);
  if (plan.length) dueOn = plan[plan.length - 1][0];
  const notes = text(body, "notes", 600);
  let payment = get(body, "payment") || null;
  if (T(payment) && money(get(payment, "amount"), "Amount paid", false, true) === 0) payment = null;
  if (!T(payment)) payment = null;

  const invoiceNo = await nextNumber(con, "invoice", "INV");
  const saleId = await con.insert(
    "INSERT INTO sales (invoice_no, kind, ref_type, ref_id, customer_id, sold_on, due_on, customer_name, customer_phone, " +
      "customer_email, customer_address, subtotal, discount, vat_rate, vat, total, notes, proforma_id, created_by, " +
      "created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    invoiceNo, kind, ref[0], ref[1], customerId, soldOn, dueOn, ...customerCols(c),
    t.subtotal, t.discount, t.vat_rate, t.vat, t.total, notes, proforma ? proforma.id : null, con.actor, ts(now),
  );
  await insertItems(con, "sale_items", "sale_id", saleId, items);
  for (const [n, [due, amount, label]] of plan.entries()) {
    await con.run("INSERT INTO payment_plan (sale_id, due_on, amount, label, position) VALUES (?,?,?,?,?)", saleId, due, amount, label, n + 1);
  }
  await biz.onSold(con, now, saleId, items, c.name, invoiceNo);
  const s = await saleRow(con, saleId);
  await issueDocument(con, now, "invoice", invoiceNo, soldOn, c.name, summaryOf(items), t.total, "sale", saleId,
    { ...(await invoiceData(con, s)), ...bankInfo });
  const what = kind === "rent" ? "rent bill" : "sale";
  await log(con, now, "sale.created", `Recorded ${what} ${invoiceNo} to ${c.name} for ${naira(t.total)}` +
    (plan.length ? ` on a ${plan.length}-part payment plan` : ""), "sale", saleId);
  let receipt = null;
  if (payment) receipt = (await recordPayment(con, now, saleId, payment)).payment;
  return { ok: true, sale: await saleView(con, now, await saleRow(con, saleId)), receipt };
}

/**
 * Correct a sale after it was recorded: customer, lines, prices, discount, VAT, dates, notes. It keeps its invoice
 * number; the invoice in the archive shows the corrected sale. Receipts already issued stay as they were. A sale on an
 * instalment plan, a rent bill, or one whose payments are more than the new total can't be edited (void it instead).
 */
export async function editSale(con: Db, now: Now, biz: Business, saleId: number, body: any) {
  const s = await saleRow(con, saleId);
  if (s.status === "void") throw new AppError("This sale has been voided, so it can't be changed.");
  if (s.kind === "repair") {
    throw new AppError("This is a repair invoice. To change it, void it, change the job on the Auto repairs page, and invoice it again.");
  }
  if (s.kind === "charger") {
    throw new AppError("This is an EV charger sale. To change it, void it and record it again on the EV chargers page.");
  }
  if (s.kind !== "sale") throw new AppError("A rent bill can't be edited. Void it and bill the period again.");
  if ((await planRows(con, saleId)).length) {
    throw new AppError("This sale is on an instalment plan, so it can't be edited. Void it and record it again.");
  }
  const oldItems = await itemsOf(con, "sale_items", "sale_id", saleId);
  await biz.onRelease(con, now, s, oldItems);
  const [c, customerId] = await customers.forDocument(con, now, body);
  const items = await buildItems(con, biz, body, true, saleId, now);
  const vatRate = s.vat_rate > 0 ? s.vat_rate : (await documentSettings(con)).vat_rate;
  const t = totals(items, discountOf(body), vatOn(body), vatRate);
  const paid = await paidTotal(con, saleId);
  if (t.total < paid) {
    throw new AppError(`${naira(paid)} has already been paid on this sale, more than the new total of ${naira(t.total)}. ` +
      "Void a receipt first, or check the prices.");
  }
  const soldOn = dayField(body, "sold_on", "sale date", now)!;
  const dueOn = dayField(body, "due_on", "payment due date", now, false);
  if (dueOn && dueOn < soldOn) throw new AppError("The payment due date is before the sale date.");
  const notes = text(body, "notes", 600);
  await con.run("UPDATE sales SET customer_id = ?, sold_on = ?, due_on = ?, customer_name = ?, customer_phone = ?, customer_email = ?, " +
    "customer_address = ?, subtotal = ?, discount = ?, vat_rate = ?, vat = ?, total = ?, notes = ? WHERE id = ?",
    customerId, soldOn, dueOn, ...customerCols(c), t.subtotal, t.discount, t.vat_rate, t.vat, t.total, notes, saleId);
  await con.run("DELETE FROM sale_items WHERE sale_id = ?", saleId);
  await insertItems(con, "sale_items", "sale_id", saleId, items);
  await biz.onSold(con, now, saleId, items, c.name, s.invoice_no);
  const fresh = await saleRow(con, saleId);
  const bankInfo = get(body, "bank_accounts") === undefined ? {} : await banks(con, "invoice", body);
  await updateDocument(con, now, "invoice", "sale", saleId, soldOn, c.name, summaryOf(items), t.total,
    { ...(await invoiceData(con, fresh)), ...bankInfo });
  const changes: string[] = [];
  if (s.total !== t.total) changes.push(`total ${naira(s.total)} → ${naira(t.total)}`);
  if (s.customer_name !== c.name) changes.push(`customer ${s.customer_name} → ${c.name}`);
  if (summaryOf(oldItems) !== summaryOf(items)) changes.push(`items ${summaryOf(oldItems)} → ${summaryOf(items)}`);
  if (s.sold_on !== soldOn) changes.push(`date ${s.sold_on} → ${soldOn}`);
  if ((s.due_on || "") !== (dueOn || "")) changes.push(`due ${s.due_on || "none"} → ${dueOn || "none"}`);
  await log(con, now, "sale.edited", `Edited ${s.invoice_no}${changes.length ? ": " + changes.join("; ") : " (details)"}`, "sale", saleId);
  return { ok: true, sale: await saleView(con, now, fresh) };
}

export async function recordPayment(con: Db, now: Now, saleId: number, body: any) {
  const s = await saleRow(con, saleId);
  if (s.status === "void") throw new AppError("This sale has been voided.");
  const amount = money(get(body, "amount"), "Amount paid");
  const paidBefore = await paidTotal(con, saleId);
  const balance = s.total - paidBefore;
  if (balance <= 0) throw new AppError("This sale is already paid in full.");
  if (amount > balance) throw new AppError(`That's more than the balance of ${naira(balance)}.`);
  const method = get(body, "method") || "";
  if (!PAYMENT_METHODS.includes(method)) throw new AppError("Choose how the customer paid.");
  const paidOn = dayField(body, "paid_on", "payment date", now)!;
  const reference = text(body, "reference", 80);
  const note = text(body, "note", 240);
  const receiptNo = await nextNumber(con, "receipt", "RCT");
  const paymentId = await con.insert(
    "INSERT INTO payments (receipt_no, sale_id, paid_on, amount, method, reference, note, created_by, created_at) " +
      "VALUES (?,?,?,?,?,?,?,?,?)",
    receiptNo, saleId, paidOn, amount, method, reference, note, con.actor, ts(now),
  );
  const items = await itemsOf(con, "sale_items", "sale_id", saleId);
  const [plan, , nextDue] = planView(await planRows(con, saleId), paidBefore + amount, day(now));
  const data = {
    customer: customerOf(s),
    invoice_no: s.invoice_no, invoice_total: s.total, sold_on: s.sold_on,
    items: items.map((x) => ({ description: x.description, details: x.details, qty: x.qty, unit: x.unit, unit_price: x.unit_price,
      amount: x.amount })),
    subtotal: s.subtotal, discount: s.discount, vat_rate: s.vat_rate, vat: s.vat,
    amount, method, reference, note,
    paid_before: paidBefore, paid_to_date: paidBefore + amount, balance: balance - amount,
    next_due: plan.length ? nextDue : null,
  };
  await issueDocument(con, now, "receipt", receiptNo, paidOn, s.customer_name, `Payment for ${s.invoice_no} · ${summaryOf(items)}`,
    amount, "payment", paymentId, data);
  await log(con, now, "payment.recorded", `Received ${naira(amount)} from ${s.customer_name} for ${s.invoice_no} (${method})`,
    "sale", saleId);
  const p = await con.one("SELECT * FROM payments WHERE id = ?", paymentId);
  return { ok: true, payment: await paymentView(con, p!) };
}

export async function voidPayment(con: Db, now: Now, paymentId: number, body: any) {
  const p = await con.one("SELECT * FROM payments WHERE id = ?", paymentId);
  if (!p) throw new AppError("That payment isn't on record.", 404);
  if (p.status === "void") throw new AppError("This receipt is already void.");
  const reason = text(body, "reason", 240, "Say why this receipt is being voided.")!;
  await con.run("UPDATE payments SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ?", reason, ts(now), paymentId);
  await voidDocument(con, "receipt", "payment", paymentId, reason);
  await log(con, now, "payment.voided", `Voided receipt ${p.receipt_no} (${naira(p.amount)}): ${reason}`, "sale", p.sale_id);
  return { ok: true };
}

export async function voidSale(con: Db, now: Now, biz: Business, saleId: number, body: any) {
  const s = await saleRow(con, saleId);
  if (s.status === "void") throw new AppError("This sale is already void.");
  const reason = text(body, "reason", 240, "Say why this sale is being voided.")!;
  await con.run("UPDATE sales SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ?", reason, ts(now), saleId);
  await voidDocument(con, "invoice", "sale", saleId, reason);
  for (const p of await con.rows("SELECT id FROM payments WHERE sale_id = ? AND status = 'active'", saleId)) {
    await con.run("UPDATE payments SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ?", "Sale voided: " + reason, ts(now), p.id);
    await voidDocument(con, "receipt", "payment", p.id, "Sale voided: " + reason);
  }
  await biz.onVoid(con, now, s, await itemsOf(con, "sale_items", "sale_id", saleId));
  if (s.proforma_id) {
    await con.run("UPDATE proformas SET status = 'open', sale_id = NULL WHERE id = ? AND status = 'converted'", s.proforma_id);
  }
  await log(con, now, "sale.voided", `Voided ${s.invoice_no} to ${s.customer_name}: ${reason}`, "sale", saleId);
  return { ok: true };
}

type DocMap = Map<string, number>;
const docKey = (kind: string, refType: string, refId: number) => `${kind}|${refType}|${refId}`;

async function paymentView(con: Db, p: Record<string, any>, docs: DocMap | null = null) {
  return {
    ...p,
    document_id: docs ? docs.get(docKey("receipt", "payment", p.id)) ?? null : await docIdFor(con, "receipt", "payment", p.id),
  };
}

/** One sale as the pages show it. saleList passes everything pre-loaded so a long list costs a handful of queries. */
export async function saleView(con: Db, now: Now, s: Record<string, any>, items: Line[] | null = null, payments: any[] | null = null,
  plan: any[] | null = null, docs: DocMap | null = null, proformaNos: Map<number, string> | null = null) {
  const today = day(now);
  const out: Record<string, any> = { ...s };
  out.items = items ?? await itemsOf(con, "sale_items", "sale_id", s.id);
  const plist = payments ?? await con.rows("SELECT * FROM payments WHERE sale_id = ? ORDER BY paid_on, id", s.id);
  out.payments = [];
  for (const p of plist) out.payments.push(await paymentView(con, p, docs));
  out.paid = sum(plist.filter((p) => p.status === "active").map((p) => p.amount));
  out.balance = s.status === "void" ? 0 : s.total - out.paid;
  const pRows = plan ?? await planRows(con, s.id);
  const [pv, arrears, nextDue] = planView(pRows, out.paid, today);
  out.plan = pv;
  out.next_due = nextDue;
  let state: string;
  if (s.status === "void") state = "void";
  else if (out.paid >= s.total) state = "paid";
  else if ((pRows.length && arrears) || (!pRows.length && s.due_on && s.due_on < today)) state = "overdue";
  else state = out.paid ? "part_paid" : "unpaid";
  out.state = state;
  out.arrears = state === "overdue" ? (pRows.length ? arrears : out.balance) : 0;
  out.summary = summaryOf(out.items);
  out.document_id = docs ? docs.get(docKey("invoice", "sale", s.id)) ?? null : await docIdFor(con, "invoice", "sale", s.id);
  if (!s.proforma_id) out.proforma_no = null;
  else if (proformaNos) out.proforma_no = proformaNos.get(s.proforma_id) ?? null;
  else out.proforma_no = await con.scalar("SELECT proforma_no FROM proformas WHERE id = ?", s.proforma_id);
  return out;
}

export async function saleList(con: Db, now: Now) {
  const items = new Map<number, Line[]>();
  for (const r of await con.rows(`SELECT sale_id, ${ITEM_COLS} FROM sale_items ORDER BY sale_id, position`)) {
    const id = r.sale_id;
    delete r.sale_id;
    if (!items.has(id)) items.set(id, []);
    items.get(id)!.push(tidy(r));
  }
  const pays = new Map<number, any[]>();
  for (const r of await con.rows("SELECT * FROM payments ORDER BY paid_on, id")) {
    if (!pays.has(r.sale_id)) pays.set(r.sale_id, []);
    pays.get(r.sale_id)!.push(r);
  }
  const plans = new Map<number, any[]>();
  for (const r of await con.rows("SELECT sale_id, due_on, amount, label FROM payment_plan ORDER BY sale_id, position")) {
    const id = r.sale_id;
    delete r.sale_id;
    if (!plans.has(id)) plans.set(id, []);
    plans.get(id)!.push(r);
  }
  const docs: DocMap = new Map();
  for (const r of await con.rows("SELECT kind, ref_type, ref_id, id FROM documents WHERE kind IN ('invoice', 'receipt') ORDER BY id")) {
    docs.set(docKey(r.kind, r.ref_type, r.ref_id), r.id);
  }
  const proformaNos = new Map<number, string>();
  for (const r of await con.rows("SELECT id, proforma_no FROM proformas")) proformaNos.set(r.id, r.proforma_no);
  const sales: any[] = [];
  for (const s of await con.rows("SELECT * FROM sales ORDER BY sold_on DESC, id DESC")) {
    sales.push(await saleView(con, now, s, items.get(s.id) || [], pays.get(s.id) || [], plans.get(s.id) || [], docs, proformaNos));
  }
  const month = day(now).slice(0, 7);
  const active = sales.filter((s) => s.status === "active");
  const thisMonth = active.filter((s) => s.sold_on.slice(0, 7) === month);
  const collected = (await con.scalar(
    "SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'active' AND substr(paid_on, 1, 7) = ?", month)) || 0;
  return {
    sales,
    methods: PAYMENT_METHODS,
    summary: {
      month_count: thisMonth.length,
      month_value: sum(thisMonth.map((s) => s.total)),
      collected_month: collected,
      outstanding: sum(active.map((s) => s.balance)),
      owing: active.filter((s) => s.balance > 0).length,
      overdue: active.filter((s) => s.state === "overdue").length,
      arrears: sum(active.map((s) => s.arrears)),
    },
  };
}

export async function overdueCount(con: Db, now: Now) {
  return (await saleList(con, now)).summary.overdue;
}

// ---------------------------------------------------------------- proformas

async function proformaRow(con: Db, id: number) {
  const p = await con.one("SELECT * FROM proformas WHERE id = ?", id);
  if (!p) throw new AppError("That proforma isn't on record.", 404);
  return p;
}

export async function createProforma(con: Db, now: Now, biz: Business, body: any) {
  const [c, customerId] = await customers.forDocument(con, now, body);
  const bankInfo = await banks(con, "proforma", body);
  const items = await buildItems(con, biz, body, false);
  const docs = await documentSettings(con);
  const t = totals(items, discountOf(body), vatOn(body), docs.vat_rate);
  const issuedOn = dayField(body, "issued_on", "issue date", now)!;
  const validUntil = dayField(body, "valid_until", "validity date", now, false) || addDays(issuedOn, docs.proforma_valid_days);
  if (validUntil < issuedOn) throw new AppError("The validity date is before the issue date.");
  const notes = text(body, "notes", 600);
  const number = await nextNumber(con, "proforma", "PRF");
  const id = await con.insert(
    "INSERT INTO proformas (proforma_no, issued_on, valid_until, customer_id, customer_name, customer_phone, " +
      "customer_email, customer_address, subtotal, discount, vat_rate, vat, total, notes, created_by, created_at) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    number, issuedOn, validUntil, customerId, ...customerCols(c),
    t.subtotal, t.discount, t.vat_rate, t.vat, t.total, notes, con.actor, ts(now),
  );
  await insertItems(con, "proforma_items", "proforma_id", id, items);
  const data = { customer: c, items, valid_until: validUntil, notes, ...t, ...bankInfo };
  await issueDocument(con, now, "proforma", number, issuedOn, c.name, summaryOf(items), t.total, "proforma", id, data);
  return { ok: true, proforma: await proformaView(con, now, biz, await proformaRow(con, id)) };
}

/** Correct an open proforma: same number, the proforma in the archive shows the change. */
export async function editProforma(con: Db, now: Now, biz: Business, id: number, body: any) {
  const p = await proformaRow(con, id);
  if (p.status !== "open") throw new AppError(p.status === "converted" ? "This proforma is already a sale: edit the sale instead."
    : "This proforma has been voided, so it can't be changed.");
  const oldItems = await itemsOf(con, "proforma_items", "proforma_id", id);
  const [c, customerId] = await customers.forDocument(con, now, body);
  const items = await buildItems(con, biz, body, false);
  const docs = await documentSettings(con);
  const t = totals(items, discountOf(body), vatOn(body), p.vat_rate > 0 ? p.vat_rate : docs.vat_rate);
  const issuedOn = dayField(body, "issued_on", "issue date", now)!;
  const validUntil = dayField(body, "valid_until", "validity date", now, false) || addDays(issuedOn, docs.proforma_valid_days);
  if (validUntil < issuedOn) throw new AppError("The validity date is before the issue date.");
  const notes = text(body, "notes", 600);
  await con.run("UPDATE proformas SET issued_on = ?, valid_until = ?, customer_id = ?, customer_name = ?, customer_phone = ?, " +
    "customer_email = ?, customer_address = ?, subtotal = ?, discount = ?, vat_rate = ?, vat = ?, total = ?, notes = ? WHERE id = ?",
    issuedOn, validUntil, customerId, ...customerCols(c), t.subtotal, t.discount, t.vat_rate, t.vat, t.total, notes, id);
  await con.run("DELETE FROM proforma_items WHERE proforma_id = ?", id);
  await insertItems(con, "proforma_items", "proforma_id", id, items);
  const bankInfo = get(body, "bank_accounts") === undefined ? {} : await banks(con, "proforma", body);
  await updateDocument(con, now, "proforma", "proforma", id, issuedOn, c.name, summaryOf(items), t.total,
    { customer: c, items, valid_until: validUntil, notes, ...t, ...bankInfo });
  const changes: string[] = [];
  if (p.total !== t.total) changes.push(`total ${naira(p.total)} → ${naira(t.total)}`);
  if (p.customer_name !== c.name) changes.push(`customer ${p.customer_name} → ${c.name}`);
  if (summaryOf(oldItems) !== summaryOf(items)) changes.push(`items ${summaryOf(oldItems)} → ${summaryOf(items)}`);
  await log(con, now, "proforma.edited", `Edited proforma ${p.proforma_no}${changes.length ? ": " + changes.join("; ") : " (details)"}`, "proforma", id);
  return { ok: true, proforma: await proformaView(con, now, biz, await proformaRow(con, id)) };
}

export async function convertProforma(con: Db, now: Now, biz: Business, id: number, body: any) {
  const p = await proformaRow(con, id);
  if (p.status === "converted") throw new AppError("This proforma has already been turned into a sale.");
  if (p.status === "void") throw new AppError("This proforma has been voided.");
  const items = await itemsOf(con, "proforma_items", "proforma_id", id);
  if (biz.REQUIRES_ITEM && !items.some((x) => x.item_id || x.spec)) {
    throw new AppError(`None of the ${biz.ITEM.many} on this proforma are still on record, so it can't become a sale.`);
  }
  const picks = stockForTyped(biz, items, get(body, "match"));
  const lines: any[] = [];
  for (const x of items) {
    if (x.spec) lines.push(...picks.get(x.position!)!.map((itemId) => ({ item_id: itemId, qty: 1, unit_price: x.unit_price })));
    else if (x.item_id) lines.push({ item_id: x.item_id, qty: x.qty, unit_price: x.unit_price });
    else lines.push({ description: x.description, details: x.details, unit_price: x.unit_price });
  }
  const saleBody = {
    customer: customerOf(p),
    items: lines,
    discount: p.discount, vat: p.vat_rate > 0, vat_rate: p.vat_rate,
    sold_on: get(body, "sold_on"), due_on: get(body, "due_on"), notes: p.notes, payment: get(body, "payment"),
    plan: get(body, "plan"),
    bank_accounts: get(body, "bank_accounts"),
  };
  const result = await createSale(con, now, biz, saleBody, p);
  await con.run("UPDATE proformas SET status = 'converted', sale_id = ? WHERE id = ?", result.sale.id, id);
  await log(con, now, "proforma.converted", `Turned proforma ${p.proforma_no} into sale ${result.sale.invoice_no}`, "proforma", id);
  return result;
}

/** The stock chosen, when a proforma becomes a sale, for each line typed in on it. match is {position: [item ids]}. */
function stockForTyped(biz: Business, items: Line[], match: any) {
  const m = isDict(match) ? match : {};
  const used = new Set(items.filter((x) => x.item_id).map((x) => x.item_id!));
  const picks = new Map<number, number[]>();
  for (const x of items) {
    if (!x.spec) continue;
    let chosen: any = m[String(x.position)] || [];
    const list = (Array.isArray(chosen) ? chosen : [chosen]).filter((c: any) => c !== null && c !== undefined && c !== "");
    chosen = list.map((c: any) => {
      const n = typeof c === "number" ? Math.trunc(c) : /^\s*[+-]?\d+\s*$/.test(String(c)) ? parseInt(String(c), 10) : NaN;
      if (Number.isNaN(n)) throw new AppError(`Choose ${biz.ITEM.a} from stock for ${x.description}.`);
      return n;
    });
    const need = Math.trunc(x.qty);
    if (chosen.length !== need) {
      const what = need === 1 ? biz.ITEM.one : `${need} ${biz.ITEM.many}`;
      throw new AppError(`Choose the ${what} in stock for ${x.description}: it was typed in on the proforma, so the ` +
        `sale needs the actual ${biz.ITEM.one}.`);
    }
    for (const c of chosen) {
      if (used.has(c)) throw new AppError(`The same ${biz.ITEM.one} is chosen twice.`);
      used.add(c);
    }
    picks.set(x.position!, chosen);
  }
  return picks;
}

export async function voidProforma(con: Db, now: Now, id: number, body: any) {
  const p = await proformaRow(con, id);
  if (p.status !== "open") throw new AppError("Only an open proforma can be voided.");
  const reason = text(body, "reason", 240, "Say why this proforma is being voided.")!;
  await con.run("UPDATE proformas SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ?", reason, ts(now), id);
  await voidDocument(con, "proforma", "proforma", id, reason);
  await log(con, now, "proforma.voided", `Voided proforma ${p.proforma_no}: ${reason}`, "proforma", id);
  return { ok: true };
}

export async function proformaView(con: Db, now: Now, biz: Business, p: Record<string, any>, items: Line[] | null = null,
  docs: Map<number, number> | null = null, invoiceNos: Map<number, string> | null = null) {
  const out: Record<string, any> = { ...p };
  out.items = items ?? await itemsOf(con, "proforma_items", "proforma_id", p.id);
  out.summary = summaryOf(out.items);
  let state = p.status;
  if (state === "open" && p.valid_until < day(now)) state = "expired";
  out.state = state;
  out.document_id = docs ? docs.get(p.id) ?? null : await docIdFor(con, "proforma", "proforma", p.id);
  out.invoice_no = !p.sale_id ? null : invoiceNos ? invoiceNos.get(p.sale_id) ?? null
    : await con.scalar("SELECT invoice_no FROM sales WHERE id = ?", p.sale_id);
  let gone = 0;
  if (state === "open" || state === "expired") {
    for (const x of out.items) if (x.item_id && !(await biz.canSell(con, x.item_id, x.qty))) gone++;
  }
  out.unavailable = gone;
  return out;
}

export async function proformaList(con: Db, now: Now, biz: Business) {
  const items = new Map<number, Line[]>();
  for (const r of await con.rows(`SELECT proforma_id, ${PROFORMA_COLS} FROM proforma_items ORDER BY proforma_id, position`)) {
    const id = r.proforma_id;
    delete r.proforma_id;
    if (!items.has(id)) items.set(id, []);
    items.get(id)!.push(tidy(r));
  }
  const docs = new Map<number, number>();
  for (const r of await con.rows("SELECT ref_id, id FROM documents WHERE kind = 'proforma' AND ref_type = 'proforma' ORDER BY id")) {
    docs.set(r.ref_id, r.id);
  }
  const invoiceNos = new Map<number, string>();
  for (const r of await con.rows("SELECT id, invoice_no FROM sales WHERE id IN (SELECT sale_id FROM proformas WHERE sale_id IS NOT NULL)")) {
    invoiceNos.set(r.id, r.invoice_no);
  }
  const out: any[] = [];
  for (const p of await con.rows("SELECT * FROM proformas ORDER BY issued_on DESC, id DESC")) {
    out.push(await proformaView(con, now, biz, p, items.get(p.id) || [], docs, invoiceNos));
  }
  const month = day(now).slice(0, 7);
  const soon = addDays(day(now), 3);
  const open = out.filter((p) => p.state === "open");
  return {
    proformas: out,
    summary: {
      open: open.length,
      open_value: sum(open.map((p) => p.total)),
      expiring: open.filter((p) => p.valid_until <= soon).length,
      converted_month: out.filter((p) => p.status === "converted" && p.issued_on.slice(0, 7) === month).length,
      issued_month: out.filter((p) => p.issued_on.slice(0, 7) === month).length,
    },
  };
}

// ---------------------------------------------------------------- for the forms

export async function formOptions(con: Db, biz: Business) {
  const docs = await documentSettings(con);
  return {
    stock: await biz.stockForForms(con), vat_rate: docs.vat_rate, proforma_valid_days: docs.proforma_valid_days,
    methods: PAYMENT_METHODS, customers: await customers.forForms(con), plans: biz.PLANS,
    customer_kinds: customers.KINDS, id_types: customers.ID_TYPES,
    typed: biz.typedOptions ? await biz.typedOptions(con) : null,
    bank_accounts: await bankAccounts(con), doc_kinds: DOC_KINDS,
  };
}
